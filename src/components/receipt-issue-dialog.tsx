"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Receipt,
  Download,
  MessageCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { createClient } from "@/utils/supabase/client";
import { generateReceiptPdfAndPreview } from "@/lib/receipt-pdf";
import { sendTreatmentReceiptLine } from "@/app/treatments/[id]/actions";

function formatDateJp(dateStr: string) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return `${y}年${m}月${d}日`;
}

function normalizePaymentMethodLabel(raw: string) {
  if (!raw) return "現金";
  if (raw === "カード") return "クレジットカード";
  return raw;
}

export function ReceiptIssueDialog({
  treatmentId,
  customerName,
  hasLineLinked,
  defaultVisitDate,
  defaultAmount,
  defaultMenuContent,
  defaultPaymentMethod,
}: {
  treatmentId: string;
  customerName: string;
  hasLineLinked: boolean;
  defaultVisitDate: string;
  defaultAmount: number;
  defaultMenuContent: string;
  defaultPaymentMethod: string;
}) {
  const [isOpen, setIsOpen] = useState(false);

  const [recipientName, setRecipientName] = useState(customerName);
  const [amountStr, setAmountStr] = useState(String(defaultAmount || 0));
  const [proviso, setProviso] = useState("施術代として");
  const [menuContent, setMenuContent] = useState(defaultMenuContent || "脱毛施術");
  const [paymentMethod, setPaymentMethod] = useState(
    normalizePaymentMethodLabel(defaultPaymentMethod)
  );
  const [issueDate, setIssueDate] = useState(defaultVisitDate);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSending, setIsSending] = useState(false);

  // モーダルを開くたびに最新のカルテ入力値で初期化
  const handleOpen = () => {
    setRecipientName(customerName || "お客様");
    setAmountStr(String(defaultAmount || 0));
    setProviso("施術代として");
    setMenuContent(defaultMenuContent || "脱毛施術");
    setPaymentMethod(normalizePaymentMethodLabel(defaultPaymentMethod));
    setIssueDate(defaultVisitDate || new Date().toISOString().split("T")[0]);
    setIsOpen(true);
  };

  const receiptNumber = useMemo(() => {
    const compactDate = (issueDate || "").replace(/-/g, "") || "00000000";
    const suffix = treatmentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase();
    return `REC-${compactDate}-${suffix}`;
  }, [issueDate, treatmentId]);

  const numericAmount = parseInt(amountStr, 10) || 0;

  const buildParams = () => ({
    receiptNumber,
    issueDateLabel: formatDateJp(issueDate),
    visitDateLabel: formatDateJp(defaultVisitDate || issueDate),
    recipientName: recipientName.trim() || "お客様",
    amount: numericAmount,
    proviso: proviso.trim() || "施術代として",
    menuContent: menuContent.trim() || "脱毛施術",
    paymentMethod: paymentMethod.trim() || "-",
  });

  // モーダル表示中は入力変更に合わせてリアルタイムで実際のA4プレビューを生成
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsRendering(true);
      try {
        const { previewDataUrl } = await generateReceiptPdfAndPreview(buildParams());
        if (!cancelled) {
          setPreviewUrl(previewDataUrl);
        }
      } catch (err) {
        console.error("Receipt preview render error:", err);
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, recipientName, amountStr, proviso, menuContent, paymentMethod, issueDate]);

  const handleDownloadPdf = async () => {
    if (numericAmount <= 0) {
      toast.error("領収金額を1円以上で入力してください");
      return;
    }
    setIsDownloading(true);
    try {
      const { pdfBlob } = await generateReceiptPdfAndPreview(buildParams());
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `領収証_${issueDate || "SHINE"}_${recipientName.trim() || "お客様"}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("領収証PDFを保存しました！");
    } catch (err: any) {
      console.error("Download receipt PDF error:", err);
      toast.error(err?.message || "PDFの生成に失敗しました");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSendLine = async () => {
    if (!hasLineLinked) {
      toast.error("お客様のLINE連携がまだ完了していません（先に専用QRから連携してください）");
      return;
    }
    if (numericAmount <= 0) {
      toast.error("領収金額を1円以上で入力してください");
      return;
    }
    if (
      !window.confirm(
        `${recipientName.trim() || customerName}様のLINE宛に領収証PDF（¥${numericAmount.toLocaleString()} / ${proviso}）を送信してよろしいですか？`
      )
    ) {
      return;
    }

    setIsSending(true);
    try {
      const params = buildParams();
      const { pdfBlob, previewBlob } = await generateReceiptPdfAndPreview(params);

      // Supabase Storage (invoices バケットの receipts/ 配下) へアップロード
      const supabaseBrowser = createClient();
      const ym = (issueDate || "unknown").slice(0, 7);
      const ts = Date.now();
      const safeNo = receiptNumber.replace(/[^A-Za-z0-9_-]/g, "");
      const pdfPath = `receipts/${ym}/${safeNo}-${ts}.pdf`;
      const imgPath = `receipts/${ym}/${safeNo}-${ts}.jpg`;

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
        console.error("Receipt PDF upload error:", pdfUpload.error);
        toast.error(
          `領収証PDFの保存に失敗しました（${pdfUpload.error?.message || "Storageエラー"}）`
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
        toast.error("領収証PDFのURL取得に失敗しました");
        return;
      }

      const res = await sendTreatmentReceiptLine({
        treatmentId,
        recipientName: params.recipientName,
        receiptNumber: params.receiptNumber,
        issueDateLabel: params.issueDateLabel,
        amount: params.amount,
        proviso: params.proviso,
        pdfUrl,
        imageUrl,
      });

      if (res.success) {
        toast.success(`${params.recipientName}様へ領収証PDFをLINE送信しました！✨`);
        setIsOpen(false);
      } else {
        toast.error(res.error || "LINE送信に失敗しました");
      }
    } catch (err: any) {
      console.error("Send receipt LINE error:", err);
      toast.error(err?.message || "送信中にエラーが発生しました");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleOpen}
        className="h-7 px-2.5 text-[11px] font-black rounded-md border-[#144257]/30 text-[#144257] bg-white hover:bg-[#144257] hover:text-white transition-colors gap-1 shadow-2xs"
      >
        <Receipt className="w-3.5 h-3.5" />
        領収証PDF
      </Button>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-[880px] w-[96vw] p-0 overflow-hidden bg-white max-h-[92vh] flex flex-col">
          <DialogHeader className="bg-[#144257] text-white px-5 py-3.5 shrink-0">
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg font-black text-white">
              <Receipt className="w-5 h-5 text-[#C8B29B]" />
              領収証PDF発行（{customerName} 様）
            </DialogTitle>
          </DialogHeader>

          <div className="p-4 sm:p-5 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-12 gap-5 bg-slate-50/70">
            {/* 左：内容確認・編集フォーム */}
            <div className="md:col-span-5 space-y-3 bg-white p-4 rounded-2xl border border-gray-200 h-fit">
              <div className="text-xs font-black text-gray-800 border-b pb-2">
                記載内容の確認・編集
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-gray-500">お宛名（「様」は自動で付きます）</Label>
                <Input
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="例：佐藤 ひろし / 株式会社〇〇"
                  className="h-9 text-xs font-bold bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">領収金額（税込）</Label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-xs">
                      ¥
                    </span>
                    <Input
                      type="number"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      className="h-9 pl-6 text-xs font-black bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold text-gray-500">発行日</Label>
                  <Input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="h-9 text-xs font-bold bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-gray-500">但し書き</Label>
                <Input
                  value={proviso}
                  onChange={(e) => setProviso(e.target.value)}
                  placeholder="施術代として"
                  className="h-9 text-xs font-bold bg-white"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-gray-500">施術内容（明細欄）</Label>
                <Input
                  value={menuContent}
                  onChange={(e) => setMenuContent(e.target.value)}
                  placeholder="例：全身脱毛"
                  className="h-9 text-xs font-bold bg-white"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold text-gray-500">お支払い方法</Label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-white px-2.5 text-xs font-bold"
                >
                  <option value="クレジットカード">クレジットカード</option>
                  <option value="現金">現金</option>
                  <option value="せたぺい">せたぺい</option>
                  <option value="銀行振込">銀行振込</option>
                  <option value="その他">その他</option>
                </select>
              </div>

              <div className="text-[10px] font-bold text-gray-400 pt-1">
                領収証番号: <span className="font-mono">{receiptNumber}</span>
              </div>
            </div>

            {/* 右：実際のA4領収証プレビュー */}
            <div className="md:col-span-7 flex flex-col items-center">
              <div className="w-full flex items-center justify-between mb-2">
                <span className="text-[11px] font-black text-gray-500">
                  A4領収証 仕上がりプレビュー
                </span>
                {isRendering && (
                  <span className="text-[10px] font-bold text-gray-400 inline-flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    更新中...
                  </span>
                )}
              </div>

              <div className="w-full max-w-[420px] aspect-[210/297] bg-white rounded-md border border-gray-200 shadow-lg overflow-hidden flex items-center justify-center">
                {previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="領収証プレビュー"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-gray-400 text-xs font-bold">
                    <Loader2 className="w-6 h-6 animate-spin text-[#144257]" />
                    プレビューを生成中...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* フッターアクション */}
          <div className="px-4 py-3 bg-white border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-[11px] font-bold text-gray-400">
              {hasLineLinked
                ? "※お客様のLINEへ「PDFを開くボタン＋画像」で届きます"
                : "※LINE未連携のため、PDF保存のみ利用できます"}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDownloading}
                onClick={handleDownloadPdf}
                className="h-9 px-3 text-xs font-bold bg-white"
              >
                {isDownloading ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                )}
                PDFを保存
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSending || !hasLineLinked}
                onClick={handleSendLine}
                className={cn(
                  "h-9 px-4 text-xs font-black bg-[#06C755] hover:bg-[#05b34c] text-white shadow-sm",
                  !hasLineLinked && "opacity-40 cursor-not-allowed"
                )}
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    LINE送信中...
                  </>
                ) : (
                  <>
                    <MessageCircle className="w-3.5 h-3.5 mr-1.5 fill-current" />
                    LINEで領収証PDFを送る
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
