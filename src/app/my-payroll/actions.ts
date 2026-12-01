"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import {
  sendInvoiceApprovedToOwnerLine,
  sendAdminNotification,
} from "@/lib/line";
import type { StaffIssuerProfile } from "@/lib/invoice-pdf";

const APP_BASE_URL = "https://salon-emr.vercel.app";

async function getCurrentStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return { supabase, user: null, staff: null };
  }

  const { data: staff } = await supabase
    .from("staff")
    .select("*")
    .eq("email", user.email)
    .single();

  return { supabase, user, staff };
}

export async function saveStaffBillingProfile(profile: StaffIssuerProfile) {
  const { supabase, user, staff } = await getCurrentStaff();
  if (!user || !staff) {
    return { success: false, error: "ログイン中のスタッフ情報が見つかりません" };
  }

  const { error } = await supabase
    .from("staff")
    .update({
      invoice_full_name: profile.fullName?.trim() || null,
      invoice_postal_code: profile.postalCode?.trim() || null,
      invoice_address: profile.address?.trim() || null,
      invoice_phone: profile.phone?.trim() || null,
      invoice_registration_number: profile.registrationNumber?.trim() || null,
      bank_name: profile.bankName?.trim() || null,
      bank_branch: profile.bankBranch?.trim() || null,
      bank_account_type: profile.bankAccountType?.trim() || "普通",
      bank_account_number: profile.bankAccountNumber?.trim() || null,
      bank_account_holder: profile.bankAccountHolder?.trim() || null,
    })
    .eq("id", staff.id);

  if (error) {
    console.error("saveStaffBillingProfile error:", error);
    return {
      success: false,
      error: `請求元情報の保存に失敗しました: ${error.message}`,
    };
  }

  revalidatePath("/my-payroll");
  return { success: true };
}

export async function approveStaffInvoice(input: {
  invoiceId: string;
  pdfPath: string;
  pdfUrl: string;
  imageUrl?: string | null;
  issuerSnapshot: StaffIssuerProfile;
}) {
  const { supabase, user, staff } = await getCurrentStaff();
  if (!user || !staff) {
    return { success: false, error: "ログインが必要です" };
  }

  // 本人の請求書レコードか厳格チェック
  const { data: invoice, error: fetchErr } = await supabase
    .from("staff_invoices")
    .select("*")
    .eq("id", input.invoiceId)
    .eq("staff_id", staff.id)
    .single();

  if (fetchErr || !invoice) {
    return { success: false, error: "対象の施術明細が見つかりません" };
  }

  const nowIso = new Date().toISOString();

  // 請求元プロフィールも同時に最新へ保存（エラーでも承認は止めない）
  try {
    await supabase
      .from("staff")
      .update({
        invoice_full_name: input.issuerSnapshot.fullName?.trim() || null,
        invoice_postal_code: input.issuerSnapshot.postalCode?.trim() || null,
        invoice_address: input.issuerSnapshot.address?.trim() || null,
        invoice_phone: input.issuerSnapshot.phone?.trim() || null,
        invoice_registration_number: input.issuerSnapshot.registrationNumber?.trim() || null,
        bank_name: input.issuerSnapshot.bankName?.trim() || null,
        bank_branch: input.issuerSnapshot.bankBranch?.trim() || null,
        bank_account_type: input.issuerSnapshot.bankAccountType?.trim() || "普通",
        bank_account_number: input.issuerSnapshot.bankAccountNumber?.trim() || null,
        bank_account_holder: input.issuerSnapshot.bankAccountHolder?.trim() || null,
      })
      .eq("id", staff.id);
  } catch (profErr) {
    console.warn("Staff billing profile sync skipped:", profErr);
  }

  // ステータスを approved へ更新
  const { error: updateErr } = await supabase
    .from("staff_invoices")
    .update({
      status: "approved",
      approved_at: nowIso,
      updated_at: nowIso,
      pdf_path: input.pdfPath,
      pdf_url: input.pdfUrl,
      image_url: input.imageUrl || null,
      issuer_snapshot: input.issuerSnapshot,
      staff_comment: null,
    })
    .eq("id", invoice.id)
    .eq("staff_id", staff.id);

  if (updateErr) {
    console.error("approveStaffInvoice update error:", updateErr);
    return {
      success: false,
      error: `承認処理の保存に失敗しました: ${updateErr.message}`,
    };
  }

  // オーナー（守屋様）宛に請求書PDFリンク付きカード＋請求書画像をLINE送信
  const bankParts = [
    input.issuerSnapshot.bankName,
    input.issuerSnapshot.bankBranch,
    input.issuerSnapshot.bankAccountNumber
      ? `${input.issuerSnapshot.bankAccountType || "普通"} ${input.issuerSnapshot.bankAccountNumber}`
      : "",
    input.issuerSnapshot.bankAccountHolder ? `(${input.issuerSnapshot.bankAccountHolder})` : "",
  ].filter(Boolean);

  try {
    await sendInvoiceApprovedToOwnerLine({
      staffName: staff.name || invoice.staff_name,
      year: invoice.year,
      month: invoice.month,
      invoiceNumber: invoice.invoice_number,
      grandTotal: invoice.grand_total,
      pdfUrl: input.pdfUrl,
      imageUrl: input.imageUrl,
      dashboardUrl: `${APP_BASE_URL}/dashboard?year=${invoice.year}&month=${invoice.month}`,
      bankSummary: bankParts.length > 0 ? bankParts.join(" ") : undefined,
    });
  } catch (lineErr: any) {
    console.error("sendInvoiceApprovedToOwnerLine error:", lineErr);
    revalidatePath("/my-payroll");
    revalidatePath("/dashboard");
    return {
      success: true,
      warning: "請求書は発行されましたが、オーナー宛LINE通知の送信に失敗しました",
    };
  }

  revalidatePath("/my-payroll");
  revalidatePath("/dashboard");
  return { success: true };
}

export async function requestInvoiceRevision(invoiceId: string, comment: string) {
  const { supabase, user, staff } = await getCurrentStaff();
  if (!user || !staff) {
    return { success: false, error: "ログインが必要です" };
  }

  const trimmed = comment.trim();
  if (!trimmed) {
    return { success: false, error: "修正内容のコメントを入力してください" };
  }

  const { data: invoice, error: fetchErr } = await supabase
    .from("staff_invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("staff_id", staff.id)
    .single();

  if (fetchErr || !invoice) {
    return { success: false, error: "対象の施術明細が見つかりません" };
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("staff_invoices")
    .update({
      status: "revision_requested",
      staff_comment: trimmed,
      updated_at: nowIso,
    })
    .eq("id", invoice.id)
    .eq("staff_id", staff.id);

  if (updateErr) {
    return { success: false, error: "修正依頼の送信に失敗しました" };
  }

  // オーナー（守屋様）へLINE通知
  await sendAdminNotification(
    `【施術明細の修正依頼】\nスタッフ：${staff.name}様\n対象月：${invoice.year}年${invoice.month}月\nコメント：${trimmed}\n\nダッシュボードよりご確認ください：\n${APP_BASE_URL}/dashboard?year=${invoice.year}&month=${invoice.month}`
  );

  revalidatePath("/my-payroll");
  revalidatePath("/dashboard");
  return { success: true };
}
