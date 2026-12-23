"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Send,
  Loader2,
  Search,
  User,
  Sparkles,
  MessageCircle,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { dispatchUnreadSync } from "@/lib/app-badge";

export interface LinkRequestCustomerOption {
  id: string;
  name: string;
  name_kana: string | null;
  phone: string | null;
  line_user_id: string | null;
}

export interface LinkRequestFollowerOption {
  line_user_id: string;
  display_name: string;
  picture_url: string | null;
  is_linked: boolean;
  linked_customer_id: string | null;
  linked_customer_name: string | null;
  suggested_customer_id: string | null;
  suggested_customer_name: string | null;
}

function normalizeForMatch(s: string | null | undefined): string {
  return (s || "")
    .replace(/[\s　]/g, "")
    .trim()
    .toLowerCase();
}

function buildLinkRequestMessage(name: string, joinUrl: string): string {
  const cleanName = (name || "").replace(/（未連携）|\(未連携\)/g, "").trim();
  const greeting = cleanName ? `${cleanName}様\n` : "";
  return `${greeting}お世話になります。脱毛サロンSHINEです。\nお客様情報の管理の為、お手数ですが下記URLよりLINE連携をお願いいたします。\n\n${joinUrl}`;
}

interface LineLinkRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 顧客詳細画面から開く場合：対象顧客が最初から確定している */
  fixedCustomer?: { id: string; name: string } | null;
  /** LINEトーク画面から開く場合：送信先LINEユーザーが最初から確定している */
  fixedLineUser?: { lineUserId: string; displayName: string } | null;
  /** すでに読み込み済みの顧客一覧（任意） */
  initialCustomers?: LinkRequestCustomerOption[];
  /** すでに読み込み済みの友だち一覧（任意） */
  initialFollowers?: LinkRequestFollowerOption[];
  /** 送信成功時のコールバック */
  onSent?: () => void;
}

export function LineLinkRequestDialog({
  open,
  onOpenChange,
  fixedCustomer = null,
  fixedLineUser = null,
  initialCustomers = [],
  initialFollowers = [],
  onSent,
}: LineLinkRequestDialogProps) {
  const [origin, setOrigin] = useState("https://salon-emr.vercel.app");
  const [customers, setCustomers] = useState<LinkRequestCustomerOption[]>(initialCustomers);
  const [followers, setFollowers] = useState<LinkRequestFollowerOption[]>(initialFollowers);
  const [isLoadingData, setIsLoadingData] = useState(false);

  // LINEトーク側から開いたときに専用URLを発行する顧客選択
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    fixedCustomer?.id || ""
  );
  const [customerSearch, setCustomerSearch] = useState("");
  const [showPicker, setShowPicker] = useState(false);

  // 顧客詳細側から開いたときに送信先の公式LINE友だちを選択
  const [selectedLineUserId, setSelectedLineUserId] = useState<string>(
    fixedLineUser?.lineUserId || ""
  );
  const [followerSearch, setFollowerSearch] = useState("");

  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (initialCustomers.length > 0) setCustomers(initialCustomers);
  }, [initialCustomers]);

  useEffect(() => {
    if (initialFollowers.length > 0) setFollowers(initialFollowers);
  }, [initialFollowers]);

  // モーダルオープン時に必要なデータを取得＆自動マッチング
  useEffect(() => {
    if (!open) return;

    setCustomerSearch("");
    setFollowerSearch("");
    setShowPicker(false);

    if (fixedCustomer) {
      setSelectedCustomerId(fixedCustomer.id);
    } else {
      setSelectedCustomerId("");
    }

    if (fixedLineUser) {
      setSelectedLineUserId(fixedLineUser.lineUserId);
    } else {
      setSelectedLineUserId("");
    }

    const needFetch =
      (fixedCustomer && followers.length === 0) ||
      (fixedLineUser && customers.length === 0);

    if (!needFetch) return;

    let active = true;
    setIsLoadingData(true);
    fetch("/api/line/followers", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.success) return;
        if (Array.isArray(data.followers)) setFollowers(data.followers);
        if (Array.isArray(data.customers)) setCustomers(data.customers);
      })
      .catch((err) => {
        console.error("Failed to fetch LINE followers for link request:", err);
      })
      .finally(() => {
        if (active) setIsLoadingData(false);
      });

    return () => {
      active = false;
    };
  }, [open, fixedCustomer?.id, fixedLineUser?.lineUserId]);

  // LINEトーク側から開いた場合：名前が一致する未連携顧客がいれば自動選択（専用URL付与）
  useEffect(() => {
    if (!open || !fixedLineUser || fixedCustomer || selectedCustomerId) return;
    const normDisplay = normalizeForMatch(fixedLineUser.displayName);
    if (normDisplay.length < 2) return;

    const match = customers.find(
      (c) =>
        !c.line_user_id &&
        (normalizeForMatch(c.name) === normDisplay ||
          normalizeForMatch(c.name_kana) === normDisplay)
    );
    if (match) {
      setSelectedCustomerId(match.id);
    }
  }, [open, fixedLineUser, fixedCustomer, customers, selectedCustomerId]);

  // 顧客詳細側から開いた場合：名前が一致する未連携友だちがいれば自動選択
  useEffect(() => {
    if (!open || !fixedCustomer || fixedLineUser || selectedLineUserId) return;
    const normCust = normalizeForMatch(fixedCustomer.name);
    if (normCust.length < 2) return;

    const match = followers.find(
      (f) =>
        !f.is_linked &&
        (f.suggested_customer_id === fixedCustomer.id ||
          normalizeForMatch(f.display_name) === normCust)
    );
    if (match) {
      setSelectedLineUserId(match.line_user_id);
    }
  }, [open, fixedCustomer, fixedLineUser, followers, selectedLineUserId]);

  const resolvedCustomer = useMemo(() => {
    if (fixedCustomer) return fixedCustomer;
    if (!selectedCustomerId) return null;
    const found = customers.find((c) => c.id === selectedCustomerId);
    return found ? { id: found.id, name: found.name } : null;
  }, [fixedCustomer, selectedCustomerId, customers]);

  const resolvedFollower = useMemo(() => {
    if (fixedLineUser) return fixedLineUser;
    if (!selectedLineUserId) return null;
    const found = followers.find((f) => f.line_user_id === selectedLineUserId);
    return found
      ? { lineUserId: found.line_user_id, displayName: found.display_name }
      : null;
  }, [fixedLineUser, selectedLineUserId, followers]);

  const joinUrl = resolvedCustomer
    ? `${origin}/join?cid=${encodeURIComponent(resolvedCustomer.id)}`
    : `${origin}/join`;

  const recipientDisplayName =
    resolvedCustomer?.name || resolvedFollower?.displayName || "";

  const messagePreview = buildLinkRequestMessage(recipientDisplayName, joinUrl);

  const filteredUnlinkedCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers
      .filter((c) => !c.line_user_id)
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.name_kana || "").toLowerCase().includes(q) ||
          (c.phone || "").replace(/[-\s]/g, "").includes(q.replace(/[-\s]/g, ""))
        );
      })
      .slice(0, 40);
  }, [customers, customerSearch]);

  const filteredUnlinkedFollowers = useMemo(() => {
    const q = followerSearch.trim().toLowerCase();
    return followers
      .filter((f) => !f.is_linked)
      .filter((f) => {
        if (!q) return true;
        return f.display_name.toLowerCase().includes(q);
      })
      .slice(0, 50);
  }, [followers, followerSearch]);

  const canSend = Boolean(selectedLineUserId) && !isSending;

  const handleConfirmSend = async () => {
    if (!selectedLineUserId || isSending) return;
    setIsSending(true);
    try {
      const res = await fetch("/api/line/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineUserId: selectedLineUserId,
          customerId: null,
          text: messagePreview,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "LINE送信に失敗しました");
        return;
      }

      if (typeof data.totalUnread === "number") {
        dispatchUnreadSync(data.totalUnread);
      }
      toast.success("LINE連携のお願いを送信しました！");
      onOpenChange(false);
      onSent?.();
    } catch (err) {
      console.error("Failed to send LINE link request:", err);
      toast.error("送信中にエラーが発生しました");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isSending) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white">
        <DialogHeader className="bg-emerald-50/90 p-4 border-b border-emerald-100">
          <DialogTitle className="flex items-center gap-2 text-base font-black text-gray-900">
            <MessageCircle className="w-4 h-4 text-[#06C755]" />
            LINE連携のお願いを送信しますか？
          </DialogTitle>
        </DialogHeader>

        <div className="p-4 space-y-4">
          {/* パターン1：顧客詳細画面から開いた場合 → 送信先公式LINE友だちを選択 */}
          {fixedCustomer && !fixedLineUser && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-gray-700">
                  送信先のLINEアカウント（未連携の友だち）
                </span>
                {resolvedFollower && (
                  <Badge
                    variant="outline"
                    className="text-[10px] border-emerald-300 bg-emerald-50 text-emerald-700 font-black"
                  >
                    <Check className="w-3 h-3 mr-0.5" />
                    選択中：{resolvedFollower.displayName}
                  </Badge>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={followerSearch}
                  onChange={(e) => setFollowerSearch(e.target.value)}
                  placeholder="公式LINEの友だち名で検索..."
                  className="pl-8 h-8 text-xs bg-slate-50 border-slate-200"
                />
              </div>

              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                {isLoadingData ? (
                  <div className="py-5 text-center text-xs font-bold text-slate-400 flex items-center justify-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#06C755]" />
                    公式LINEの友だちを読み込み中...
                  </div>
                ) : filteredUnlinkedFollowers.length === 0 ? (
                  <div className="py-5 text-center text-xs font-bold text-slate-400">
                    未連携の友だちが見つかりません
                  </div>
                ) : (
                  filteredUnlinkedFollowers.map((f) => {
                    const isSelected = selectedLineUserId === f.line_user_id;
                    return (
                      <button
                        key={f.line_user_id}
                        type="button"
                        onClick={() => setSelectedLineUserId(f.line_user_id)}
                        className={cn(
                          "w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors",
                          isSelected ? "bg-emerald-50" : "hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {f.picture_url ? (
                            <img
                              src={f.picture_url}
                              alt={f.display_name}
                              className="w-6 h-6 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-slate-200 text-slate-600 text-[10px] font-black flex items-center justify-center shrink-0">
                              {f.display_name.charAt(0) || <User className="w-3 h-3" />}
                            </div>
                          )}
                          <span className="text-xs font-bold text-gray-800 truncate">
                            {f.display_name}
                          </span>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-[#06C755] shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* パターン2：LINEトーク画面から開いた場合 → 専用URLを発行する名簿顧客を選択（任意） */}
          {fixedLineUser && !fixedCustomer && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-gray-700 flex items-center gap-1.5 min-w-0">
                  {resolvedCustomer ? (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-[var(--salon-purple)] shrink-0" />
                      <span className="truncate">
                        専用URL対象：
                        <strong className="text-[var(--salon-purple)]">
                          {resolvedCustomer.name} 様
                        </strong>
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-600 truncate">
                      専用URLを発行する名簿顧客を選ぶ（未登録ならそのまま送信可）
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowPicker((v) => !v)}
                  className="h-7 px-2 text-[11px] font-bold shrink-0"
                >
                  {showPicker ? "閉じる" : resolvedCustomer ? "変更" : "名簿から選択"}
                </Button>
              </div>

              {showPicker && (
                <div className="space-y-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <Input
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="お客様名・フリガナで検索..."
                      className="pl-8 h-8 text-xs bg-white border-slate-200"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto bg-white rounded-lg border border-slate-200 divide-y divide-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId("");
                        setShowPicker(false);
                      }}
                      className={cn(
                        "w-full px-3 py-1.5 text-left text-xs font-bold hover:bg-slate-50 flex items-center justify-between",
                        !selectedCustomerId && "bg-emerald-50 text-emerald-700"
                      )}
                    >
                      <span>新規（名簿未登録・共通URLを使用）</span>
                      {!selectedCustomerId && <Check className="w-3.5 h-3.5" />}
                    </button>
                    {isLoadingData ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        読み込み中...
                      </div>
                    ) : (
                      filteredUnlinkedCustomers.map((c) => {
                        const isSel = selectedCustomerId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(c.id);
                              setShowPicker(false);
                            }}
                            className={cn(
                              "w-full px-3 py-1.5 text-left text-xs font-bold hover:bg-slate-50 flex items-center justify-between",
                              isSel && "bg-purple-50 text-[var(--salon-purple)]"
                            )}
                          >
                            <span className="truncate">
                              {c.name} 様
                              {c.name_kana ? `（${c.name_kana}）` : ""}
                            </span>
                            {isSel && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 送信内容プレビュー */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-black text-slate-500">
              送信するLINEの内容
            </span>
            <div className="rounded-xl bg-[#8DE055]/25 border border-[#06C755]/30 p-3.5 text-xs text-gray-900 font-medium whitespace-pre-wrap break-all leading-relaxed">
              {messagePreview}
            </div>
          </div>

          {/* 確認ボタン */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSending}
              onClick={() => onOpenChange(false)}
              className="font-bold text-slate-600 px-4"
            >
              いいえ
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!canSend}
              onClick={handleConfirmSend}
              className="bg-[#06C755] hover:bg-[#05b34c] text-white font-black px-6 gap-1.5"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              はい
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
