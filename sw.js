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
 * ATUALIZAÇÃO AUTOMÁTICA (Recuperação P0, 2.0.3):
 * - O modelo anterior (SW novo em "waiting" até o usuário tocar
 *   ATUALIZAR) prendeu o PWA instalado na versão quebrada: o
 *   cache-first servia o shell antigo e nada funcionava.
 * - Agora, com o shell crítico íntegro em cache, o SW novo chama
 *   skipWaiting() no install, assume no activate, apaga caches de
 *   versões anteriores, faz clients.claim() e, em upgrade, navega
 *   os clientes abertos para a mesma URL (shell novo na hora).
 * - Se o shell crítico falhar no install, o SW antigo continua.
 * - A Central de Atualizações vira informativa; aplicar não
 *   depende mais de clique em banner.
 *
 * NAVEGAÇÃO: cache-first do shell instalado (coerência de versão):
 * a página servida é sempre a da versão instalada, combinando com os
 * assets do mesmo cache — nunca HTML novo com JS/CSS antigos. Sem
 * cache (primeira visita), vai à rede sem gravar no cache da versão
 * atual; sem rede e sem cache, responde 503.
 */

var APP_VERSION = "2.15.0";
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
  "./nash-batch.js",
  "./nash-core.js",
  "./nash-team.js",
  "./nash-sala.js",
  "./nash-sala.css",
  "./nash-loremotion.js",
  "./nash-tools-manual.js",
  "./nash-tools-auto.js",
  "./nash-tutora.js",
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

var CRITICAL_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./App.js",
  "./nash-updates.js",
  "./nash-router.js",
  "./nash-agent.js",
  "./nash-mission.js",
  "./nash-batch.js",
  "./nash-core.js",
  "./nash-team.js",
  "./nash-sala.js",
  "./nash-sala.css",
  "./nash-loremotion.js",
  "./nash-tools-manual.js",
  "./nash-tools-auto.js",
  "./nash-tutora.js",
  "./manifest.json"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      function add(path) {
        // cache: 'reload' ignora o cache HTTP do navegador/CDN, para
        // o deploy novo não ficar preso atrás de um arquivo velho.
        return cache.add(new Request(shellUrl(path), { cache: "reload" }));
      }
      // Shell crítico: se qualquer arquivo essencial falhar (deploy
      // parcial, 404), a instalação do SW novo FALHA e o SW antigo
      // continua no controle com o cache íntegro — nunca trocamos
      // uma versão funcional por um shell incompleto.
      var critical = Promise.all(CRITICAL_SHELL.map(add));
      // Opcionais (ícones, splashes, config de exemplo): falha não
      // bloqueia a atualização.
      var optional = Promise.all(
        APP_SHELL.filter(function (path) {
          return CRITICAL_SHELL.indexOf(path) === -1;
        }).map(function (path) {
          return add(path).catch(function () {
            /* arquivo opcional indisponível: segue sem ele */
          });
        })
      );
      return Promise.all([critical, optional]);
    }).then(function () {
      // RECUPERAÇÃO P0 (2.0.3): ativa imediatamente. O modelo
      // anterior (waiting até o usuário tocar ATUALIZAR) prendeu o
      // PWA instalado na versão quebrada: cache-first servia o
      // shell antigo para sempre e nada funcionava no iPhone.
      // O shell crítico já está íntegro em cache neste ponto; se
      // qualquer arquivo essencial tivesse falhado, o install
      // teria rejeitado e o SW antigo seguiria no controle.
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        // Apaga só os caches de outras versões, depois que o SW novo
        // assumiu. O cache antigo existiu durante toda a transição.
        var stale = keys.filter(function (key) {
              // Só caches do NASH: a origem lordcrono.github.io é
              // compartilhada com outros projetos do GitHub Pages.
          return key.indexOf("nash-") === 0 && key !== CACHE_NAME;
        });
        return Promise.all(
          stale.map(function (key) {
            return caches.delete(key);
          })
        ).then(function () {
          return stale;
        });
      })
      .then(function (deleted) {
        return self.clients.claim().then(function () { return deleted; });
      })
      .then(function (deleted) {
        // Upgrade de verdade (havia cache de versão anterior): a
        // página aberta ainda roda o JS antigo. Navega os clientes
        // para a mesma URL para entrarem já no shell novo, sem
        // depender de fechar/reabrir nem de clique em banner.
        // Na primeira instalação (sem cache antigo) não navega.
        var upgraded = deleted && deleted.length > 0;
        if (!upgraded || !self.clients.matchAll) return null;
        return self.clients
          .matchAll({ type: "window", includeUncontrolled: true })
          .then(function (clients) {
            return Promise.all(
              clients.map(function (client) {
                if (client && typeof client.navigate === "function") {
                  return client.navigate(client.url).catch(function () {});
                }
                return null;
              })
            );
          })
          .catch(function () {});
      })
  );
});

// Mensagens da página (Central de Atualizações):
// - {type: "SKIP_WAITING"}: ativa um SW em waiting (compatibilidade
//   com páginas antigas; o install já chama skipWaiting).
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

  // Navegação: cache-first do shell instalado (coerência de
  // versão — HTML e assets sempre da mesma versão). Sem cache
  // (primeira visita), rede sem gravar no cache atual; sem rede e
  // sem cache, 503 em português.
  if (request.mode === "navigate") {
    event.respondWith(
      caches.match(shellUrl("./index.html")).then(function (cached) {
        if (cached) return cached;
        return fetch(request).catch(function () {
          return new Response(
            "NASH está offline. Conecte-se à internet para entrar e conversar.",
            { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } }
          );
        });
      })
    );
    return;
  }

  // Assets do shell: cache-first (mesma versão do HTML servido).
  // Miss de arquivo crítico vai à rede SEM gravar no cache atual
  // (não misturar versões); opcional pode ser guardado.
  var isShell = APP_SHELL.some(function (path) {
    return url.href === shellUrl(path);
  });
  if (!isShell) return;

  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        var isCritical = CRITICAL_SHELL.some(function (path) {
          return url.href === shellUrl(path);
        });
        if (response && response.ok && !isCritical) {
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
