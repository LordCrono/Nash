/**
 * NASH 0.1 — Service worker (PWA)
 * ---------------------------------
 * Cacheia SÓ o shell do app (HTML, CSS, JS, manifesto e ícones) para
 * abrir offline. NUNCA cacheia chaves de API, conteúdo de chat,
 * respostas de provedores nem qualquer requisição de rede do roteador:
 * o fetch só atende os arquivos listados em APP_SHELL; todo o resto
 * vai direto para a rede.
 *
 * VERSÃO DO CACHE: aumente SHELL_VERSION a cada deploy que mudar
 * qualquer arquivo do shell. Sem isso, o navegador continua servindo
 * os arquivos antigos do cache (foi o que aconteceu no deploy da
 * correção do Gemini: a página nova carregou com o App.js antigo,
 * sem o botão "Testar conexão" funcionando e sem a correção ?key=).
 */

// Aumente este número a cada deploy que mudar o shell do app.
var SHELL_VERSION = 6;
var CACHE_NAME = "nash-0.1-shell-v" + SHELL_VERSION;
var APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./App.js",
  "./nash-router.js",
  "./nash-agent.js",
  "./nash-mission.js",
  "./nash-config.example.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon.svg"
];

function shellUrl(path) {
  return new URL(path, self.registration.scope).href;
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        // Arquivo por arquivo: se um falhar (ex.: 404 num deploy
        // parcial), os outros ainda entram no cache e o app continua
        // a funcionar — o service worker nunca quebra a página.
        return Promise.all(
          APP_SHELL.map(function (path) {
            // cache: 'reload' ignora o cache HTTP do navegador/CDN, para
            // o deploy novo não ficar preso atrás de um arquivo velho.
            var req = new Request(shellUrl(path), { cache: "reload" });
            return cache.add(req).catch(function () {
              /* arquivo indisponível: segue sem ele */
            });
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME;
            })
            .map(function (key) {
              return caches.delete(key);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  // Só GET, só mesma origem, só arquivos do shell do app.
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  var isShell = APP_SHELL.some(function (path) {
    return url.href === shellUrl(path);
  });
  if (!isShell) return;

  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        // Guarda uma cópia só se a resposta for válida.
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copy);
          });
        }
        return response;
      });
    })
  );
});
