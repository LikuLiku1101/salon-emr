import { createAdminClient } from "@/utils/supabase/server";

export type NoticeKind =
  | "line_linked"
  | "line_thanks"
  | "line_followup"
  | "line_reminder"
  | "line_booking"
  | "line_receipt"
  | "line_incoming"
  | "line_outgoing"
  | "booking_created"
  | "treatment_updated"
  | "customer_created";

export interface DashboardNotice {
  id: string;
  kind: NoticeKind;
  customerId: string | null;
  customerName: string;
  href: string;
  /** 顧客名の直後に続くテキスト（例：「がLINE連携を完了いたしました。」） */
  messageSuffix: string;
  /** 補足プレビュー（LINE受信本文など、任意） */
  subText?: string | null;
  createdAt: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function classifyOutgoingLine(content: string, senderName: string | null): {
  kind: NoticeKind;
  suffix: string;
} {
  const c = content || "";
  const s = senderName || "";

  if (s === "LINE連携完了" || c.includes("LINE連携が完了いたしました")) {
    return { kind: "line_linked", suffix: "がLINE連携を完了いたしました。" };
  }
  if (s === "初回お礼" || c.includes("過度な飲酒はお控えください")) {
    return { kind: "line_thanks", suffix: "に初回施術のお礼をLINEしました。" };
  }
  if (s === "14日後フォロー" || c.includes("前回の脱毛から概ね2週間")) {
    return { kind: "line_followup", suffix: "に初回14日後のフォローをLINEしました。" };
  }
  if (s === "前日リマインド" || c.includes("明日のご予約の確認を送らせていただきます")) {
    return { kind: "line_reminder", suffix: "に予約前日のリマインドをLINEしました。" };
  }
  if (s === "次回予約確定" || c.includes("次回のご予約を以下の通り承っております")) {
    return { kind: "line_booking", suffix: "に次回予約確定のご連絡をLINEしました。" };
  }
  if (
    s === "予約確定" ||
    c.includes("ご予約を確定させていただきます") ||
    c.includes("【ご予約確定のご連絡】")
  ) {
    return { kind: "line_booking", suffix: "に予約確定のご連絡をLINEしました。" };
  }
  if (s === "領収証発行" || c.includes("【領収証PDFを発行しました】")) {
    return { kind: "line_receipt", suffix: "に領収証PDFをLINE送信しました。" };
  }
  if (c.includes("本日はご来店ありがとうございました")) {
    return { kind: "line_thanks", suffix: "にご来店お礼をLINEしました。" };
  }
  if (s && s !== "自動送信") {
    return { kind: "line_outgoing", suffix: `にLINEを送信しました（${s}）。` };
  }
  return { kind: "line_outgoing", suffix: "にLINEを送信しました。" };
}

function formatVisitDateShort(visitDate: string | null, visitTime: string | null): string {
  if (!visitDate) return "";
  const parts = visitDate.split("-");
  const md = parts.length === 3 ? `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}` : visitDate;
  const tm = visitTime ? ` ${visitTime.substring(0, 5)}〜` : "";
  return `${md}${tm}`;
}

/**
 * ダッシュボード用：直近7日以内の新着お知らせを最大 limit 件取得（新しい順）
 */
export async function getRecentDashboardNotices(limit = 10): Promise<DashboardNotice[]> {
  const admin = createAdminClient();
  const sinceIso = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();

  const [lineRes, treatmentsRes, customersRes] = await Promise.all([
    admin
      .from("line_messages")
      .select("id, line_user_id, customer_id, direction, message_type, content, sender_name, created_at")
      .not("message_type", "in", "(blocked,unanswered_reminder,resolved)")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(40),
    admin
      .from("treatments")
      .select("id, customer_id, visit_date, visit_time, status, reserved_content, created_at, updated_at, customers ( id, name )")
      .or(`created_at.gte.${sinceIso},updated_at.gte.${sinceIso}`)
      .order("updated_at", { ascending: false })
      .limit(30),
    admin
      .from("customers")
      .select("id, name, line_user_id, created_at")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const lineMessages = lineRes.error ? [] : lineRes.data || [];
  const recentTreatments = treatmentsRes.error ? [] : treatmentsRes.data || [];
  const recentCustomers = customersRes.error ? [] : customersRes.data || [];

  // line_messages に含まれる customer_id / line_user_id から顧客情報を解決できるようにマップ作成
  const lineUserIds = Array.from(
    new Set(lineMessages.map((m) => m.line_user_id).filter(Boolean))
  );
  const customerIdsFromLine = Array.from(
    new Set(lineMessages.map((m) => m.customer_id).filter(Boolean))
  ) as string[];

  const customerById = new Map<string, { id: string; name: string }>();
  const customerByLineId = new Map<string, { id: string; name: string }>();

  for (const c of recentCustomers) {
    customerById.set(c.id, { id: c.id, name: c.name });
    if (c.line_user_id) customerByLineId.set(c.line_user_id, { id: c.id, name: c.name });
  }
  for (const t of recentTreatments) {
    const cust = Array.isArray((t as any).customers)
      ? (t as any).customers[0]
      : (t as any).customers;
    if (cust?.id && cust?.name) {
      customerById.set(cust.id, { id: cust.id, name: cust.name });
    }
  }

  if (lineUserIds.length > 0 || customerIdsFromLine.length > 0) {
    const [byLineRes, byIdRes] = await Promise.all([
      lineUserIds.length > 0
        ? admin.from("customers").select("id, name, line_user_id").in("line_user_id", lineUserIds)
        : Promise.resolve({ data: [] as any[] }),
      customerIdsFromLine.length > 0
        ? admin.from("customers").select("id, name, line_user_id").in("id", customerIdsFromLine)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    for (const c of [...(byLineRes.data || []), ...(byIdRes.data || [])]) {
      customerById.set(c.id, { id: c.id, name: c.name });
      if (c.line_user_id) customerByLineId.set(c.line_user_id, { id: c.id, name: c.name });
    }
  }

  const notices: DashboardNotice[] = [];

  // 1. LINEメッセージ由来のイベント（連携完了・お礼・リマインド・フォロー・領収証・受信等）
  const lineBookingTimestampsByCustomer = new Map<string, number[]>();
  const lineLinkedTimestampsByCustomer = new Map<string, number[]>();

  for (const m of lineMessages) {
    const matched =
      (m.customer_id ? customerById.get(m.customer_id) : undefined) ||
      customerByLineId.get(m.line_user_id);

    const customerId = matched?.id || m.customer_id || null;
    const customerName = matched?.name || m.sender_name || "LINEユーザー";
    const href = customerId
      ? `/customers/${customerId}`
      : `/messages?lineUserId=${encodeURIComponent(m.line_user_id)}`;

    if (m.direction === "incoming") {
      const preview = (m.content || "").replace(/\s+/g, " ").trim();
      notices.push({
        id: `line-${m.id}`,
        kind: "line_incoming",
        customerId,
        customerName,
        href: customerId ? `/customers/${customerId}#line-chat` : href,
        messageSuffix: "からLINEメッセージが届きました。",
        subText: preview ? `「${preview.slice(0, 38)}${preview.length > 38 ? "…" : ""}」` : null,
        createdAt: m.created_at,
      });
    } else {
      const { kind, suffix } = classifyOutgoingLine(m.content || "", m.sender_name);
      // 店側の手動LINE送信（「〇〇にLINEを送信しました」）は新着お知らせに掲載しない
      if (kind === "line_outgoing") {
        continue;
      }

      const ts = new Date(m.created_at).getTime();

      if (kind === "line_booking" && customerId) {
        const arr = lineBookingTimestampsByCustomer.get(customerId) || [];
        arr.push(ts);
        lineBookingTimestampsByCustomer.set(customerId, arr);
      }
      if (kind === "line_linked" && customerId) {
        const arr = lineLinkedTimestampsByCustomer.get(customerId) || [];
        arr.push(ts);
        lineLinkedTimestampsByCustomer.set(customerId, arr);
      }

      notices.push({
        id: `line-${m.id}`,
        kind,
        customerId,
        customerName,
        href,
        messageSuffix: suffix,
        createdAt: m.created_at,
      });
    }
  }

  // 2. 新規予約登録 ＆ カルテ更新（店側の動きはカルテと予約関係のみ掲載）
  const sinceMs = new Date(sinceIso).getTime();
  for (const t of recentTreatments) {
    if (t.status === "キャンセル") continue;
    const cust = Array.isArray((t as any).customers)
      ? (t as any).customers[0]
      : (t as any).customers;
    if (!cust?.id || !cust?.name) continue;

    const createdMs = new Date(t.created_at).getTime();
    const updatedMs = t.updated_at ? new Date(t.updated_at).getTime() : createdMs;
    const isUpdatedLater = updatedMs - createdMs > 2 * 60 * 1000 && updatedMs >= sinceMs;

    if (isUpdatedLater) {
      const visitDateShort = formatVisitDateShort(t.visit_date, null);
      notices.push({
        id: `treatment-upd-${t.id}`,
        kind: "treatment_updated",
        customerId: cust.id,
        customerName: cust.name,
        href: `/customers/${cust.id}`,
        messageSuffix: visitDateShort
          ? `のカルテ（${visitDateShort}）が更新されました。`
          : "のカルテが更新されました。",
        createdAt: t.updated_at,
      });
    }

    if (createdMs >= sinceMs) {
      const nearLineBookings = lineBookingTimestampsByCustomer.get(cust.id) || [];
      const hasDuplicateLineBooking = nearLineBookings.some(
        (lt) => Math.abs(lt - createdMs) < 60 * 1000
      );
      if (!hasDuplicateLineBooking) {
        const when = formatVisitDateShort(t.visit_date, t.visit_time);
        notices.push({
          id: `treatment-${t.id}`,
          kind: "booking_created",
          customerId: cust.id,
          customerName: cust.name,
          href: `/customers/${cust.id}`,
          messageSuffix: when
            ? `の予約（${when}）が登録されました。`
            : "の新規予約が登録されました。",
          createdAt: t.created_at,
        });
      }
    }
  }

  // 3. 新規顧客登録（同じ顧客に±60秒以内のLINE連携完了がある場合は重複を避ける）
  for (const c of recentCustomers) {
    const ts = new Date(c.created_at).getTime();
    const nearLinked = lineLinkedTimestampsByCustomer.get(c.id) || [];
    const hasDuplicateLinked = nearLinked.some((lt) => Math.abs(lt - ts) < 60 * 1000);
    if (hasDuplicateLinked) continue;

    notices.push({
      id: `customer-${c.id}`,
      kind: "customer_created",
      customerId: c.id,
      customerName: c.name,
      href: `/customers/${c.id}`,
      messageSuffix: "が新規顧客として登録されました。",
      createdAt: c.created_at,
    });
  }

  // 新しい順にソートして最大 limit 件返す
  notices.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return notices.slice(0, limit);
}
