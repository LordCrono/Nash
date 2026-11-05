document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");
  const list = document.getElementById("messages");
  const notice = document.querySelector(".notice");
  const statusText = document.querySelector(".status-text");
  const newChatButton = document.getElementById("new-chat");

  if (!form || !input || !list) {
    console.error("NASH: elementos essenciais da conversa não encontrados.");
    return;
  }

  const STORAGE_KEY = "nash.conversations.v1";
  let messages = [];
  let busy = false;

  function setStatus(label, online = false) {
    if (statusText) statusText.textContent = label;
    const dot = document.querySelector(".status-dot");
    if (dot) dot.classList.toggle("is-online", online);
  }

  function addMessage(role, content) {
    const node = document.createElement("div");
    node.className = `message ${role === "user" ? "user-message" : "nash-message"}`;
    node.textContent = content;
    list.appendChild(node);
    list.scrollTop = list.scrollHeight;
    return node;
  }

  function saveConversation() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40)));
    } catch (error) {
      console.warn("NASH: não foi possível salvar a conversa neste dispositivo.", error);
    }
  }

  function render() {
    list.replaceChildren();
    if (!messages.length) {
      addMessage("assistant", "Nova conversa iniciada. Qual é a missão?");
      return;
    }
    messages.forEach((message) => addMessage(message.role, message.content));
  }

  function loadConversation() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(stored)) {
        messages = stored.filter((m) =>
          m && ["user", "assistant"].includes(m.role) &&
          typeof m.content === "string"
        ).slice(-40);
      }
    } catch {
      messages = [];
    }
    render();
  }

  async function sendMessage(content) {
    if (busy) return;
    busy = true;
    input.disabled = true;
    const sendButton = form.querySelector("button[type='submit']");
    if (sendButton) sendButton.disabled = true;

    messages.push({ role: "user", content });
    addMessage("user", content);
    saveConversation();

    const pending = addMessage("assistant", "NASH está processando...");
    setStatus("Processando", false);
    if (notice) notice.textContent = "Conectando ao motor de inteligência...";

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages.slice(-20) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || `Falha na API (${response.status}).`);
        error.code = data.code;
        throw error;
      }

      pending.textContent = data.reply;
      messages.push({ role: "assistant", content: data.reply });
      saveConversation();
      setStatus("Motor conectado", true);
      if (notice) notice.textContent = "Conversa salva neste dispositivo.";
    } catch (error) {
      pending.textContent = error.message || "Falha ao conectar ao NASH.";
      setStatus(error.code === "AI_NOT_CONFIGURED" ? "Configuração pendente" : "Conexão indisponível", false);
      if (notice) notice.textContent = "Sua mensagem foi mantida. Configure o motor no Cloudflare e tente novamente.";
    } finally {
      busy = false;
      input.disabled = false;
      if (sendButton) sendButton.disabled = false;
      input.focus();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content || busy) return;
    input.value = "";
    sendMessage(content);
  });

  if (newChatButton) {
    newChatButton.addEventListener("click", () => {
      if (busy) return;
      messages = [];
      localStorage.removeItem(STORAGE_KEY);
      render();
      setStatus("Nova conversa", false);
      if (notice) notice.textContent = "Nova conversa · histórico anterior removido deste dispositivo.";
      input.focus();
    });
  }

  loadConversation();
  fetch("/api/chat")
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (data?.status === "online") setStatus("API disponível · IA pendente", false);
    })
    .catch(() => setStatus("Modo local", false));

  console.log("NASH CORE: interface inicializada.");
});
