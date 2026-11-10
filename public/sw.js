const CACHE_NAME = "nash-shell-v22";
const APP_SHELL = ["/", "/index.html", "/style.css", "/App.js", "/games.js?v=nash-games-2", "/street-session-engine.js?v=nash-games-2", "/arcade.html", "/game-bridge.html", "/game-bridge.js?v=nash-game-bridge-3", "/game-catalog.html", "/game-catalog.js?v=nash-game-catalog-1", "/game-catalog.css?v=nash-game-catalog-1", "/manifest.webmanifest", "/icons/nash.svg"];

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
  if (url.pathname.startsWith("/api/") || url.pathname === "/mcp" || url.pathname.startsWith("/.well-known/")) return;

  if (request.mode === "navigate") {
    const cacheKey = url.pathname === "/" ? "/index.html" : url.pathname;
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(cacheKey, response.clone()));
      return response;
    }).catch(async () => {
      const cached = await caches.match(cacheKey);
      if (cached) return cached;
      return (await caches.match("/index.html")) || new Response("NASH está offline. Conecte-se à internet para entrar e conversar.", {
        status: 503, headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }));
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
