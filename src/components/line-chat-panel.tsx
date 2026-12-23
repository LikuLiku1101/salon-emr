"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  MessageCircle,
  Send,
  RefreshCw,
  ImagePlus,
  Loader2,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ExternalLink,
  FileText,
  X,
  History,
  Calendar,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LoadingLink } from "@/components/loading-link";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";
import { dispatchUnreadSync } from "@/lib/app-badge";

export interface LineChatMessage {
  id: string;
  line_user_id: string;
  customer_id: string | null;
  direction: "incoming" | "outgoing";
  message_type: string;
  content: string | null;
  media_url: string | null;
  sender_name: string | null;
  sender_staff_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ChatTreatmentBrief {
  id: string;
  visitDate: string;
  visitTime: string | null;
  content: string;
  staffName: string | null;
}

interface CachedChatData {
  lineUserId: string | null;
  customerId: string | null;
  messages: LineChatMessage[];
  lastTreatment: ChatTreatmentBrief | null;
  nextTreatment: ChatTreatmentBrief | null;
}

// スレッド切替時の体感待ち時間を 0ms にするクライアント側メモリキャッシュ
const chatMemoryCache = new Map<string, CachedChatData>();

interface LineChatPanelProps {
  customerId?: string | null;
  lineUserId?: string | null;
  customerName: string;
  /** 折りたたみ可能にするか（カルテ編集画面など） */
  collapsible?: boolean;
  /** 初期状態で開いておくか */
  defaultOpen?: boolean;
  /** トークエリアの高さクラス */
  heightClass?: string;
  /** 上部に直近・次回施術バーを表示するか（デフォルト true） */
  showTreatmentBar?: boolean;
  /** 未読件数が変わった時のコールバック */
  onUnreadChange?: (count: number) => void;
  /** メッセージ送信成功時のコールバック */
  onMessageSent?: () => void;
  /** 外部からの再取得トリガー（値が変わると最新メッセージを取得） */
  refreshTrigger?: number;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function toJstParts(iso: string) {
  const d = new Date(iso);
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const dow = WEEKDAYS[jst.getUTCDay()];
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return {
    dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    dateLabel: `${year}年${month}月${day}日(${dow})`,
    timeLabel: `${hh}:${mm}`,
  };
}

function formatBriefDate(dateStr: string, timeStr: string | null) {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const dow = WEEKDAYS[dt.getDay()];
  return `${parts[1]}/${parts[2]}(${dow})${timeStr ? ` ${timeStr}` : ""}`;
}

export function LineChatPanel({
  customerId,
  lineUserId: initialLineUserId,
  customerName,
  collapsible = false,
  defaultOpen = true,
  heightClass = "h-[420px]",
  showTreatmentBar = true,
  onUnreadChange,
  onMessageSent,
  refreshTrigger,
}: LineChatPanelProps) {
  const cacheKey = initialLineUserId || customerId || "";
  const initialCached = cacheKey ? chatMemoryCache.get(cacheKey) : undefined;

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [messages, setMessages] = useState<LineChatMessage[]>(
    initialCached?.messages || []
  );
  const [resolvedLineUserId, setResolvedLineUserId] = useState<string | null>(
    initialCached?.lineUserId ?? initialLineUserId ?? null
  );
  const [resolvedCustomerId, setResolvedCustomerId] = useState<string | null>(
    initialCached?.customerId ?? customerId ?? null
  );
  const [lastTreatment, setLastTreatment] = useState<ChatTreatmentBrief | null>(
    initialCached?.lastTreatment ?? null
  );
  const [nextTreatment, setNextTreatment] = useState<ChatTreatmentBrief | null>(
    initialCached?.nextTreatment ?? null
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [tableMissing, setTableMissing] = useState(false);
  const [isLoading, setIsLoading] = useState(!initialCached);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastCountRef = useRef(initialCached?.messages.length || 0);

  // 入力量に応じて3段〜最大6段まで自動で高さを調整
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 76), 156);
    el.style.height = `${nextHeight}px`;
  }, [inputText, isOpen]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  const fetchMessages = useCallback(
    async (opts?: { silent?: boolean; markRead?: boolean }) => {
      if (!customerId && !initialLineUserId) {
        setIsLoading(false);
        return;
      }
      if (!opts?.silent) setIsRefreshing(true);

      try {
        const params = new URLSearchParams();
        if (customerId) params.set("customerId", customerId);
        if (initialLineUserId) params.set("lineUserId", initialLineUserId);
        if (opts?.markRead) params.set("markRead", "1");
        if (opts?.silent) params.set("bg", "1");

        const res = await fetch(`/api/line/messages?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.success || data.skipped) return;

        const nextLineUserId = data.lineUserId || null;
        const nextCustomerId = data.customer?.id || customerId || null;
        const nextMessages: LineChatMessage[] = data.messages || [];
        const nextLast: ChatTreatmentBrief | null = data.lastTreatment ?? null;
        const nextUpcoming: ChatTreatmentBrief | null = data.nextTreatment ?? null;

        setResolvedLineUserId(nextLineUserId);
        setResolvedCustomerId(nextCustomerId);
        setLastTreatment(nextLast);
        setNextTreatment(nextUpcoming);
        setTableMissing(Boolean(data.tableMissing));
        setMessages(nextMessages);

        const key = nextLineUserId || nextCustomerId || "";
        if (key) {
          chatMemoryCache.set(key, {
            lineUserId: nextLineUserId,
            customerId: nextCustomerId,
            messages: nextMessages,
            lastTreatment: nextLast,
            nextTreatment: nextUpcoming,
          });
        }

        const nextUnread = Number(data.unreadCount || 0);
        setUnreadCount(nextUnread);
        onUnreadChange?.(nextUnread);

        if (typeof data.totalUnread === "number") {
          dispatchUnreadSync(data.totalUnread);
        }

        if (nextMessages.length > lastCountRef.current) {
          const wasEmpty = lastCountRef.current === 0;
          lastCountRef.current = nextMessages.length;
          setTimeout(() => scrollToBottom(!wasEmpty), 40);
        }
      } catch (err) {
        console.error("Failed to fetch LINE messages:", err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [customerId, initialLineUserId, onUnreadChange, scrollToBottom]
  );

  // URLハッシュ #line-chat でアクセスされた時は自動で開いてスクロール
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#line-chat") {
      setIsOpen(true);
      setTimeout(() => {
        document.getElementById("line-chat")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 150);
    }
  }, []);

  // 相手が変わったらキャッシュを即時反映し、裏で最新を取得
  useEffect(() => {
    const key = initialLineUserId || customerId || "";
    const cached = key ? chatMemoryCache.get(key) : undefined;
    if (cached) {
      setResolvedLineUserId(cached.lineUserId);
      setResolvedCustomerId(cached.customerId);
      setMessages(cached.messages);
      setLastTreatment(cached.lastTreatment);
      setNextTreatment(cached.nextTreatment);
      setIsLoading(false);
      lastCountRef.current = cached.messages.length;
      setTimeout(() => scrollToBottom(false), 30);
    } else {
      setResolvedLineUserId(initialLineUserId || null);
      setResolvedCustomerId(customerId || null);
      setMessages([]);
      setLastTreatment(null);
      setNextTreatment(null);
      setIsLoading(true);
      lastCountRef.current = 0;
    }

    fetchMessages({ silent: Boolean(cached), markRead: isOpen });
  }, [customerId, initialLineUserId]);

  useEffect(() => {
    if (typeof refreshTrigger === "number" && refreshTrigger > 0) {
      fetchMessages({ silent: true, markRead: isOpen });
    }
  }, [refreshTrigger]);

  // 折りたたみを開いた瞬間に既読化＆下端スクロール
  useEffect(() => {
    if (isOpen) {
      fetchMessages({ silent: true, markRead: true });
      setTimeout(() => scrollToBottom(false), 60);
    }
  }, [isOpen, fetchMessages, scrollToBottom]);

  // 開いている間は15秒ごとに自動ポーリング + ウィンドウ復帰時に即時取得
  useEffect(() => {
    if (!resolvedLineUserId) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchMessages({ silent: true, markRead: isOpen });
      }
    }, 15000);

    const onFocus = () => fetchMessages({ silent: true, markRead: isOpen });
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [resolvedLineUserId, isOpen, fetchMessages]);

  const handleSendText = async () => {
    const trimmed = inputText.trim();
    if (!trimmed || isSending) return;

    // 体感0秒化：送信ボタンを押した瞬間に吹き出しを即表示＆入力欄をクリア
    const optimisticId = `optimistic-${Date.now()}`;
    const optimisticMessage: LineChatMessage = {
      id: optimisticId,
      line_user_id: resolvedLineUserId || "",
      customer_id: resolvedCustomerId,
      direction: "outgoing",
      message_type: "text",
      content: trimmed,
      media_url: null,
      sender_name: "送信中...",
      sender_staff_id: null,
      is_read: true,
      created_at: new Date().toISOString(),
    };

    setInputText("");
    setMessages((prev) => {
      const next = [...prev, optimisticMessage];
      lastCountRef.current = next.length;
      return next;
    });
    setTimeout(() => scrollToBottom(true), 20);

    setIsSending(true);
    try {
      const res = await fetch("/api/line/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: resolvedCustomerId,
          lineUserId: resolvedLineUserId,
          text: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        // 送信失敗時は仮吹き出しを取り消して入力内容を復元
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setInputText((curr) => (curr ? curr : trimmed));
        toast.error(data.error || "LINE送信に失敗しました");
        return;
      }

      if (typeof data.totalUnread === "number") {
        dispatchUnreadSync(data.totalUnread);
      }
      await fetchMessages({ silent: true, markRead: true });
      setTimeout(() => scrollToBottom(true), 40);
      onMessageSent?.();
    } catch (err) {
      console.error("handleSendText error:", err);
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInputText((curr) => (curr ? curr : trimmed));
      toast.error("送信中にエラーが発生しました");
    } finally {
      setIsSending(false);
    }
  };

  const handleSendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !resolvedLineUserId) return;
    e.target.value = "";

    setIsUploadingImage(true);
    try {
      const supabase = createClient();
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeUid = resolvedLineUserId.replace(/[^A-Za-z0-9_-]/g, "");
      const path = `outgoing/${safeUid}/${Date.now()}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("line-media")
        .upload(path, file, {
          contentType: file.type || "image/jpeg",
          upsert: false,
        });

      if (upErr) {
        toast.error(`画像アップロードに失敗しました（${upErr.message}）`);
        return;
      }

      const { data: urlData } = supabase.storage
        .from("line-media")
        .getPublicUrl(path);
      const imageUrl = urlData?.publicUrl;

      if (!imageUrl) {
        toast.error("画像URLの取得に失敗しました");
        return;
      }

      const res = await fetch("/api/line/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: resolvedCustomerId,
          lineUserId: resolvedLineUserId,
          imageUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "画像送信に失敗しました");
        return;
      }

      toast.success("画像をLINEで送信しました");
      if (typeof data.totalUnread === "number") {
        dispatchUnreadSync(data.totalUnread);
      }
      await fetchMessages({ silent: true, markRead: true });
      setTimeout(() => scrollToBottom(true), 60);
      onMessageSent?.();
    } catch (err) {
      console.error("handleSendImage error:", err);
      toast.error("画像送信中にエラーが発生しました");
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleMarkResolved = async () => {
    if ((!resolvedLineUserId && !resolvedCustomerId) || isResolving) return;
    setIsResolving(true);
    try {
      const res = await fetch("/api/line/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resolve",
          customerId: resolvedCustomerId,
          lineUserId: resolvedLineUserId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "対応済みの更新に失敗しました");
        return;
      }
      if (typeof data.totalUnread === "number") {
        dispatchUnreadSync(data.totalUnread);
      }
      toast.success("対応済みにしました（未返信リマインドを停止しました）");
      await fetchMessages({ silent: true, markRead: true });
      onMessageSent?.();
    } catch (err) {
      console.error("Failed to mark resolved:", err);
      toast.error("対応済みの更新中にエラーが発生しました");
    } finally {
      setIsResolving(false);
    }
  };

  const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const needsReply = latestMessage?.direction === "incoming";
  const unansweredHours =
    needsReply && latestMessage?.created_at
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(latestMessage.created_at).getTime()) /
              (60 * 60 * 1000)
          )
        )
      : 0;
  const isOverdue12h = needsReply && unansweredHours >= 12;

  const initialChar = (customerName || "様").trim().charAt(0) || "L";
  const displayNameWithHonorific = `${customerName}${
    customerName.includes("未連携") ? "" : " 様"
  }`;

  return (
    <div
      id="line-chat"
      className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-white"
    >
      {/* LINE風ヘッダー */}
      <div
        className={cn(
          "bg-[#253147] text-white px-4 py-3 flex items-center justify-between gap-2",
          collapsible && "cursor-pointer select-none"
        )}
        onClick={collapsible ? () => setIsOpen((v) => !v) : undefined}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#06C755] flex items-center justify-center shrink-0 shadow-xs">
            <MessageCircle className="w-4 h-4 text-white fill-white/20" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {resolvedCustomerId ? (
                <span
                  onClick={(e) => e.stopPropagation()}
                  title="お客様の個人ページを開く"
                  className="min-w-0"
                >
                  <LoadingLink
                    href={`/customers/${resolvedCustomerId}`}
                    className="font-black text-sm truncate inline-flex items-center gap-0.5 text-white hover:text-emerald-300 hover:underline underline-offset-2 transition-colors"
                  >
                    <span className="truncate">{displayNameWithHonorific}</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  </LoadingLink>
                </span>
              ) : (
                <span className="font-black text-sm truncate">
                  {displayNameWithHonorific} のLINEトーク
                </span>
              )}
              {unreadCount > 0 && (
                <Badge className="bg-[#06C755] hover:bg-[#06C755] text-white border-0 text-[10px] font-black px-1.5 py-0 h-5">
                  未読 {unreadCount}
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-slate-300 font-medium truncate">
              {resolvedLineUserId
                ? resolvedCustomerId
                  ? `名前タップで個人カルテへ ／ メッセージ ${messages.length}件`
                  : `メッセージ ${messages.length}件 ／ ここから直接返信できます`
                : "LINE未連携（連携後にトーク履歴と返信が利用できます）"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {resolvedLineUserId && isOpen && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fetchMessages({ markRead: true });
              }}
              disabled={isRefreshing}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              title="最新メッセージを取得"
            >
              <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} />
            </button>
          )}
          {collapsible && (
            <div className="p-1 text-slate-300">
              {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          )}
        </div>
      </div>

      {/* 直近の施術 ＆ 次回予約 バー（顧客紐付け済み＆開いている時） */}
      {isOpen && showTreatmentBar && resolvedCustomerId && (
        <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
          {/* 直近の施術 */}
          {lastTreatment ? (
            <LoadingLink
              href={`/treatments/${lastTreatment.id}`}
              className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 hover:border-[var(--salon-purple)]/50 transition-colors min-w-0"
            >
              <History className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-black text-slate-500 shrink-0">前回</span>
              <span className="font-black text-slate-800 shrink-0 tabular-nums">
                {formatBriefDate(lastTreatment.visitDate, null)}
              </span>
              <span className="text-slate-600 font-bold truncate">
                {lastTreatment.content}
                {lastTreatment.staffName ? `（${lastTreatment.staffName}）` : ""}
              </span>
            </LoadingLink>
          ) : (
            <div className="flex items-center gap-1.5 bg-white/70 border border-slate-200/70 rounded-lg px-2.5 py-1.5 text-slate-400">
              <History className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold">前回施術：履歴なし</span>
            </div>
          )}

          {/* 次回の施術・予約 */}
          {nextTreatment ? (
            <LoadingLink
              href={`/treatments/${nextTreatment.id}`}
              className="flex items-center gap-1.5 bg-purple-50/70 border border-purple-200 rounded-lg px-2.5 py-1.5 hover:bg-purple-50 transition-colors min-w-0"
            >
              <Calendar className="w-3.5 h-3.5 text-[var(--salon-purple)] shrink-0" />
              <span className="font-black text-[var(--salon-purple)] shrink-0">次回</span>
              <span className="font-black text-slate-900 shrink-0 tabular-nums">
                {formatBriefDate(nextTreatment.visitDate, nextTreatment.visitTime)}
              </span>
              <span className="text-slate-700 font-bold truncate">
                {nextTreatment.content}
              </span>
            </LoadingLink>
          ) : (
            <div className="flex items-center gap-1.5 bg-white/70 border border-slate-200/70 rounded-lg px-2.5 py-1.5 text-slate-400">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold">次回予約：未定</span>
            </div>
          )}
        </div>
      )}

      {/* トーク本体 */}
      {isOpen && (
        <>
          {!resolvedLineUserId ? (
            <div className="bg-[#8CABD9]/20 p-6 text-center space-y-1.5">
              <MessageCircle className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                このお客様はまだLINE連携されていません
              </p>
              <p className="text-[11px] text-slate-400">
                専用QRコードまたはLINE登録URLから連携いただくと、ここにトーク履歴が表示されます。
              </p>
            </div>
          ) : (
            <>
              {/* トーク背景（LINEカラー） */}
              <div
                ref={scrollRef}
                className={cn(
                  "bg-[#8CABD9] overflow-y-auto px-3 sm:px-4 py-4 space-y-2.5",
                  heightClass
                )}
              >
                {tableMissing && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 text-xs font-bold text-center">
                    LINEトーク用テーブル（line_messages）がまだ作成されていません。SupabaseでSQLを実行すると履歴が表示されます。
                  </div>
                )}

                {isLoading ? (
                  <div className="h-full flex items-center justify-center text-white/90 gap-2 text-xs font-bold">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    トーク履歴を読み込み中...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4">
                    <div className="bg-black/20 text-white text-xs font-bold px-4 py-2 rounded-full">
                      まだトーク履歴がありません
                    </div>
                    <p className="text-[11px] text-white/85 mt-2 font-medium">
                      お客様からのLINE受信や、こちらからの送信メッセージがここに表示されます
                    </p>
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const curr = toJstParts(msg.created_at);
                    const prev = idx > 0 ? toJstParts(messages[idx - 1].created_at) : null;
                    const showDateDivider = !prev || prev.dateKey !== curr.dateKey;
                    const isOutgoing = msg.direction === "outgoing";
                    const isResolvedMarker = msg.message_type === "resolved";
                    const isSticker = msg.message_type === "sticker" && Boolean(msg.media_url);
                    const isImage = msg.message_type === "image" && Boolean(msg.media_url);
                    const isFlexPdf = msg.message_type === "flex" && Boolean(msg.media_url);

                    return (
                      <div key={msg.id} className="space-y-2">
                        {showDateDivider && (
                          <div className="flex justify-center my-2">
                            <span className="bg-black/25 text-white text-[10px] font-bold px-3 py-0.5 rounded-full">
                              {curr.dateLabel}
                            </span>
                          </div>
                        )}

                        {isResolvedMarker ? (
                          <div className="flex justify-center my-1.5">
                            <span className="inline-flex items-center gap-1 bg-white/85 text-emerald-700 border border-emerald-200/80 text-[10px] font-bold px-3 py-1 rounded-full shadow-2xs">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              {msg.sender_name || "スタッフ"} が対応済みにしました（{curr.timeLabel}）
                            </span>
                          </div>
                        ) : isOutgoing ? (
                          /* 店舗・スタッフ側（右・LINEグリーン） */
                          <div className="flex flex-col items-end">
                            {msg.sender_name && (
                              <span className="text-[10px] font-bold text-slate-800/75 mr-1.5 mb-0.5">
                                {msg.sender_name}
                              </span>
                            )}
                            <div className="flex items-end justify-end gap-1.5 max-w-[85%] sm:max-w-[75%]">
                              <span className="text-[10px] font-bold text-slate-800/75 shrink-0 pb-0.5 tabular-nums">
                                {curr.timeLabel}
                              </span>

                              {isImage ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewImageUrl(msg.media_url!)}
                                  className="rounded-2xl overflow-hidden shadow-xs border border-white/40 bg-white max-w-[210px] hover:opacity-95 transition-opacity"
                                >
                                  <img
                                    src={msg.media_url!}
                                    alt="送信画像"
                                    className="w-full h-auto max-h-60 object-cover"
                                  />
                                </button>
                              ) : isFlexPdf ? (
                                <div className="bg-[#8DE055] text-gray-900 rounded-2xl rounded-tr-sm px-3.5 py-2.5 shadow-xs text-[13px] leading-relaxed space-y-2">
                                  <div className="whitespace-pre-wrap break-words font-medium">
                                    {msg.content}
                                  </div>
                                  <a
                                    href={msg.media_url!}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 bg-white/90 hover:bg-white text-[#144257] font-black text-xs px-3 py-1.5 rounded-lg transition-colors"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    PDFを開く
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              ) : (
                                <div className="bg-[#8DE055] text-gray-900 rounded-2xl rounded-tr-sm px-3.5 py-2 shadow-xs text-[13px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                                  {msg.content}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          /* お客様側（左・白） */
                          <div className="flex items-start gap-2 max-w-[88%] sm:max-w-[78%]">
                            <div className="w-8 h-8 rounded-full bg-white text-[#253147] font-black text-xs flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                              {initialChar}
                            </div>
                            <div className="flex items-end gap-1.5 min-w-0">
                              {isSticker ? (
                                <img
                                  src={msg.media_url!}
                                  alt="スタンプ"
                                  className="w-24 h-24 object-contain"
                                />
                              ) : isImage ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewImageUrl(msg.media_url!)}
                                  className="rounded-2xl overflow-hidden shadow-xs border border-white/60 bg-white max-w-[210px] hover:opacity-95 transition-opacity"
                                >
                                  <img
                                    src={msg.media_url!}
                                    alt="受信画像"
                                    className="w-full h-auto max-h-60 object-cover"
                                  />
                                </button>
                              ) : (
                                <div className="bg-white text-gray-900 rounded-2xl rounded-tl-sm px-3.5 py-2 shadow-xs text-[13px] leading-relaxed whitespace-pre-wrap break-words font-medium">
                                  {msg.content}
                                </div>
                              )}

                              <span className="text-[10px] font-bold text-slate-800/75 shrink-0 pb-0.5 tabular-nums">
                                {curr.timeLabel}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* 未返信時の「対応済み（返信不要）」バー */}
              {needsReply && (
                <div
                  className={cn(
                    "px-3 py-2 border-t flex items-center justify-between gap-2 text-xs",
                    isOverdue12h
                      ? "bg-orange-50 border-orange-200 text-orange-800"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0 font-bold text-[11px]">
                    {isOverdue12h ? (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                        <span className="truncate">
                          未返信（{unansweredHours}時間経過・リマインド対象）
                        </span>
                      </>
                    ) : (
                      <span className="truncate">
                        返信不要のメッセージ（了解・スタンプ等）の場合は対応済みにできます
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isResolving || isSending}
                    onClick={handleMarkResolved}
                    className="h-7 px-2.5 text-[11px] font-black bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 shrink-0"
                  >
                    {isResolving ? (
                      <Loader2 className="w-3 h-3 animate-spin mr-1" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    )}
                    対応済み
                  </Button>
                </div>
              )}

              {/* 入力フッター（LINE風） */}
              <div className="bg-white border-t border-slate-200 px-3 py-2.5 flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleSendImage}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingImage || isSending}
                  className="h-9 w-9 rounded-full flex items-center justify-center text-slate-500 hover:text-[#06C755] hover:bg-slate-100 transition-colors shrink-0 disabled:opacity-50"
                  title="画像を送信"
                >
                  {isUploadingImage ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-5 h-5" />
                  )}
                </button>

                <textarea
                  ref={textareaRef}
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      handleSendText();
                    }
                  }}
                  placeholder="メッセージを入力...（送信ボタンで即送信）"
                  className="flex-1 resize-none rounded-2xl bg-slate-100 border border-slate-200 px-3.5 py-2 text-sm leading-relaxed text-gray-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#06C755]/40 focus:bg-white min-h-[76px] max-h-[156px] overflow-y-auto"
                />

                <Button
                  type="button"
                  size="icon"
                  onClick={handleSendText}
                  disabled={isSending || !inputText.trim()}
                  className="h-9 w-9 rounded-full bg-[#06C755] hover:bg-[#05b34c] text-white shrink-0 shadow-xs disabled:opacity-40"
                  title="LINEを送信"
                >
                  {isSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {/* 画像拡大モーダル */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 bg-white/20 hover:bg-white/30 text-white rounded-full p-2"
            title="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt="拡大表示"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] object-contain rounded-lg shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
