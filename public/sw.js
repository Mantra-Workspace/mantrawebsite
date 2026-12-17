// Mantra service worker: shows push notifications and opens the right page when tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Mantra", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Mantra";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icon-512.png",
      badge: "/favicon.png",
      tag: data.tag || undefined,
      data: { link: data.link || "/dashboard?tab=inbox" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = new URL(event.notification.data?.link || "/dashboard?tab=inbox", self.location.origin);
  if (link.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === link.origin && "focus" in w) {
          w.navigate(link.href);
          return w.focus();
        }
      }
      return self.clients.openWindow(link.href);
    }),
  );
});
