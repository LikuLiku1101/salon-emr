"use client";

import { useState, useEffect } from "react";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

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

    if (!canPush) return;

    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        if (!reg) return;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setIsSubscribed(true);
          // ログイン中スタッフとサーバー側の紐付けを最新化
          fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription: sub.toJSON(), sendTest: false }),
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  const handleToggle = async () => {
    if (isBusy) return;

    if (isIosNonStandalone) {
      toast.info(
        "iPhoneでプッシュ通知を受け取るには、Safariの共有ボタン（□↑）→「ホーム画面に追加」をして、ホーム画面のSHINEアイコンから開いてONにしてください。",
        { duration: 7000 }
      );
      return;
    }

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

      if (isSubscribed) {
        if (!window.confirm("この端末のプッシュ通知をOFFにしますか？")) {
          return;
        }
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: existing.endpoint }),
          });
          await existing.unsubscribe();
        }
        setIsSubscribed(false);
        toast.success("この端末のプッシュ通知をOFFにしました");
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          toast.error("通知が許可されませんでした。ブラウザの設定から通知を許可してください。");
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
          body: JSON.stringify({ subscription: sub.toJSON(), sendTest: true }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          toast.error(json.error || "プッシュ通知の登録に失敗しました");
          return;
        }

        setIsSubscribed(true);
        toast.success("プッシュ通知をONにしました！（テスト通知を送信しました）");
      }
    } catch (err: any) {
      console.error("Push toggle error:", err);
      toast.error(err?.message || "通知設定中にエラーが発生しました");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={isBusy}
      title={isSubscribed ? "プッシュ通知ON（タップでOFF）" : "プッシュ通知をONにする"}
      className={cn(
        "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-[11px] font-bold transition-all active:scale-95",
        isSubscribed
          ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
          : "bg-white border-gray-200 text-gray-500 hover:text-[var(--salon-purple)] hover:border-[var(--salon-purple)]/40"
      )}
    >
      {isBusy ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : isSubscribed ? (
        <Bell className="w-3.5 h-3.5 fill-emerald-500/20 text-emerald-600" />
      ) : (
        <BellOff className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">{isSubscribed ? "通知ON" : "通知OFF"}</span>
    </button>
  );
}
