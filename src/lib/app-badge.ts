"use client";

export const UNREAD_SYNC_EVENT = "shine:line-unread-sync";

/**
 * スマホ（iPhoneホーム画面PWA / 対応ブラウザ）のアプリアイコンに
 * 未読の赤い数字バッジ（①②）を同期する
 */
export function syncAppBadge(count: number): void {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };

  try {
    if (count > 0 && typeof nav.setAppBadge === "function") {
      nav.setAppBadge(count).catch(() => {});
    } else if (typeof nav.clearAppBadge === "function") {
      nav.clearAppBadge().catch(() => {});
    } else if (typeof nav.setAppBadge === "function") {
      nav.setAppBadge(0).catch(() => {});
    }
  } catch {
    // 非対応環境は無視
  }
}

/**
 * ナビバーの未読数とアプリアイコンのバッジを画面全体へ即時同期する
 */
export function dispatchUnreadSync(exactCount?: number): void {
  if (typeof exactCount === "number") {
    syncAppBadge(exactCount);
  }
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ count?: number }>(UNREAD_SYNC_EVENT, {
      detail: { count: exactCount },
    })
  );
}
