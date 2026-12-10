import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { hasFreshAccessToken } from "@/utils/supabase/token-check";
import { sendLineMessage, sendLineImageMessage } from "@/lib/line";
import { logStaffActivity } from "@/lib/activity-log";

export interface LineMessageItem {
  id: string;
  line_user_id: string;
  customer_id: string | null;
  direction: "incoming" | "outgoing";
  message_type: string;
  content: string | null;
  media_url: string | null;
  sender_name: string | null;
  sender_staff_id: string | null;
  is_read: boolean;
  created_at: string;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode");
    const isBackground = searchParams.get("bg") === "1" || mode === "unreadCount";

    // バックグラウンド通信時に access_token が期限切れなら、
    // ここでリフレッシュトークンを回転させず静かにスキップ（ログアウト事故防止）
    if (isBackground && !(await hasFreshAccessToken())) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = createAdminClient();

    // 1. 未読総数のみ返す軽量モード
    if (mode === "unreadCount") {
      const { count, error } = await admin
        .from("line_messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "incoming")
        .eq("is_read", false);

      if (error) {
        // テーブル未作成時などは 0 を返して画面を壊さない
        return NextResponse.json({ success: true, unreadCount: 0, tableMissing: true });
      }
      return NextResponse.json({ success: true, unreadCount: count || 0 });
    }

    // 2. トーク一覧（スレッド一覧）モード
    if (mode === "threads") {
      const [{ data: messages, error: msgErr }, { data: customers }] = await Promise.all([
        admin
          .from("line_messages")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(1000),
        admin
          .from("customers")
          .select("id, name, phone, gender, line_user_id")
          .not("line_user_id", "is", null),
      ]);

      if (msgErr) {
        return NextResponse.json({
          success: true,
          threads: [],
          totalUnread: 0,
          tableMissing: true,
        });
      }

      const customerByLineId = new Map<string, any>();
      for (const c of customers || []) {
        if (c.line_user_id) {
          customerByLineId.set(c.line_user_id, c);
        }
      }

      const blockedMap = new Map<
        string,
        { line_user_id: string; display_name: string; blocked_at: string }
      >();
      for (const m of messages || []) {
        if (m.message_type === "blocked") {
          const matchedCustomer = customerByLineId.get(m.line_user_id);
          if (!blockedMap.has(m.line_user_id)) {
            blockedMap.set(m.line_user_id, {
              line_user_id: m.line_user_id,
              display_name: matchedCustomer?.name || m.sender_name || "LINEユーザー（未連携）",
              blocked_at: m.created_at,
            });
          }
        }
      }

      const threadMap = new Map<
        string,
        {
          line_user_id: string;
          customer_id: string | null;
          display_name: string;
          is_linked: boolean;
          last_message: string;
          last_direction: string;
          last_message_at: string;
          unread_count: number;
        }
      >();

      let totalUnread = 0;

      for (const m of messages || []) {
        const uid = m.line_user_id;
        if (m.message_type === "blocked" || blockedMap.has(uid)) continue;
        const matchedCustomer = customerByLineId.get(uid);
        const isUnread = m.direction === "incoming" && !m.is_read;
        if (isUnread) totalUnread += 1;

        const existing = threadMap.get(uid);
        if (!existing) {
          threadMap.set(uid, {
            line_user_id: uid,
            customer_id: matchedCustomer?.id || m.customer_id || null,
            display_name:
              matchedCustomer?.name ||
              (m.direction === "incoming" && m.sender_name ? m.sender_name : "LINEユーザー（未連携）"),
            is_linked: Boolean(matchedCustomer),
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

      return NextResponse.json({
        success: true,
        threads: Array.from(threadMap.values()),
        blockedUsers: Array.from(blockedMap.values()),
        totalUnread,
      });
    }

    // 3. 特定顧客 / LINEユーザー のトーク履歴取得
    const customerId = searchParams.get("customerId");
    let lineUserId = searchParams.get("lineUserId");
    const markRead = searchParams.get("markRead") === "1";

    let customer: { id: string; name: string; line_user_id: string | null } | null = null;

    if (customerId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("id", customerId)
        .maybeSingle();
      if (cust) {
        customer = cust;
        if (!lineUserId && cust.line_user_id) {
          lineUserId = cust.line_user_id;
        }
      }
    } else if (lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("line_user_id", lineUserId)
        .maybeSingle();
      if (cust) {
        customer = cust;
      }
    }

    if (!lineUserId && !customerId) {
      return NextResponse.json(
        { success: false, error: "customerId または lineUserId が必要です" },
        { status: 400 }
      );
    }

    if (!lineUserId) {
      return NextResponse.json({
        success: true,
        lineUserId: null,
        customer,
        messages: [],
        unreadCount: 0,
      });
    }

    const { data: rows, error: rowsErr } = await admin
      .from("line_messages")
      .select("*")
      .eq("line_user_id", lineUserId)
      .neq("message_type", "blocked")
      .order("created_at", { ascending: false })
      .limit(200);

    if (rowsErr) {
      return NextResponse.json({
        success: true,
        lineUserId,
        customer,
        messages: [],
        unreadCount: 0,
        tableMissing: true,
      });
    }

    const messages = (rows || []).reverse();
    const unreadIds = messages
      .filter((m) => m.direction === "incoming" && !m.is_read)
      .map((m) => m.id);

    if (markRead && unreadIds.length > 0) {
      await admin
        .from("line_messages")
        .update({ is_read: true })
        .in("id", unreadIds);
    }

    return NextResponse.json({
      success: true,
      lineUserId,
      customer,
      messages,
      unreadCount: markRead ? 0 : unreadIds.length,
    });
  } catch (error: any) {
    console.error("[API /api/line/messages GET] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "取得に失敗しました" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const customerId: string | null = body?.customerId || null;
    let lineUserId: string | null = body?.lineUserId || null;
    const text: string = typeof body?.text === "string" ? body.text.trim() : "";
    const imageUrl: string | null = body?.imageUrl || null;

    if (!text && !imageUrl) {
      return NextResponse.json(
        { success: false, error: "メッセージまたは画像を指定してください" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // ログイン中のスタッフ情報を取得
    const { data: staff } = await admin
      .from("staff")
      .select("id, name")
      .eq("email", user.email)
      .maybeSingle();

    let resolvedCustomerId = customerId;
    let resolvedCustomerName: string | null = null;

    if (customerId && !lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("id", customerId)
        .maybeSingle();
      lineUserId = cust?.line_user_id || null;
      resolvedCustomerName = cust?.name || null;
    } else if (lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name")
        .eq("line_user_id", lineUserId)
        .maybeSingle();
      if (!resolvedCustomerId) resolvedCustomerId = cust?.id || null;
      resolvedCustomerName = cust?.name || null;
    }

    if (!lineUserId) {
      return NextResponse.json(
        { success: false, error: "このお客様はLINE未連携のため送信できません" },
        { status: 400 }
      );
    }

    const isOwner = Boolean(staff?.name?.includes("守屋"));
    const logMeta = {
      customerId: resolvedCustomerId,
      senderName: staff?.name || "スタッフ",
      senderStaffId: staff?.id || null,
    };

    if (imageUrl) {
      await sendLineImageMessage(
        lineUserId,
        imageUrl,
        text || undefined,
        isOwner,
        logMeta
      );
    } else {
      await sendLineMessage(lineUserId, text, isOwner, logMeta);
    }

    // 返信したらこのお客様の未読は既読にする
    await admin
      .from("line_messages")
      .update({ is_read: true })
      .eq("line_user_id", lineUserId)
      .eq("direction", "incoming")
      .eq("is_read", false);

    // スタッフ操作ログに記録
    const previewText = imageUrl
      ? text
        ? `画像＋「${text.replace(/\s+/g, " ").slice(0, 20)}」をLINE送信しました`
        : "画像をLINE送信しました"
      : `LINEを送信しました「${text.replace(/\s+/g, " ").slice(0, 26)}${text.length > 26 ? "…" : ""}」`;
    await logStaffActivity({
      actionType: "line_send",
      summary: previewText,
      targetCustomerId: resolvedCustomerId,
      targetCustomerName: resolvedCustomerName || "お客様",
      targetUrl: resolvedCustomerId ? `/customers/${resolvedCustomerId}#line-chat` : "/messages",
      actor: staff ? { id: staff.id, name: staff.name } : undefined,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[API /api/line/messages POST] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "LINE送信に失敗しました" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const lineUserId: string | undefined = body?.lineUserId;
    const mode: "delete" | "block" | "unblock" = body?.mode || "delete";
    const displayName: string | undefined = body?.displayName;

    if (!lineUserId) {
      return NextResponse.json(
        { success: false, error: "lineUserId が必要です" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    if (mode === "unblock") {
      const { error } = await admin
        .from("line_messages")
        .delete()
        .eq("line_user_id", lineUserId)
        .eq("message_type", "blocked");
      if (error) throw error;
      return NextResponse.json({ success: true, mode: "unblock" });
    }

    // 該当ユーザーのトーク履歴をすべて削除
    const { error: delErr } = await admin
      .from("line_messages")
      .delete()
      .eq("line_user_id", lineUserId);
    if (delErr) throw delErr;

    // ブロック指定時は再受信・通知遮断用のブロックマーカーを1件登録
    if (mode === "block") {
      const { error: blockErr } = await admin.from("line_messages").insert({
        line_user_id: lineUserId,
        customer_id: null,
        direction: "outgoing",
        message_type: "blocked",
        content: "[ブロック済み]",
        sender_name: displayName || "ブロック済みユーザー",
        is_read: true,
      });
      if (blockErr) throw blockErr;
    }

    await logStaffActivity({
      actionType: "line_delete",
      summary:
        mode === "block"
          ? `LINEトークを削除＆ブロックしました（${displayName || "不明"}）`
          : `LINEトークを削除しました（${displayName || "不明"}）`,
      targetUrl: "/messages",
    });

    return NextResponse.json({ success: true, mode });
  } catch (error: any) {
    console.error("[API /api/line/messages DELETE] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "削除に失敗しました" },
      { status: 500 }
    );
  }
}
