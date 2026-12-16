import { createClient, createAdminClient } from "@/utils/supabase/server";

export type ActivityActionType =
  | "treatment_create"
  | "treatment_update"
  | "treatment_delete"
  | "booking_create"
  | "customer_create"
  | "customer_update"
  | "customer_delete"
  | "line_send"
  | "line_delete"
  | "receipt_send"
  | "invoice_approve"
  | "invoice_revision";

export interface StaffActivityItem {
  id: string;
  actorName: string;
  actionType: ActivityActionType | string;
  summary: string;
  targetCustomerId: string | null;
  targetCustomerName: string | null;
  targetUrl: string | null;
  createdAt: string;
}

export async function getCurrentActor(): Promise<{
  id: string | null;
  name: string;
  email: string | null;
}> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.email) {
      return { id: null, name: "スタッフ", email: null };
    }
    const admin = createAdminClient();
    const { data: staff } = await admin
      .from("staff")
      .select("id, name")
      .eq("email", user.email)
      .maybeSingle();
    return {
      id: staff?.id || null,
      name: staff?.name || user.email,
      email: user.email,
    };
  } catch {
    return { id: null, name: "スタッフ", email: null };
  }
}

/**
 * スタッフの操作を staff_activity_logs へ記録する（テーブル未作成時やエラー時も本体処理は止めない）
 */
export async function logStaffActivity(params: {
  actionType: ActivityActionType;
  summary: string;
  targetCustomerId?: string | null;
  targetCustomerName?: string | null;
  targetUrl?: string | null;
  actor?: { id?: string | null; name: string };
}) {
  try {
    const actor = params.actor?.name
      ? { id: params.actor.id || null, name: params.actor.name }
      : await getCurrentActor();

    // オーナー（守屋）自身の操作はスタッフ操作履歴に記録・表示しない
    if (actor.name.includes("守屋")) {
      return;
    }

    const admin = createAdminClient();
    const { error } = await admin.from("staff_activity_logs").insert({
      actor_staff_id: actor.id,
      actor_name: actor.name,
      action_type: params.actionType,
      summary: params.summary,
      target_customer_id: params.targetCustomerId || null,
      target_customer_name: params.targetCustomerName || null,
      target_url: params.targetUrl || null,
    });

    if (error) {
      console.warn("[staff_activity_logs] insert skipped:", error.message);
    }
  } catch (err) {
    console.warn("[staff_activity_logs] logStaffActivity error:", err);
  }
}

/**
 * オーナー専用：直近のスタッフ操作履歴を取得（テーブル未作成・空の場合は既存データから自動フォールバック）
 */
export async function getRecentStaffActivityLogs(limit = 30): Promise<{
  items: StaffActivityItem[];
  tableMissing: boolean;
}> {
  const admin = createAdminClient();
  const sinceIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

  const { data: rows, error } = await admin
    .from("staff_activity_logs")
    .select("*")
    .not("actor_name", "ilike", "%守屋%")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (!error) {
    return {
      tableMissing: false,
      items: (rows || []).map((r: any) => ({
        id: r.id,
        actorName: r.actor_name || "スタッフ",
        actionType: r.action_type || "other",
        summary: r.summary || "",
        targetCustomerId: r.target_customer_id || null,
        targetCustomerName: r.target_customer_name || null,
        targetUrl: r.target_url || null,
        createdAt: r.created_at,
      })),
    };
  }

  const tableMissing = Boolean(error);

  // フォールバック：既存テーブル（手動LINE送信・カルテ登録/更新・明細承認）から直近履歴を構築
  const [lineRes, treatRes] = await Promise.all([
    admin
      .from("line_messages")
      .select("id, customer_id, line_user_id, content, sender_name, sender_staff_id, created_at")
      .eq("direction", "outgoing")
      .not("message_type", "in", "(blocked,unanswered_reminder,resolved)")
      .not("sender_staff_id", "is", null)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("treatments")
      .select("id, customer_id, visit_date, updated_at, created_at, staff(name), customers(id, name)")
      .not("staff_id", "is", null)
      .gte("updated_at", sinceIso)
      .order("updated_at", { ascending: false })
      .limit(20),
  ]);

  const fallback: StaffActivityItem[] = [];

  // LINE送信顧客の名前を解決
  const lineCustIds = Array.from(
    new Set((lineRes.data || []).map((m: any) => m.customer_id).filter(Boolean))
  ) as string[];
  const custNameById = new Map<string, string>();
  if (lineCustIds.length > 0) {
    const { data: custs } = await admin
      .from("customers")
      .select("id, name")
      .in("id", lineCustIds);
    for (const c of custs || []) custNameById.set(c.id, c.name);
  }

  for (const m of lineRes.data || []) {
    if ((m.sender_name || "").includes("守屋")) continue;
    const custName = m.customer_id ? custNameById.get(m.customer_id) || "未連携ユーザー" : "未連携ユーザー";
    const preview = (m.content || "").replace(/\s+/g, " ").slice(0, 26);
    fallback.push({
      id: `fb-line-${m.id}`,
      actorName: m.sender_name || "スタッフ",
      actionType: "line_send",
      summary: `LINEを送信しました${preview ? `「${preview}${(m.content || "").length > 26 ? "…" : ""}」` : ""}`,
      targetCustomerId: m.customer_id || null,
      targetCustomerName: custName,
      targetUrl: m.customer_id ? `/customers/${m.customer_id}#line-chat` : "/messages",
      createdAt: m.created_at,
    });
  }

  for (const t of (treatRes.data || []) as any[]) {
    const st = Array.isArray(t.staff) ? t.staff[0] : t.staff;
    const cu = Array.isArray(t.customers) ? t.customers[0] : t.customers;
    if (!st?.name || !cu?.name || st.name.includes("守屋")) continue;
    fallback.push({
      id: `fb-tr-${t.id}`,
      actorName: st.name,
      actionType: "treatment_update",
      summary: `カルテ（${t.visit_date}）を登録・更新しました`,
      targetCustomerId: cu.id,
      targetCustomerName: cu.name,
      targetUrl: `/treatments/${t.id}`,
      createdAt: t.updated_at || t.created_at,
    });
  }

  fallback.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return {
    tableMissing,
    items: fallback.slice(0, limit),
  };
}
