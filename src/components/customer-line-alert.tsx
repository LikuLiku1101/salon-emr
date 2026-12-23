"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  QrCode,
  Copy,
  Check,
  RefreshCw,
  MessageCircle,
  CheckCircle2,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LineLinkRequestDialog } from "@/components/line-link-request-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export function CustomerLineAlert({
  customerId,
  customerName,
  lineUserId,
}: {
  customerId: string;
  customerName: string;
  lineUserId?: string | null;
}) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isLinkRequestOpen, setIsLinkRequestOpen] = useState(false);
  const [origin, setOrigin] = useState("https://salon-emr.vercel.app");
  const [copied, setCopied] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  if (lineUserId) {
    return null;
  }

  const joinUrl = `${origin}/join?cid=${encodeURIComponent(customerId)}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=10&data=${encodeURIComponent(
    joinUrl
  )}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      toast.success(`${customerName}様 専用のLINE連携URLをコピーしました！`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("URLのコピーに失敗しました");
    }
  };

  const handleRefreshCheck = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => {
      setIsRefreshing(false);
      toast.info("最新の連携状態を確認しました");
    }, 600);
  };

  return (
    <>
      {/* 大きく目立つ LINE未連携 アナウンスバナー */}
      <div className="rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-50 via-amber-50 to-orange-50 p-4 sm:p-5 shadow-md shadow-red-100/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-red-500 text-white flex items-center justify-center shrink-0 shadow-sm animate-pulse">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base sm:text-lg font-black text-red-700 tracking-tight">
                LINE未連携のお客様です！
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-600 text-white">
                要対応
              </span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-red-900/80 leading-snug">
              ご来店時に下のボタンから <strong className="text-red-950">{customerName}様 専用QRコード</strong> を表示し、スマホで読み取ってもらってください（お名前入力不要・1タップで連携完了）。
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 sm:ml-2">
          <Button
            type="button"
            onClick={() => setIsLinkRequestOpen(true)}
            className="w-full sm:w-auto h-12 px-4 bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white font-black text-sm rounded-xl shadow-md gap-2 active:scale-95 transition-all"
          >
            <Send className="w-4 h-4" />
            LINE連携お願い
          </Button>
          <Button
            type="button"
            onClick={() => setIsOpen(true)}
            className="w-full sm:w-auto h-12 px-5 bg-[#06C755] hover:bg-[#05b34c] text-white font-black text-sm rounded-xl shadow-md shadow-emerald-600/20 gap-2 active:scale-95 transition-all"
          >
            <QrCode className="w-5 h-5" />
            専用QRを表示して連携
          </Button>
        </div>
      </div>

      {/* 未連携のお客様へ専用URL付き「LINE連携のお願い」送信確認ポップアップ */}
      <LineLinkRequestDialog
        open={isLinkRequestOpen}
        onOpenChange={setIsLinkRequestOpen}
        fixedCustomer={{ id: customerId, name: customerName }}
      />

      {/* 顧客専用 LINE連携 QRコードモーダル */}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md w-[94vw] rounded-3xl p-5 sm:p-6 bg-white">
          <DialogHeader className="text-center space-y-1.5">
            <div className="mx-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-[#06C755] text-xs font-black">
              <MessageCircle className="w-3.5 h-3.5 fill-current" />
              お客様専用 LINE連携
            </div>
            <DialogTitle className="text-xl sm:text-2xl font-black text-gray-900 text-center">
              {customerName} 様 専用QR
            </DialogTitle>
            <DialogDescription className="text-xs font-bold text-gray-500 text-center leading-relaxed">
              お客様のスマホカメラで読み取り、画面の
              <strong className="text-gray-800">「LINE連携を完了する」</strong>
              を押してもらってください。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center space-y-4 py-2">
            <div className="p-4 bg-white rounded-2xl border-4 border-[#06C755]/25 shadow-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrUrl}
                alt={`${customerName}様 専用LINE連携QRコード`}
                className="w-56 h-56 sm:w-64 sm:h-64"
              />
            </div>

            <div className="w-full p-2.5 bg-slate-50 rounded-xl border border-gray-200 text-[11px] font-mono text-gray-500 break-all select-all text-center">
              {joinUrl}
            </div>

            <div className="grid grid-cols-2 gap-2.5 w-full">
              <Button
                type="button"
                onClick={handleCopy}
                className="h-11 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs rounded-xl gap-1.5"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copied ? "コピー完了" : "専用URLをコピー"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleRefreshCheck}
                disabled={isRefreshing}
                className="h-11 font-black text-xs rounded-xl gap-1.5 bg-white"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`}
                />
                連携完了を確認
              </Button>
            </div>

            <p className="text-[11px] font-bold text-gray-400 text-center flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              お名前のゆらぎや重複登録なしで、このカルテへ確実に紐づきます
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
