/**
 * NASH 2.0 — nash-updates.js — Verificação de versão + Central de Atualizações v1
 * -------------------------------------------------------------------------------
 * Módulo isolado (ver 07-SEGURANCA.md §7.5): só lê `updates.json` (leitura
 * pública, mesma origem, HTTPS) e conversa com o service worker. Não contém
 * tokens, chaves ou credenciais. Não publica versão. Não instala pacote sem
 * verificação. Não depende de sessão de chat.
 *
 * Versão instalada (bundled): NASH_APP_VERSION — é a versão deste build e
 * deve ser igual à entrada `stable` do `updates.json` desta release.
 *
 * Fluxo (Fase 2, sem push — a detecção é em foreground, banner in-app):
 * 1. Na abertura, busca `updates.json` (network-first, cache: "no-store",
 *    timeout curto) e compara `channels.stable.latest` com a versão instalada.
 * 2. Se houver versão nova compatível, mostra o banner e a Central marca
 *    "atualização disponível" (nunca atualiza sozinho).
 * 3. O usuário toca ATUALIZAR NASH -> a página pede `registration.update()`,
 *    aguarda o SW novo ficar em "waiting" e envia {type: "SKIP_WAITING"}.
 * 4. O SW novo ativa, o app recarrega (controllerchange) e a Central só
 *    mostra "Atualizado para X" depois de confirmar a versão carregada
 *    (mensagem GET_VERSION ao SW, com fallback para a versão bundled).
 * 5. Se a versão carregada não for a alvo, a Central mostra erro e oferece
 *    tentar de novo — nunca afirma conclusão antes de confirmar.
 * 6. "Deixar para depois" fecha a Central; o banner volta na próxima
 *    abertura do app (sem lembrete em excesso — é a v1, sem push).
 *
 * Regras duras (09-CONFIABILIDADE.md): nunca substituir uma versão funcional
 * por um pacote não validado; nunca informar conclusão antes de confirmar;
 * manter os assets da versão anterior durante a transição (o SW antigo só
 * é substituído depois da confirmação); toda falha deixa o usuário na
 * versão anterior funcional, com mensagem clara e botão de tentar de novo.
 */
(function () {
  "use strict";

  var APP_VERSION = "2.0.0";
  var UPDATES_URL = "updates.json";
  var CHECK_TIMEOUT_MS = 8000;
  var LS_TARGET = "nash:update:target";
  var LS_DISMISSED_PREFIX = "nash:update:dismissed:";

  var registration = null;
  var waitingWorker = null;
  var latestEntry = null;
  var checkState = "idle"; // idle | checking | available | up-to-date | updating | done | error | offline | incompatible
  var checkError = "";
  var reloadedForUpdate = false;

  function $(id) {
    return document.getElementById(id);
  }

  function lsGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function lsSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) {
      /* armazenamento indisponível: segue sem persistir */
    }
  }

  function lsDel(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      /* ignora */
    }
  }

  // Compara SemVer "a.b.c" (numérico por parte; partes ausentes valem 0).
  // Retorna 1 se a > b, -1 se a < b, 0 se iguais. Entrada inválida -> 0.
  function semverCompare(a, b) {
    function parts(v) {
      if (typeof v !== "string") return null;
      var m = v.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
      if (!m) return null;
      return [
        parseInt(m[1], 10),
        parseInt(m[2] || "0", 10),
        parseInt(m[3] || "0", 10)
      ];
    }
    var pa = parts(a);
    var pb = parts(b);
    if (!pa || !pb) return 0;
    for (var i = 0; i < 3; i++) {
      if (pa[i] > pb[i]) return 1;
      if (pa[i] < pb[i]) return -1;
    }
    return 0;
  }

  // Busca updates.json sempre da rede (nunca do cache do navegador nem
  // do SW — o SW não intercepta updates.json). Timeout curto: sem rede,
  // o app continua funcionando e a Central informa que não foi possível
  // verificar (estado "offline", nunca erro fatal).
  function fetchUpdates() {
    var controller = null;
    var timeoutId = null;
    var fetchPromise;
    try {
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        timeoutId = setTimeout(function () {
          try {
            controller.abort();
          } catch (e) {
            /* ignora */
          }
        }, CHECK_TIMEOUT_MS);
      }
      fetchPromise = fetch(UPDATES_URL, {
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
    } catch (e) {
      return Promise.reject(e);
    }
    return fetchPromise
      .then(function (response) {
        if (!response || !response.ok) {
          throw new Error("updates.json HTTP " + (response ? response.status : "?"));
        }
        return response.json();
      })
      .then(function (data) {
        return data;
      })
      .finally(function () {
        if (timeoutId) clearTimeout(timeoutId);
      });
  }

  // Última versão estável do canal stable (só status "estavel").
  function latestStable(manifest) {
    if (!manifest || typeof manifest !== "object") return null;
    var channels = manifest.channels || {};
    var stable = channels.stable || {};
    var latest = stable.latest;
    if (!latest) return null;
    var versions = manifest.versions || [];
    for (var i = 0; i < versions.length; i++) {
      var v = versions[i];
      if (v && v.version === latest && v.channel === "stable" && v.status === "estavel") {
        return v;
      }
    }
    return null;
  }

  // Compatibilidade com este dispositivo (PWA iOS): só oferece a entrada
  // se platform for ios-pwa e o min_os for atendido. O iOS é detectado
  // pelo userAgent; se não for iOS (ex.: desktop), oferece normalmente
  // (o PWA no desktop usa o mesmo fluxo SW).
  function isCompatible(entry) {
    if (!entry) return false;
    if (entry.platform && entry.platform !== "ios-pwa") return false;
    if (!entry.min_os) return true;
    var m = String(entry.min_os).match(/iOS\s+(\d+)(?:\.(\d+))?/i);
    if (!m) return true;
    var ua = navigator.userAgent || "";
    var ios = ua.match(/OS (\d+)_(\d+)/);
    if (!ios) return true; // não é iOS: não há o que verificar
    var major = parseInt(ios[1], 10);
    var minor = parseInt(ios[2], 10);
    var needMajor = parseInt(m[1], 10);
    var needMinor = parseInt(m[2] || "0", 10);
    if (major > needMajor) return true;
    if (major < needMajor) return false;
    return minor >= needMinor;
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function show(el, visible) {
    if (!el) return;
    if (visible) {
      el.removeAttribute("hidden");
    } else {
      el.setAttribute("hidden", "");
    }
  }

  // Renderiza banner + Central conforme o estado atual. Nunca afirma
  // "atualizado" sem ter confirmado a versão carregada.
  function render() {
    var banner = $("update-banner");
    var bannerText = $("update-banner-text");
    var center = $("update-center");
    var installedEl = $("update-installed-version");
    var latestEl = $("update-latest-version");
    var statusEl = $("update-status");
    var notesEl = $("update-notes");
    var updateBtn = $("update-apply");
    var progress = $("update-progress");
    var progressBar = $("update-progress-bar");

    if (installedEl) installedEl.textContent = "v" + APP_VERSION;
    if (latestEl) {
      latestEl.textContent = latestEntry ? "v" + latestEntry.version : "—";
    }
    if (notesEl) {
      if (latestEntry) {
        var lines = [];
        if (latestEntry.notes) lines.push(latestEntry.notes);
        var changelog = latestEntry.changelog || [];
        var fixes = latestEntry.fixes || [];
        changelog.forEach(function (c) {
          lines.push("• " + c);
        });
        fixes.forEach(function (f) {
          lines.push("✓ " + f);
        });
        notesEl.textContent = lines.join("\n");
      } else {
        notesEl.textContent = "";
      }
    }

    var bannerVisible = false;
    var bannerMsg = "";
    var statusMsg = "";
    var canUpdate = false;
    var showProgress = false;

    if (checkState === "available" && latestEntry) {
      bannerVisible = !lsGet(LS_DISMISSED_PREFIX + latestEntry.version);
      bannerMsg = "Atualização disponível — v" + latestEntry.version;
      statusMsg = "Atualização disponível — v" + latestEntry.version;
      canUpdate = true;
    } else if (checkState === "up-to-date") {
      statusMsg = "Você está na versão mais recente";
    } else if (checkState === "checking") {
      statusMsg = "Verificando atualizações…";
    } else if (checkState === "updating") {
      statusMsg = "Baixando e instalando a nova versão…";
      showProgress = true;
    } else if (checkState === "done") {
      statusMsg = "Atualizado para v" + APP_VERSION;
    } else if (checkState === "error") {
      statusMsg = "Não foi possível verificar atualizações" + (checkError ? " — " + checkError : "");
    } else if (checkState === "offline") {
      statusMsg = "Sem conexão — não foi possível verificar atualizações. A versão instalada continua funcionando.";
    } else if (checkState === "incompatible") {
      statusMsg = "Esta versão não é compatível com este dispositivo.";
    } else {
      statusMsg = "Verificação de atualização ainda não executada.";
    }

    if (bannerText) bannerText.textContent = bannerMsg;
    show(banner, bannerVisible);
    if (statusEl) statusEl.textContent = statusMsg;
    if (updateBtn) updateBtn.disabled = !canUpdate;
    if (progress) {
      show(progress, showProgress);
      if (progressBar) progressBar.style.width = showProgress ? "60%" : "0%";
    }
    if (center) {
      center.setAttribute("data-state", checkState);
    }
  }

  function openCenter() {
    var overlay = $("update-center-overlay");
    show(overlay, true);
    render();
  }

  function closeCenter() {
    var overlay = $("update-center-overlay");
    show(overlay, false);
  }

  function dismissUpdate() {
    if (latestEntry) {
      lsSet(LS_DISMISSED_PREFIX + latestEntry.version, new Date().toISOString());
    }
    closeCenter();
    render();
  }

  // Pergunta ao SW ativo qual versão ele está servindo (para confirmar
  // a versão carregada depois de uma atualização). Fallback: a versão
  // bundled deste build. Timeout curto; nunca trava a Central.
  function confirmLoadedVersion(timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) {
        if (done) return;
        done = true;
        resolve(v);
      }
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          var onMessage = function (event) {
            var data = event.data || {};
            if (data.type === "VERSION" && data.version) {
              navigator.serviceWorker.removeEventListener("message", onMessage);
              finish(String(data.version));
            }
          };
          navigator.serviceWorker.addEventListener("message", onMessage);
          navigator.serviceWorker.controller.postMessage({ type: "GET_VERSION" });
          setTimeout(function () {
            try {
              navigator.serviceWorker.removeEventListener("message", onMessage);
            } catch (e) {
              /* ignora */
            }
            finish(APP_VERSION);
          }, timeoutMs || 3000);
          return;
        }
      } catch (e) {
        /* ignora e usa o fallback */
      }
      finish(APP_VERSION);
    });
  }

  // Depois de um reload por atualização, confirma a versão carregada e
  // mostra o resultado na Central (só afirma "Atualizado para X" se a
  // versão carregada for a alvo). Retorna Promise<boolean>: true quando
  // havia uma atualização pendente de confirmação (estado "done" ou
  // "error" definido), false quando não havia alvo. O init aguarda
  // esse resultado antes de verificar updates.json, para a verificação
  // automática não sobrescrever a confirmação com "mais recente".
  function confirmAfterReload() {
    var target = lsGet(LS_TARGET);
    if (!target) return Promise.resolve(false);
    return confirmLoadedVersion(3000).then(function (loaded) {
      if (semverCompare(loaded, target) === 0) {
        checkState = "done";
        lsDel(LS_TARGET);
        render();
        openCenter();
      } else {
        checkState = "error";
        checkError = "a versão carregada (" + loaded + ") não é a alvo (" + target + "). A versão anterior continua instalada.";
        lsDel(LS_TARGET);
        render();
        openCenter();
      }
      return true;
    });
  }

  // Verifica updates.json e atualiza o estado. Não toca no SW aqui
  // (só pede registration.update() para o navegador checar o sw.js).
  function checkForUpdate() {
    if (checkState === "updating") return Promise.resolve();
    checkState = "checking";
    checkError = "";
    render();
    if (registration && typeof registration.update === "function") {
      try {
        registration.update().catch(function () {
          /* falha de update do SW não impede a verificação de versão */
        });
      } catch (e) {
        /* ignora */
      }
    }
    return fetchUpdates()
      .then(function (manifest) {
        latestEntry = latestStable(manifest);
        if (!latestEntry) {
          checkState = "up-to-date";
          checkError = "";
          render();
          return;
        }
        if (semverCompare(latestEntry.version, APP_VERSION) <= 0) {
          checkState = "up-to-date";
          render();
          return;
        }
        if (!isCompatible(latestEntry)) {
          checkState = "incompatible";
          render();
          return;
        }
        checkState = "available";
        render();
      })
      .catch(function (err) {
        var msg = err && err.message ? String(err.message) : "";
        var isOffline =
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          /Failed to fetch|NetworkError|network|offline|abort/i.test(msg);
        checkState = isOffline ? "offline" : "error";
        checkError = isOffline ? "" : msg;
        render();
      });
  }

  // Aplica a atualização: só com SW waiting (nunca força ativação sem
  // SW novo). Envia SKIP_WAITING, guarda a versão alvo e recarrega
  // quando o SW novo assumir (controllerchange). Se não houver SW
  // waiting, recarrega a página (o navegador baixa o shell novo).
  function applyUpdate() {
    if (checkState !== "available" || !latestEntry) return;
    checkState = "updating";
    checkError = "";
    render();
    lsSet(LS_TARGET, latestEntry.version);

    function reloadOnce() {
      if (reloadedForUpdate) return;
      reloadedForUpdate = true;
      setTimeout(function () {
        window.location.reload();
      }, 400);
    }

    try {
      if (waitingWorker) {
        if (navigator.serviceWorker) {
          navigator.serviceWorker.addEventListener("controllerchange", reloadOnce, { once: true });
        }
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
        // Segurança: se o controllerchange não chegar, recarrega mesmo
        // assim após 5 s (a página nova vem da rede, network-first).
        setTimeout(reloadOnce, 5000);
        return;
      }
      if (registration && registration.waiting) {
        waitingWorker = registration.waiting;
        if (navigator.serviceWorker) {
          navigator.serviceWorker.addEventListener("controllerchange", reloadOnce, { once: true });
        }
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
        setTimeout(reloadOnce, 5000);
        return;
      }
    } catch (e) {
      /* cai para o reload simples */
    }
    // Sem SW waiting (ex.: SW não suportado): recarrega a página.
    reloadOnce();
  }

  function trackWaitingWorker(worker) {
    if (!worker) return;
    waitingWorker = worker;
  }

  function init(swRegistration) {
    registration = swRegistration || null;
    if (registration) {
      trackWaitingWorker(registration.waiting);
      if (typeof registration.addEventListener === "function") {
        registration.addEventListener("updatefound", function () {
          var worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", function () {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              trackWaitingWorker(worker);
              // Há SW novo esperando: re-verifica a versão para o
              // banner/Central refletirem a atualização disponível.
              checkForUpdate();
            }
          });
        });
      }
    }

    // Liga os botões da Central e do banner (se existirem no HTML).
    var applyBtn = $("update-apply");
    if (applyBtn) applyBtn.addEventListener("click", applyUpdate);
    var laterBtn = $("update-later");
    if (laterBtn) laterBtn.addEventListener("click", dismissUpdate);
    var closeBtn = $("update-close");
    if (closeBtn) closeBtn.addEventListener("click", closeCenter);
    var bannerBtn = $("update-banner-action");
    if (bannerBtn) bannerBtn.addEventListener("click", openCenter);
    var openBtn = $("update-open-topbar");
    if (openBtn) openBtn.addEventListener("click", openCenter);
    var openBtn2 = $("update-open");
    if (openBtn2) openBtn2.addEventListener("click", closeCenter);

    render();
    // Primeiro confirma uma eventual atualização recém-aplicada; só
    // depois verifica updates.json. Se a confirmação aconteceu, a
    // verificação automática não roda (o estado "done"/"error" da
    // confirmação não é sobrescrito por "mais recente").
    confirmAfterReload().then(function (confirmed) {
      if (!confirmed) checkForUpdate();
    });
  }

  window.NashUpdates = {
    version: APP_VERSION,
    init: init,
    check: checkForUpdate,
    open: openCenter,
    close: closeCenter,
    apply: applyUpdate
  };
})();
