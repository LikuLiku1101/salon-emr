"use client";

import { useState, useMemo, useRef } from "react";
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
  ChevronLeft,
  ChevronRight,
  Send,
  MessageSquareWarning,
  Building2,
  Calendar,
  Bell,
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

function getNowJst() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
}

function formatTodayJp() {
  const now = getNowJst();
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
  const detailSectionRef = useRef<HTMLDivElement | null>(null);
  const nowJst = useMemo(() => getNowJst(), []);

  // 初期表示の年月を決定（URL指定 > 確認待ちの最新月 > 発行済みの最新月 > 今月）
  const initialYM = useMemo(() => {
    if (initialYear && initialMonth) {
      return { year: initialYear, month: initialMonth };
    }
    const pending = invoices.find((i) => i.status === "requested");
    if (pending) return { year: pending.year, month: pending.month };
    if (invoices[0]) return { year: invoices[0].year, month: invoices[0].month };
    return { year: nowJst.getFullYear(), month: nowJst.getMonth() + 1 };
  }, [invoices, initialYear, initialMonth, nowJst]);

  const [selectedYear, setSelectedYear] = useState<number>(initialYM.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialYM.month);

  // 年選択肢（レコードが存在する年 ＋ 今年・昨年）
  const availableYears = useMemo(() => {
    const set = new Set<number>([nowJst.getFullYear(), selectedYear]);
    invoices.forEach((inv) => set.add(inv.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [invoices, nowJst, selectedYear]);

  // 選択中の年の月別マップ (1〜12 -> StaffInvoiceRecord)
  const yearInvoicesByMonth = useMemo(() => {
    const map: Record<number, StaffInvoiceRecord> = {};
    invoices
      .filter((inv) => inv.year === selectedYear)
      .forEach((inv) => {
        map[inv.month] = inv;
      });
    return map;
  }, [invoices, selectedYear]);

  // 選択中の年月の明細
  const selectedInvoice = yearInvoicesByMonth[selectedMonth] || null;

  // 確認待ちの明細一覧（全期間）
  const pendingInvoices = useMemo(
    () => invoices.filter((inv) => inv.status === "requested"),
    [invoices]
  );

  // 選択中の年の年間サマリー（承認済・振込済の合計）
  const yearSummary = useMemo(() => {
    const list = invoices.filter((inv) => inv.year === selectedYear);
    const confirmed = list.filter((i) => i.status === "approved" || i.status === "paid");
    const totalConfirmed = confirmed.reduce((s, i) => s + i.grand_total, 0);
    const paidCount = list.filter((i) => i.status === "paid").length;
    const pendingCount = list.filter((i) => i.status === "requested").length;
    return {
      totalConfirmed,
      confirmedCount: confirmed.length,
      paidCount,
      pendingCount,
    };
  }, [invoices, selectedYear]);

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

  const selectYearMonth = (year: number, month: number, scrollToDetail = false) => {
    setSelectedYear(year);
    setSelectedMonth(month);
    setShowRevisionForm(false);
    if (scrollToDetail) {
      setTimeout(() => {
        detailSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    }
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      selectYearMonth(selectedYear - 1, 12);
    } else {
      selectYearMonth(selectedYear, selectedMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      selectYearMonth(selectedYear + 1, 1);
    } else {
      selectYearMonth(selectedYear, selectedMonth + 1);
    }
  };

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

      const imageUrl = imgUpload.data?.path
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

  const renderStatusBadge = (status: string, compact = false) => {
    if (status === "requested") {
      return (
        <Badge
          className={cn(
            "bg-amber-100 text-amber-800 hover:bg-amber-100 font-black gap-1",
            compact && "text-[10px] px-1.5 py-0"
          )}
        >
          <Clock className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
          {compact ? "要承認" : "確認待ち（要承認）"}
        </Badge>
      );
    }
    if (status === "revision_requested") {
      return (
        <Badge
          className={cn(
            "bg-red-100 text-red-700 hover:bg-red-100 font-black gap-1",
            compact && "text-[10px] px-1.5 py-0"
          )}
        >
          <AlertTriangle className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
          {compact ? "修正中" : "修正依頼中"}
        </Badge>
      );
    }
    if (status === "approved") {
      return (
        <Badge
          className={cn(
            "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 font-black gap-1",
            compact && "text-[10px] px-1.5 py-0"
          )}
        >
          <CheckCircle2 className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
          {compact ? "承認済" : "承認済・請求書発行済"}
        </Badge>
      );
    }
    if (status === "paid") {
      return (
        <Badge
          className={cn(
            "bg-blue-100 text-blue-800 hover:bg-blue-100 font-black gap-1",
            compact && "text-[10px] px-1.5 py-0"
          )}
        >
          <BadgeCheck className={compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} />
          {compact ? "振込済" : "振込完了"}
        </Badge>
      );
    }
    return null;
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* ヘッダー */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 flex items-center gap-2">
              <FileText className="w-7 h-7 text-[var(--salon-purple)]" />
              施術明細・請求書
            </h1>
            <p className="text-xs sm:text-sm font-bold text-gray-500 mt-0.5">
              {staff.name} 様の月別明細管理・請求書発行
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

        {/* 確認待ちアラートバナー（未承認の月がある場合） */}
        {pendingInvoices.length > 0 && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50 border-2 border-amber-300/80 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-400/20 text-amber-700 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-black text-amber-950">
                  確認待ちの施術明細が {pendingInvoices.length} 件あります
                </div>
                <div className="text-[11px] font-bold text-amber-800">
                  内容をご確認のうえ、承認ボタンを押すと請求書PDFが自動で送信されます
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pendingInvoices.map((p) => (
                <Button
                  key={p.id}
                  type="button"
                  size="sm"
                  onClick={() => selectYearMonth(p.year, p.month, true)}
                  className="h-8 text-xs font-black bg-amber-600 hover:bg-amber-700 text-white"
                >
                  {p.year}年{p.month}月を確認
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* 請求元プロフィール（住所・振込先・T番号※任意）設定パネル */}
        {showProfileEditor && (
          <div className="bg-white border-2 border-purple-100 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-black text-gray-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[var(--salon-purple)]" />
                請求書に記載するご自身の情報（初回のみ登録）
              </h2>
              <p className="text-xs font-bold text-gray-500 mt-0.5">
                承認時に自動発行される請求書PDFへそのまま反映されます。※T番号は任意です
              </p>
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
                <Label className="text-xs font-bold text-gray-600">
                  適格請求書登録番号 / T番号（任意）
                </Label>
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

        {/* 年間・月別管理パネル（12ヶ月グリッド） */}
        <section className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--salon-purple)]" />
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
                className="h-8 rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-black text-gray-900"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}年
                  </option>
                ))}
              </select>
              <span className="text-sm font-black text-gray-900">月別の施術明細</span>
            </div>

            {/* 年間サマリー（確定申告用にも便利） */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-gray-700 font-bold tabular-nums">
                {selectedYear}年 確定累計:{" "}
                <strong className="text-gray-900 font-black">
                  ¥{yearSummary.totalConfirmed.toLocaleString()}
                </strong>
                <span className="text-[10px] text-gray-500 ml-1">
                  ({yearSummary.confirmedCount}ヶ月)
                </span>
              </span>
            </div>
          </div>

          {/* 1月〜12月 グリッド */}
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => {
              const inv = yearInvoicesByMonth[m];
              const isSelected = m === selectedMonth;

              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => selectYearMonth(selectedYear, m, Boolean(inv))}
                  className={cn(
                    "p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[76px]",
                    isSelected
                      ? "bg-slate-900 text-white border-slate-900 shadow-sm ring-2 ring-slate-900/20"
                      : inv?.status === "requested"
                      ? "bg-amber-50/80 border-amber-300 hover:border-amber-400"
                      : inv?.status === "revision_requested"
                      ? "bg-red-50/80 border-red-200 hover:border-red-300"
                      : inv?.status === "approved"
                      ? "bg-emerald-50/60 border-emerald-200 hover:border-emerald-300"
                      : inv?.status === "paid"
                      ? "bg-blue-50/60 border-blue-200 hover:border-blue-300"
                      : "bg-gray-50/60 border-gray-200/70 hover:bg-gray-100/70"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        "text-xs font-black",
                        isSelected ? "text-white" : inv ? "text-gray-900" : "text-gray-400"
                      )}
                    >
                      {m}月
                    </span>
                    {inv && !isSelected && renderStatusBadge(inv.status, true)}
                    {inv && isSelected && (
                      <span className="text-[10px] font-bold px-1.5 py-0 rounded bg-white/20 text-white">
                        表示中
                      </span>
                    )}
                  </div>

                  <div className="mt-2">
                    {inv ? (
                      <div
                        className={cn(
                          "text-xs sm:text-sm font-black tabular-nums",
                          isSelected ? "text-white" : "text-gray-900"
                        )}
                      >
                        ¥{inv.grand_total.toLocaleString()}
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "text-[10px] font-bold",
                          isSelected ? "text-slate-300" : "text-gray-400"
                        )}
                      >
                        未確定
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 選択中の月の施術明細詳細 */}
        <section
          ref={detailSectionRef}
          className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 shadow-xs space-y-5"
        >
          {/* 月ナビゲーションヘッダー */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handlePrevMonth}
                className="h-8 w-8 bg-white"
                title="前月"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <h2 className="text-lg sm:text-xl font-black text-gray-900 tabular-nums px-1">
                {selectedYear}年{selectedMonth}月 施術明細
              </h2>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleNextMonth}
                className="h-8 w-8 bg-white"
                title="翌月"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              {selectedInvoice && renderStatusBadge(selectedInvoice.status)}
            </div>

            {selectedInvoice && (
              <div className="text-right ml-auto">
                <div className="text-[11px] font-bold text-gray-400">総支払額（税込）</div>
                <div className="text-2xl sm:text-3xl font-black text-[var(--salon-purple)] tabular-nums">
                  ¥{selectedInvoice.grand_total.toLocaleString()}
                </div>
              </div>
            )}
          </div>

          {!selectedInvoice ? (
            <div className="py-10 text-center space-y-2">
              <FileText className="w-10 h-10 text-gray-300 mx-auto" />
              <p className="text-sm font-black text-gray-500">
                {selectedYear}年{selectedMonth}月の施術明細はまだ確定されていません
              </p>
              <p className="text-xs font-bold text-gray-400">
                オーナーから確認依頼が届くと、こちらに明細が表示され承認・請求書発行ができます。
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs font-bold text-gray-400 -mt-2">
                請求書番号: {selectedInvoice.invoice_number}
                {selectedInvoice.approved_at
                  ? ` ／ 承認日時: ${formatDateTimeJp(selectedInvoice.approved_at)}`
                  : selectedInvoice.requested_at
                  ? ` ／ 依頼日時: ${formatDateTimeJp(selectedInvoice.requested_at)}`
                  : ""}
              </p>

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
                        確定申告や控え用として、ご自身の請求書PDFもいつでもダウンロードできます。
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
                      <tr
                        key={`${r.dateLabel}-${r.customerName}-${idx}`}
                        className="hover:bg-slate-50/80"
                      >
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
            </>
          )}
        </section>
      </div>
    </div>
  );
}
