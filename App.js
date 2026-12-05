/**
 * NASH 0.1 — App.js integrado ao roteador híbrido
 * ------------------------------------------------
 * Cópia de trabalho em ~/workspace/nash-hybrid/ — NÃO é o App.js do
 * repositório ainda. Não foi feito push para o GitHub.
 *
 * O que mudou em relação ao App.js original:
 * - Mantida toda a lógica de UI: form #chat-form, input #user-input,
 *   área #messages, preservação da mensagem inicial.
 * - handleLocalResponse() virou handleRouterResponse(): tenta o
 *   window.NashRouter.chat() e, se tudo falhar, cai no texto local
 *   original, sem quebrar a interface.
 * - Mostra um "pensando…" temporário e, quando possível, atualiza o
 *   status no topo com o provedor usado (ex.: "via Groq · grátis").
 *
 * Para usar no repositório, o index.html precisa carregar nesta ordem:
 *   <script src="nash-router.js"></script>
 *   <script src="App.js" defer></script>
 * As chaves NÃO vão no código: o usuário as digita na interface
 * (veja nash-config.example.js) e elas ficam só no localStorage.
 */

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");

  if (!form || !input) {
    console.error("NASH: formulário ou campo de mensagem não encontrado.");
    return;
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
    const statusEl = document.querySelector(".status");
    if (!statusEl) return;
    // Mantém o ponto visual e troca só o texto.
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

  async function handleRouterResponse() {
    const router = window.NashRouter;
    if (!router || typeof router.chat !== "function") {
      handleLocalResponse();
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

  console.log("NASH CORE: interface inicial carregada.");
});
