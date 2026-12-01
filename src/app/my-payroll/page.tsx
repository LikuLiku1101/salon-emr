import { createClient } from "@/utils/supabase/server";
import { redirect } from "next/navigation";
import { MyPayrollClient } from "./my-payroll-client";

export default async function MyPayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    redirect("/login");
  }

  const resolvedParams = await searchParams;
  const reqYear = resolvedParams.year ? parseInt(resolvedParams.year as string, 10) : null;
  const reqMonth = resolvedParams.month ? parseInt(resolvedParams.month as string, 10) : null;

  // ログイン中のスタッフ本人の情報を取得
  const { data: staff } = await supabase
    .from("staff")
    .select("*")
    .eq("email", user.email)
    .single();

  if (!staff) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 flex items-center justify-center">
        <div className="max-w-md bg-white border rounded-2xl p-6 text-center space-y-2 shadow-sm">
          <h1 className="text-lg font-black text-gray-900">スタッフ情報が見つかりません</h1>
          <p className="text-xs font-bold text-gray-500">
            ログイン中のメールアドレス（{user.email}）に紐づくスタッフ設定が登録されていません。オーナーへお問い合わせください。
          </p>
        </div>
      </div>
    );
  }

  // 本人分の施術明細・請求書レコードのみを取得
  const { data: invoices, error: invError } = await supabase
    .from("staff_invoices")
    .select("*")
    .eq("staff_id", staff.id)
    .order("year", { ascending: false })
    .order("month", { ascending: false });

  const tableMissing =
    !!invError &&
    (invError.code === "42P01" || invError.message?.includes("staff_invoices"));

  return (
    <MyPayrollClient
      staff={{
        id: staff.id,
        name: staff.name,
        email: staff.email || user.email,
        invoice_full_name: staff.invoice_full_name || "",
        invoice_postal_code: staff.invoice_postal_code || "",
        invoice_address: staff.invoice_address || "",
        invoice_phone: staff.invoice_phone || "",
        invoice_registration_number: staff.invoice_registration_number || "",
        bank_name: staff.bank_name || "",
        bank_branch: staff.bank_branch || "",
        bank_account_type: staff.bank_account_type || "普通",
        bank_account_number: staff.bank_account_number || "",
        bank_account_holder: staff.bank_account_holder || "",
      }}
      invoices={invoices || []}
      initialYear={reqYear}
      initialMonth={reqMonth}
      tableMissing={tableMissing}
    />
  );
}
