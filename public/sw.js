const CACHE_NAME = "nash-shell-v44";
const APP_SHELL = [
  "/",
  "/index.html",
  "/style.css?v=nash-game-hub-3",
  "/neon-auth.js?v=nash-neon-auth-1",
  "/App.js?v=nash-game-hub-2",
  "/manifest.webmanifest",
  "/icons/nash.svg",
  "/icons/apple-touch-icon.png",
  "/icons/nash-192.png",
  "/icons/nash-512.png",
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Vice City owns a narrower Service Worker scope and its own OPFS paths.
  // Let its initial navigation and runtime requests bypass the NASH shell cache.
  if (url.pathname.startsWith("/games/vice-city/")) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/mcp" || url.pathname.startsWith("/.well-known/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put("/index.html", response.clone()));
      return response;
    }).catch(async () => (await caches.match("/index.html")) || new Response("NASH está offline. Conecte-se à internet para entrar e conversar.", {
      status: 503, headers: { "content-type": "text/plain; charset=utf-8" }
    })));
    return;
  }

  event.respondWith(caches.match(request).then(cached => {
    const network = fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    });
    return cached || network;
  }));
});
