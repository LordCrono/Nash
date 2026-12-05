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
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((e) => {
        console.warn("NASH: service worker não registrado.", e);
      });
    });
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
  }

  function refreshConfigFields() {
    var r = router();
    if (!r || typeof r.getConfig !== "function") return;
    try {
      var cfg = r.getConfig();
      if (localFirstToggle) localFirstToggle.checked = cfg.localFirst !== false;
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
          localFirst: localFirstToggle ? localFirstToggle.checked : true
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

  function addMessage(content, sender) {
    const message = document.createElement("div");

    message.classList.add("message", `${sender}-message`);
    message.textContent = content;

    messageList.appendChild(message);

    messageList.scrollTop = messageList.scrollHeight;

    return message;
  }

  function setStatus(text) {
    // Novo layout: o texto fica em .status-text; sem ele, cai no
    // comportamento antigo (troca o texto mantendo o ponto).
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
    // Monta o histórico a partir do que já está na tela, no formato
    // [{role, content}]. Limita às últimas 20 mensagens para não
    // estourar o contexto dos planos gratuitos.
    const nodes = messageList.querySelectorAll(".message");
    const history = [];
    nodes.forEach((node) => {
      const text = node.textContent.trim();
      if (!text) return;
      const isUser = node.classList.contains("user-message");
      const isAssistant =
        node.classList.contains("assistant-message") ||
        node.classList.contains("nash-message");
      if (!isUser && !isAssistant) return;
      history.push({ role: isUser ? "user" : "assistant", content: text });
    });
    return history.slice(-20);
  }

  function handleLocalResponse() {
    addMessage(
      "Recebi sua mensagem. Ainda estou em modo local. Minha conexão com uma IA será implementada na próxima etapa.",
      "assistant"
    );
  }

  // Espera o roteador (carregado com defer, em segundo plano) ficar
  // pronto por até maxMs, checando a cada 100ms. Em internet lenta, a
  // mensagem enviada antes do roteador chegar ainda usa a IA em vez
  // de cair direto no modo local. Sem roteador, resolve null.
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

  async function handleRouterResponse() {
    const router = await waitForRouter(3000);
    if (!router) {
      handleLocalResponse();
      setStatus("modo local");
      return;
    }

    const thinking = addMessage("NASH está equilibrando provedores…", "assistant");

    try {
      const result = await router.chat(buildHistory());
      // Remove o "pensando…" e mostra a resposta real.
      if (thinking && thinking.parentNode) thinking.remove();

      addMessage(result.text, "assistant");

      if (result.provider && result.provider !== "local-fallback") {
        setStatus("via " + result.provider + " · grátis");
      } else {
        setStatus("modo local");
      }
    } catch (e) {
      // O roteador já devolve fallback sem lançar erro. Este catch é
      // só uma rede de segurança para a UI nunca travar.
      if (thinking && thinking.parentNode) thinking.remove();
      console.error("NASH: falha no roteador, usando fallback local.", e);
      handleLocalResponse();
      setStatus("modo local");
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const message = input.value.trim();

    if (!message) {
      input.focus();
      return;
    }

    addMessage(message, "user");

    input.value = "";
    input.focus();

    handleRouterResponse();
  });

  // A interface já está pronta: o chat funciona agora, mesmo que o
  // roteador ainda esteja a carregar em segundo plano.
  setStatus("Pronto");

  console.log("NASH CORE: interface inicial carregada.");
}

if (document.getElementById("chat-form")) {
  initNash();
} else {
  document.addEventListener("DOMContentLoaded", initNash, { once: true });
}
