/**
 * NASH 0.1 — App.js integrado ao roteador híbrido
 * ------------------------------------------------
 * Versão multiplataforma (PC, iPhone, Android, tablet) + painel de
 * chaves para uso sem console. Workspace apenas — sem push.
 *
 * O que mudou em relação ao App.js integrado v3:
 * - Painel "Configurar": abre na própria página, salva as chaves com
 *   NashRouter.setKey() (só localStorage, nash:key:<provedor>), os
 *   endpoints de Colab/Kaggle e o local-first com NashRouter.setConfig().
 *   "Apagar chaves" usa NashRouter.clearKeys(). Nenhum valor de chave
 *   é exibido nem pré-preenchido: o painel mostra só "salva / sem chave".
 * - Registro do service worker (PWA), só se o navegador suportar.
 * - Status no topo agora usa o <span class="status-text">, para o
 *   ponto visual não sumir ao trocar o texto.
 * - Lógica de chat e fallback do roteador v3: sem nenhuma mudança.
 *
 * Otimização para navegador (0.1-browser-opt):
 * - O script roda no fim do <body> sem "defer": a interface inicializa
 *   na hora, sem esperar o DOMContentLoaded (que aguardaria o
 *   nash-router.js com defer). O campo de mensagem funciona mesmo
 *   com 3G lento, antes do roteador terminar de carregar.
 * - Ao enviar, o app espera até 3s pelo roteador antes de cair no
 *   modo local — uma mensagem enviada cedo ainda usa a IA.
 * - Status inicial "Pronto" ao carregar: o chat já pode ser usado.
 *
 * Correção do Gemini + diagnóstico (0.1-router-fix):
 * - O roteador agora envia a chave do Gemini como ?key= na URL (o
 *   header x-goog-api-key devolvia 404 vazio com chaves novas 'AQ.').
 * - Botão "Testar conexão" no painel: roda NashRouter.testAll() e
 *   mostra uma linha por provedor (OK / falhou — motivo / sem chave).
 *
 * Agente executor (0.2):
 * - O Nash Agent agora EXECUTA melhorias de verdade: com um token
 *   do GitHub salvo no painel (só localStorage, nash:key:github),
 *   ele cria branch nash/evolucao-*, commita os arquivos e abre PR.
 *   Nunca envia direto para a main e nunca funde o próprio PR.
 * - A seção "Evolução" virou "Melhorias": cada item tem o botão
 *   "Executar melhoria" e o ciclo do agente termina executando a
 *   próxima melhoria, em vez de só listar propostas.
 *
 * Fase 1 — Missões (nash-mission.js):
 * - Tela "Missões" com o placar NASH REALITY CHECK (só números de
 *   testes reais; campo sem dado mostra "—") e a primeira missão
 *   real: "Gerar imagem" via Pollinations (grátis, sem chave).
 *   A missão guarda checkpoint após cada etapa, retoma de onde
 *   parou e só mostra o arquivo com a prova de execução.
 *
 * As chaves NÃO vão no código: o usuário as digita na interface
 * e elas ficam só no localStorage do navegador.
 */

// O script está no fim do <body>, então o DOM já existe. Se por algum
// motivo o formulário ainda não estiver lá (script movido para o <head>,
// por exemplo), espera o DOMContentLoaded uma única vez.
function initNash() {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");

  if (!form || !input) {
    console.error("NASH: formulário ou campo de mensagem não encontrado.");
    return;
  }

  // ---------- Service worker (PWA, offline do app shell) ----------
  // A Central de Atualizações (nash-updates.js) gerencia a atualização
  // controlada: o registro é passado para ela, que pede update(),
  // acompanha updatefound e só ativa o SW novo com consentimento do
  // usuário (mensagem SKIP_WAITING após o toque em ATUALIZAR NASH).
  if ("serviceWorker" in navigator) {
    // SW novo assumiu (skipWaiting+claim no sw.js): recarrega 1x pra
    // página entrar no shell novo sem fechar/reabrir. Guarda evita loop.
    var swReloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (swReloaded) return;
      swReloaded = true;
      window.location.reload();
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker
        // updateViaCache:'none' — o GitHub Pages serve sw.js com
        // max-age=600 e o Safari iOS reusava o sw.js velho do cache
        // HTTP, nunca enxergando a versão nova (PWA preso na antiga).
        .register("sw.js", { updateViaCache: "none" })
        .then((registration) => {
          // Checa atualização já, ao voltar pro app e a cada 5 min
          // com o app aberto — sem depender de fechar/reabrir.
          var checkUpdate = () => registration.update().catch(() => {});
          checkUpdate();
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") checkUpdate();
          });
          setInterval(checkUpdate, 5 * 60 * 1000);
          if (window.NashUpdates && typeof window.NashUpdates.init === "function") {
            window.NashUpdates.init(registration);
          }
        })
        .catch((e) => {
          console.warn("NASH: service worker não registrado.", e);
          // Sem SW, a Central ainda verifica updates.json (banner +
          // Central funcionam; a aplicação é só um reload da página).
          if (window.NashUpdates && typeof window.NashUpdates.init === "function") {
            window.NashUpdates.init(null);
          }
        });
    });
  } else if (window.NashUpdates && typeof window.NashUpdates.init === "function") {
    // Sem suporte a service worker: a Central ainda verifica a versão.
    window.NashUpdates.init(null);
  }

  // ---------- Painel de configuração (chaves, sem console) ----------
  // Provedores com campo de chave no painel. A lista é só de UI: quem
  // decide se o provedor é tentado é o roteador (sem chave, ele pula).
  var KEY_FIELDS = [
    { provider: "gemini", inputId: "key-gemini" },
    { provider: "groq", inputId: "key-groq" },
    { provider: "openrouter", inputId: "key-openrouter" },
    { provider: "mistral", inputId: "key-mistral" }
  ];

  var overlay = document.getElementById("settings-overlay");
  var settingsForm = document.getElementById("settings-form");
  var feedbackEl = document.getElementById("settings-feedback");
  var localFirstToggle = document.getElementById("toggle-local-first");
  var colabInput = document.getElementById("endpoint-colab");
  var kaggleInput = document.getElementById("endpoint-kaggle");

  function router() {
    return window.NashRouter || null;
  }

  // A seção Evolução (mais abaixo) atribui aqui a função que
  // redesenha log e propostas — openSettings chama ela ao abrir.
  var renderAgentFn = function () {};

  function setFeedback(text) {
    if (feedbackEl) feedbackEl.textContent = text || "";
  }

  // Mostra só se existe chave salva — nunca o valor da chave.
  function refreshKeyStatus() {
    var r = router();
    KEY_FIELDS.forEach(function (f) {
      var badge = document.querySelector(
        '[data-key-status="' + f.provider + '"]'
      );
      if (!badge) return;
      var saved = false;
      try {
        saved = !!(r && typeof r.getKey === "function" && r.getKey(f.provider));
      } catch (e) {
        saved = false;
      }
      badge.classList.toggle("saved", saved);
      badge.textContent = saved ? "salva" : "não configurada";
    });
  }

  // Mostra só se existe token do GitHub salvo — nunca o valor.
  function refreshGithubStatus() {
    var a = window.NashAgent || null;
    var badge = document.querySelector('[data-key-status="github"]');
    if (!badge) return;
    var saved = false;
    try {
      saved = !!(a && typeof a.getGithubStatus === "function" && a.getGithubStatus().hasToken);
    } catch (e) {
      saved = false;
    }
    badge.classList.toggle("saved", saved);
    badge.textContent = saved ? "salvo" : "não configurado";
  }

  function refreshConfigFields() {
    var r = router();
    if (!r || typeof r.getConfig !== "function") return;
    try {
      var cfg = r.getConfig();
      if (localFirstToggle) localFirstToggle.checked = cfg.localFirst === true;
      if (colabInput && cfg.colab && cfg.colab.baseUrl) {
        colabInput.value = cfg.colab.baseUrl;
      }
      if (kaggleInput && cfg.kaggle && cfg.kaggle.baseUrl) {
        kaggleInput.value = cfg.kaggle.baseUrl;
      }
    } catch (e) {
      /* config ilegível: mantém os valores padrão do formulário */
    }
  }

  // ----- CORE (OPERAÇÃO ONE 1B): login/status reais, token nunca exibido -----
  function core() { return window.NashCore || null; }

  function paintCoreStatus(st) {
    var el = document.getElementById("core-status");
    if (el && st) el.textContent = st.label + (st.detail ? " — " + st.detail : "");
    document.querySelectorAll('[data-stat="core"]').forEach(function (card) {
      card.textContent = !st ? "—"
        : st.state === "logado" ? "logado"
        : st.state === "online" ? "online"
        : st.state === "sem-ponte" ? "sem ponte"
        : "offline";
    });
    var pill = document.getElementById("home-core-text");
    if (pill && st && st.state === "logado") {
      pill.textContent = "CORE logado · chat pelo seu backend";
    }
  }

  function refreshCoreStatus() {
    var c = core();
    var urlEl = document.getElementById("core-url");
    if (c && urlEl && document.activeElement !== urlEl) urlEl.value = c.getUrl();
    if (!c) { paintCoreStatus(null); return Promise.resolve(null); }
    return c.status().then(function (st) { paintCoreStatus(st); return st; })
      .catch(function () { paintCoreStatus({ state: "offline", label: "CORE offline" }); return null; });
  }

  function wireCoreSettings() {
    var loginBtn = document.getElementById("core-login");
    var logoutBtn = document.getElementById("core-logout");
    if (loginBtn) loginBtn.addEventListener("click", function () {
      var c = core();
      var urlEl = document.getElementById("core-url");
      var passEl = document.getElementById("core-password");
      var el = document.getElementById("core-status");
      if (!c) { if (el) el.textContent = "Cliente CORE não carregado. Recarregue a página."; return; }
      if (urlEl) urlEl.value = c.setUrl(urlEl.value);
      loginBtn.disabled = true;
      if (el) el.textContent = "Entrando no CORE…";
      c.login(passEl ? passEl.value : "").then(function () {
        if (passEl) passEl.value = "";
        return refreshCoreStatus();
      }).catch(function (e) {
        if (el) el.textContent = (e && e.message) || "Não consegui entrar no CORE agora.";
      }).finally(function () { loginBtn.disabled = false; });
    });
    if (logoutBtn) logoutBtn.addEventListener("click", function () {
      var c = core();
      if (!c) return;
      logoutBtn.disabled = true;
      c.logout().then(refreshCoreStatus).finally(function () { logoutBtn.disabled = false; });
    });
  }
  wireCoreSettings();
  refreshCoreStatus();

  function openSettings() {
    if (!overlay) return;
    // Nunca pré-preenche valores de chave: o campo fica vazio e o
    // selo "salva" indica que já existe uma guardada.
    KEY_FIELDS.forEach(function (f) {
      var el = document.getElementById(f.inputId);
      if (el) el.value = "";
    });
    // Nunca pré-preenche o token: o campo fica vazio e o selo
    // "salvo" indica que já existe um guardado.
    var tokenEl = document.getElementById("key-github");
    if (tokenEl) tokenEl.value = "";
    refreshKeyStatus();
    refreshGithubStatus();
    var corePass = document.getElementById("core-password");
    if (corePass) corePass.value = "";
    refreshCoreStatus();
    refreshConfigFields();
    renderAgentFn();
    setFeedback("");
    overlay.hidden = false;
    var first = document.getElementById("key-gemini");
    if (first) first.focus();
  }

  function closeSettings() {
    if (!overlay) return;
    overlay.hidden = true;
    setFeedback("");
    var openBtn = document.getElementById("settings-open");
    if (openBtn) openBtn.focus();
  }

  var openBtn = document.getElementById("settings-open");
  if (openBtn) openBtn.addEventListener("click", openSettings);
  var closeBtn = document.getElementById("settings-close");
  if (closeBtn) closeBtn.addEventListener("click", closeSettings);
  if (overlay) {
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeSettings();
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && overlay && !overlay.hidden) closeSettings();
  });

  if (settingsForm) {
    settingsForm.addEventListener("submit", (event) => {
      event.preventDefault();
      var r = router();
      if (!r || typeof r.setKey !== "function") {
        setFeedback("Roteador não carregado. Recarregue a página e tente de novo.");
        return;
      }

      try {
        var savedKeys = [];
        KEY_FIELDS.forEach(function (f) {
          var el = document.getElementById(f.inputId);
          var value = el ? el.value.trim() : "";
          // Campo vazio = manter a chave já salva (não apaga, não grava vazio).
          if (value) {
            r.setKey(f.provider, value);
            savedKeys.push(f.provider);
            el.value = "";
          }
        });

        var patch = {
          localFirst: localFirstToggle ? localFirstToggle.checked : false
        };
        var colabUrl = colabInput ? colabInput.value.trim() : "";
        var kaggleUrl = kaggleInput ? kaggleInput.value.trim() : "";
        patch.colab = { enabled: !!colabUrl, baseUrl: colabUrl };
        patch.kaggle = { enabled: !!kaggleUrl, baseUrl: kaggleUrl };
        if (typeof r.setConfig === "function") r.setConfig(patch);

        var tokenInput = document.getElementById("key-github");
        var tokenValue = tokenInput ? tokenInput.value.trim() : "";
        var tokenSaved = false;
        if (tokenValue) {
          var a = window.NashAgent || null;
          if (a && typeof a.setGithubToken === "function") {
            tokenSaved = a.setGithubToken(tokenValue);
            if (tokenInput) tokenInput.value = "";
          }
        }
        refreshKeyStatus();
        refreshGithubStatus();
        setFeedback(
          savedKeys.length || tokenSaved
            ? "Salvo. " +
              (savedKeys.length ? "Chave(s) guardada(s) neste navegador: " + savedKeys.join(", ") + ". " : "") +
              (tokenSaved ? "Token do GitHub guardado neste navegador." : "")
            : "Salvo. Nenhuma chave nova — as já salvas foram mantidas."
        );
      } catch (e) {
        console.error("NASH: falha ao salvar configurações.", e);
        setFeedback("Não consegui salvar. Verifique os campos e tente de novo.");
      }
    });

    var clearBtn = document.getElementById("settings-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        var r = router();
        try {
          if (r && typeof r.clearKeys === "function") r.clearKeys();
          if (r && typeof r.setConfig === "function") {
            r.setConfig({
              colab: { enabled: false, baseUrl: "" },
              kaggle: { enabled: false, baseUrl: "" }
            });
          }
        } catch (e) {
          console.error("NASH: falha ao apagar chaves.", e);
        }
        if (colabInput) colabInput.value = "";
        if (kaggleInput) kaggleInput.value = "";
        KEY_FIELDS.forEach(function (f) {
          var el = document.getElementById(f.inputId);
          if (el) el.value = "";
        });
        refreshKeyStatus();
        setFeedback("Chaves apagadas deste navegador.");
        if (testResultsEl) testResultsEl.textContent = "";
      });
    }

    var clearTokenBtn = document.getElementById("settings-clear-token");
    if (clearTokenBtn) {
      clearTokenBtn.addEventListener("click", function () {
        var a = window.NashAgent || null;
        try {
          if (a && typeof a.clearGithubToken === "function") a.clearGithubToken();
        } catch (e) {
          console.error("NASH: falha ao apagar token do GitHub.", e);
        }
        var tokenInput = document.getElementById("key-github");
        if (tokenInput) tokenInput.value = "";
        refreshGithubStatus();
        setFeedback("Token do GitHub apagado deste navegador.");
      });
    }

    // "Testar conexão": roda NashRouter.testAll() e mostra uma linha
    // por provedor ("Gemini: OK" / "Gemini: falhou — HTTP 404" /
    // "Groq: falhou — sem chave"). Usa só textContent, então nenhum
    // valor vindo do roteador vira HTML. Limpa os resultados ao apagar.
    var testBtn = document.getElementById("settings-test");
    var testResultsEl = document.getElementById("settings-test-results");
    if (testBtn) {
      testBtn.addEventListener("click", () => {
        var r = router();
        if (!r || typeof r.testAll !== "function") {
          if (testResultsEl) {
            testResultsEl.textContent =
              "Diagnóstico indisponível: roteador não carregado. Recarregue a página e tente de novo.";
          }
          return;
        }
        testBtn.disabled = true;
        if (testResultsEl) testResultsEl.textContent = "Testando conexão…";
        r.testAll()
          .then((results) => {
            if (!testResultsEl) return;
            testResultsEl.textContent = "";
            (results || []).forEach((res) => {
              var line = document.createElement("div");
              line.textContent =
                res.label +
                ": " +
                (res.ok ? "OK" : "falhou — " + (res.error || "erro desconhecido"));
              testResultsEl.appendChild(line);
            });
          })
          .catch((e) => {
            console.error("NASH: falha no diagnóstico.", e);
            if (testResultsEl) {
              testResultsEl.textContent = "Não consegui testar. Recarregue a página e tente de novo.";
            }
          })
          .finally(() => {
            testBtn.disabled = false;
          });
      });
    }

    // ---------- Evolução — Nash Agent EXECUTOR (0.2) ----------
    // O agente vive em nash-agent.js e guarda tudo em localStorage.
    // A UI mostra o log, as melhorias e o log de execução, e dispara
    // a execução (branch + PR). O agente nunca funde o próprio PR.
    var agentGoalInput = document.getElementById("agent-goal");
    var agentRunBtn = document.getElementById("agent-run");
    var agentLogEl = document.getElementById("agent-log");
    var agentImprovementsEl = document.getElementById("agent-improvements");
    var agentExecutionsEl = document.getElementById("agent-executions");

    function agent() {
      return window.NashAgent || null;
    }

    function renderAgentLog() {
      if (!agentLogEl) return;
      var a = agent();
      var entries = [];
      try {
        entries = a && typeof a.getLog === "function" ? a.getLog() : [];
      } catch (e) {
        entries = [];
      }
      agentLogEl.textContent = "";
      var last = entries.slice(-5);
      if (!last.length) {
        var empty = document.createElement("div");
        empty.textContent = "Log de evolução vazio — rode um ciclo do agente.";
        agentLogEl.appendChild(empty);
        return;
      }
      last.forEach(function (entry) {
        var line = document.createElement("div");
        line.textContent = "[" + (entry.type || "log") + "] " + (entry.text || "");
        agentLogEl.appendChild(line);
      });
    }

    var IMPROVEMENT_STATUS_LABELS = {
      pendente: "pendente",
      executando: "executando…",
      "pr-aberta": "PR aberta",
      fundida: "fundida",
      recusada: "recusada"
    };

    function renderImprovements() {
      if (!agentImprovementsEl) return;
      var a = agent();
      var list = [];
      try {
        list = a && typeof a.listImprovements === "function" ? a.listImprovements() : [];
      } catch (e) {
        list = [];
      }
      agentImprovementsEl.textContent = "";
      if (!list.length) {
        var empty = document.createElement("div");
        empty.textContent = "Nenhuma melhoria ainda.";
        agentImprovementsEl.appendChild(empty);
        return;
      }
      var hasToken = false;
      try {
        hasToken = !!(a && typeof a.getGithubStatus === "function" && a.getGithubStatus().hasToken);
      } catch (e) {
        hasToken = false;
      }
      list.forEach(function (imp) {
        var card = document.createElement("div");
        card.className = "agent-improvement";
        var title = document.createElement("strong");
        title.textContent = imp.title;
        card.appendChild(title);
        var status = document.createElement("span");
        status.className = "agent-improvement-status";
        status.textContent = " · " + (IMPROVEMENT_STATUS_LABELS[imp.status] || imp.status);
        card.appendChild(status);
        var why = document.createElement("p");
        why.textContent = imp.why || "";
        card.appendChild(why);
        if (imp.changes) {
          var changes = document.createElement("p");
          changes.textContent = "O que muda: " + imp.changes;
          card.appendChild(changes);
        }
        if (imp.prUrl) {
          var prLine = document.createElement("p");
          var prLink = document.createElement("a");
          prLink.href = imp.prUrl;
          prLink.target = "_blank";
          prLink.rel = "noopener";
          prLink.textContent = "Ver PR" + (imp.prNumber ? " #" + imp.prNumber : "");
          prLine.appendChild(prLink);
          card.appendChild(prLine);
        }
        var actions = document.createElement("div");
        actions.className = "agent-improvement-actions";
        var canExecute = imp.status === "pendente" && imp.edits && imp.edits.length;
        if (canExecute) {
          var execBtn = document.createElement("button");
          execBtn.type = "button";
          execBtn.textContent = "Executar melhoria";
          execBtn.disabled = !hasToken;
          if (!hasToken) {
            execBtn.title = "Salve o token do GitHub no campo acima para executar.";
          }
          execBtn.addEventListener("click", function () {
            execBtn.disabled = true;
            execBtn.textContent = "Executando…";
            Promise.resolve()
              .then(function () { return a.executeImprovement(imp); })
              .then(function (res) {
                if (res && res.ok) {
                  setFeedback("Melhoria executada: PR aberta — " + res.prUrl);
                } else {
                  setFeedback("Não consegui executar: " + ((res && res.error) || "erro desconhecido"));
                }
                renderAgent();
              })
              .catch(function (e) {
                console.error("NASH: falha ao executar melhoria.", e);
                setFeedback("Não consegui executar. Tente de novo.");
                renderAgent();
              });
          });
          actions.appendChild(execBtn);
          if (!hasToken) {
            var hint = document.createElement("small");
            hint.textContent = "Para executar, salve o token do GitHub no campo acima (GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens, só o repo LordCrono/Nash).";
            actions.appendChild(hint);
          }
        }
        var exportBtn = document.createElement("button");
        exportBtn.type = "button";
        exportBtn.textContent = "Exportar Markdown";
        exportBtn.addEventListener("click", function () {
          var md = a.exportImprovement(imp.id);
          if (!md) return;
          var blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
          var url = URL.createObjectURL(blob);
          var link = document.createElement("a");
          link.href = url;
          link.download = "nash-melhoria-" + imp.id + ".md";
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        });
        actions.appendChild(exportBtn);
        if (imp.status === "pendente") {
          var refuseBtn = document.createElement("button");
          refuseBtn.type = "button";
          refuseBtn.textContent = "Recusada";
          refuseBtn.addEventListener("click", function () {
            a.markImprovement(imp.id, "recusada");
            renderAgent();
          });
          actions.appendChild(refuseBtn);
        }
        card.appendChild(actions);
        agentImprovementsEl.appendChild(card);
      });
    }

    function renderExecutions() {
      if (!agentExecutionsEl) return;
      var a = agent();
      var list = [];
      try {
        list = a && typeof a.getExecutions === "function" ? a.getExecutions() : [];
      } catch (e) {
        list = [];
      }
      agentExecutionsEl.textContent = "";
      if (!list.length) {
        var empty = document.createElement("div");
        empty.textContent = "Nenhuma execução ainda — execute uma melhoria acima.";
        agentExecutionsEl.appendChild(empty);
        return;
      }
      list.slice(-5).forEach(function (ex) {
        var line = document.createElement("div");
        line.textContent = ex.title + " — branch " + ex.branch + " — ";
        var link = document.createElement("a");
        link.href = ex.prUrl;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "PR" + (ex.prNumber ? " #" + ex.prNumber : "");
        line.appendChild(link);
        agentExecutionsEl.appendChild(line);
      });
    }

    function renderAgent() {
      renderAgentLog();
      renderImprovements();
      renderExecutions();
      refreshGithubStatus();
      var a = agent();
      if (agentGoalInput && a && typeof a.getGoal === "function") {
        try {
          var g = a.getGoal();
          if (g && !agentGoalInput.value) agentGoalInput.value = g;
        } catch (e) { /* sem meta salva: segue */ }
      }
    }

    if (agentRunBtn) {
      agentRunBtn.addEventListener("click", function () {
        var a = agent();
        if (!a || typeof a.setGoal !== "function") {
          if (agentLogEl) agentLogEl.textContent = "Agente indisponível: recarregue a página e tente de novo.";
          return;
        }
        var goal = agentGoalInput ? agentGoalInput.value.trim() : "";
        agentRunBtn.disabled = true;
        if (agentLogEl) agentLogEl.textContent = "Rodando ciclo do agente…";
        Promise.resolve()
          .then(function () { return a.setGoal(goal); })
          .then(function () {
            renderAgent();
          })
          .catch(function (e) {
            console.error("NASH: falha no ciclo do agente.", e);
            if (agentLogEl) agentLogEl.textContent = "O ciclo falhou. Tente de novo.";
          })
          .finally(function () {
            agentRunBtn.disabled = false;
          });
      });
    }

    // Redesenha log, melhorias e execuções sempre que o painel abre (o
    // nash-agent.js carrega com defer, então pode chegar depois
    // do App.js) e uma vez agora, para o caso de já estar pronto.
    renderAgentFn = renderAgent;
    renderAgent();
  }

  // ---------- Missões — Fase 1 (nash-mission.js) ----------
  // O motor vive em nash-mission.js (defer) e guarda tudo em
  // localStorage. A UI só mostra o placar, as etapas, o arquivo
  // produzido e a prova. Nenhum número aqui é inventado: o placar
  // lê os registros reais, e campo sem dado mostra "—".
  var missionPanel = document.getElementById("mission-panel");
  var missionGrid = document.getElementById("mission-grid");
  var missionPrompt = document.getElementById("mission-prompt");
  var missionStartBtn = document.getElementById("mission-start");
  var missionStepsEl = document.getElementById("mission-steps");
  var missionResultEl = document.getElementById("mission-result");
  var missionImageEl = document.getElementById("mission-image");
  var missionDownloadEl = document.getElementById("mission-download");
  var missionFileEl = document.getElementById("mission-file");
  var missionEvidenceEl = document.getElementById("mission-evidence");
  var missionEvidenceText = document.getElementById("mission-evidence-text");
  var missionResumeEl = document.getElementById("mission-resume");
  var missionResumeBtn = document.getElementById("mission-resume-btn");
  var missionResumeDismissBtn = document.getElementById("mission-resume-dismiss");
  var missionPromptCount = document.getElementById("mission-prompt-count");
  var missionQuantityEl = document.getElementById("mission-quantity");
  var missionHistoryEl = document.getElementById("mission-history");
  var missionPanelTitle = document.getElementById("mission-panel-title");
  var missionIdentityNote = document.getElementById("mission-identity-note");
  var missionIdentityMode = false;
  var missionIdentityDefaultPrompt =
    "Nash sorrindo, close-up, roupa gótica preta SMOKY 2, estacionamento subterrâneo, neon azul e violeta";
  var missionBlobUrl = null;
  var pendingResumeId = null;

  function mission() {
    return window.NashMission || null;
  }

  // O nash-mission.js carrega com defer e pode chegar depois do
  // App.js. Espera até 3s por ele, como o chat faz com o roteador.
  function waitForMission(maxMs) {
    return new Promise(function (resolve) {
      if (window.NashMission) {
        resolve(window.NashMission);
        return;
      }
      var waited = 0;
      var timer = setInterval(function () {
        waited += 100;
        if (window.NashMission) {
          clearInterval(timer);
          resolve(window.NashMission);
        } else if (waited >= maxMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 100);
    });
  }

  function formatBytes(size) {
    if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + " MB";
    if (size >= 1024) return Math.round(size / 1024) + " KB";
    return size + " bytes";
  }

  function formatMs(ms) {
    if (ms == null) return "—";
    if (ms >= 1000) return (ms / 1000).toFixed(1) + "s";
    return ms + "ms";
  }

  function renderRealityCheck() {
    var m = mission();
    if (!m) return;
    var check = null;
    try {
      check = m.realityCheck();
    } catch (e) {
      return;
    }
    if (!check) return;
    ["registered", "tested", "functional", "missionsDone"].forEach(function (key) {
      var el = document.querySelector('[data-reality="' + key + '"]');
      if (el) el.textContent = check[key] == null ? "—" : String(check[key]);
    });
  }

  function renderMissionHistory() {
    var m = mission();
    if (!missionHistoryEl || !m) return;
    var list = [];
    try {
      list = m.listMissions();
    } catch (e) {
      list = [];
    }
    missionHistoryEl.textContent = "";
    if (!list.length) return;
    var title = document.createElement("h4");
    title.textContent = "Missões anteriores";
    missionHistoryEl.appendChild(title);
    list.slice(-5).reverse().forEach(function (rec) {
      var line = document.createElement("div");
      line.className = "mission-history-line";
      var statusText =
        rec.status === "done"
          ? "concluída"
          : rec.status === "failed"
          ? "falhou"
          : "em andamento";
      line.textContent =
        rec.title + " — " + statusText +
        (rec.files && rec.files.length
          ? " · " + rec.files[0].name + " (" + formatBytes(rec.files[0].size) + ")"
          : "");
      missionHistoryEl.appendChild(line);
    });
  }

  function renderMissionSteps(record) {
    if (!missionStepsEl) return;
    missionStepsEl.textContent = "";
    (record.steps || []).forEach(function (s) {
      var line = document.createElement("div");
      var mark = s.status === "ok" ? "✓" : s.status === "failed" ? "✗" : s.status === "running" ? "…" : "·";
      line.textContent =
        mark + " " + s.label +
        (s.attempts > 1 ? " (tentativa " + s.attempts + ")" : "") +
        (s.error ? " — " + s.error : "");
      line.className = "mission-step mission-step-" + s.status;
      missionStepsEl.appendChild(line);
    });
  }

  function renderEvidence(record) {
    if (!missionEvidenceEl || !missionEvidenceText) return;
    var m = mission();
    var evidence = null;
    try {
      evidence = m && typeof m.getEvidence === "function" ? m.getEvidence(record.id) : null;
    } catch (e) {
      evidence = null;
    }
    if (!evidence) {
      missionEvidenceEl.hidden = true;
      return;
    }
    var lines = [];
    lines.push("Missão: " + evidence.title);
    lines.push("Pedido: " + evidence.asked);
    lines.push("Ferramentas: " + (evidence.toolsUsed.join("; ") || "—"));
    lines.push("Tempo: " + formatMs(evidence.elapsedMs));
    lines.push("Etapas:");
    evidence.steps.forEach(function (s) {
      lines.push(
        "  [" + s.status + "] " + s.label +
        (s.error ? " — " + s.error : "")
      );
    });
    lines.push("Arquivos produzidos:");
    if (evidence.files.length) {
      evidence.files.forEach(function (f) {
        lines.push("  " + f.name + " · " + f.type + " · " + formatBytes(f.size));
      });
    } else {
      lines.push("  nenhum — a missão não entregou arquivo");
    }
    if (evidence.identity) {
      lines.push("Mapa de identidade no prompt: " + evidence.identity.method);
      lines.push("Veredicto humano: " + evidence.identity.humanVerdict);
      lines.push("Checklist — conferir contra a foto exata:");
      evidence.identity.checklist.forEach(function (item) {
        lines.push("  [ ] " + item);
      });
    }
    if (evidence.nextStep) lines.push("Próxima etapa: " + evidence.nextStep);
    missionEvidenceText.textContent = lines.join("\n");
    missionEvidenceEl.hidden = false;
  }

  function showMissionResult(record) {
    if (!missionResultEl) return;
    var file = record.files && record.files[0];
    if (!file) {
      missionResultEl.hidden = true;
      return;
    }
    // Prévia: a URL do gerador (sempre re-derivável) ou o blob da sessão.
    if (missionImageEl) {
      missionImageEl.src = missionBlobUrl || file.sourceUrl || "";
      missionImageEl.alt = "Imagem gerada: " + record.asked;
    }
    if (missionDownloadEl) {
      missionDownloadEl.href = missionBlobUrl || file.sourceUrl || "#";
      missionDownloadEl.download = file.name;
      missionDownloadEl.textContent = "Baixar " + file.name;
    }
    if (missionFileEl) {
      missionFileEl.textContent =
        file.name + " · " + file.type + " · " + formatBytes(file.size);
    }
    missionResultEl.hidden = false;
  }

  function updateMissionUI(record) {
    renderMissionSteps(record);
    renderEvidence(record);
    renderRealityCheck();
    renderMissionHistory();
    if (record.status === "done") {
      showMissionResult(record);
    }
  }

  // Ao abrir a página, verifica se há uma missão parada para retomar.
  function checkInterruptedMission() {
    var m = mission();
    if (!m || !missionResumeEl) return;
    var list = [];
    try {
      list = m.listMissions();
    } catch (e) {
      return;
    }
    var interrupted = null;
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].status === "running") {
        interrupted = list[i];
        break;
      }
    }
    // RECUPERAÇÃO P0: missão "running" antiga com missão mais nova
    // já concluída/falhada depois dela é resíduo obsoleto — o
    // banner "missão parada" não pode persistir para sempre.
    // Só oferece retomar se a interrompida for a missão mais
    // recente; senão dispensa e limpa.
    if (interrupted && list.length && list[list.length - 1].id !== interrupted.id) {
      try {
        window.localStorage.setItem("nash:mission-resume-dismissed", interrupted.id);
      } catch (e) {}
      interrupted = null;
    }
    var dismissedId = null;
    try { dismissedId = window.localStorage.getItem("nash:mission-resume-dismissed"); } catch (e) {}
    if (!interrupted || interrupted.id === dismissedId) {
      missionResumeEl.hidden = true;
      pendingResumeId = null;
      return;
    }
    pendingResumeId = interrupted.id;
    if (interrupted.kind === "gerar-imagem-identidade") {
      missionIdentityMode = true;
      if (missionPanelTitle) missionPanelTitle.textContent = "Nash — retrato com mapa de identidade";
      if (missionIdentityNote) missionIdentityNote.hidden = false;
    }
    if (missionPrompt && interrupted.asked) missionPrompt.value = interrupted.asked;
    updateMissionPromptCount();
    missionResumeEl.hidden = false;
    if (missionPanel) missionPanel.hidden = false;
  }

  function missionPromptLimit() {
    return missionIdentityMode ? 300 : 500;
  }

  function updateMissionPromptCount() {
    if (!missionPrompt) return;
    var limit = missionPromptLimit();
    missionPrompt.maxLength = limit;
    if (missionPromptCount) {
      missionPromptCount.textContent = missionPrompt.value.length + " / " + limit + " caracteres";
    }
  }

  function validateMissionPrompt(prompt) {
    var limit = missionPromptLimit();
    if (!prompt) return "Escreva o que a imagem deve mostrar.";
    if (prompt.length < 3) return "Pedido curto demais — descreva a imagem com pelo menos 3 caracteres.";
    if (prompt.length > limit) {
      return "Pedido longo demais (máx. " + limit + " caracteres" +
        (missionIdentityMode ? " com o mapa de identidade" : "") + "). Encurte o texto e tente de novo.";
    }
    return null;
  }

  function runImageMission(prompt, resumeId) {
    var m = mission();
    if (!m) {
      if (missionStepsEl) {
        missionStepsEl.textContent = "Motor de missões indisponível: recarregue a página e tente de novo.";
      }
      return;
    }
    if (missionStartBtn) missionStartBtn.disabled = true;
    if (missionResumeBtn) missionResumeBtn.disabled = true;
    if (missionStepsEl) missionStepsEl.textContent = "Iniciando missão…";
    if (missionResultEl) missionResultEl.hidden = true;
    if (missionEvidenceEl) missionEvidenceEl.hidden = true;

    var onStep = function (record) {
      renderMissionSteps(record);
    };

    // Missão com identidade travada quando o cartão "retrato-nash"
    // foi o escolhido, ou quando a missão parada era desse tipo.
    var isIdentity = missionIdentityMode;
    if (!isIdentity && resumeId) {
      try {
        var interruptedRec = m.getMission(resumeId);
        isIdentity = !!interruptedRec && interruptedRec.kind === "gerar-imagem-identidade";
      } catch (e) {
        isIdentity = false;
      }
    }

    var quality = imageQuality();
    var qualityOpts = {
      width: quality.width, height: quality.height,
      negativePrompt: quality.negativePrompt,
      finalPrompt: (!isIdentity && window.NashBatch && window.NashBatch.applyArtDirection)
        ? window.NashBatch.applyArtDirection(prompt, quality) : null
    };
    var promise;
    if (resumeId) {
      var resumeOpts = qualityOpts;
      try {
        var prior = m.getMission(resumeId);
        var priorUrl = prior && prior.context && prior.context.imageUrl;
        var seedMatch = priorUrl && /[?&]seed=(\d+)/.exec(priorUrl);
        if (seedMatch) resumeOpts.seed = parseInt(seedMatch[1], 10);
      } catch (e) {}
      var def = isIdentity
        ? m.buildIdentityImageMission(prompt, resumeOpts)
        : m.buildImageMission(prompt, resumeOpts);
      promise = m.resumeMission(resumeId, def, { onStep: onStep });
    } else {
      var startOpts = { onStep: onStep };
      Object.keys(qualityOpts).forEach(function (k) { startOpts[k] = qualityOpts[k]; });
      promise = isIdentity
        ? m.startIdentityImageMission(prompt, startOpts)
        : m.startImageMission(prompt, startOpts);
    }

    promise
      .then(function (record) {
        // O blob da sessão (se existir) serve para a prévia e o download.
        try {
          missionBlobUrl = m.getFileObjectUrl(record.id) || missionBlobUrl;
        } catch (e) {
          /* sem blob na sessão: a UI usa a URL do gerador */
        }
        updateMissionUI(record);
        if (record.status === "failed") {
          if (missionStepsEl) {
            var last = document.createElement("div");
            last.textContent =
              "Missão falhou — nada foi inventado. " +
              (record.nextStep || "Tente de novo.");
            missionStepsEl.appendChild(last);
          }
          checkInterruptedMission();
        } else {
          if (missionResumeEl) missionResumeEl.hidden = true;
          pendingResumeId = null;
        }
      })
      .catch(function (e) {
        console.error("NASH: falha na missão.", e);
        if (missionStepsEl) {
          missionStepsEl.textContent = "Não consegui rodar a missão: " + (e && e.message ? e.message : "erro desconhecido");
        }
      })
      .finally(function () {
        if (missionStartBtn) missionStartBtn.disabled = false;
        if (missionResumeBtn) missionResumeBtn.disabled = false;
      });
  }

  if (missionGrid) {
    missionGrid.addEventListener("click", function (event) {
      var card = event.target.closest("[data-mission]");
      if (!card || card.disabled) return;
      var kind = card.getAttribute("data-mission");
      if (kind !== "gerar-imagem" && kind !== "retrato-nash") return;
      missionIdentityMode = kind === "retrato-nash";
      if (missionPanelTitle) {
        missionPanelTitle.textContent = missionIdentityMode
          ? "Nash — retrato com mapa de identidade"
          : "Gerar imagem";
      }
      if (missionIdentityNote) missionIdentityNote.hidden = !missionIdentityMode;
      if (missionIdentityMode && missionPrompt && !missionPrompt.value.trim()) {
        missionPrompt.value = missionIdentityDefaultPrompt;
      }
      updateMissionPromptCount();
      // COMMAND CENTER 2.2: o painel vive na tela Studios — troca
      // de tela antes de abrir/focar (nada de foco em tela escondida).
      if (window.NashViews) window.NashViews.show("studios", true);
      if (missionPanel) {
        missionPanel.hidden = false;
        requestAnimationFrame(function () {
          missionPanel.scrollIntoView({ behavior: "smooth", block: "start" });
          // Teclado só abre em toque direto no cartão; aba/chip
          // sintético (isTrusted=false) só troca de tela.
          if (missionPrompt && event.isTrusted) missionPrompt.focus();
        });
      }
    });
  }

  // QUALIDADE 2.0.6: estilo/formato compartilhados entre os dois
  // painéis e persistidos neste aparelho.
  var missionStyleEl = document.getElementById("mission-style");
  var missionFormatEl = document.getElementById("mission-format");
  var batchStyleEl = document.getElementById("batch-style");
  var batchFormatEl = document.getElementById("batch-format");
  function imageQuality() {
    var style = (missionStyleEl && missionStyleEl.value) ||
      (batchStyleEl && batchStyleEl.value) || "foto";
    var format = (missionFormatEl && missionFormatEl.value) ||
      (batchFormatEl && batchFormatEl.value) || "retrato";
    if (window.NashBatch && window.NashBatch.normalizeQuality) {
      return window.NashBatch.normalizeQuality({ style: style, format: format });
    }
    var dims = { retrato: [832, 1040], quadrado: [1024, 1024],
      paisagem: [1280, 720], story: [720, 1280] }[format] || [832, 1040];
    return { style: style, format: format, width: dims[0], height: dims[1],
      artDirection: style !== "cru", enhance: true,
      negativePrompt: "blurry, low quality, deformed, distorted face, " +
        "extra fingers, bad anatomy, watermark text, oversaturated, noisy" };
  }
  function syncQualitySelectors(source) {
    var q = imageQuality();
    [missionStyleEl, batchStyleEl].forEach(function (el) {
      if (el && el !== source) el.value = q.style;
    });
    [missionFormatEl, batchFormatEl].forEach(function (el) {
      if (el && el !== source) el.value = q.format;
    });
    try {
      window.localStorage.setItem("nash:image-quality:v1",
        JSON.stringify({ style: q.style, format: q.format }));
    } catch (e) {}
  }
  try {
    var savedQ = JSON.parse(window.localStorage.getItem("nash:image-quality:v1") || "null");
    if (savedQ) {
      [missionStyleEl, batchStyleEl].forEach(function (el) { if (el && savedQ.style) el.value = savedQ.style; });
      [missionFormatEl, batchFormatEl].forEach(function (el) { if (el && savedQ.format) el.value = savedQ.format; });
    }
  } catch (e) {}
  [missionStyleEl, missionFormatEl, batchStyleEl, batchFormatEl].forEach(function (el) {
    if (el) el.addEventListener("change", function () { syncQualitySelectors(el); });
  });

  // CORREÇÃO 2.0.5: painel principal e lote são O MESMO fluxo.
  // Quantidade > 1 (seletor ou "prompt xN") entra na fila do lote
  // com countdown visível; xN nunca é ignorado em silêncio.
  function missionQuantity() {
    var n = parseInt(missionQuantityEl && missionQuantityEl.value, 10);
    if (!n || n < 1) n = 1;
    return Math.min(20, n);
  }
  function missionTotalCount(prompt) {
    if (window.NashBatch && window.NashBatch.parsePromptCount) {
      return window.NashBatch.parsePromptCount(prompt, missionQuantity());
    }
    var m = /^(.*?)\s*[x×]\s*(\d{1,2})$/i.exec(prompt || "");
    return m ? Math.min(50, parseInt(m[2], 10)) : missionQuantity();
  }
  function missionBasePrompt(prompt) {
    var m = /^(.*?)\s*[x×]\s*(\d{1,2})$/i.exec(prompt || "");
    return m ? m[1].trim() : prompt;
  }
  function updateMissionStartLabel() {
    if (!missionStartBtn) return;
    var prompt = missionPrompt ? missionPrompt.value.trim() : "";
    var total = missionTotalCount(prompt);
    missionStartBtn.textContent = total > 1
      ? "Gerar " + total + " imagens em lote"
      : "Gerar imagem";
  }

  if (missionStartBtn) {
    missionStartBtn.addEventListener("click", function () {
      var prompt = missionPrompt ? missionPrompt.value.trim() : "";
      var base = missionBasePrompt(prompt);
      var invalid = validateMissionPrompt(base);
      if (invalid) {
        if (missionStepsEl) missionStepsEl.textContent = invalid;
        if (missionPrompt) missionPrompt.focus();
        return;
      }
      var total = missionTotalCount(prompt);
      if (total <= 1) {
        runImageMission(base, null);
        return;
      }
      // Várias imagens: mesma fila do lote, com countdown fixo.
      if (missionStepsEl) {
        missionStepsEl.textContent = "Entrando na fila de lote (" + total +
          " imagens)… a contagem fica fixa no rodapé da tela.";
      }
      waitForBatch(30000).then(function (q) {
        if (!q) {
          if (missionStepsEl) {
            missionStepsEl.textContent = "Motor de lote não carregou (rede lenta?). " +
              "Recarregue a página e tente de novo — nada foi gerado.";
          }
          return;
        }
        var expanded = window.NashBatch.expandPrompts(prompt, missionQuantity(), null, imageQuality());
        if (missionIdentityMode) {
          var m = mission();
          if (m && m.buildIdentityPrompt) {
            expanded = expanded.map(function (it) {
              it.effectivePrompt = m.buildIdentityPrompt(it.prompt);
              it.translationNote = "mapa de identidade (NASH ID) no prompt";
              return it;
            });
          }
        }
        q.startNewBatch(expanded);
        q.run();
        var panel = document.getElementById("batch-panel");
        if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  if (missionResumeBtn) {
    missionResumeBtn.addEventListener("click", function () {
      var prompt = missionPrompt ? missionPrompt.value.trim() : "";
      if (!pendingResumeId) return;
      var invalid = validateMissionPrompt(prompt);
      if (invalid) {
        if (missionStepsEl) missionStepsEl.textContent = invalid;
        if (missionPrompt) missionPrompt.focus();
        return;
      }
      runImageMission(prompt, pendingResumeId);
    });
  }

  if (missionResumeDismissBtn) {
    missionResumeDismissBtn.addEventListener("click", function () {
      try {
        if (pendingResumeId) window.localStorage.setItem("nash:mission-resume-dismissed", pendingResumeId);
      } catch (e) {}
      pendingResumeId = null;
      if (missionResumeEl) missionResumeEl.hidden = true;
    });
  }

  if (missionPrompt) {
    missionPrompt.addEventListener("input", function () {
      updateMissionPromptCount();
      updateMissionStartLabel();
    });
    updateMissionPromptCount();
    updateMissionStartLabel();
  }
  if (missionQuantityEl) {
    missionQuantityEl.addEventListener("input", updateMissionStartLabel);
    missionQuantityEl.addEventListener("change", updateMissionStartLabel);
  }

  if (missionDownloadEl) {
    missionDownloadEl.addEventListener("click", function (event) {
      var href = missionDownloadEl.getAttribute("href");
      if (!href || href === "#") {
        // Ainda não há imagem gerada: não navega para "#" nem recarrega.
        event.preventDefault();
        return;
      }
      // O href já aponta para o blob da sessão ou para a URL do gerador
      // (showMissionResult); garante um nome de arquivo no download.
      if (!missionDownloadEl.download) {
        missionDownloadEl.download = "nash-imagem.png";
      }
    });
  }

  // Placar e histórico na abertura (o motor chega com defer; tenta
  // de novo quando ele estiver pronto).
  renderRealityCheck();
  renderMissionHistory();
  waitForMission(3000).then(function (m) {
    if (!m) return;
    renderRealityCheck();
    renderMissionHistory();
    checkInterruptedMission();
  });


  // ---------- Geração em lote (nash-batch.js) ----------
  var batchPromptsEl = document.getElementById("batch-prompts");
  var batchVariationsEl = document.getElementById("batch-variations");
  var batchKeyEl = document.getElementById("batch-key");
  var batchStartBtn = document.getElementById("batch-start");
  var batchPauseBtn = document.getElementById("batch-pause");
  var batchCancelBtn = document.getElementById("batch-cancel");
  var batchDownloadAllBtn = document.getElementById("batch-download-all");
  var batchStatusEl = document.getElementById("batch-status");
  var batchStickyEl = document.getElementById("batch-sticky-status");
  var batchStickyDismissed = null;
  var batchGalleryEl = document.getElementById("batch-gallery");
  var batchQueue = null;
  var batchObjectUrls = {};

  function batchFileName(item) {
    return "nash-lote-" + item.seed + ".jpg";
  }

  var batchTranslateEl = document.getElementById("batch-translate");

  // Status com countdown: atualizado a cada segundo pelo onTick da
  // fila (sem reconstruir a galeria). Deixa claro em que estado a
  // fila está e quanto falta para a próxima imagem.
  function renderBatchStatus(snap) {
    if (!batchStatusEl) return;
    if (!snap || !snap.total) {
      batchStatusEl.textContent = snap && snap.notice ? snap.notice : "";
      if (batchStickyEl) batchStickyEl.hidden = true;
      return;
    }
    var parts = [];
    if (snap.notice) parts.push(snap.notice);
    parts.push("imagem " + Math.min(snap.done + (snap.pending ? 1 : 0), snap.total) +
      " de " + snap.total + " · " + snap.done + " pronta" + (snap.done === 1 ? "" : "s"));
    if (snap.failed) parts.push(snap.failed + (snap.failed === 1 ? " falhou" : " falharam"));
    var runningItem = snap.items.some(function (i) { return i.status === "running"; });
    if (snap.paused && snap.pending) {
      parts.push("fila pausada — toque em Retomar");
    } else if (runningItem) {
      parts.push("gerando agora… mantenha o app aberto");
    } else if (snap.pending && snap.secondsUntilNext > 0) {
      parts.push("próxima em " + snap.secondsUntilNext +
        "s (ritmo do provedor gratuito) · mantenha o app aberto");
    } else if (snap.pending) {
      parts.push("próxima imagem saindo… mantenha o app aberto");
    } else if (!snap.failed) {
      parts.push("lote concluído");
    }
    var text = parts.join(" · ");
    batchStatusEl.textContent = text;
    // Barra fixa no rodapé (2.0.5): countdown visível sem rolar,
    // durante toda a fila e no resultado final até o toque fechar.
    if (batchStickyEl) {
      var signature = snap.total + "/" + snap.done + "/" + snap.failed;
      if (snap.pending) batchStickyDismissed = null;
      if (batchStickyDismissed === signature && !snap.pending) {
        batchStickyEl.hidden = true;
      } else {
        batchStickyEl.hidden = false;
        batchStickyEl.textContent = "🎨 " + text +
          (snap.pending ? "" : " (toque para fechar)");
        batchStickyEl.onclick = function () {
          batchStickyDismissed = signature;
          batchStickyEl.hidden = true;
          // A galeria vive na tela Studios (2.2).
          if (window.NashViews) window.NashViews.show("studios", true);
          var panel = document.getElementById("batch-panel");
          if (panel) {
            requestAnimationFrame(function () {
              panel.scrollIntoView({ behavior: "smooth", block: "start" });
            });
          }
        };
      }
    }
  }

  function renderBatch(items) {
    if (!batchGalleryEl || !batchStatusEl) return;
    var done = items.filter(function (i) { return i.status === "done"; }).length;
    var active = items.some(function (i) {
      return i.status === "queued" || i.status === "waiting" || i.status === "running";
    });
    if (batchQueue) renderBatchStatus(batchQueue.snapshot());
    if (batchPauseBtn) batchPauseBtn.hidden = !active;
    if (batchCancelBtn) batchCancelBtn.hidden = !active;
    if (batchDownloadAllBtn) batchDownloadAllBtn.hidden = done === 0;
    if (batchPauseBtn) {
      batchPauseBtn.textContent = batchQueue && batchQueue.isPaused() ? "Retomar" : "Pausar";
    }
    batchGalleryEl.textContent = "";
    items.forEach(function (item) {
      var cell = document.createElement("div");
      cell.className = "batch-item";
      if (item.status === "done") {
        if (item.blob && !batchObjectUrls[item.id]) {
          try { batchObjectUrls[item.id] = URL.createObjectURL(item.blob); } catch (e) {}
        }
        var img = document.createElement("img");
        img.src = batchObjectUrls[item.id] || item.url;
        img.alt = item.prompt;
        img.loading = "lazy";
        cell.appendChild(img);
        var dl = document.createElement("a");
        dl.className = "settings-test";
        dl.href = batchObjectUrls[item.id] || item.url;
        dl.download = batchFileName(item);
        dl.textContent = "Baixar";
        cell.appendChild(dl);
      }
      var state = document.createElement("span");
      state.className = "batch-state";
      var labels = { queued: "na fila", waiting: "aguardando ritmo do provedor",
        running: "gerando…", done: "pronta", failed: "falhou", cancelled: "cancelada" };
      var text = (item.favorite ? "★ melhor · " : "") +
        (labels[item.status] || item.status) + " · " + item.prompt;
      if (item.status === "done") {
        var q = window.NashBatch && window.NashBatch.normalizeQuality
          ? window.NashBatch.normalizeQuality(item) : item;
        text += " · " + (item.modelUsed || "pollinations") + " · " +
          (q.width || item.width || 1024) + "x" + (q.height || item.height || 1024) +
          " · estilo " + (q.style || "foto") + " · formato " + (q.format || "retrato") +
          " · seed " + item.seed;
      }
      // Prompt efetivamente enviado (tradução) fica visível por item.
      var sentPrompt = item.finalPrompt || item.effectivePrompt;
      if (sentPrompt && sentPrompt !== item.prompt) {
        text += " · enviado ao gerador: " + sentPrompt;
      }
      if (item.translationNote) text += " (" + item.translationNote + ")";
      if (item.error) text += " — " + item.error;
      state.textContent = text;
      cell.appendChild(state);
      if (item.status === "done") {
        cell.className = "batch-item" + (item.favorite ? " batch-item-best" : "");
        var fav = document.createElement("button");
        fav.type = "button";
        fav.className = "settings-test";
        fav.textContent = item.favorite ? "★ Melhor variação" : "☆ Marcar como melhor";
        fav.addEventListener("click", function () {
          var q2 = ensureBatchQueue();
          if (q2 && q2.toggleFavorite) q2.toggleFavorite(item.id);
        });
        cell.appendChild(fav);
      }
      if (item.status === "failed" || item.status === "cancelled") {
        var retry = document.createElement("button");
        retry.type = "button";
        retry.className = "settings-test";
        retry.textContent = "Tentar de novo";
        retry.addEventListener("click", function () {
          var q = ensureBatchQueue();
          if (q) q.retryItem(item.id);
        });
        cell.appendChild(retry);
      }
      batchGalleryEl.appendChild(cell);
    });
  }

  var batchListenersOn = false;
  function ensureBatchQueue() {
    if (batchQueue) return batchQueue;
    if (!window.NashBatch) return null;
    batchQueue = window.NashBatch.createQueue({
      onChange: renderBatch,
      onTick: renderBatchStatus,
      translateEnabled: function () {
        return !batchTranslateEl || batchTranslateEl.checked;
      }
    });
    batchQueue.load();
    renderBatch(batchQueue.items());
    if (!batchListenersOn) {
      batchListenersOn = true;
      // Auto-resume: iOS pausa timers em background e pode matar o
      // PWA; ao voltar/abrir, a fila pendente retoma sozinha
      // respeitando o nextRunAt persistido.
      var resumeBatch = function () {
        if (batchQueue) {
          renderBatch(batchQueue.items());
          batchQueue.autoResume();
        }
      };
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") resumeBatch();
      });
      window.addEventListener("pageshow", resumeBatch);
      window.addEventListener("focus", resumeBatch);
      window.addEventListener("online", resumeBatch);
    }
    // Fila persistida de sessão anterior retoma na abertura.
    batchQueue.autoResume();
    return batchQueue;
  }

  if (batchStartBtn) {
    batchStartBtn.addEventListener("click", function () {
      if (!ensureBatchQueue()) {
        if (batchStatusEl) batchStatusEl.textContent = "Motor de lote carregando… aguardando para iniciar a fila.";
        waitForBatch(30000).then(function (q) {
          if (!q) {
            if (batchStatusEl) batchStatusEl.textContent = "Motor de lote não carregou (rede lenta?). Recarregue a página e tente de novo — nada foi gerado.";
            return;
          }
          batchStartBtn.click();
        });
        return;
      }
      var q = ensureBatchQueue();
      try {
        if (batchKeyEl && batchKeyEl.value.trim()) {
          window.localStorage.setItem("nash:key:pollinations", batchKeyEl.value.trim());
          batchKeyEl.value = "";
        }
      } catch (e) {}
      var variations = parseInt(batchVariationsEl && batchVariationsEl.value, 10) || 1;
      var expanded = window.NashBatch.expandPrompts(
        batchPromptsEl ? batchPromptsEl.value : "", variations, null, imageQuality());
      if (!expanded.length) {
        if (batchStatusEl) batchStatusEl.textContent = "Escreva pelo menos um prompt (um por linha).";
        return;
      }
      // Lote novo isola a fila antiga (descarta pendentes da
      // sessão anterior com aviso visível) antes de rodar.
      q.startNewBatch(expanded);
      q.run();
    });
  }
  if (batchPauseBtn) {
    batchPauseBtn.addEventListener("click", function () {
      var q = ensureBatchQueue();
      if (!q) return;
      if (q.isPaused()) q.resume(); else q.pause();
      renderBatch(q.items());
    });
  }
  if (batchCancelBtn) {
    batchCancelBtn.addEventListener("click", function () {
      var q = ensureBatchQueue();
      if (q) q.cancel();
    });
  }
  if (batchDownloadAllBtn) {
    batchDownloadAllBtn.addEventListener("click", function () {
      var q = ensureBatchQueue();
      if (!q) return;
      // Safari iOS não baixa vários arquivos de uma vez de forma
      // confiável: dispara um download por imagem, espaçado, e a
      // galeria mantém o botão individual de cada uma.
      var doneItems = q.items().filter(function (i) { return i.status === "done"; });
      doneItems.forEach(function (item, idx) {
        setTimeout(function () {
          var a = document.createElement("a");
          a.href = batchObjectUrls[item.id] || item.url;
          a.download = batchFileName(item);
          document.body.appendChild(a);
          a.click();
          a.remove();
        }, idx * 600);
      });
      if (batchStatusEl) {
        batchStatusEl.textContent = "Baixando " + doneItems.length +
          " imagens, uma por vez. Se o Safari bloquear, use o botão Baixar de cada imagem.";
      }
    });
  }
  // Espera robusta pelo motor de lote (nash-batch.js, defer): rede
  // lenta no iPhone pode passar dos antigos 3s. Poll até o limite
  // pedido + nova tentativa em load/visibility/pageshow/focus.
  function waitForBatch(maxMs) {
    return new Promise(function (resolve) {
      var q = ensureBatchQueue();
      if (q) { resolve(q); return; }
      var waited = 0;
      var timer = setInterval(function () {
        waited += 100;
        var ready = ensureBatchQueue();
        if (ready) {
          clearInterval(timer);
          resolve(ready);
        } else if (waited >= maxMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 100);
    });
  }

  // Fila persistida de sessão anterior reaparece e RETOMA na
  // abertura, mesmo se o motor demorar a carregar.
  waitForBatch(120000);
  ["load", "pageshow", "focus", "online"].forEach(function (ev) {
    window.addEventListener(ev, function () { ensureBatchQueue(); });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") ensureBatchQueue();
  });

  // Localiza a área da conversa.
  const chatRoot =
    form.closest("[data-chat], .chat, #chat, .chat-container") ||
    form.parentElement;

  let messageList = chatRoot.querySelector(
    "[data-messages], #messages, .messages, .chat-messages, .chat-history"
  );

  // Cria a área de mensagens caso ela ainda não exista.
  if (!messageList) {
    messageList = document.createElement("div");
    messageList.className = "messages";
    messageList.id = "messages";
    form.parentNode.insertBefore(messageList, form);
  }

  messageList.setAttribute("aria-live", "polite");
  messageList.setAttribute("aria-relevant", "additions");

  input.setAttribute("aria-label", "Digite sua mensagem");
  input.required = true;

  // Preserva a mensagem inicial do HTML, se existir.
  const initialMessages = chatRoot.querySelectorAll(
    ".message, .assistant-message, .user-message"
  );

  initialMessages.forEach((message) => {
    if (
      message !== messageList &&
      !messageList.contains(message) &&
      !form.contains(message)
    ) {
      messageList.appendChild(message);
    }
  });

  var CHAT_STORAGE_KEY = "nash:chat-history:v1";
  // Fila idempotente de saída (CORE fallback 2026-12-29): mensagem
  // enviada entra na fila com id próprio ANTES da chamada; sucesso
  // remove, quota/falha mantém pendente com prazo. Reenvio usa o
  // mesmo id e nunca duplica a mensagem no histórico.
  var CHAT_OUTBOX_KEY = "nash:chat-outbox:v1";
  var outboxInFlight = {};
  function loadOutbox() {
    try {
      var parsed = JSON.parse(window.localStorage.getItem(CHAT_OUTBOX_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (e) {
        return e && e.id && typeof e.content === "string" && e.content.trim();
      }).slice(-20);
    } catch (e) { return []; }
  }
  function saveOutbox(list) {
    try { window.localStorage.setItem(CHAT_OUTBOX_KEY, JSON.stringify(list.slice(-20))); } catch (e) {}
  }
  function enqueueOutbox(entry) {
    var list = loadOutbox();
    if (!list.some(function (e) { return e.id === entry.id; })) {
      list.push(entry);
      saveOutbox(list);
    }
    return entry;
  }
  function updateOutbox(id, patch) {
    var list = loadOutbox().map(function (e) {
      return e.id === id ? Object.assign({}, e, patch) : e;
    });
    saveOutbox(list);
  }
  function removeOutbox(id) {
    saveOutbox(loadOutbox().filter(function (e) { return e.id !== id; }));
  }
  var NASH_SYSTEM_PROMPT =
    "Você é o NASH, parceiro do dono: direto, calmo, esperto e prático. " +
    "Responda em português brasileiro, com clareza e sem inventar fatos, " +
    "resultados ou capacidades. Se não souber ou não puder executar algo, diga isso claramente.";
  var chatHistory = [];
  var chatBusy = false;
  var sendButton = form.querySelector('button[type="submit"]');
  var clearChatButton = document.getElementById("chat-clear");

  function saveChatHistory() {
    try {
      window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatHistory.slice(-100)));
    } catch (e) {
      console.warn("NASH: não consegui salvar o histórico da conversa.", e);
    }
  }

  function loadChatHistory() {
    try {
      var parsed = JSON.parse(window.localStorage.getItem(CHAT_STORAGE_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (m) {
        return m && (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" && m.content.trim();
      }).map(function (m) {
        var out = { role: m.role, content: m.content };
        if (m.id) out.id = m.id;
        return out;
      }).slice(-100);
    } catch (e) {
      return [];
    }
  }

  function renderChatHistory() {
    messageList.textContent = "";
    if (!chatHistory.length) {
      var greeting = document.createElement("div");
      greeting.className = "message nash-message";
      greeting.textContent =
        "Olá! Sou o NASH. Respondo automático pelo meu servidor, sem chave. O que vamos construir hoje?";
      messageList.appendChild(greeting);
      return;
    }
    chatHistory.forEach(function (m) {
      var node = document.createElement("div");
      node.className = "message " + (m.role === "user" ? "user-message" : "assistant-message");
      node.textContent = m.content;
      messageList.appendChild(node);
    });
    messageList.scrollTop = messageList.scrollHeight;
  }

  function addMessage(content, sender, persist, id) {
    const message = document.createElement("div");
    message.classList.add("message", `${sender}-message`);
    message.textContent = content;
    messageList.appendChild(message);
    messageList.scrollTop = messageList.scrollHeight;
    if (persist) {
      // Idempotente: mesmo id nunca entra duas vezes no histórico.
      if (!id || !chatHistory.some(function (m) { return m.id === id; })) {
        var entry = {
          role: sender === "user" ? "user" : "assistant",
          content: String(content)
        };
        if (id) entry.id = id;
        chatHistory.push(entry);
        chatHistory = chatHistory.slice(-100);
        saveChatHistory();
      }
    }
    return message;
  }

  chatHistory = loadChatHistory();
  renderChatHistory();
  // RECUPERAÇÃO P0: histórico sobrevive a reload de atualização —
  // salva também ao esconder/fechar a página, não só ao enviar.
  window.addEventListener("pagehide", saveChatHistory);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") saveChatHistory();
  });

  if (clearChatButton) {
    clearChatButton.addEventListener("click", function () {
      if (chatBusy) return;
      chatHistory = [];
      saveChatHistory();
      renderChatHistory();
      setStatus("Conversa apagada");
      // Apagar pela tela Memória não foca o campo escondido do chat.
      if (!window.NashViews || window.NashViews.current() === "chat") input.focus();
    });
  }

  function setStatus(text) {
    const textEl = document.querySelector(".status-text");
    if (textEl) {
      textEl.textContent = text;
      return;
    }
    const statusEl = document.querySelector(".status");
    if (!statusEl) return;
    const dot = statusEl.querySelector(".status-dot");
    statusEl.textContent = text;
    if (dot) statusEl.prepend(dot);
  }

  function buildHistory() {
    return [{ role: "system", content: NASH_SYSTEM_PROMPT }]
      .concat(chatHistory.slice(-20).map(function (m) {
        return { role: m.role, content: m.content };
      }));
  }

  function describeAttempts(attempts) {
    if (!attempts || !attempts.length) return "";
    return attempts.filter(function (a) { return a && !a.ok; }).map(function (a) {
      var parts = [a.provider || "provedor"];
      if (a.status) parts.push("HTTP " + a.status);
      else if (a.reason) parts.push(a.reason);
      // Mensagem curta e humana: nunca despejar JSON cru do provedor
      // na tela (foi o que aconteceu em 2026-12-14 com o erro 400).
      if (a.message && a.message !== ("HTTP " + a.status) &&
          String(a.message).indexOf("{") === -1) {
        parts.push(String(a.message).replace(/\s+/g, " ").slice(0, 140));
      }
      if (a.retryAfter) {
        var seconds = parseInt(a.retryAfter, 10);
        if (!isNaN(seconds) && seconds >= 3600) {
          parts.push("tente novamente em cerca de " + Math.ceil(seconds / 3600) + "h");
        } else if (!isNaN(seconds) && seconds >= 60) {
          parts.push("tente novamente em cerca de " + Math.ceil(seconds / 60) + " min");
        } else {
          parts.push("tente novamente após " + a.retryAfter + "s");
        }
      }
      return parts.join(": ");
    }).join("; ");
  }

  function handleUnavailableResponse(result, error, entry) {
    var detail = result ? describeAttempts(result.attempts) : "";
    if (!detail && error && error.message) detail = String(error.message);
    var quota = result && result.quota ? result.quota : null;
    if (entry) {
      updateOutbox(entry.id, {
        status: quota ? "quota" : "pending",
        retryAt: quota && quota.retryAt ? quota.retryAt : null,
        attempts: (entry.attempts || 0) + 1
      });
    }
    var notice = addMessage(
      "Não consegui falar com nenhum provedor de IA agora." +
        (detail ? " Motivo: " + detail + "." : "") +
        (quota ? " É limite/quota do provedor, não defeito do app." : "") +
        " Sua mensagem ficou salva na fila; modo degradado: histórico, fila e navegação funcionam, sem geração de IA até um provedor voltar. Toque em Reenviar quando o prazo passar ou a conexão voltar.",
      "assistant",
      true
    );
    if (entry && notice && typeof document.createElement === "function") {
      var resend = document.createElement("button");
      resend.type = "button";
      resend.className = "settings-test chat-resend";
      resend.textContent = "Reenviar";
      resend.addEventListener("click", function () { resendOutbox(entry.id); });
      notice.appendChild(resend);
    }
    setStatus("IA indisponível");
  }

  // Reenvia UMA entrada da fila pelo id, sem duplicar a mensagem do
  // usuário e sem loop: se falhar de novo, volta para a fila.
  async function resendOutbox(id) {
    if (chatBusy || outboxInFlight[id]) return;
    var entry = loadOutbox().filter(function (e) { return e.id === id; })[0];
    if (!entry) return;
    outboxInFlight[id] = true;
    chatBusy = true;
    try {
      await handleRouterResponse(entry);
    } finally {
      delete outboxInFlight[id];
      chatBusy = false;
    }
  }

  function waitForRouter(maxMs) {
    return new Promise(function (resolve) {
      if (window.NashRouter && typeof window.NashRouter.chat === "function") {
        resolve(window.NashRouter);
        return;
      }
      var waited = 0;
      var timer = setInterval(function () {
        waited += 100;
        if (window.NashRouter && typeof window.NashRouter.chat === "function") {
          clearInterval(timer);
          resolve(window.NashRouter);
        } else if (waited >= maxMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 100);
    });
  }

  async function handleRouterResponse(entry) {
    // OPERAÇÃO ONE: logado no CORE, o chat usa o backend do dono
    // (selo "via CORE · modelo"). Falha/offline -> aviso curto e
    // fallback visível para o roteador atual, histórico preservado.
    var coreClient = window.NashCore || null;
    if (coreClient && coreClient.hasToken()) {
      const coreThinking = addMessage("NASH está pensando…", "assistant", false);
      setStatus("Pensando via CORE…");
      try {
        const coreResult = await coreClient.chat(buildHistory());
        if (coreThinking && coreThinking.parentNode) coreThinking.remove();
        if (entry) removeOutbox(entry.id);
        const node = addMessage(coreResult.text, "assistant", true);
        const badge = document.createElement("span");
        badge.className = "core-badge";
        badge.textContent = "via CORE" + (coreResult.model ? " · " + coreResult.model : "");
        node.appendChild(badge);
        setStatus("via CORE" + (coreResult.model ? " · " + coreResult.model : ""));
        refreshCoreStatus();
        return;
      } catch (coreError) {
        if (coreThinking && coreThinking.parentNode) coreThinking.remove();
        const notice = addMessage(
          ((coreError && coreError.message) || "CORE indisponível agora.") +
            " Respondendo pela rota gratuita.",
          "assistant", false);
        notice.classList.add("core-fallback-notice");
        refreshCoreStatus();
      }
    }

    const router = await waitForRouter(3000);
    if (!router) {
      handleUnavailableResponse(null, new Error("roteador não carregado"), entry);
      return;
    }

    const thinking = addMessage("NASH está pensando…", "assistant", false);
    setStatus("Pensando…");
    try {
      const result = await router.chat(buildHistory());
      if (thinking && thinking.parentNode) thinking.remove();

      if (!result || !result.provider || result.provider === "local-fallback" || !result.text) {
        handleUnavailableResponse(result, null, entry);
        return;
      }

      if (entry) removeOutbox(entry.id);
      addMessage(result.text, "assistant", true);
      setStatus("via " + result.provider + " · grátis");
      try {
        if (window.NashMission && typeof window.NashMission.markSkillTested === "function") {
          window.NashMission.markSkillTested("roteador-hibrido", true, result.provider);
          renderRealityCheck();
        }
      } catch (e) {}
    } catch (e) {
      if (thinking && thinking.parentNode) thinking.remove();
      console.error("NASH: falha no roteador.", e);
      handleUnavailableResponse(null, e, entry);
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (chatBusy) return;

    const message = input.value.trim();
    if (!message) {
      input.focus();
      return;
    }

    chatBusy = true;
    input.disabled = true;
    if (sendButton) sendButton.disabled = true;
    if (clearChatButton) clearChatButton.disabled = true;
    var entry = enqueueOutbox({
      id: "msg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10),
      content: message,
      createdAt: new Date().toISOString(),
      status: "pending",
      retryAt: null,
      attempts: 0
    });
    addMessage(message, "user", true, entry.id);
    input.value = "";

    try {
      await handleRouterResponse(entry);
    } finally {
      chatBusy = false;
      input.disabled = false;
      if (sendButton) sendButton.disabled = false;
      if (clearChatButton) clearChatButton.disabled = false;
      input.focus();
    }
  });

  // Recuperação da fila: pendência de sessão anterior aparece com
  // reenvio (sem gerar IA sozinha); ao reconectar, tenta 1x a mais
  // antiga já vencida — sem loop e sem duplicar.
  (function recoverOutbox() {
    var pending = loadOutbox();
    if (pending.length) {
      var notice = addMessage(
        pending.length + " mensagem(ns) na fila aguardando provedor. Modo degradado: sem geração de IA até reenviar com um provedor disponível.",
        "assistant", false);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "settings-test chat-resend";
      btn.textContent = "Reenviar pendente";
      btn.addEventListener("click", function () { resendOutbox(pending[0].id); });
      notice.appendChild(btn);
    }
    if (window.addEventListener) {
      window.addEventListener("online", function () {
        var due = loadOutbox().filter(function (e) {
          return !e.retryAt || Date.parse(e.retryAt) <= Date.now();
        })[0];
        if (due) resendOutbox(due.id);
      });
    }
  })();

  setStatus("Chat pronto");

  console.log("NASH CORE: interface inicial carregada.");
}

if (document.getElementById("chat-form")) {
  initNash();
} else {
  document.addEventListener("DOMContentLoaded", initNash, { once: true });
}
