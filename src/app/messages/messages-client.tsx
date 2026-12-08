"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  MessageCircle,
  Search,
  RefreshCw,
  ArrowLeft,
  User,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LineChatPanel } from "@/components/line-chat-panel";
import { cn } from "@/lib/utils";

interface LineThread {
  line_user_id: string;
  customer_id: string | null;
  display_name: string;
  is_linked: boolean;
  last_message: string;
  last_direction: string;
  last_message_at: string;
  unread_count: number;
}

function formatThreadTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const nowJst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const isToday =
    jst.getUTCFullYear() === nowJst.getUTCFullYear() &&
    jst.getUTCMonth() === nowJst.getUTCMonth() &&
    jst.getUTCDate() === nowJst.getUTCDate();

  if (isToday) {
    return `${String(jst.getUTCHours()).padStart(2, "0")}:${String(
      jst.getUTCMinutes()
    ).padStart(2, "0")}`;
  }
  return `${jst.getUTCMonth() + 1}/${jst.getUTCDate()}`;
}

export function MessagesClient({
  initialLineUserId,
}: {
  initialLineUserId: string | null;
}) {
  const [threads, setThreads] = useState<LineThread[]>([]);
  const [selectedLineUserId, setSelectedLineUserId] = useState<string | null>(
    initialLineUserId
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  const fetchThreads = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const url = silent
        ? "/api/line/messages?mode=threads&bg=1"
        : "/api/line/messages?mode=threads";
      const res = await fetch(url, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success || data.skipped) return;

      setThreads(data.threads || []);
      setTableMissing(Boolean(data.tableMissing));
    } catch (err) {
      console.error("Failed to load threads:", err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchThreads();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchThreads(true);
      }
    }, 15000);
    const onFocus = () => fetchThreads(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetchThreads]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.display_name.toLowerCase().includes(q) ||
        t.last_message.toLowerCase().includes(q)
    );
  }, [threads, searchQuery]);

  const activeThread = useMemo(() => {
    if (!selectedLineUserId) return null;
    return (
      threads.find((t) => t.line_user_id === selectedLineUserId) || {
        line_user_id: selectedLineUserId,
        customer_id: null,
        display_name: "LINEユーザー",
        is_linked: false,
        last_message: "",
        last_direction: "incoming",
        last_message_at: new Date().toISOString(),
        unread_count: 0,
      }
    );
  }, [threads, selectedLineUserId]);

  const handleSelectThread = (uid: string) => {
    setSelectedLineUserId(uid);
    // 選んだ瞬間にローカル側の未読バッジをクリア
    setThreads((prev) =>
      prev.map((t) => (t.line_user_id === uid ? { ...t, unread_count: 0 } : t))
    );
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-50 p-3 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#06C755] text-white flex items-center justify-center shadow-xs">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900">
                LINEトーク
              </h1>
              <p className="text-[11px] font-bold text-gray-500">
                お客様とのLINE履歴確認・返信（カルテ画面とも自動連動）
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchThreads()}
            disabled={isRefreshing}
            className="bg-white font-bold text-xs"
          >
            <RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", isRefreshing && "animate-spin")} />
            更新
          </Button>
        </header>

        {tableMissing && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
            Supabase で <code>add_line_messages.sql</code> を実行すると、ここに全お客様とのLINEトーク一覧が表示されます。
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          {/* 左ペイン：トーク一覧 */}
          <div
            className={cn(
              "md:col-span-4 lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs",
              activeThread && "hidden md:block"
            )}
          >
            <div className="p-3 border-b border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="お名前・メッセージで検索"
                  className="pl-9 h-9 text-xs bg-slate-50 border-slate-200"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[65vh] overflow-y-auto">
              {isLoading ? (
                <div className="p-8 text-center text-slate-400 text-xs font-bold flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  読み込み中...
                </div>
              ) : filteredThreads.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <MessageCircle className="w-8 h-8 text-slate-200 mx-auto" />
                  <p className="text-xs font-bold text-slate-500">
                    トーク履歴はまだありません
                  </p>
                  <p className="text-[11px] text-slate-400">
                    LINEの受信・送信が発生するとここに一覧表示されます
                  </p>
                </div>
              ) : (
                filteredThreads.map((t) => {
                  const isSelected = t.line_user_id === selectedLineUserId;
                  return (
                    <button
                      key={t.line_user_id}
                      type="button"
                      onClick={() => handleSelectThread(t.line_user_id)}
                      className={cn(
                        "w-full text-left px-3.5 py-3 flex items-center gap-3 transition-colors hover:bg-slate-50",
                        isSelected && "bg-emerald-50/70"
                      )}
                    >
                      <div
                        className={cn(
                          "w-10 h-10 rounded-full font-black text-sm flex items-center justify-center shrink-0",
                          t.is_linked
                            ? "bg-[#253147] text-white"
                            : "bg-slate-200 text-slate-600"
                        )}
                      >
                        {t.display_name.charAt(0) || <User className="w-4 h-4" />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-black text-sm text-gray-900 truncate">
                              {t.display_name}
                            </span>
                            {!t.is_linked && (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1 py-0 h-4 border-amber-300 text-amber-700 bg-amber-50 shrink-0"
                              >
                                未連携
                              </Badge>
                            )}
                          </div>
                          <span className="text-[10px] font-bold text-slate-400 shrink-0 tabular-nums">
                            {formatThreadTime(t.last_message_at)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-slate-500 truncate">
                            {t.last_direction === "outgoing" ? "送信: " : ""}
                            {t.last_message}
                          </p>
                          {t.unread_count > 0 && (
                            <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#06C755] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                              {t.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 右ペイン：選択中のトーク画面 */}
          <div
            className={cn(
              "md:col-span-8 lg:col-span-8 space-y-2.5",
              !activeThread && "hidden md:block"
            )}
          >
            {activeThread ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedLineUserId(null)}
                    className="md:hidden text-xs font-bold text-slate-600 px-2"
                  >
                    <ArrowLeft className="w-4 h-4 mr-1" />
                    一覧へ戻る
                  </Button>

                  {activeThread.customer_id ? (
                    <Link
                      href={`/customers/${activeThread.customer_id}`}
                      className="ml-auto inline-flex items-center gap-1.5 text-xs font-black text-[var(--salon-purple)] hover:underline bg-white px-3 py-1.5 rounded-lg border border-purple-200 shadow-2xs"
                    >
                      <User className="w-3.5 h-3.5" />
                      顧客詳細・カルテを見る
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  ) : (
                    <span className="ml-auto text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                      ※顧客未連携のLINEユーザーです（そのまま返信は可能）
                    </span>
                  )}
                </div>

                <LineChatPanel
                  customerId={activeThread.customer_id}
                  lineUserId={activeThread.line_user_id}
                  customerName={activeThread.display_name}
                  collapsible={false}
                  defaultOpen={true}
                  heightClass="h-[58vh]"
                  onMessageSent={() => fetchThreads(true)}
                />
              </>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2 shadow-xs">
                <div className="w-12 h-12 rounded-full bg-[#06C755]/10 text-[#06C755] flex items-center justify-center mx-auto">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <p className="text-sm font-black text-gray-800">
                  左の一覧からお客様を選んでトークを表示
                </p>
                <p className="text-xs text-slate-400">
                  各カルテ画面・顧客詳細画面から直接トークを確認・返信することもできます
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
