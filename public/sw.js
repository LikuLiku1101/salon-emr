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

  event.waitUntil(self.registration.showNotification(payload.title, options));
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
