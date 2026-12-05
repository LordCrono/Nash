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
    refreshKeyStatus();
    refreshConfigFields();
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

        refreshKeyStatus();
        setFeedback(
          savedKeys.length
            ? "Salvo. Chave(s) guardada(s) neste navegador: " + savedKeys.join(", ") + "."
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
