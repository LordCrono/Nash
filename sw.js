/**
 * NASH 2.0 — Service worker (PWA) — Fase 2: atualização controlada
 * -----------------------------------------------------------------
 * Cacheia SÓ o shell do app (HTML, CSS, JS, manifesto, ícones e
 * splash screens) para abrir offline. NUNCA cacheia chaves de API,
 * conteúdo de chat, respostas de provedores nem qualquer requisição
 * de rede do roteador: o fetch só atende os arquivos listados em
 * APP_SHELL; todo o resto vai direto para a rede.
 *
 * VERSÃO DO CACHE: derivada da versão do app (APP_VERSION), que é a
 * mesma do `VERSION`, do `updates.json` e da tag de release. Não há
 * mais contador manual (o SHELL_VERSION manual já deixou o usuário
 * preso numa versão antiga: a página nova carregou com o App.js
 * antigo, sem o botão "Testar conexão" funcionando).
 *
 * ATUALIZAÇÃO CONTROLADA (a correção do defeito):
 * - O SW novo NÃO ativa sozinho no install (sem skipWaiting() aqui).
 * - Ele fica em "waiting" até o usuário tocar em ATUALIZAR NASH na
 *   Central de Atualizações; só então a página envia a mensagem
 *   {type: "SKIP_WAITING"} e o SW novo ativa.
 * - O cache da versão anterior é mantido durante a transição e só é
 *   apagado no activate do SW novo, depois da confirmação.
 * - Se a ativação falhar, o SW antigo continua no controle e o app
 *   continua funcionando na versão anterior.
 *
 * NAVEGAÇÃO: network-first com fallback offline (adaptado do padrão
 * da consolidação): com rede, serve a página nova e guarda cópia;
 * sem rede, serve a página do cache; sem cache, responde 503.
 */

var APP_VERSION = "2.0.0";
var CACHE_NAME = "nash-" + APP_VERSION + "-shell";
var APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./App.js",
  "./nash-updates.js",
  "./nash-router.js",
  "./nash-agent.js",
  "./nash-mission.js",
  "./nash-config.example.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon.svg",
  "./apple-touch-icon.png",
  "./splash-750x1334.png",
  "./splash-1125x2436.png",
  "./splash-1170x2532.png",
  "./splash-1179x2556.png",
  "./splash-1284x2778.png",
  "./splash-1290x2796.png",
  "./splash-1536x2048.png",
  "./splash-1668x2388.png",
  "./splash-2048x2732.png"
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
      // NÃO chamar skipWaiting() aqui: o SW novo fica em "waiting"
      // até o usuário confirmar a atualização na Central (mensagem
      // SKIP_WAITING). É isso que impede o usuário de ficar preso
      // numa versão antiga sem saber — e de ser atualizado sem aviso.
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        // Apaga só os caches de outras versões, depois que o SW novo
        // assumiu. O cache antigo existiu durante toda a transição.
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

// Mensagens da página (Central de Atualizações):
// - {type: "SKIP_WAITING"}: ativa o SW novo (só após o usuário tocar
//   em ATUALIZAR NASH). Sem essa mensagem, o SW waiting nunca assume.
// - {type: "GET_VERSION"}: responde {type: "VERSION", version} com a
//   versão deste SW, para a Central confirmar a versão carregada.
self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "GET_VERSION") {
    var client = event.source;
    if (client && typeof client.postMessage === "function") {
      client.postMessage({ type: "VERSION", version: APP_VERSION });
    }
  }
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  // Só GET, só mesma origem.
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // updates.json NUNCA passa pelo cache do SW: é a fonte de versão
  // e precisa ser sempre a cópia mais recente da rede. A página
  // busca com cache: "no-store"; aqui só garantimos não interceptar.
  if (url.pathname.endsWith("/updates.json")) return;

  // Navegação: network-first com fallback offline. Com rede, serve
  // a página nova e guarda cópia no cache; sem rede, serve a cópia;
  // sem cópia, responde 503 com mensagem em português.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(shellUrl("./index.html"), copy);
            });
          }
          return response;
        })
        .catch(function () {
          return caches.match(shellUrl("./index.html")).then(function (cached) {
            if (cached) return cached;
            return new Response(
              "NASH está offline. Conecte-se à internet para entrar e conversar.",
              { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } }
            );
          });
        })
    );
    return;
  }

  // Assets do shell: cache-first com atualização em segundo plano.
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
