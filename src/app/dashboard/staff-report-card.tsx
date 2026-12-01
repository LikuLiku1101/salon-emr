"use client";

import { useState, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FileText,
  MessageCircle,
  Copy,
  Check,
  Loader2,
  List,
  TableProperties,
  Download,
  Send,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  BadgeCheck,
} from "lucide-react";
import { toast } from "sonner";
import { sendPayrollLineImage, requestStaffApproval, markInvoicePaid } from "./actions";
import { renderPayrollTableImage } from "./payroll-image";
import { createClient } from "@/utils/supabase/client";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function formatDateWithWeekday(dateStr: string) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}月${d}日 ${WEEKDAYS[dt.getDay()]}`;
}

export function StaffReportCard({
  staff,
  reservations,
  activeTab,
  year,
  month,
  today,
}: {
  staff: {
    id: string | null;
    name: string;
    sales: number;
    days: number;
    payroll: number;
    transport: number;
    commissionRate: number;
    transportFeePerDay: number;
    lineUserId: string | null;
    invoice: {
      id: string;
      invoice_number: string;
      status: "requested" | "revision_requested" | "approved" | "paid" | string;
      adjustment_amount: number;
      adjustment_memo: string | null;
      grand_total: number;
      staff_comment: string | null;
      pdf_url: string | null;
      image_url: string | null;
      requested_at: string | null;
      approved_at: string | null;
      paid_at: string | null;
    } | null;
  };
  reservations: any[];
  activeTab: string;
  year: number;
  month: number;
  today: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [adjustment, setAdjustment] = useState<string>(
    staff.invoice?.adjustment_amount ? String(staff.invoice.adjustment_amount) : "0"
  );
  const [adjustmentMemo, setAdjustmentMemo] = useState<string>(
    staff.invoice?.adjustment_memo || ""
  );
  const [isSending, setIsSending] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [isMarkingPaid, setIsMarkingPaid] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [viewMode, setViewMode] = useState<"sheet" | "cards">("sheet");
  const invoice = staff.invoice;

  const rows = useMemo(() => {
    const filtered = reservations.filter((r) => {
      const rStaffName = Array.isArray(r.staff) ? r.staff[0]?.name : (r.staff as any)?.name || "担当不明";
      if (rStaffName !== staff.name) return false;
      if (activeTab === "actual") {
        // 確定分のみの場合は、ダッシュボード集計と同じ isActual 条件のみ表示
        return Boolean(r.isActual);
      }
      // 見込み込みタブの場合は、確定分＋今日以降の未確定予約（キャンセル除く）を表示
      return Boolean(r.isActual) || (r.status !== "キャンセル" && !!r.visit_date && r.visit_date >= today);
    });

    return filtered
      .map((res: any) => {
        const isCancelled = res.status === "キャンセル";
        const isActual = Boolean(res.isActual);
        const isBulk = (res.payment_status || "").includes("一括");
        const activeContract = Array.isArray(res.contracts) ? res.contracts[0] : res.contracts;
        const installments = activeContract?.installments || 1;

        let content = "";
        if (activeContract?.course_name) content = activeContract.course_name;
        else if (res.reserved_content) content = res.reserved_content;
        else if (res.treatment_details?.length > 0)
          content = res.treatment_details.map((d: any) => d.body_part).join("、");
        else content = "未定";

        if (isCancelled) {
          content = `【キャンセル】${content}`;
        }

        const isDone = isActual && !isCancelled;

        // 支払い額（総額）と1回あたり金額
        let totalAmount = 0;
        let perVisitAmount = 0;

        if (isActual) {
          if (isCancelled) {
            totalAmount = res.cancellation_fee || 0;
            perVisitAmount = totalAmount;
          } else if (isBulk && activeContract?.total_amount > 0 && installments > 1) {
            totalAmount = activeContract.total_amount;
            perVisitAmount = res.actualAmount ?? Math.floor(activeContract.total_amount / installments);
          } else {
            totalAmount = res.actualAmount ?? res.payment_amount ?? 0;
            perVisitAmount = totalAmount;
          }
        } else {
          // 未施術の予約（見込み分）
          perVisitAmount = res.projectedAmount || 0;
          totalAmount =
            activeContract?.total_amount > 0 && installments > 1
              ? activeContract.total_amount
              : perVisitAmount;
        }

        const rowPayroll = Math.floor(perVisitAmount * staff.commissionRate);
        const customerName = Array.isArray(res.customers)
          ? res.customers[0]?.name
          : res.customers?.name || "未登録";

        return {
          id: res.id,
          visitDate: res.visit_date,
          dateLabel: formatDateWithWeekday(res.visit_date),
          customerName,
          content,
          paymentType: isCancelled
            ? "キャンセル"
            : !isActual
            ? "予定"
            : isBulk
            ? "一括"
            : "都度",
          paymentMethod: isActual ? (res.payment_method || "") : "",
          visitCount: res.visit_count || "",
          totalAmount,
          perVisitAmount,
          rowPayroll,
          installments: (isBulk || (activeContract?.total_amount > 0 && installments > 1)) && installments > 1 ? installments : "",
          isCancelled,
          isDone,
        };
      })
      .filter((r) => !(r.isCancelled && r.perVisitAmount === 0));
  }, [reservations, staff.name, staff.commissionRate, activeTab, today]);

  // 表ベースの集計値（各行の給与合計＋出勤日数ベース交通費＋臨時調整額）
  const summary = useMemo(() => {
    const totalSales = rows.reduce((sum, r) => sum + r.perVisitAmount, 0);
    const totalRowPayroll = Math.floor(totalSales * staff.commissionRate);
    const workDaysSet = new Set(rows.filter((r) => !r.isCancelled).map((r) => r.visitDate));
    const days = workDaysSet.size;
    const transport = days * staff.transportFeePerDay;
    const adjNum = parseInt(adjustment, 10) || 0;
    const grandTotal = totalRowPayroll + transport + adjNum;
    return { totalSales, totalRowPayroll, days, transport, adjNum, grandTotal };
  }, [rows, staff.commissionRate, staff.transportFeePerDay, adjustment]);

  // スタッフへ送る施術明細テキストを生成（コピー用）
  const buildPayrollText = () => {
    const lines: string[] = [];
    lines.push(`【${year}年${month}月 施術明細】`);
    lines.push(`${staff.name}様、今月もお疲れ様でした！✨`);
    lines.push("");

    rows.forEach((r) => {
      lines.push(
        `・${r.dateLabel} ${r.customerName}様` +
          `\n　${r.content} [${r.paymentType}]` +
          `\n　売上 ¥${r.perVisitAmount.toLocaleString()} → 給与 ¥${r.rowPayroll.toLocaleString()}`
      );
    });

    lines.push("");
    lines.push("━━━━━━━━━━━━━━");
    lines.push(`施術売上合計：¥${summary.totalSales.toLocaleString()}`);
    lines.push(`歩合給与(${Math.round(staff.commissionRate * 100)}%)：¥${summary.totalRowPayroll.toLocaleString()}`);
    lines.push(`交通費(${summary.days}日)：¥${summary.transport.toLocaleString()}`);
    if (summary.adjNum !== 0) {
      const sign = summary.adjNum > 0 ? "+" : "";
      lines.push(`調整・手当${adjustmentMemo ? `(${adjustmentMemo})` : ""}：${sign}¥${summary.adjNum.toLocaleString()}`);
    }
    lines.push(`▶ 総支払額：¥${summary.grandTotal.toLocaleString()}`);
    lines.push("━━━━━━━━━━━━━━");
    lines.push("ご確認のほどよろしくお願いいたします！😊");
    return lines.join("\n");
  };

  // 画像送信時の短い添え文
  const buildImageCaption = () => {
    return [
      `【${year}年${month}月 施術明細】`,
      `${staff.name}様、今月もお疲れ様でした！✨`,
      `今月分の明細画像をお送りいたします（総支払額：¥${summary.grandTotal.toLocaleString()}）。`,
      `ご確認のほどよろしくお願いいたします！😊`,
    ].join("\n");
  };

  const generateTableImageBlob = async () => {
    return await renderPayrollTableImage({
      year,
      month,
      staffName: staff.name,
      commissionRate: staff.commissionRate,
      rows: rows.map((r) => ({
        dateLabel: r.dateLabel,
        customerName: r.customerName,
        content: r.content,
        paymentType: r.paymentType,
        paymentMethod: r.paymentMethod,
        totalAmount: r.totalAmount,
        perVisitAmount: r.perVisitAmount,
        rowPayroll: r.rowPayroll,
      })),
      totalSales: summary.totalSales,
      totalRowPayroll: summary.totalRowPayroll,
      days: summary.days,
      transport: summary.transport,
      adjNum: summary.adjNum,
      adjustmentMemo,
      grandTotal: summary.grandTotal,
    });
  };

  const handleDownloadImage = async () => {
    setIsDownloading(true);
    try {
      const blob = await generateTableImageBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `施術明細_${year}年${month}月_${staff.name}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("明細画像を保存しました！");
    } catch (err: any) {
      console.error("Download payroll image error:", err);
      toast.error(err?.message || "画像の保存に失敗しました");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildPayrollText());
      setIsCopied(true);
      toast.success("明細テキストをコピーしました！");
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      toast.error("コピーに失敗しました");
    }
  };

  const handleSendLine = async () => {
    if (!staff.lineUserId) {
      toast.error(`${staff.name}さんのLINE IDがスタッフ設定に登録されていません`);
      return;
    }
    if (
      !window.confirm(
        `${staff.name}さんのLINE宛に ${year}年${month}月分の施術明細画像（総支払額 ¥${summary.grandTotal.toLocaleString()}）を送信してよろしいですか？`
      )
    ) {
      return;
    }

    setIsSending(true);
    try {
      // 1. 表のPNG画像を生成
      const blob = await generateTableImageBlob();

      // 2. Supabase Storage へアップロードして公開URLを取得
      const supabaseBrowser = createClient();
      const randomKey = Math.random().toString(36).slice(2, 10);
      const filePath = `payroll/${year}-${String(month).padStart(2, "0")}/${Date.now()}-${randomKey}.png`;

      const { data: uploadData, error: uploadError } = await supabaseBrowser.storage
        .from("treatment-images")
        .upload(filePath, blob, {
          contentType: "image/png",
          upsert: false,
        });

      if (uploadError || !uploadData?.path) {
        console.error("Payroll image upload error:", uploadError);
        toast.error("明細画像のアップロードに失敗しました");
        return;
      }

      const { data: publicUrlData } = supabaseBrowser.storage
        .from("treatment-images")
        .getPublicUrl(uploadData.path);

      const imageUrl = publicUrlData?.publicUrl;
      if (!imageUrl) {
        toast.error("明細画像のURL取得に失敗しました");
        return;
      }

      // 3. LINE Messaging API 経由で画像＋添え文を送信
      const res = await sendPayrollLineImage(
        staff.lineUserId,
        staff.name,
        imageUrl,
        buildImageCaption()
      );
      if (res.success) {
        toast.success(`${staff.name}さんへ施術明細を画像でLINE送信しました！✨`);
      } else {
        toast.error(res.error || "LINE送信に失敗しました");
      }
    } catch (err: any) {
      console.error("Send payroll LINE image error:", err);
      toast.error(err?.message || "送信中にエラーが発生しました");
    } finally {
      setIsSending(false);
    }
  };

  // スタッフへ「確認依頼」を送信（DBに確定スナップショット保存 → アプリ承認可能に＆LINE通知）
  const handleRequestApproval = async () => {
    if (!staff.id) {
      toast.error(`${staff.name}さんのスタッフIDが見つかりません`);
      return;
    }
    const actionLabel = invoice ? "内容を更新して再依頼" : "確認依頼を送信";
    if (
      !window.confirm(
        `${staff.name}さんへ ${year}年${month}月分の施術明細（総支払額 ¥${summary.grandTotal.toLocaleString()}）の${actionLabel}してよろしいですか？\n\nスタッフ専用画面で承認できるようになり、LINEにも通知が届きます。`
      )
    ) {
      return;
    }

    setIsRequesting(true);
    try {
      // 明細表画像を生成してアップロード（失敗しても依頼自体は続行）
      let statementImageUrl: string | null = null;
      try {
        const blob = await generateTableImageBlob();
        const supabaseBrowser = createClient();
        const randomKey = Math.random().toString(36).slice(2, 10);
        const filePath = `payroll/${year}-${String(month).padStart(2, "0")}/${Date.now()}-${randomKey}.png`;
        const { data: uploadData } = await supabaseBrowser.storage
          .from("treatment-images")
          .upload(filePath, blob, { contentType: "image/png", upsert: false });
        if (uploadData?.path) {
          statementImageUrl =
            supabaseBrowser.storage.from("treatment-images").getPublicUrl(uploadData.path).data
              ?.publicUrl || null;
        }
      } catch (imgErr) {
        console.warn("Statement image generation skipped:", imgErr);
      }

      const res = await requestStaffApproval({
        staffId: staff.id,
        staffName: staff.name,
        staffLineUserId: staff.lineUserId,
        year,
        month,
        commissionRate: staff.commissionRate,
        transportFeePerDay: staff.transportFeePerDay,
        workDays: summary.days,
        totalSales: summary.totalSales,
        payrollAmount: summary.totalRowPayroll,
        transportAmount: summary.transport,
        adjustmentAmount: summary.adjNum,
        adjustmentMemo,
        grandTotal: summary.grandTotal,
        items: rows.map((r) => ({
          dateLabel: r.dateLabel,
          customerName: r.customerName,
          content: r.content,
          paymentType: r.paymentType,
          paymentMethod: r.paymentMethod,
          totalAmount: r.totalAmount,
          perVisitAmount: r.perVisitAmount,
          rowPayroll: r.rowPayroll,
        })),
        statementImageUrl,
      });

      if (res.success) {
        if (res.warning) {
          toast.warning(res.warning);
        } else {
          toast.success(`${staff.name}さんへ確認依頼をLINE送信しました！✨`);
        }
      } else {
        toast.error(res.error || "確認依頼の送信に失敗しました");
      }
    } catch (err: any) {
      console.error("Request approval error:", err);
      toast.error(err?.message || "確認依頼の送信中にエラーが発生しました");
    } finally {
      setIsRequesting(false);
    }
  };

  const handleMarkPaid = async () => {
    if (!invoice?.id) return;
    if (!window.confirm(`${staff.name}さん（${year}年${month}月分）を「振込済」にしますか？`)) {
      return;
    }
    setIsMarkingPaid(true);
    try {
      const res = await markInvoicePaid(invoice.id);
      if (res.success) {
        toast.success("振込済みに更新しました！");
      } else {
        toast.error(res.error || "更新に失敗しました");
      }
    } finally {
      setIsMarkingPaid(false);
    }
  };

  const renderStatusBadge = () => {
    if (!invoice) {
      return (
        <span className="text-[10px] font-bold text-gray-500 bg-gray-200/70 px-2 py-0.5 rounded-full">
          未依頼
        </span>
      );
    }
    if (invoice.status === "requested") {
      return (
        <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
          <Clock className="w-3 h-3" />
          スタッフ確認待ち
        </span>
      );
    }
    if (invoice.status === "revision_requested") {
      return (
        <span className="text-[10px] font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
          <AlertTriangle className="w-3 h-3" />
          修正依頼あり
        </span>
      );
    }
    if (invoice.status === "approved") {
      return (
        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3" />
          承認済・請求書受領
        </span>
      );
    }
    if (invoice.status === "paid") {
      return (
        <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
          <BadgeCheck className="w-3 h-3" />
          振込済
        </span>
      );
    }
    return null;
  };

  return (
    <>
      <div
        onClick={() => setIsOpen(true)}
        className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-2 cursor-pointer hover:bg-white hover:shadow-md hover:border-[var(--salon-purple)]/30 transition-all active:scale-[0.98] group"
      >
        <div className="flex justify-between items-center mb-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-gray-800 text-lg">{staff.name}</span>
            <span className="text-[10px] font-bold text-[var(--salon-purple)] bg-[var(--salon-purple)]/10 px-2 py-0.5 rounded-full flex items-center gap-1 group-hover:bg-[var(--salon-purple)] group-hover:text-white transition-colors">
              <FileText className="w-3 h-3" />
              施術明細を開く
            </span>
            {renderStatusBadge()}
          </div>
          <span className="text-xs font-bold text-gray-400 text-right">
            売上: ¥{staff.sales.toLocaleString()} <br className="sm:hidden" />({staff.days}日出勤)
          </span>
        </div>
        {invoice?.status === "revision_requested" && invoice.staff_comment && (
          <div className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-1.5">
            スタッフコメント：{invoice.staff_comment}
          </div>
        )}
        {(invoice?.status === "approved" || invoice?.status === "paid") && invoice.pdf_url && (
          <div
            className="flex items-center justify-between gap-2 bg-emerald-50/80 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="font-bold text-emerald-800">
              請求書 {invoice.invoice_number}（¥{invoice.grand_total.toLocaleString()}）
            </span>
            <a
              href={invoice.pdf_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-black text-emerald-700 hover:underline shrink-0"
            >
              PDFを開く
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
        <div className="flex justify-between items-center text-sm">
          <span className="text-gray-600 font-bold">給与 (歩合 {Math.round(staff.commissionRate * 100)}%)</span>
          <span className="font-bold">¥{staff.payroll.toLocaleString()}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-gray-600 font-bold">交通費 ({staff.days}日)</span>
          <span className="font-bold">¥{staff.transport.toLocaleString()}</span>
        </div>
        <div className="flex justify-between items-center text-sm font-bold pt-2 mt-2 border-t border-gray-200">
          <span className="text-[var(--salon-purple)]">報酬総額</span>
          <span className="text-[var(--salon-purple)] text-lg">¥{(staff.payroll + staff.transport).toLocaleString()}</span>
        </div>
      </div>

      {/* 施術明細モーダル（スプレッドシート互換テーブル ＋ LINE送信） */}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-[920px] w-[96vw] p-0 overflow-hidden bg-white max-h-[92vh] flex flex-col">
          <DialogHeader className="bg-slate-50 px-4 py-3 border-b border-gray-200 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <DialogTitle className="flex items-center gap-2 text-base sm:text-lg font-black text-gray-900">
                <FileText className="w-5 h-5 text-[var(--salon-purple)]" />
                <span>
                  {year}年{month}月 施術明細 ― {staff.name}
                </span>
                <Badge variant="secondary" className="font-bold text-xs">
                  {rows.length}件 / {summary.days}日
                </Badge>
              </DialogTitle>

              {/* 表示切替（表モード / スマホカードモード） */}
              <div className="flex bg-gray-200/70 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode("sheet")}
                  className={cn(
                    "px-2.5 py-1 rounded-md flex items-center gap-1 transition-all",
                    viewMode === "sheet" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500"
                  )}
                >
                  <TableProperties className="w-3.5 h-3.5" />
                  明細表
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  className={cn(
                    "px-2.5 py-1 rounded-md flex items-center gap-1 transition-all",
                    viewMode === "cards" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500"
                  )}
                >
                  <List className="w-3.5 h-3.5" />
                  リスト
                </button>
              </div>
            </div>
          </DialogHeader>

          {/* 明細本体（スクショしやすい綺麗な表レイアウト） */}
          <div className="p-3 sm:p-5 overflow-y-auto flex-1 space-y-4 bg-white">
            {/* 承認ステータス・請求書受領バナー */}
            {invoice && (
              <div
                className={cn(
                  "p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs",
                  invoice.status === "revision_requested"
                    ? "bg-red-50 border-red-200 text-red-800"
                    : invoice.status === "approved" || invoice.status === "paid"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                )}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-black">
                    {renderStatusBadge()}
                    <span>請求書番号: {invoice.invoice_number}</span>
                  </div>
                  {invoice.status === "revision_requested" && invoice.staff_comment && (
                    <p className="font-bold mt-1">修正依頼内容：{invoice.staff_comment}</p>
                  )}
                  {invoice.status === "requested" && (
                    <p className="font-bold text-[11px] opacity-80">
                      スタッフ専用画面で確認依頼を公開中です。調整後に「再依頼」することもできます。
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {invoice.pdf_url && (
                    <a
                      href={invoice.pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-black hover:bg-slate-800 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      請求書PDFを開く
                    </a>
                  )}
                  {invoice.status === "approved" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isMarkingPaid}
                      onClick={handleMarkPaid}
                      className="h-8 px-3 text-xs font-black bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      {isMarkingPaid ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <>
                          <BadgeCheck className="w-3.5 h-3.5 mr-1" />
                          振込済にする
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {viewMode === "sheet" ? (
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
                        給与({Math.round(staff.commissionRate * 100)}%)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-300">
                    {rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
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
                          ¥{r.totalAmount.toLocaleString()}
                        </td>
                        <td className="py-1.5 px-2.5 border-r border-gray-300 text-right tabular-nums font-bold text-gray-900">
                          ¥{r.perVisitAmount.toLocaleString()}
                        </td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums font-black text-gray-900 bg-purple-50/30">
                          ¥{r.rowPayroll.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-gray-400 font-bold">
                          対象月の施術データはありません
                        </td>
                      </tr>
                    )}
                  </tbody>

                  {/* 合計・交通費・調整・総支払額（スプレッドシート下部と同構成） */}
                  <tfoot className="border-t-2 border-gray-800 bg-white">
                    <tr className="border-b border-gray-300">
                      <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                      <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">合計</td>
                      <td className="py-2 px-2.5 border-r border-gray-300 text-right font-black tabular-nums text-gray-900">
                        ¥{summary.totalSales.toLocaleString()}
                      </td>
                      <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                        ¥{summary.totalRowPayroll.toLocaleString()}
                      </td>
                    </tr>
                    <tr className="border-b border-gray-300">
                      <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                      <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">交通費</td>
                      <td className="py-2 px-2.5 border-r border-gray-300 text-right font-bold tabular-nums text-gray-700">
                        {summary.days}日
                      </td>
                      <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                        ¥{summary.transport.toLocaleString()}
                      </td>
                    </tr>
                    {summary.adjNum !== 0 && (
                      <tr className="border-b border-gray-300">
                        <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                        <td className="py-2 px-2.5 border-r border-gray-300 font-black text-gray-800">
                          {adjustmentMemo || "調整・手当"}
                        </td>
                        <td className="py-2 px-2.5 border-r border-gray-300 text-right text-gray-400">-</td>
                        <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 bg-purple-50/40">
                          {summary.adjNum > 0 ? "+" : ""}¥{summary.adjNum.toLocaleString()}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td colSpan={5} className="bg-gray-50/40 border-r border-gray-300" />
                      <td colSpan={2} className="py-2.5 px-2.5 border-r border-slate-700 font-black text-sm bg-slate-900 text-white">
                        総支払額
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-black text-base tabular-nums bg-slate-900 text-white">
                        ¥{summary.grandTotal.toLocaleString()}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="space-y-2">
                {rows.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl border bg-gray-50/60 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-gray-500">
                        <span>{r.dateLabel}</span>
                        <span className="bg-white border px-1.5 py-0.5 rounded text-[10px]">
                          {r.paymentType}
                        </span>
                      </div>
                      <div className="font-black text-sm text-gray-900 mt-0.5">
                        {r.customerName} 様
                        <span className="text-xs font-bold text-gray-500 ml-2">{r.content}</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[10px] font-bold text-gray-400">
                        売上 ¥{r.perVisitAmount.toLocaleString()}
                      </div>
                      <div className="text-sm font-black text-[var(--salon-purple)]">
                        給与 ¥{r.rowPayroll.toLocaleString()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 任意の調整・手当入力エリア */}
            <div className="bg-slate-50 p-3 rounded-xl border border-gray-200 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-black text-gray-600 shrink-0">臨時手当・調整(任意):</span>
              <Input
                type="text"
                placeholder="項目名（例: 特別手当）"
                value={adjustmentMemo}
                onChange={(e) => setAdjustmentMemo(e.target.value)}
                className="h-8 w-40 bg-white text-xs font-bold"
              />
              <div className="relative w-32">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold">¥</span>
                <Input
                  type="number"
                  placeholder="0"
                  value={adjustment}
                  onChange={(e) => setAdjustment(e.target.value)}
                  className="h-8 pl-6 bg-white text-xs font-black"
                />
              </div>
              <span className="text-[10px] font-bold text-gray-400">※マイナス値も入力できます</span>
            </div>
          </div>

          {/* フッターアクション（画像保存 / コピー / 確認依頼送信 / 画像のみLINE送信） */}
          <div className="px-4 py-3 bg-slate-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDownloading}
                onClick={handleDownloadImage}
                className="font-bold text-xs h-9 px-2.5 bg-white"
              >
                {isDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 mr-1" />
                )}
                画像保存
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyText}
                className="font-bold text-xs h-9 px-2.5 bg-white"
              >
                {isCopied ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                {isCopied ? "完了" : "コピー"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSending || !staff.lineUserId}
                onClick={handleSendLine}
                className={cn(
                  "font-bold text-xs h-9 px-2.5 bg-white text-[#06C755] border-[#06C755]/40 hover:bg-[#06C755]/10",
                  !staff.lineUserId && "opacity-40 cursor-not-allowed"
                )}
              >
                {isSending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                ) : (
                  <MessageCircle className="w-3.5 h-3.5 mr-1 fill-current" />
                )}
                画像のみLINE
              </Button>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={isRequesting || !staff.id}
              onClick={handleRequestApproval}
              className={cn(
                "font-black text-xs h-9 px-4 bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white shadow-sm ml-auto",
                !staff.id && "opacity-40 cursor-not-allowed"
              )}
            >
              {isRequesting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  確認依頼を送信中...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  {invoice ? `${staff.name}さんへ再依頼を送る` : `${staff.name}さんへ確認依頼を送る`}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
