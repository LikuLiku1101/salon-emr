import { createAdminClient } from "@/utils/supabase/server";

export interface LineThreadSummary {
  line_user_id: string;
  customer_id: string | null;
  display_name: string;
  is_linked: boolean;
  last_message: string;
  last_direction: string;
  last_message_at: string;
  unread_count: number;
}

export interface BlockedLineUserSummary {
  line_user_id: string;
  display_name: string;
  blocked_at: string;
}

/**
 * LINEトーク一覧（スレッド＋ブロック一覧）を高速取得する共通ヘルパー
 * （/messages のSSR初期表示と /api/line/messages?mode=threads の両方で利用）
 */
export async function getLineThreadsData(): Promise<{
  threads: LineThreadSummary[];
  blockedUsers: BlockedLineUserSummary[];
  totalUnread: number;
  tableMissing: boolean;
}> {
  const admin = createAdminClient();

  const [{ data: messages, error: msgErr }, { data: customers }] = await Promise.all([
    admin
      .from("line_messages")
      .select("line_user_id, customer_id, direction, message_type, content, sender_name, is_read, created_at")
      .order("created_at", { ascending: false })
      .limit(350),
    admin
      .from("customers")
      .select("id, name, line_user_id")
      .not("line_user_id", "is", null),
  ]);

  if (msgErr) {
    return {
      threads: [],
      blockedUsers: [],
      totalUnread: 0,
      tableMissing: true,
    };
  }

  const customerByLineId = new Map<string, { id: string; name: string }>();
  for (const c of customers || []) {
    if (c.line_user_id) {
      customerByLineId.set(c.line_user_id, { id: c.id, name: c.name });
    }
  }

  const blockedMap = new Map<string, BlockedLineUserSummary>();
  for (const m of messages || []) {
    if (m.message_type === "blocked") {
      const matched = customerByLineId.get(m.line_user_id);
      if (!blockedMap.has(m.line_user_id)) {
        blockedMap.set(m.line_user_id, {
          line_user_id: m.line_user_id,
          display_name: matched?.name || m.sender_name || "LINEユーザー（未連携）",
          blocked_at: m.created_at,
        });
      }
    }
  }

  const threadMap = new Map<string, LineThreadSummary>();
  let totalUnread = 0;

  for (const m of messages || []) {
    const uid = m.line_user_id;
    if (m.message_type === "blocked" || blockedMap.has(uid)) continue;

    const matched = customerByLineId.get(uid);
    const isUnread = m.direction === "incoming" && !m.is_read;
    if (isUnread) totalUnread += 1;

    const existing = threadMap.get(uid);
    if (!existing) {
      threadMap.set(uid, {
        line_user_id: uid,
        customer_id: matched?.id || m.customer_id || null,
        display_name:
          matched?.name ||
          (m.direction === "incoming" && m.sender_name ? m.sender_name : "LINEユーザー（未連携）"),
        is_linked: Boolean(matched),
        last_message: m.content || (m.message_type === "image" ? "[画像]" : "[メッセージ]"),
        last_direction: m.direction,
        last_message_at: m.created_at,
        unread_count: isUnread ? 1 : 0,
      });
    } else {
      if (isUnread) existing.unread_count += 1;
      if (
        !existing.is_linked &&
        existing.display_name === "LINEユーザー（未連携）" &&
        m.direction === "incoming" &&
        m.sender_name
      ) {
        existing.display_name = m.sender_name;
      }
    }
  }

  return {
    threads: Array.from(threadMap.values()),
    blockedUsers: Array.from(blockedMap.values()),
    totalUnread,
    tableMissing: false,
  };
}
