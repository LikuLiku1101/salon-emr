self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {
    title: "SHINE管理",
    body: "新しい通知があります",
    url: "/",
    tag: "shine-notification",
    badgeCount: undefined,
  };

  try {
    const parsed = event.data.json();
    payload = { ...payload, ...parsed };
  } catch {
    payload.body = event.data.text() || payload.body;
  }

  const options = {
    body: payload.body,
    icon: "/icon.png",
    badge: "/icon.png",
    tag: payload.tag || "shine-notification",
    renotify: true,
    data: {
      url: payload.url || "/",
    },
  };

  const notificationPromise = self.registration.showNotification(payload.title, options);

  // iPhone (iOS 16.4+ PWA) / 対応ブラウザ向けにホーム画面アイコンへ赤い数字バッジを設定
  let badgePromise = Promise.resolve();
  if (
    self.navigator &&
    typeof self.navigator.setAppBadge === "function" &&
    typeof payload.badgeCount === "number"
  ) {
    badgePromise =
      payload.badgeCount > 0
        ? self.navigator.setAppBadge(payload.badgeCount).catch(() => {})
        : typeof self.navigator.clearAppBadge === "function"
          ? self.navigator.clearAppBadge().catch(() => {})
          : Promise.resolve();
  }

  // アプリを開いているタブがあれば未読数を即時反映
  const notifyClientsPromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        client.postMessage({
          type: "SHINE_PUSH_RECEIVED",
          badgeCount: typeof payload.badgeCount === "number" ? payload.badgeCount : undefined,
        });
      }
    })
    .catch(() => {});

  event.waitUntil(
    Promise.all([notificationPromise, badgePromise, notifyClientsPromise])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // すでに開いているアプリウィンドウがあればそこへ遷移してフォーカス
      for (const client of clientList) {
        if ("focus" in client) {
          if (targetUrl.startsWith("http") && !targetUrl.startsWith(self.location.origin)) {
            return self.clients.openWindow(targetUrl);
          }
          if ("navigate" in client) {
            return client.navigate(targetUrl).then((c) => (c ? c.focus() : client.focus()));
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
