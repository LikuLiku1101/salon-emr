"use client";

import { useState, useEffect } from "react";
import {
  Loader2,
  CheckCircle2,
  Smartphone,
  User,
  UserPlus,
  Heart,
  AlertCircle,
  RefreshCw,
  Link2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "sonner";
import Script from "next/script";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    liff: any;
  }
}

interface DirectCustomerInfo {
  id: string;
  name: string;
  hasPhone: boolean;
  isLinked: boolean;
}

const CID_STORAGE_KEY = "shine_join_cid";

export default function JoinPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [completedName, setCompletedName] = useState<string>("");
  const [lineUserId, setLineUserId] = useState<string | null>(null);
  const [liffError, setLiffError] = useState<string | null>(null);
  const [liffId, setLiffId] = useState<string | null>(null);

  // 専用QR（?cid=xxx）経由のターゲット顧客情報
  const [directCid, setDirectCid] = useState<string | null>(null);
  const [directCustomer, setDirectCustomer] = useState<DirectCustomerInfo | null>(null);
  const [directPhone, setDirectPhone] = useState("");
  const [isLoadingCustomer, setIsLoadingCustomer] = useState(false);

  // 共通フォームの状態（性別は誤上書き防止のため初期未選択）
  const [formData, setFormData] = useState({
    name: "",
    name_kana: "",
    phone: "",
    gender: "",
  });

  // URLパラメータまたは sessionStorage から cid を復元
  const resolveCustomerId = (): string | null => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("cid");
    if (fromUrl) {
      try {
        sessionStorage.setItem(CID_STORAGE_KEY, fromUrl);
      } catch {}
      return fromUrl;
    }
    try {
      return sessionStorage.getItem(CID_STORAGE_KEY);
    } catch {
      return null;
    }
  };

  const fetchDirectCustomer = async (cid: string) => {
    setIsLoadingCustomer(true);
    try {
      const res = await fetch(`/api/customers/join?cid=${encodeURIComponent(cid)}`);
      const json = await res.json();
      if (json.success && json.customer) {
        setDirectCustomer(json.customer);
      } else {
        // 該当顧客が見つからない場合は通常フォームへフォールバック
        setDirectCid(null);
        setDirectCustomer(null);
        try {
          sessionStorage.removeItem(CID_STORAGE_KEY);
        } catch {}
      }
    } catch (err) {
      console.error("Failed to fetch direct customer:", err);
    } finally {
      setIsLoadingCustomer(false);
    }
  };

  const initLiff = async () => {
    try {
      setIsLoading(true);
      const cid = resolveCustomerId();
      if (cid) {
        setDirectCid(cid);
        fetchDirectCustomer(cid);
      }

      const id = process.env.NEXT_PUBLIC_LIFF_ID;
      setLiffId(id || null);

      if (!id) {
        setLiffError("LIFF ID が設定されていません。Vercelの環境変数を確認してください。");
        setIsLoading(false);
        return;
      }

      await window.liff.init({ liffId: id });

      if (!window.liff.isLoggedIn()) {
        // リダイレクト後も ?cid=xxx を保持する
        window.liff.login({ redirectUri: window.location.href });
      } else {
        const profile = await window.liff.getProfile();
        setLineUserId(profile.userId);
        setLiffError(null);
      }
    } catch (err: any) {
      console.error("LIFF initialization failed", err);
      setLiffError(err.message || "LIFFの初期化中に未知のエラーが発生しました。");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const cid = resolveCustomerId();
    if (cid) {
      setDirectCid(cid);
      fetchDirectCustomer(cid);
    }
    if (typeof window !== "undefined" && window.liff) {
      initLiff();
    }
  }, []);

  // 専用QRからのワンタップ連携
  const handleDirectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lineUserId || !directCustomer) {
      toast.error("LINEの情報が取得できていません。再読み込みしてください。");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/customers/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: directCustomer.id,
          phone: directPhone || undefined,
          line_user_id: lineUserId,
        }),
      });

      const result = await response.json();
      if (result.success) {
        try {
          sessionStorage.removeItem(CID_STORAGE_KEY);
        } catch {}
        setCompletedName(result.customerName || directCustomer.name);
        setIsCompleted(true);
        toast.success("LINE連携が完了しました！");
      } else {
        toast.error(result.error || "連携に失敗しました");
      }
    } catch {
      toast.error("通信エラーが発生しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 共通URLからの登録・連携
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lineUserId) {
      toast.error("LINEの情報が取得できていません。再読み込みしてください。");
      return;
    }
    if (!formData.gender) {
      toast.error("性別を選択してください");
      return;
    }
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/customers/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, line_user_id: lineUserId }),
      });

      const result = await response.json();
      if (result.success) {
        setCompletedName(result.customerName || formData.name);
        setIsCompleted(true);
        toast.success("登録・連携が完了しました！");
      } else {
        toast.error(result.error || "登録に失敗しました");
      }
    } catch {
      toast.error("通信エラーが発生しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || (directCid && isLoadingCustomer && !directCustomer)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-50 p-8">
        <Script
          src="https://static.line-scdn.net/liff/edge/2/sdk.js"
          onLoad={initLiff}
        />
        <Loader2 className="w-10 h-10 text-[var(--salon-purple)] animate-spin mb-4" />
        <p className="text-sm font-bold text-gray-400">システムを準備しています...</p>
      </div>
    );
  }

  if (liffError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-white p-8 space-y-6">
        <div className="w-20 h-20 bg-red-50 text-red-500 rounded-full flex items-center justify-center">
          <AlertCircle className="w-12 h-12" />
        </div>
        <div className="text-center space-y-2">
          <h1 className="text-xl font-black text-gray-900">読み込みエラー</h1>
          <p className="text-gray-500 text-xs font-bold leading-relaxed">
            {liffError}
          </p>
          <p className="text-[10px] text-gray-400 pt-2">
            LIFF ID: {liffId || "未設定"}
          </p>
        </div>
        <Button
          onClick={() => window.location.reload()}
          variant="outline"
          className="gap-2 font-bold w-full max-w-xs"
        >
          <RefreshCw className="w-4 h-4" />
          再読み込みする
        </Button>
      </div>
    );
  }

  if (isCompleted) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-white p-6 animate-in fade-in duration-700">
        <div className="w-20 h-20 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mb-6">
          <CheckCircle2 className="w-12 h-12" />
        </div>
        <h1 className="text-2xl font-black text-gray-900 mb-2 text-center">
          連携が完了しました！
        </h1>
        <p className="text-gray-500 text-center text-sm mb-8 leading-relaxed">
          {completedName ? `${completedName}様、` : ""}
          サロン「SHINE」へのLINE連携が完了しました。
          <br />
          今後はLINEから予約の確認や
          <br />
          リマインドが届くようになります。
        </p>
        <div className="w-full max-w-sm space-y-3">
          <Button
            className="w-full h-14 bg-[var(--salon-purple)] text-white font-black rounded-xl text-lg shadow-lg"
            onClick={() => {
              if (window.liff && window.liff.isInClient()) {
                window.liff.closeWindow();
              } else {
                window.close();
                toast.info("このタブを閉じてLINEに戻ってください");
              }
            }}
          >
            閉じる
          </Button>
          <p className="text-[10px] text-gray-400 text-center font-bold">
            ※ボタンが反応しない場合は、ブラウザのタブを閉じてください。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <div className="bg-[var(--salon-purple)] text-white p-8 pt-12 pb-16 text-center space-y-4">
        <div className="w-16 h-16 bg-white/10 backdrop-blur-md rounded-2xl mx-auto flex items-center justify-center border border-white/20">
          <Heart className="w-8 h-8 fill-white" />
        </div>
        <div className="space-y-1">
          <h1 className="text-3xl font-black tracking-tight">SHINE</h1>
          <p className="text-white/60 text-xs font-bold uppercase tracking-widest">
            {directCustomer ? "LINE Account Link" : "Customer Registration"}
          </p>
        </div>
        <div className="bg-white/10 backdrop-blur-sm rounded-full px-4 py-1.5 inline-block text-[10px] font-black border border-white/10">
          LINE連携で予約通知を。
        </div>
      </div>

      <div className="px-5 -mt-8 max-w-md mx-auto">
        {directCustomer ? (
          /* 専用QR経由：名前入力不要のワンタップ連携画面 */
          <Card className="border shadow-2xl rounded-3xl overflow-hidden border-none">
            <CardHeader className="bg-white pb-2 pt-8 text-center">
              <CardTitle className="text-xl font-black text-gray-900 flex items-center justify-center gap-2">
                <Link2 className="w-5 h-5 text-[#06C755]" />
                LINE連携の確認
              </CardTitle>
              <CardDescription className="font-bold text-xs pt-1">
                以下のご登録情報とLINEを連携します
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 pt-4 space-y-5">
              <div className="p-5 rounded-2xl bg-purple-50/70 border border-purple-100 text-center space-y-1">
                <div className="text-[11px] font-bold text-gray-500">ご登録のお名前</div>
                <div className="text-2xl font-black text-gray-900">
                  {directCustomer.name} <span className="text-base font-bold">様</span>
                </div>
                {directCustomer.isLinked && (
                  <div className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black">
                    すでに連携済みです（再連携で上書きできます）
                  </div>
                )}
              </div>

              <form onSubmit={handleDirectSubmit} className="space-y-5">
                {!directCustomer.hasPhone && (
                  <div className="space-y-2">
                    <Label
                      htmlFor="direct_phone"
                      className="text-xs font-black text-gray-500"
                    >
                      電話番号（未登録のため入力をお願いします・任意）
                    </Label>
                    <div className="relative">
                      <Smartphone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                      <Input
                        id="direct_phone"
                        type="tel"
                        placeholder="例：090-0000-0000"
                        className="h-12 pl-10 bg-gray-50 border-gray-200 rounded-xl font-bold"
                        value={directPhone}
                        onChange={(e) => setDirectPhone(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div
                  className={cn(
                    "p-3 rounded-xl border flex items-center justify-between transition-all",
                    lineUserId
                      ? "bg-emerald-50 border-emerald-100 text-emerald-700"
                      : "bg-amber-50 border-amber-100 text-amber-700"
                  )}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <div
                      className={cn(
                        "w-2 h-2 rounded-full animate-pulse",
                        lineUserId ? "bg-emerald-500" : "bg-amber-500"
                      )}
                    />
                    {lineUserId ? "LINE連携：準備完了" : "LINE連携：準備中..."}
                  </div>
                  {lineUserId && (
                    <span className="text-[10px] font-mono opacity-50">
                      ID: {lineUserId.substring(0, 6)}...
                    </span>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting || !lineUserId}
                  className="w-full h-14 bg-[#06C755] hover:bg-[#05b34c] text-white font-black rounded-xl text-lg shadow-xl shadow-emerald-500/20 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : lineUserId ? (
                    "LINE連携を完了する"
                  ) : (
                    "LINEを読み込んでいます..."
                  )}
                </Button>

                <p className="text-[11px] text-gray-400 font-bold text-center">
                  ※お名前が異なる場合はスタッフへお知らせください
                </p>
              </form>
            </CardContent>
          </Card>
        ) : (
          /* 共通URL経由：新規・未登録の方向けの入力フォーム */
          <Card className="border shadow-2xl rounded-3xl overflow-hidden border-none">
            <CardHeader className="bg-white pb-2 pt-8">
              <CardTitle className="text-xl font-black text-gray-900 text-center flex items-center justify-center gap-2">
                <UserPlus className="w-5 h-5 text-[var(--salon-purple)]" />
                お客様情報の入力
              </CardTitle>
              <CardDescription className="text-center font-bold text-xs pt-1">
                サロンのシステムにお客様情報を登録します。
                <br />
                ※すでに来店されたことがある方もこちらから。
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 pt-4 space-y-6">
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-5">
                  <div className="space-y-2">
                    <Label
                      htmlFor="name"
                      className="text-xs font-black text-gray-400 uppercase tracking-widest"
                    >
                      お名前
                    </Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                      <Input
                        id="name"
                        placeholder="例：脱毛 太郎"
                        required
                        className="h-12 pl-10 bg-gray-50 border-gray-200 rounded-xl focus:ring-2 focus:ring-[var(--salon-purple)]/20 font-bold"
                        value={formData.name}
                        onChange={(e) =>
                          setFormData({ ...formData, name: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="name_kana"
                      className="text-xs font-black text-gray-400 uppercase tracking-widest"
                    >
                      フリガナ
                    </Label>
                    <Input
                      id="name_kana"
                      placeholder="例：ダツモウ タロウ"
                      className="h-12 bg-gray-50 border-gray-200 rounded-xl focus:ring-2 focus:ring-[var(--salon-purple)]/20 font-bold"
                      value={formData.name_kana}
                      onChange={(e) =>
                        setFormData({ ...formData, name_kana: e.target.value })
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="phone"
                      className="text-xs font-black text-gray-400 uppercase tracking-widest"
                    >
                      電話番号
                    </Label>
                    <div className="relative">
                      <Smartphone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
                      <Input
                        id="phone"
                        type="tel"
                        placeholder="例：090-0000-0000"
                        required
                        className="h-12 pl-10 bg-gray-50 border-gray-200 rounded-xl focus:ring-2 focus:ring-[var(--salon-purple)]/20 font-bold"
                        value={formData.phone}
                        onChange={(e) =>
                          setFormData({ ...formData, phone: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-black text-gray-400 uppercase tracking-widest">
                      性別 <span className="text-red-500">*</span>
                    </Label>
                    <div className="flex bg-gray-50 p-1 rounded-xl border border-gray-200">
                      {["男性", "女性", "その他"].map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setFormData({ ...formData, gender: g })}
                          className={`flex-1 py-3 text-xs font-black rounded-lg transition-all ${
                            formData.gender === g
                              ? "bg-white text-[var(--salon-purple)] shadow-sm scale-[1.02]"
                              : "text-gray-400 hover:text-gray-600"
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-4 space-y-4">
                  <div
                    className={cn(
                      "p-3 rounded-xl border flex items-center justify-between transition-all",
                      lineUserId
                        ? "bg-emerald-50 border-emerald-100 text-emerald-700"
                        : "bg-amber-50 border-amber-100 text-amber-700"
                    )}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <div
                        className={cn(
                          "w-2 h-2 rounded-full animate-pulse",
                          lineUserId ? "bg-emerald-500" : "bg-amber-500"
                        )}
                      />
                      {lineUserId ? "LINE連携：準備完了" : "LINE連携：準備中..."}
                    </div>
                    {lineUserId && (
                      <span className="text-[10px] font-mono opacity-50">
                        ID: {lineUserId.substring(0, 6)}...
                      </span>
                    )}
                  </div>

                  <Button
                    type="submit"
                    disabled={isSubmitting || !lineUserId || !formData.gender}
                    className="w-full h-14 bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white font-black rounded-xl text-lg shadow-xl shadow-[var(--salon-purple)]/20 transition-all active:scale-[0.98] disabled:opacity-50 disabled:grayscale"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : lineUserId ? (
                      "登録・LINE連携する"
                    ) : (
                      "LINEを読み込んでいます..."
                    )}
                  </Button>
                  {!lineUserId && (
                    <p className="text-[10px] text-amber-600 font-bold text-center animate-pulse">
                      LINEの読み込みをお待ちください...
                    </p>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
