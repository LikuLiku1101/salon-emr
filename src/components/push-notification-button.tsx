"use client";

import { useState, useEffect } from "react";
import { Bell, BellOff, Loader2, X, Send, Smartphone, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushNotificationButton() {
  const [supported, setSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isIosNonStandalone, setIsIosNonStandalone] = useState(false);
  const [permissionState, setPermissionState] = useState<string>("default");
  const [showModal, setShowModal] = useState(false);

  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = window.navigator.userAgent || "";
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as any).standalone === true;

    if (isIos && !isStandalone) {
      setIsIosNonStandalone(true);
    }

    const canPush =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;

    setSupported(canPush);

    if ("Notification" in window) {
      setPermissionState(Notification.permission);
    }

    if (!canPush) return;

    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        if (!reg) return;
        // 新しい sw.js（ホーム画面バッジ対応等）を既存端末へ自動反映
        reg.update().catch(() => {});
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setIsSubscribed(true);
          // 1セッションに1回だけログイン中スタッフとの紐付けを最新化
          const syncKey = "shine_push_synced_v1";
          if (!sessionStorage.getItem(syncKey)) {
            sessionStorage.setItem(syncKey, "1");
            fetch("/api/push/subscribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ subscription: sub.toJSON(), sendTest: false }),
            }).catch(() => {});
          }
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const handleEnable = async (sendTest = true) => {
    if (isBusy) return;
    if (!supported) {
      toast.error("このブラウザはプッシュ通知に対応していません");
      return;
    }
    if (!vapidPublicKey) {
      toast.error("プッシュ通知の環境変数（VAPID鍵）が未設定です");
      return;
    }

    setIsBusy(true);
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      const permission = await Notification.requestPermission();
      setPermissionState(permission);
      if (permission !== "granted") {
        toast.error(
          "通知がブロックされています。ブラウザ（またはiPhoneの設定）から通知を許可してください。"
        );
        return;
      }

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), sendTest }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "プッシュ通知の登録に失敗しました");
        return;
      }

      setIsSubscribed(true);
      sessionStorage.setItem("shine_push_synced_v1", "1");
      toast.success(
        sendTest
          ? "プッシュ通知をONにしました！（テスト通知を送信しました）"
          : "プッシュ通知をONにしました！"
      );
      setShowModal(false);
    } catch (err: any) {
      console.error("Push enable error:", err);
      toast.error(err?.message || "通知設定中にエラーが発生しました");
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisable = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const existing = await reg?.pushManager.getSubscription();
      if (existing) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
      }
      setIsSubscribed(false);
      sessionStorage.removeItem("shine_push_synced_v1");
      toast.success("この端末のプッシュ通知をOFFにしました");
      setShowModal(false);
    } catch (err: any) {
      console.error("Push disable error:", err);
      toast.error(err?.message || "解除中にエラーが発生しました");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        disabled={isBusy}
        title={isSubscribed ? "プッシュ通知ON（タップで設定）" : "プッシュ通知の設定を開く"}
        className={cn(
          "inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full border text-[10px] sm:text-[11px] font-bold transition-all active:scale-95 shrink-0",
          isSubscribed
            ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
            : "bg-purple-50/70 border-purple-200 text-[var(--salon-purple)] hover:bg-purple-100/70"
        )}
      >
        {isBusy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : isSubscribed ? (
          <Bell className="w-3.5 h-3.5 fill-emerald-500/20 text-emerald-600" />
        ) : (
          <BellOff className="w-3.5 h-3.5" />
        )}
        <span>{isSubscribed ? "通知ON" : "通知OFF"}</span>
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    "w-8 h-8 rounded-xl flex items-center justify-center",
                    isSubscribed
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-purple-100 text-[var(--salon-purple)]"
                  )}
                >
                  {isSubscribed ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="text-sm font-black text-gray-900">プッシュ通知設定</h3>
                  <p className="text-[11px] font-bold text-gray-500">
                    現在の端末：{isSubscribed ? "受信ON" : "受信OFF"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {isIosNonStandalone ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-start gap-2">
                    <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      iPhoneでプッシュ通知を受け取るには、最初にホーム画面へアプリを追加する必要があります。
                    </span>
                  </div>
                  <ol className="text-xs font-bold text-gray-700 space-y-2.5 pl-1">
                    <li className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[var(--salon-purple)] text-white text-[11px] flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span>
                        Safari画面の下にある<strong>共有ボタン（□に↑）</strong>をタップ
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[var(--salon-purple)] text-white text-[11px] flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span>
                        メニューから<strong>「ホーム画面に追加」</strong>→ 右上の<strong>「追加」</strong>をタップ
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-[var(--salon-purple)] text-white text-[11px] flex items-center justify-center shrink-0">
                        3
                      </span>
                      <span>
                        ホーム画面にできた<strong>「SHINE」アイコン</strong>から開いて、もう一度この「通知OFF」ボタンを押してONにする
                      </span>
                    </li>
                  </ol>
                </div>
              ) : isSubscribed ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>この端末でプッシュ通知を受け取れる状態です！</span>
                  </div>
                  <p className="text-[11px] text-gray-500 font-medium leading-relaxed">
                    新規予約・お客様からのLINE受信・カルテ保存・請求書通知などがこの端末に届きます。複数端末（PCとスマホなど）でもそれぞれONにできます。
                  </p>
                  <div className="flex flex-col gap-2 pt-1">
                    <Button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleEnable(true)}
                      className="w-full font-black bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4 mr-1.5" />
                      )}
                      テスト通知を送る
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isBusy}
                      onClick={handleDisable}
                      className="w-full font-bold text-red-600 border-red-200 hover:bg-red-50"
                    >
                      この端末の通知をOFFにする
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-gray-700 leading-relaxed">
                    下のボタンを押してブラウザの通知許可を「許可」にすると、この端末に予約・LINE受信・リマインド等のプッシュ通知が届くようになります。
                  </p>
                  {permissionState === "denied" && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[11px] font-bold">
                      ※現在このブラウザで通知がブロックされています。URLバー左側の鍵/設定アイコンから「通知：許可」に変更してからもう一度お試しください。
                    </div>
                  )}
                  <Button
                    type="button"
                    disabled={isBusy || !supported}
                    onClick={() => handleEnable(true)}
                    className="w-full h-11 font-black bg-[#06C755] hover:bg-[#05b34c] text-white shadow-sm"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                        設定中...
                      </>
                    ) : (
                      <>
                        <Bell className="w-4 h-4 mr-1.5" />
                        この端末でプッシュ通知をONにする
                      </>
                    )}
                  </Button>
                  {!supported && (
                    <p className="text-[11px] text-amber-700 font-bold text-center">
                      ※このブラウザではプッシュ通知が利用できません（Chrome / Safari ホーム画面アプリをご利用ください）
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
