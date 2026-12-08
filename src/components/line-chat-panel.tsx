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
  ExternalLink,
  FileText,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";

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
  /** 未読件数が変わった時のコールバック */
  onUnreadChange?: (count: number) => void;
  /** メッセージ送信成功時のコールバック */
  onMessageSent?: () => void;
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

export function LineChatPanel({
  customerId,
  lineUserId: initialLineUserId,
  customerName,
  collapsible = false,
  defaultOpen = true,
  heightClass = "h-[420px]",
  onUnreadChange,
  onMessageSent,
}: LineChatPanelProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [messages, setMessages] = useState<LineChatMessage[]>([]);
  const [resolvedLineUserId, setResolvedLineUserId] = useState<string | null>(
    initialLineUserId || null
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [tableMissing, setTableMissing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCountRef = useRef(0);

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

        setResolvedLineUserId(data.lineUserId || null);
        setTableMissing(Boolean(data.tableMissing));

        const nextMessages: LineChatMessage[] = data.messages || [];
        setMessages(nextMessages);

        const nextUnread = Number(data.unreadCount || 0);
        setUnreadCount(nextUnread);
        onUnreadChange?.(nextUnread);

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

  // 初期読み込み（開いている場合は既読にする）
  useEffect(() => {
    lastCountRef.current = 0;
    fetchMessages({ markRead: isOpen });
  }, [customerId, initialLineUserId]);

  // 折りたたみを開いた瞬間に既読化＆下端スクロール
  useEffect(() => {
    if (isOpen) {
      fetchMessages({ silent: true, markRead: true });
      setTimeout(() => scrollToBottom(false), 60);
    }
  }, [isOpen, fetchMessages, scrollToBottom]);

  // 開いている間は10秒ごとに自動ポーリング + ウィンドウ復帰時に即時取得
  useEffect(() => {
    if (!resolvedLineUserId) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchMessages({ silent: true, markRead: isOpen });
      }
    }, 10000);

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

    setIsSending(true);
    try {
      const res = await fetch("/api/line/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          lineUserId: resolvedLineUserId,
          text: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "LINE送信に失敗しました");
        return;
      }

      setInputText("");
      await fetchMessages({ silent: true, markRead: true });
      setTimeout(() => scrollToBottom(true), 60);
      onMessageSent?.();
    } catch (err) {
      console.error("handleSendText error:", err);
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
          customerId,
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

  const initialChar = (customerName || "様").trim().charAt(0) || "L";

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
              <span className="font-black text-sm truncate">
                {customerName}
                {customerName.includes("未連携") ? "" : " 様"} のLINEトーク
              </span>
              {unreadCount > 0 && (
                <Badge className="bg-[#06C755] hover:bg-[#06C755] text-white border-0 text-[10px] font-black px-1.5 py-0 h-5">
                  未読 {unreadCount}
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-slate-300 font-medium truncate">
              {resolvedLineUserId
                ? `メッセージ ${messages.length}件 ／ ここから直接返信できます`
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

                        {isOutgoing ? (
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
                  rows={1}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    // PCでは Ctrl+Enter / Cmd+Enter で送信（日本語IME確定のEnter誤送信防止）
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      handleSendText();
                    }
                  }}
                  placeholder="メッセージを入力...（送信ボタンで即送信）"
                  className="flex-1 resize-none rounded-2xl bg-slate-100 border border-slate-200 px-3.5 py-2 text-sm text-gray-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#06C755]/40 focus:bg-white max-h-28 min-h-[38px]"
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
