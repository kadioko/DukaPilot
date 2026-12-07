// DukaPilot service worker - offline sales support and fresh live navigation.

const CACHE_NAME = "dukapilot-v7-20261207";
const CACHE_PREFIX = "dukapilot-v";
const PRECACHE_URLS = ["/manifest.json", "/offline.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_api/") ||
    url.protocol === "chrome-extension:"
  ) {
    return;
  }

  // Always use the network for HTML so existing users receive the latest app
  // and authentication redirects. The offline page is only a fallback.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }

  // Build assets are content-hashed, so cache-first is safe for these files.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/static/") ||
    /\.(png|jpg|jpeg|svg|ico|woff2?|ttf|css)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).catch(() => null).then(async (cache) => {
        const cached = cache && await cache.match(request).catch(() => null);
        if (cached) return cached;
        const response = await fetch(request);
        const contentType = response.headers.get("content-type") || "";
        const isCss = request.destination === "style" || url.pathname.endsWith(".css");
        if (cache && response.ok && response.status === 200 && (!isCss || /^text\/css(?:\s*;|$)/i.test(contentType))) {
          event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
        }
        return response;
      })
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() };
  }
  const title = payload.title || "DukaPilot";
  const options = {
    body: payload.body || "You have a new shop alert.",
    icon: "/logo/dukapilot-icon-192.png",
    badge: "/logo/dukapilot-icon-48.png",
    tag: payload.tag || "dukapilot-alert",
    data: { href: payload.href || "/notifications" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = new URL(event.notification.data?.href || "/notifications", self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const existing = windows.find((client) => client.url === href);
    if (existing) return existing.focus();
    return clients.openWindow(href);
  }));
});
