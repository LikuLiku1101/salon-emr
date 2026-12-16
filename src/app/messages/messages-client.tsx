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
  Trash2,
  Ban,
  ShieldCheck,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LineChatPanel } from "@/components/line-chat-panel";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface LineThread {
  line_user_id: string;
  customer_id: string | null;
  display_name: string;
  is_linked: boolean;
  last_message: string;
  last_direction: string;
  last_message_at: string;
  unread_count: number;
  needs_reply?: boolean;
  unanswered_hours?: number | null;
}

interface BlockedLineUser {
  line_user_id: string;
  display_name: string;
  blocked_at: string;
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
  initialThreads = [],
  initialBlockedUsers = [],
  initialTableMissing = false,
}: {
  initialLineUserId: string | null;
  initialThreads?: LineThread[];
  initialBlockedUsers?: BlockedLineUser[];
  initialTableMissing?: boolean;
}) {
  const [threads, setThreads] = useState<LineThread[]>(initialThreads);
  const [blockedUsers, setBlockedUsers] = useState<BlockedLineUser[]>(initialBlockedUsers);
  const [showBlockedList, setShowBlockedList] = useState(false);
  const [selectedLineUserId, setSelectedLineUserId] = useState<string | null>(
    initialLineUserId
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(initialThreads.length === 0 && !initialTableMissing);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(initialTableMissing);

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
      setBlockedUsers(data.blockedUsers || []);
      setTableMissing(Boolean(data.tableMissing));
    } catch (err) {
      console.error("Failed to load threads:", err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // 初期データがSSRで渡されている場合は即座にポーリング待機へ（重複初回fetchを削減）
    if (initialThreads.length === 0) {
      fetchThreads(true);
    } else {
      setIsLoading(false);
    }
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchThreads(true);
      }
    }, 20000);
    const onFocus = () => fetchThreads(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetchThreads, initialThreads.length]);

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

  const handleDeleteOrBlock = async (
    lineUserId: string,
    displayName: string,
    mode: "delete" | "block"
  ) => {
    const confirmMsg =
      mode === "block"
        ? `「${displayName}」のトーク履歴を削除し、今後アプリ側でも受信・プッシュ通知をブロックしますか？\n（※営業LINE対策に便利です。あとから解除もできます）`
        : `「${displayName}」のトーク履歴をアプリから削除しますか？\n（※顧客データ本体は削除されません）`;

    if (!window.confirm(confirmMsg)) return;

    setIsDeletingId(lineUserId);
    try {
      const res = await fetch("/api/line/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineUserId, mode, displayName }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "操作に失敗しました");
        return;
      }

      setThreads((prev) => prev.filter((t) => t.line_user_id !== lineUserId));
      if (selectedLineUserId === lineUserId) {
        setSelectedLineUserId(null);
      }
      toast.success(
        mode === "block"
          ? `「${displayName}」を削除してブロックしました`
          : `「${displayName}」のトークを削除しました`
      );
      fetchThreads(true);
    } catch (err) {
      console.error("delete/block error:", err);
      toast.error("処理中にエラーが発生しました");
    } finally {
      setIsDeletingId(null);
    }
  };

  const handleUnblock = async (user: BlockedLineUser) => {
    if (!window.confirm(`「${user.display_name}」のブロックを解除しますか？`)) return;
    setIsDeletingId(user.line_user_id);
    try {
      const res = await fetch("/api/line/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineUserId: user.line_user_id, mode: "unblock" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "解除に失敗しました");
        return;
      }
      setBlockedUsers((prev) => prev.filter((b) => b.line_user_id !== user.line_user_id));
      toast.success(`「${user.display_name}」のブロックを解除しました`);
    } catch (err) {
      console.error("unblock error:", err);
      toast.error("解除中にエラーが発生しました");
    } finally {
      setIsDeletingId(null);
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-50 p-3 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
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

          <div className="flex items-center gap-2">
            {blockedUsers.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowBlockedList((v) => !v)}
                className={cn(
                  "text-xs font-bold",
                  showBlockedList
                    ? "bg-red-50 border-red-300 text-red-700"
                    : "bg-white text-slate-600"
                )}
              >
                <Ban className="w-3.5 h-3.5 mr-1 text-red-500" />
                ブロック中 ({blockedUsers.length})
              </Button>
            )}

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
          </div>
        </header>

        {/* ブロック中アカウント管理パネル */}
        {showBlockedList && blockedUsers.length > 0 && (
          <div className="bg-white border border-red-200 rounded-2xl p-4 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-black text-red-700 flex items-center gap-1.5">
                <Ban className="w-3.5 h-3.5" />
                アプリ側でブロック中のアカウント（受信・通知を遮断中）
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {blockedUsers.map((u) => (
                <div
                  key={u.line_user_id}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-black text-gray-800">{u.display_name}</span>
                    <span className="text-[10px] text-slate-400 ml-2 font-mono">
                      {u.line_user_id.slice(0, 10)}...
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDeletingId === u.line_user_id}
                    onClick={() => handleUnblock(u)}
                    className="h-7 text-[11px] font-bold bg-white"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                    ブロック解除
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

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
                  const isBusy = isDeletingId === t.line_user_id;
                  const isOverdue12h =
                    Boolean(t.needs_reply) && (t.unanswered_hours ?? 0) >= 12;
                  return (
                    <div
                      key={t.line_user_id}
                      onClick={() => handleSelectThread(t.line_user_id)}
                      className={cn(
                        "w-full text-left px-3.5 py-3 flex items-center gap-3 transition-colors hover:bg-slate-50 cursor-pointer group",
                        isSelected
                          ? "bg-emerald-50/70"
                          : isOverdue12h && "bg-orange-50/50 hover:bg-orange-50/80"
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
                            {isOverdue12h ? (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1.5 py-0 h-4 border-orange-300 text-orange-700 bg-orange-100 font-black shrink-0"
                              >
                                要返信 {t.unanswered_hours}h
                              </Badge>
                            ) : t.needs_reply ? (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1 py-0 h-4 border-sky-200 text-sky-700 bg-sky-50 font-bold shrink-0"
                              >
                                未返信
                              </Badge>
                            ) : null}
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
                          <div className="flex items-center gap-1 shrink-0">
                            {t.unread_count > 0 && (
                              <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#06C755] text-white text-[10px] font-black flex items-center justify-center">
                                {t.unread_count}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteOrBlock(t.line_user_id, t.display_name, "delete");
                              }}
                              title="このトークを削除"
                              className="p-1.5 rounded-lg text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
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
                <div className="flex flex-wrap items-center justify-between gap-2">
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

                  <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                    {activeThread.customer_id ? (
                      <Link
                        href={`/customers/${activeThread.customer_id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-black text-[var(--salon-purple)] hover:underline bg-white px-3 py-1.5 rounded-lg border border-purple-200 shadow-2xs"
                      >
                        <User className="w-3.5 h-3.5" />
                        顧客詳細・カルテ
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    ) : (
                      <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                        ※未連携ユーザー
                      </span>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isDeletingId === activeThread.line_user_id}
                      onClick={() =>
                        handleDeleteOrBlock(
                          activeThread.line_user_id,
                          activeThread.display_name,
                          "delete"
                        )
                      }
                      className="h-8 text-xs font-bold bg-white text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      トーク削除
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isDeletingId === activeThread.line_user_id}
                      onClick={() =>
                        handleDeleteOrBlock(
                          activeThread.line_user_id,
                          activeThread.display_name,
                          "block"
                        )
                      }
                      className="h-8 text-xs font-bold bg-white text-red-600 border-red-200 hover:bg-red-50"
                    >
                      <Ban className="w-3.5 h-3.5 mr-1" />
                      削除＆ブロック
                    </Button>
                  </div>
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
