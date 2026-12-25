const version = "kb-v6";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      const html = await fetch("/", { cache: "reload" });
      const assets = [
        ...(await html.clone().text()).matchAll(/"(\/assets\/[^"]+)"/g),
      ].map((m) => m[1]);
      await cache.addAll([...assets, "/icon.svg", "/site.webmanifest"]);
      await cache.put("/", html);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    Promise.all([
      caches.delete("kb-v1"),
      caches.delete("kb-v2"),
      caches.delete("kb-v3"),
      caches.delete("kb-v4"),
      caches.delete("kb-v5"),
      self.clients.claim(),
    ]),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    e.request.method !== "GET" ||
    u.pathname.startsWith("/api")
  )
    return;
  e.respondWith(
    fetch(e.request).catch(
      async () => (await caches.match(e.request)) || Response.error(),
    ),
  );
});
self.addEventListener("push", (e) => {
  const { seq, line } = e.data.json();
  e.waitUntil(
    self.registration.showNotification("Wicket! • Krikbuzz", {
      body: line,
      tag: "ball-" + seq,
      icon: "/icon.svg",
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow("/"));
});
