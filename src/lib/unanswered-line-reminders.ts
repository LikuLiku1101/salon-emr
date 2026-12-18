import { createAdminClient } from "@/utils/supabase/server";
import { sendPushToStaffIds, getUnreadLineCount } from "@/lib/push";

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const LOOKBACK_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const QUIET_START_HOUR_JST = 22; // 22:00〜翌7:59 JST は通知しない
const QUIET_END_HOUR_JST = 8;

export interface UnansweredReminderItem {
  lineUserId: string;
  customerName: string;
  elapsedHours: number;
  assignedStaffName: string | null;
  recipientCount: number;
  sentCount: number;
  status: "sent" | "no_subscription";
}

export interface UnansweredReminderResult {
  skipped: boolean;
  reason?: string;
  jstHour: number;
  checkedThreads: number;
  notifiedCount: number;
  items: UnansweredReminderItem[];
}

function getJstNow(): Date {
  return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

function formatElapsedJapanese(elapsedMs: number): string {
  const totalHours = Math.floor(elapsedMs / (60 * 60 * 1000));
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return remHours > 0 ? `${days}日${remHours}時間` : `${days}日`;
  }
  return `${totalHours}時間`;
}

/**
 * 顧客の担当スタッフ（直近の未来予約を優先、なければ過去の最新施術）を取得する
 */
async function resolveAssignedStaff(
  admin: ReturnType<typeof createAdminClient>,
  customerId: string | null,
  todayStrJst: string
): Promise<{ id: string; name: string } | null> {
  if (!customerId) return null;

  // 優先1: 今日以降の直近予約の担当スタッフ
  const { data: upcoming } = await admin
    .from("treatments")
    .select("staff_id, staff ( id, name )")
    .eq("customer_id", customerId)
    .neq("status", "キャンセル")
    .not("staff_id", "is", null)
    .gte("visit_date", todayStrJst)
    .order("visit_date", { ascending: true })
    .order("visit_time", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (upcoming?.staff_id) {
    const st = Array.isArray((upcoming as any).staff)
      ? (upcoming as any).staff[0]
      : (upcoming as any).staff;
    return { id: upcoming.staff_id, name: st?.name || "担当者" };
  }

  // 優先2: 過去の最新施術の担当スタッフ
  const { data: recent } = await admin
    .from("treatments")
    .select("staff_id, staff ( id, name )")
    .eq("customer_id", customerId)
    .neq("status", "キャンセル")
    .not("staff_id", "is", null)
    .order("visit_date", { ascending: false })
    .order("visit_time", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recent?.staff_id) {
    const st = Array.isArray((recent as any).staff)
      ? (recent as any).staff[0]
      : (recent as any).staff;
    return { id: recent.staff_id, name: st?.name || "担当者" };
  }

  return null;
}

/**
 * お客様からのLINE問い合わせが12時間以上未返信のまま放置されている場合に
 * Webプッシュ通知でリマインドを送信する。
 *
 * ルール:
 * - JST 22:00〜07:59 は深夜帯のためサイレントスキップ（force=true を除く）
 * - 最新の実メッセージが incoming（お客様から）で 12時間〜7日以内 のものが対象
 *   ※ 返信送信 または「対応済み（resolved）」で自動解除
 * - 返信・対応済みになるまで、12時間ごとに繰り返しリマインド
 * - 担当者が決まっている場合：担当者 ＋ オーナー（守屋）へ通知
 * - 担当者が決まっていない（未連携含む）場合：スタッフ全員へ通知
 */
export async function checkAndSendUnansweredLineReminders(options?: {
  force?: boolean;
}): Promise<UnansweredReminderResult> {
  const force = Boolean(options?.force);
  const nowMs = Date.now();
  const jstNow = getJstNow();
  const jstHour = jstNow.getUTCHours();
  const todayStrJst = jstNow.toISOString().split("T")[0];

  // 深夜帯（22:00〜翌7:59 JST）は通知を控える
  if (!force && (jstHour >= QUIET_START_HOUR_JST || jstHour < QUIET_END_HOUR_JST)) {
    return {
      skipped: true,
      reason: "quiet_hours_jst",
      jstHour,
      checkedThreads: 0,
      notifiedCount: 0,
      items: [],
    };
  }

  const admin = createAdminClient();
  const fetchSinceIso = new Date(nowMs - 14 * 24 * 60 * 60 * 1000).toISOString();

  const [messagesRes, customersRes, staffRes] = await Promise.all([
    admin
      .from("line_messages")
      .select(
        "id, line_user_id, customer_id, direction, message_type, content, sender_name, created_at"
      )
      .gte("created_at", fetchSinceIso)
      .order("created_at", { ascending: false })
      .limit(1000),
    admin
      .from("customers")
      .select("id, name, line_user_id")
      .not("line_user_id", "is", null),
    admin.from("staff").select("id, name"),
  ]);

  if (messagesRes.error) {
    throw new Error(`line_messages fetch failed: ${messagesRes.error.message}`);
  }

  const allMessages = messagesRes.data || [];
  const allStaff = staffRes.data || [];
  const allStaffIds = allStaff.map((s) => s.id).filter(Boolean) as string[];
  const ownerIds = allStaff
    .filter((s) => s.name?.includes("守屋"))
    .map((s) => s.id)
    .filter(Boolean) as string[];

  const customerByLineId = new Map<string, { id: string; name: string }>();
  for (const c of customersRes.data || []) {
    if (c.line_user_id) {
      customerByLineId.set(c.line_user_id, { id: c.id, name: c.name });
    }
  }

  // ブロック済みアカウントを把握（念のため期間外の blocked マーカーも取得）
  const { data: blockedRows } = await admin
    .from("line_messages")
    .select("line_user_id")
    .eq("message_type", "blocked");
  const blockedUserIds = new Set<string>(
    (blockedRows || []).map((r) => r.line_user_id).filter(Boolean)
  );

  // スレッドごとに最新の実メッセージと最新リマインド送信時刻を集計
  interface ThreadCheckState {
    lineUserId: string;
    latestRealMessage: (typeof allMessages)[number] | null;
    latestReminderAtMs: number | null;
  }

  const threadMap = new Map<string, ThreadCheckState>();

  for (const m of allMessages) {
    const uid = m.line_user_id;
    if (!uid || blockedUserIds.has(uid)) continue;
    if (m.message_type === "blocked") {
      blockedUserIds.add(uid);
      continue;
    }

    let state = threadMap.get(uid);
    if (!state) {
      state = {
        lineUserId: uid,
        latestRealMessage: null,
        latestReminderAtMs: null,
      };
      threadMap.set(uid, state);
    }

    if (m.message_type === "unanswered_reminder") {
      const remMs = new Date(m.created_at).getTime();
      if (state.latestReminderAtMs === null || remMs > state.latestReminderAtMs) {
        state.latestReminderAtMs = remMs;
      }
      continue;
    }

    // created_at DESC 順なので最初に見つかった実メッセージが最新
    if (!state.latestRealMessage) {
      state.latestRealMessage = m;
    }
  }

  const items: UnansweredReminderItem[] = [];
  let notifiedCount = 0;

  for (const state of threadMap.values()) {
    const latest = state.latestRealMessage;
    if (!latest) continue;

    // 最新の実メッセージがお客様からの受信（incoming）でなければ返信済み／対応済み
    if (latest.direction !== "incoming") continue;

    const incomingMs = new Date(latest.created_at).getTime();
    const elapsedMs = nowMs - incomingMs;

    // 12時間未満、または7日より古い過去メッセージは対象外
    if (elapsedMs < TWELVE_HOURS_MS || elapsedMs > LOOKBACK_DAYS_MS) {
      continue;
    }

    // この問い合わせ以降にすでにリマインド済みの場合、前回から12時間未満ならスキップ
    if (
      state.latestReminderAtMs !== null &&
      state.latestReminderAtMs >= incomingMs &&
      nowMs - state.latestReminderAtMs < TWELVE_HOURS_MS
    ) {
      continue;
    }

    const matchedCustomer = customerByLineId.get(state.lineUserId);
    const customerId = matchedCustomer?.id || latest.customer_id || null;
    const customerLabel = matchedCustomer
      ? `${matchedCustomer.name}様`
      : `${latest.sender_name || "LINEユーザー"}（未連携）`;

    // 担当者判定
    const assignedStaff = await resolveAssignedStaff(admin, customerId, todayStrJst);

    const recipientSet = new Set<string>();
    if (assignedStaff) {
      // 担当者が決まっているお客様：担当者 ＋ オーナー（守屋）
      recipientSet.add(assignedStaff.id);
      for (const oid of ownerIds) recipientSet.add(oid);
    } else {
      // 担当者が決まっていないお客様（未連携含む）：スタッフ全員
      for (const sid of allStaffIds) recipientSet.add(sid);
    }

    const recipientIds = Array.from(recipientSet);
    const elapsedLabel = formatElapsedJapanese(elapsedMs);
    const preview = (latest.content || "[メッセージ]")
      .replace(/\s+/g, " ")
      .slice(0, 80);

    const targetUrl = customerId
      ? `/customers/${customerId}#line-chat`
      : `/messages?lineUserId=${encodeURIComponent(state.lineUserId)}`;

    const routingLabel = assignedStaff
      ? `担当：${assignedStaff.name}`
      : "担当未定・全員通知";

    const unreadCount = await getUnreadLineCount();

    const pushRes = await sendPushToStaffIds(recipientIds, {
      title: `⚠️ LINE未返信（${elapsedLabel}経過）`,
      body: `${customerLabel}（${routingLabel}）\n「${preview}」`,
      url: targetUrl,
      tag: `shine-unanswered-${state.lineUserId}-${Math.floor(nowMs / (60 * 60 * 1000))}`,
      badgeCount: Math.max(1, unreadCount),
    });

    if (pushRes.sent > 0) {
      // 送信成功時のみ記録（同一メッセージに対して毎時連打されるのを防ぎ、12時間おきに再通知する）
      await admin.from("line_messages").insert({
        line_user_id: state.lineUserId,
        customer_id: customerId,
        direction: "outgoing",
        message_type: "unanswered_reminder",
        content: `[未返信リマインド送信済み: ${elapsedLabel}経過]`,
        sender_name: "未返信リマインド",
        is_read: true,
      });
      notifiedCount += 1;
    }

    items.push({
      lineUserId: state.lineUserId,
      customerName: customerLabel,
      elapsedHours: Math.floor(elapsedMs / (60 * 60 * 1000)),
      assignedStaffName: assignedStaff?.name || null,
      recipientCount: recipientIds.length,
      sentCount: pushRes.sent,
      status: pushRes.sent > 0 ? "sent" : "no_subscription",
    });
  }

  return {
    skipped: false,
    jstHour,
    checkedThreads: threadMap.size,
    notifiedCount,
    items,
  };
}
