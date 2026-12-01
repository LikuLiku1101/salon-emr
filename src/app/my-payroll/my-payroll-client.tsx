"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  BadgeCheck,
  ExternalLink,
  Loader2,
  Settings2,
  ChevronDown,
  ChevronUp,
  Send,
  MessageSquareWarning,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { createClient } from "@/utils/supabase/client";
import {
  generateInvoicePdfAndPreview,
  type InvoiceItemRow,
  type StaffIssuerProfile,
} from "@/lib/invoice-pdf";
import {
  saveStaffBillingProfile,
  approveStaffInvoice,
  requestInvoiceRevision,
} from "./actions";

interface StaffData {
  id: string;
  name: string;
  email: string;
  invoice_full_name: string;
  invoice_postal_code: string;
  invoice_address: string;
  invoice_phone: string;
  invoice_registration_number: string;
  bank_name: string;
  bank_branch: string;
  bank_account_type: string;
  bank_account_number: string;
  bank_account_holder: string;
}

interface StaffInvoiceRecord {
  id: string;
  staff_id: string;
  staff_name: string;
  year: number;
  month: number;
  invoice_number: string;
  status: "requested" | "revision_requested" | "approved" | "paid" | string;
  commission_rate: number;
  transport_fee_per_day: number;
  work_days: number;
  total_sales: number;
  payroll_amount: number;
  transport_amount: number;
  adjustment_amount: number;
  adjustment_memo: string | null;
  grand_total: number;
  items_json: InvoiceItemRow[];
  staff_comment: string | null;
  pdf_url: string | null;
  image_url: string | null;
  requested_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
}

function formatDateTimeJp(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTodayJp() {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;
}

export function MyPayrollClient({
  staff,
  invoices,
  initialYear,
  initialMonth,
  tableMissing,
}: {
  staff: StaffData;
  invoices: StaffInvoiceRecord[];
  initialYear: number | null;
  initialMonth: number | null;
  tableMissing: boolean;
}) {
  const router = useRouter();

  // 初期選択の請求書IDを決定（URL指定 > 未承認 > 最新）
  const defaultSelectedId = useMemo(() => {
    if (initialYear && initialMonth) {
      const exact = invoices.find((i) => i.year === initialYear && i.month === initialMonth);
      if (exact) return exact.id;
    }
    const pending = invoices.find((i) => i.status === "requested");
    if (pending) return pending.id;
    return invoices[0]?.id || null;
  }, [invoices, initialYear, initialMonth]);

  const [selectedId, setSelectedId] = useState<string | null>(defaultSelectedId);
  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === selectedId) || null,
    [invoices, selectedId]
  );

  // 請求元プロフィール状態
  const [profile, setProfile] = useState<StaffIssuerProfile>({
    fullName: staff.invoice_full_name || staff.name,
    postalCode: staff.invoice_postal_code || "",
    address: staff.invoice_address || "",
    phone: staff.invoice_phone || "",
    registrationNumber: staff.invoice_registration_number || "",
    bankName: staff.bank_name || "",
    bankBranch: staff.bank_branch || "",
    bankAccountType: staff.bank_account_type || "普通",
    bankAccountNumber: staff.bank_account_number || "",
    bankAccountHolder: staff.bank_account_holder || "",
  });

  const hasBankRegistered = Boolean(profile.bankName && profile.bankAccountNumber);
  const [showProfileEditor, setShowProfileEditor] = useState<boolean>(!hasBankRegistered);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isApproving, setIsApproving] = useState(false);

  // 修正依頼フォーム
  const [showRevisionForm, setShowRevisionForm] = useState(false);
  const [revisionComment, setRevisionComment] = useState("");
  const [isSendingRevision, setIsSendingRevision] = useState(false);

  const handleSaveProfile = async () => {
    setIsSavingProfile(true);
    try {
      const res = await saveStaffBillingProfile(profile);
      if (res.success) {
        toast.success("請求元情報・振込先を保存しました！");
        setShowProfileEditor(false);
        router.refresh();
      } else {
        toast.error(res.error || "保存に失敗しました");
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleApprove = async () => {
    if (!selectedInvoice) return;

    const bankNotice = !hasBankRegistered
      ? "\n（※振込先口座が未入力ですが、このまま発行してよろしいですか？）"
      : "";

    if (
      !window.confirm(
        `${selectedInvoice.year}年${selectedInvoice.month}月分の施術明細（総支払額 ¥${selectedInvoice.grand_total.toLocaleString()}）を承認し、守屋様へ請求書PDFを自動送信してよろしいですか？${bankNotice}`
      )
    ) {
      return;
    }

    setIsApproving(true);
    try {
      const nowLabel = formatDateTimeJp(new Date().toISOString());
      const issueDate = formatTodayJp();
      const items = Array.isArray(selectedInvoice.items_json)
        ? selectedInvoice.items_json
        : [];

      // 1. A4 請求書 PDF とプレビュー画像を生成
      const { pdfBlob, previewBlob } = await generateInvoicePdfAndPreview({
        invoiceNumber: selectedInvoice.invoice_number,
        issueDate,
        year: selectedInvoice.year,
        month: selectedInvoice.month,
        staffName: staff.name,
        commissionRate: Number(selectedInvoice.commission_rate) || 0,
        transportFeePerDay: selectedInvoice.transport_fee_per_day,
        workDays: selectedInvoice.work_days,
        totalSales: selectedInvoice.total_sales,
        payrollAmount: selectedInvoice.payroll_amount,
        transportAmount: selectedInvoice.transport_amount,
        adjustmentAmount: selectedInvoice.adjustment_amount || 0,
        adjustmentMemo: selectedInvoice.adjustment_memo || "",
        grandTotal: selectedInvoice.grand_total,
        items,
        issuer: profile,
        approvedAtLabel: nowLabel,
      });

      // 2. Supabase Storage (invoices バケット) へ PDF & プレビュー画像をアップロード
      const supabaseBrowser = createClient();
      const mm = String(selectedInvoice.month).padStart(2, "0");
      const ts = Date.now();
      const safeInvNo = selectedInvoice.invoice_number.replace(/[^A-Za-z0-9_-]/g, "");
      const pdfPath = `${selectedInvoice.year}-${mm}/${safeInvNo}-${ts}.pdf`;
      const imgPath = `${selectedInvoice.year}-${mm}/${safeInvNo}-${ts}.jpg`;

      const [pdfUpload, imgUpload] = await Promise.all([
        supabaseBrowser.storage.from("invoices").upload(pdfPath, pdfBlob, {
          contentType: "application/pdf",
          upsert: false,
        }),
        supabaseBrowser.storage.from("invoices").upload(imgPath, previewBlob, {
          contentType: "image/jpeg",
          upsert: false,
        }),
      ]);

      if (pdfUpload.error || !pdfUpload.data?.path) {
        console.error("Invoice PDF upload error:", pdfUpload.error);
        toast.error(
          `請求書PDFの保存に失敗しました（${pdfUpload.error?.message || "Storage設定を確認してください"}）`
        );
        return;
      }

      const pdfUrl = supabaseBrowser.storage
        .from("invoices")
        .getPublicUrl(pdfUpload.data.path).data?.publicUrl;

      const imageUrl =
        imgUpload.data?.path
          ? supabaseBrowser.storage.from("invoices").getPublicUrl(imgUpload.data.path).data
              ?.publicUrl || null
          : null;

      if (!pdfUrl) {
        toast.error("請求書PDFの公開URL取得に失敗しました");
        return;
      }

      // 3. DB を approved に更新し、守屋様へ LINE で請求書PDFリンク＋画像を送信
      const res = await approveStaffInvoice({
        invoiceId: selectedInvoice.id,
        pdfPath: pdfUpload.data.path,
        pdfUrl,
        imageUrl,
        issuerSnapshot: profile,
      });

      if (res.success) {
        if (res.warning) {
          toast.warning(res.warning);
        } else {
          toast.success("承認が完了し、請求書PDFを守屋様へ送信しました！✨");
        }
        router.refresh();
      } else {
        toast.error(res.error || "承認処理に失敗しました");
      }
    } catch (err: any) {
      console.error("handleApprove error:", err);
      toast.error(err?.message || "請求書の発行中にエラーが発生しました");
    } finally {
      setIsApproving(false);
    }
  };

  const handleSendRevision = async () => {
    if (!selectedInvoice) return;
    if (!revisionComment.trim()) {
      toast.error("確認・修正してほしい内容を入力してください");
      return;
    }

    setIsSendingRevision(true);
    try {
      const res = await requestInvoiceRevision(selectedInvoice.id, revisionComment);
      if (res.success) {
        toast.success("修正依頼を守屋様へ送信しました");
        setRevisionComment("");
        setShowRevisionForm(false);
        router.refresh();
      } else {
        toast.error(res.error || "送信に失敗しました");
      }
    } finally {
      setIsSendingRevision(false);
    }
  };

  const renderStatusBadge = (status: string) => {
    if (status === "requested") {
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 font-black gap-1">
          <Clock className="w-3.5 h-3.5" />
          確認待ち（要承認）
        </Badge>
      );
    }
    if (status === "revision_requested") {
      return (
        <Badge className="bg-red-100 text-red-700 hover:bg-red-100 font-black gap-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          修正依頼中
        </Badge>
      );
    }
    if (status === "approved") {
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 font-black gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          承認済・請求書発行済
        </Badge>
      );
    }
    if (status === "paid") {
      return (
        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 font-black gap-1">
          <BadgeCheck className="w-3.5 h-3.5" />
          振込完了
        </Badge>
      );
    }
    return null;
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* ヘッダー */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 flex items-center gap-2">
              <FileText className="w-7 h-7 text-[var(--salon-purple)]" />
              施術明細・請求書
            </h1>
            <p className="text-sm font-bold text-gray-500 mt-1">
              {staff.name} 様の月次明細確認・ワンタップ請求書発行
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowProfileEditor((v) => !v)}
            className="font-bold bg-white self-start sm:self-auto"
          >
            <Settings2 className="w-4 h-4 mr-1.5 text-[var(--salon-purple)]" />
            請求元・振込先設定
            {showProfileEditor ? (
              <ChevronUp className="w-4 h-4 ml-1" />
            ) : (
              <ChevronDown className="w-4 h-4 ml-1" />
            )}
          </Button>
        </header>

        {tableMissing && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-bold">
            現在セットアップ準備中です（オーナー側で初期SQLを実行すると利用可能になります）。
          </div>
        )}

        {/* 請求元プロフィール（住所・振込先・T番号※任意）設定パネル */}
        {showProfileEditor && (
          <div className="bg-white border-2 border-purple-100 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-gray-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--salon-purple)]" />
                  請求書に記載するご自身の情報（初回のみ登録）
                </h2>
                <p className="text-xs font-bold text-gray-500 mt-0.5">
                  承認時に自動発行される請求書PDFへそのまま反映されます。※T番号は任意です
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs font-bold text-gray-600">氏名（または屋号）</Label>
                <Input
                  value={profile.fullName}
                  onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                  placeholder="例: 須原 〇〇"
                  className="bg-white font-bold"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-gray-600">電話番号（任意）</Label>
                <Input
                  value={profile.phone || ""}
                  onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  placeholder="例: 090-1234-5678"
                  className="bg-white"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-gray-600">郵便番号（任意）</Label>
                <Input
                  value={profile.postalCode || ""}
                  onChange={(e) => setProfile({ ...profile, postalCode: e.target.value })}
                  placeholder="例: 157-0072"
                  className="bg-white"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-gray-600">適格請求書登録番号 / T番号（任意）</Label>
                <Input
                  value={profile.registrationNumber || ""}
                  onChange={(e) =>
                    setProfile({ ...profile, registrationNumber: e.target.value })
                  }
                  placeholder="登録がある場合のみ（例: T1234567890123）"
                  className="bg-white"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <Label className="text-xs font-bold text-gray-600">住所（任意）</Label>
                <Input
                  value={profile.address || ""}
                  onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                  placeholder="例: 東京都世田谷区..."
                  className="bg-white"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-gray-100 space-y-3">
              <div className="text-xs font-black text-gray-700">お振込先口座</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="col-span-1 sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">銀行名</Label>
                  <Input
                    value={profile.bankName || ""}
                    onChange={(e) => setProfile({ ...profile, bankName: e.target.value })}
                    placeholder="例: 三菱UFJ銀行"
                    className="bg-white text-xs"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">支店名</Label>
                  <Input
                    value={profile.bankBranch || ""}
                    onChange={(e) => setProfile({ ...profile, bankBranch: e.target.value })}
                    placeholder="例: 祖師谷支店"
                    className="bg-white text-xs"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">種別</Label>
                  <select
                    value={profile.bankAccountType || "普通"}
                    onChange={(e) =>
                      setProfile({ ...profile, bankAccountType: e.target.value })
                    }
                    className="w-full h-9 rounded-md border border-input bg-white px-2.5 text-xs font-bold"
                  >
                    <option value="普通">普通</option>
                    <option value="当座">当座</option>
                  </select>
                </div>
                <div className="col-span-1 sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">口座番号</Label>
                  <Input
                    value={profile.bankAccountNumber || ""}
                    onChange={(e) =>
                      setProfile({ ...profile, bankAccountNumber: e.target.value })
                    }
                    placeholder="例: 1234567"
                    className="bg-white text-xs"
                  />
                </div>
                <div className="col-span-1 sm:col-span-3 space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">口座名義（カナ）</Label>
                  <Input
                    value={profile.bankAccountHolder || ""}
                    onChange={(e) =>
                      setProfile({ ...profile, bankAccountHolder: e.target.value })
                    }
                    placeholder="例: スハラ タロウ"
                    className="bg-white text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={isSavingProfile}
                onClick={handleSaveProfile}
                className="font-black bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white"
              >
                {isSavingProfile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    保存中...
                  </>
                ) : (
                  "請求元情報を保存"
                )}
              </Button>
            </div>
          </div>
        )}

        {/* 月選択タブ（届いている施術明細一覧） */}
        {invoices.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {invoices.map((inv) => {
              const active = inv.id === selectedInvoice?.id;
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(inv.id);
                    setShowRevisionForm(false);
                  }}
                  className={cn(
                    "px-3.5 py-2 rounded-xl border text-xs font-black transition-all flex items-center gap-2",
                    active
                      ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                      : "bg-white text-gray-700 border-gray-200 hover:border-[var(--salon-purple)]/50"
                  )}
                >
                  <span>
                    {inv.year}年{inv.month}月
                  </span>
                  {inv.status === "requested" && (
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                  )}
                  {inv.status === "approved" && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  )}
                  {inv.status === "paid" && (
                    <span className="w-2 h-2 rounded-full bg-blue-400" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* メイン表示エリア */}
        {!selectedInvoice ? (
          <div className="bg-white border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center space-y-2">
            <FileText className="w-12 h-12 text-gray-300 mx-auto" />
            <p className="text-base font-black text-gray-500">
              現在、届いている施術明細はありません
            </p>
            <p className="text-xs font-bold text-gray-400">
              オーナーから確認依頼が届くと、こちらに明細が表示されワンタップで承認・請求書発行ができます。
            </p>
          </div>
        ) : (
          <div className="bg-white border-2 border-gray-100 rounded-3xl p-4 sm:p-6 shadow-sm space-y-5">
            {/* ヘッダー情報 */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-black text-gray-900">
                    {selectedInvoice.year}年{selectedInvoice.month}月 施術明細
                  </h2>
                  {renderStatusBadge(selectedInvoice.status)}
                </div>
                <p className="text-xs font-bold text-gray-400 mt-1">
                  請求書番号: {selectedInvoice.invoice_number}
                  {selectedInvoice.approved_at
                    ? ` ／ 承認日時: ${formatDateTimeJp(selectedInvoice.approved_at)}`
                    : selectedInvoice.requested_at
                    ? ` ／ 依頼日時: ${formatDateTimeJp(selectedInvoice.requested_at)}`
                    : ""}
                </p>
              </div>

              <div className="text-right">
                <div className="text-[11px] font-bold text-gray-400">総支払額（税込）</div>
                <div className="text-2xl sm:text-3xl font-black text-[var(--salon-purple)] tabular-nums">
                  ¥{selectedInvoice.grand_total.toLocaleString()}
                </div>
              </div>
            </div>

            {/* 承認済・振込済のときのPDFダウンロードバナー */}
            {(selectedInvoice.status === "approved" || selectedInvoice.status === "paid") &&
              selectedInvoice.pdf_url && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-black text-emerald-900">
                      {selectedInvoice.status === "paid"
                        ? "お振込み完了済みです"
                        : "承認完了・オーナーへ請求書PDFを送信済みです"}
                    </div>
                    <p className="text-xs font-bold text-emerald-700 mt-0.5">
                      控えとしてご自身の請求書PDFもいつでもダウンロードできます。
                    </p>
                  </div>
                  <a
                    href={selectedInvoice.pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800 transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    請求書PDFを開く・保存
                  </a>
                </div>
              )}

            {/* 修正依頼中のバナー */}
            {selectedInvoice.status === "revision_requested" && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 space-y-1">
                <div className="text-sm font-black">修正依頼を送信済みです（オーナー確認中）</div>
                {selectedInvoice.staff_comment && (
                  <p className="text-xs font-bold">コメント：{selectedInvoice.staff_comment}</p>
                )}
              </div>
            )}

            {/* 施術明細テーブル（8列） */}
            <div className="overflow-x-auto border-2 border-gray-800 rounded-sm bg-white">
              <table className="w-full text-xs border-collapse whitespace-nowrap">
                <thead>
                  <tr className="bg-gray-100 border-b-2 border-gray-800 text-gray-900 font-black">
                    <th className="py-2 px-2.5 border-r border-gray-300 text-center">日付</th>
                    <th className="py-2 px-2.5 border-r border-gray-300 text-center">氏名</th>
                    <th className="py-2 px-2.5 border-r border-gray-300 text-center">内容</th>
                    <th className="py-2 px-2 border-r border-gray-300 text-center">支払形式</th>
                    <th className="py-2 px-2 border-r border-gray-300 text-center">支払方法</th>
                    <th className="py-2 px-2.5 border-r border-gray-300 text-right">支払い額</th>
                    <th className="py-2 px-2.5 border-r border-gray-300 text-right">金額/回</th>
                    <th className="py-2 px-2.5 text-right bg-purple-50/70">
                      報酬({Math.round(Number(selectedInvoice.commission_rate) * 100)}%)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-300">
                  {(selectedInvoice.items_json || []).map((r, idx) => (
                    <tr key={`${r.dateLabel}-${r.customerName}-${idx}`} className="hover:bg-slate-50/80">
                      <td className="py-1.5 px-2.5 border-r border-gray-300 text-center font-bold text-gray-800">
                        {r.dateLabel}
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-gray-300 text-center font-bold text-gray-900">
                        {r.customerName}
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-gray-300 text-center text-gray-700 max-w-[180px] truncate">
                        {r.content}
                      </td>
                      <td className="py-1.5 px-2 border-r border-gray-300 text-center text-gray-700">
                        {r.paymentType}
                      </td>
                      <td className="py-1.5 px-2 border-r border-gray-300 text-center text-gray-600">
                        {r.paymentMethod}
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-gray-300 text-right tabular-nums text-gray-700">
                        ¥{(r.totalAmount || 0).toLocaleString()}
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-gray-300 text-right tabular-nums font-bold text-gray-900">
                        ¥{(r.perVisitAmount || 0).toLocaleString()}
                      </td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums font-black text-gray-900 bg-purple-50/30">
                        ¥{(r.rowPayroll || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {(!selectedInvoice.items_json || selectedInvoice.items_json.length === 0) && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-gray-400 font-bold">
                        対象月の施術データはありません
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="border-t-2 border-gray-800 bg-white">
                  <tr className="border-b border-gray-300">
                    <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                    <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">合計</td>
                    <td className="py-2 px-2.5 border-r border-gray-300 text-right font-black tabular-nums text-gray-900">
                      ¥{selectedInvoice.total_sales.toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                      ¥{selectedInvoice.payroll_amount.toLocaleString()}
                    </td>
                  </tr>
                  <tr className="border-b border-gray-300">
                    <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                    <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">交通費</td>
                    <td className="py-2 px-2.5 border-r border-gray-300 text-right font-bold tabular-nums text-gray-700">
                      {selectedInvoice.work_days}日
                    </td>
                    <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                      ¥{selectedInvoice.transport_amount.toLocaleString()}
                    </td>
                  </tr>
                  {selectedInvoice.adjustment_amount !== 0 && (
                    <tr className="border-b border-gray-300">
                      <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                      <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">
                        {selectedInvoice.adjustment_memo || "調整・手当"}
                      </td>
                      <td className="py-2 px-2.5 border-r border-gray-300 text-right text-gray-400">-</td>
                      <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                        {selectedInvoice.adjustment_amount > 0 ? "+" : ""}¥
                        {selectedInvoice.adjustment_amount.toLocaleString()}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                    <td
                      colSpan={2}
                      className="py-2.5 px-2.5 border-r border-slate-700 font-black text-sm bg-slate-900 text-white"
                    >
                      総支払額
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-black text-base tabular-nums bg-slate-900 text-white">
                      ¥{selectedInvoice.grand_total.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* 承認＆修正依頼アクション（確認待ち・修正依頼中のみ表示） */}
            {(selectedInvoice.status === "requested" ||
              selectedInvoice.status === "revision_requested") && (
              <div className="pt-2 space-y-3">
                <div className="p-4 rounded-2xl bg-slate-50 border border-gray-200 space-y-3">
                  <div className="text-xs font-bold text-gray-600 leading-relaxed">
                    上記の内容で間違いなければ、下の承認ボタンを押してください。
                    <br />
                    <span className="text-gray-900 font-black">
                      「脱毛サロンSHINE 守屋大志様」宛の請求書PDF
                    </span>
                    が自動作成され、オーナーのLINEへ送信されます。
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <Button
                      type="button"
                      size="lg"
                      disabled={isApproving}
                      onClick={handleApprove}
                      className="flex-1 h-12 font-black text-sm bg-[#06C755] hover:bg-[#05b34c] text-white shadow-md"
                    >
                      {isApproving ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          請求書PDFを作成・送信中...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-5 h-5 mr-2" />
                          承認して請求書PDFを守屋へ送る
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={() => setShowRevisionForm((v) => !v)}
                      className="h-12 font-bold text-xs bg-white text-gray-600"
                    >
                      <MessageSquareWarning className="w-4 h-4 mr-1.5 text-amber-600" />
                      内容に修正がある
                    </Button>
                  </div>
                </div>

                {/* 修正依頼コメント欄 */}
                {showRevisionForm && (
                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                    <Label className="text-xs font-black text-amber-900">
                      修正してほしい内容をオーナーへ連絡
                    </Label>
                    <Textarea
                      value={revisionComment}
                      onChange={(e) => setRevisionComment(e.target.value)}
                      placeholder="例：11月10日の〇〇様の金額が実際と異なっているようです。ご確認お願いします。"
                      className="bg-white text-sm min-h-[80px]"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowRevisionForm(false)}
                        className="text-xs font-bold"
                      >
                        キャンセル
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSendingRevision}
                        onClick={handleSendRevision}
                        className="text-xs font-black bg-amber-600 hover:bg-amber-700 text-white"
                      >
                        {isSendingRevision ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5 mr-1" />
                        )}
                        修正依頼を送信
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
