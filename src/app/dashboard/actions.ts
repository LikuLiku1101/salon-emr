"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import {
  sendLineMessage,
  sendLineImageMessage,
} from "@/lib/line";
import { sendPushToStaff } from "@/lib/push";

export async function sendPayrollLineMessage(
  staffLineUserId: string,
  staffName: string,
  messageText: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  if (!staffLineUserId || !staffLineUserId.trim()) {
    return {
      success: false,
      error: `${staffName}さんのLINE IDが登録されていません`,
    };
  }

  try {
    await sendLineMessage(staffLineUserId.trim(), messageText);
    return { success: true };
  } catch (err: any) {
    console.error("Send payroll LINE error:", err);
    return {
      success: false,
      error: err?.message || "LINE送信に失敗しました",
    };
  }
}

export async function sendPayrollLineImage(
  staffLineUserId: string,
  staffName: string,
  imageUrl: string,
  captionText?: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  if (!staffLineUserId || !staffLineUserId.trim()) {
    return {
      success: false,
      error: `${staffName}さんのLINE IDが登録されていません`,
    };
  }

  if (!imageUrl || !imageUrl.startsWith("https://")) {
    return {
      success: false,
      error: "画像URLの生成に失敗しました",
    };
  }

  try {
    await sendLineImageMessage(staffLineUserId.trim(), imageUrl, captionText);
    return { success: true };
  } catch (err: any) {
    console.error("Send payroll LINE image error:", err);
    return {
      success: false,
      error: err?.message || "LINE画像送信に失敗しました",
    };
  }
}

export interface RequestStaffApprovalInput {
  staffId: string;
  staffName: string;
  staffLineUserId: string | null;
  year: number;
  month: number;
  commissionRate: number;
  transportFeePerDay: number;
  workDays: number;
  totalSales: number;
  payrollAmount: number;
  transportAmount: number;
  adjustmentAmount: number;
  adjustmentMemo: string;
  grandTotal: number;
  items: Array<{
    dateLabel: string;
    customerName: string;
    content: string;
    paymentType: string;
    paymentMethod: string;
    totalAmount: number;
    perVisitAmount: number;
    rowPayroll: number;
  }>;
  statementImageUrl?: string | null;
}

export async function requestStaffApproval(input: RequestStaffApprovalInput) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  if (!input.staffId) {
    return {
      success: false,
      error: `${input.staffName}さんのスタッフIDが見つかりません`,
    };
  }

  const mm = String(input.month).padStart(2, "0");
  const defaultInvoiceNumber = `INV-${input.year}${mm}-${input.staffId.slice(0, 4).toUpperCase()}`;

  // 既存レコードがあるか確認（請求書番号を引き継ぐため）
  const { data: existing, error: fetchErr } = await supabase
    .from("staff_invoices")
    .select("id, invoice_number")
    .eq("staff_id", input.staffId)
    .eq("year", input.year)
    .eq("month", input.month)
    .maybeSingle();

  if (fetchErr) {
    console.error("staff_invoices fetch error:", fetchErr);
    if (fetchErr.code === "42P01" || fetchErr.message?.includes("staff_invoices")) {
      return {
        success: false,
        error: "Supabaseで初回セットアップSQL（add_payroll_invoices.sql）を先に実行してください",
      };
    }
    return { success: false, error: `DB取得エラー: ${fetchErr.message}` };
  }

  const invoiceNumber = existing?.invoice_number || defaultInvoiceNumber;
  const nowIso = new Date().toISOString();

  const payload = {
    staff_id: input.staffId,
    staff_name: input.staffName,
    year: input.year,
    month: input.month,
    invoice_number: invoiceNumber,
    status: "requested",
    commission_rate: input.commissionRate,
    transport_fee_per_day: input.transportFeePerDay,
    work_days: input.workDays,
    total_sales: input.totalSales,
    payroll_amount: input.payrollAmount,
    transport_amount: input.transportAmount,
    adjustment_amount: input.adjustmentAmount,
    adjustment_memo: input.adjustmentMemo || "",
    grand_total: input.grandTotal,
    items_json: input.items,
    staff_comment: null,
    requested_at: nowIso,
    updated_at: nowIso,
  };

  const { error: upsertErr } = await supabase
    .from("staff_invoices")
    .upsert(payload, { onConflict: "staff_id,year,month" });

  if (upsertErr) {
    console.error("staff_invoices upsert error:", upsertErr);
    return { success: false, error: `確認依頼の保存に失敗しました: ${upsertErr.message}` };
  }

  // スタッフへ Web プッシュ通知を送信
  let pushSent = 0;
  let warning = "";
  try {
    const pushRes = await sendPushToStaff(input.staffId, {
      title: `${input.year}年${input.month}月 施術明細の確認依頼`,
      body: `${input.staffName}様、明細が確定しました（総支払額 ¥${input.grandTotal.toLocaleString()}）。タップして確認・承認してください。`,
      url: `/my-payroll?year=${input.year}&month=${input.month}`,
      tag: `shine-payroll-${input.year}-${mm}`,
    });
    pushSent = pushRes.sent;
    if (pushSent === 0) {
      warning = `${input.staffName}さんの端末でプッシュ通知がまだONになっていないため、アプリへの公開のみ完了しました`;
    }
  } catch (err: any) {
    console.error("Send staff approval request push error:", err);
    warning = err?.message || "プッシュ通知の送信に失敗しました";
  }

  revalidatePath("/dashboard");
  revalidatePath("/my-payroll");

  return {
    success: true,
    lineSent: pushSent > 0,
    warning: warning || undefined,
  };
}

export async function markInvoicePaid(invoiceId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from("staff_invoices")
    .update({ status: "paid", paid_at: nowIso, updated_at: nowIso })
    .eq("id", invoiceId);

  if (error) {
    console.error("markInvoicePaid error:", error);
    return { success: false, error: "振込済みの更新に失敗しました" };
  }

  revalidatePath("/dashboard");
  revalidatePath("/my-payroll");
  return { success: true };
}

export async function saveMonthlyAdExpense(year: number, month: number, amount: number) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  const safeAmount = Math.max(0, Math.floor(Number(amount) || 0));
  const mm = String(month).padStart(2, "0");
  const firstDay = `${year}-${mm}-01`;
  const lastDayNum = new Date(year, month, 0).getDate();
  const lastDay = `${year}-${mm}-${String(lastDayNum).padStart(2, "0")}`;

  const { data: existingRows, error: fetchErr } = await supabase
    .from("expenses")
    .select("id")
    .eq("category", "広告費")
    .gte("expense_date", firstDay)
    .lte("expense_date", lastDay)
    .order("created_at", { ascending: true });

  if (fetchErr) {
    console.error("saveMonthlyAdExpense fetch error:", fetchErr);
    return { success: false, error: "広告費の取得に失敗しました" };
  }

  if (existingRows && existingRows.length > 0) {
    const primaryId = existingRows[0].id;
    const { error: updateErr } = await supabase
      .from("expenses")
      .update({
        amount: safeAmount,
        expense_date: firstDay,
        notes: `${year}年${month}月 広告費`,
      })
      .eq("id", primaryId);

    if (updateErr) {
      console.error("saveMonthlyAdExpense update error:", updateErr);
      return { success: false, error: "広告費の更新に失敗しました" };
    }

    // 万一重複レコードがあれば整理
    if (existingRows.length > 1) {
      const extraIds = existingRows.slice(1).map((r) => r.id);
      await supabase.from("expenses").delete().in("id", extraIds);
    }
  } else {
    const { error: insertErr } = await supabase.from("expenses").insert({
      expense_date: firstDay,
      category: "広告費",
      amount: safeAmount,
      notes: `${year}年${month}月 広告費`,
    });

    if (insertErr) {
      console.error("saveMonthlyAdExpense insert error:", insertErr);
      return { success: false, error: "広告費の保存に失敗しました" };
    }
  }

  revalidatePath("/dashboard");
  return { success: true, amount: safeAmount };
}
