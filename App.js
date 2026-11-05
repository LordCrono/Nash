document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");
  const list = document.getElementById("messages");
  const notice = document.querySelector(".notice");
  const statusText = document.querySelector(".status-text");
  const newChatButton = document.getElementById("new-chat");
  const conversationList = document.getElementById("conversation-list");

  if (!form || !input || !list || !conversationList) {
    console.error("NASH: elementos essenciais da interface não encontrados.");
    return;
  }

  const STORAGE_KEY = "nash.conversations.v2";
  const LEGACY_KEY = "nash.conversations.v1";
  const MAX_CONVERSATIONS = 50;
  const MAX_MESSAGES = 40;
  let conversations = [];
  let activeId = null;
  let busy = false;

  const makeId = () => `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  function setStatus(label, online = false) {
    if (statusText) statusText.textContent = label;
    const dot = document.querySelector(".status-dot");
    if (dot) dot.classList.toggle("is-online", online);
  }

  function activeConversation() {
    return conversations.find((chat) => chat.id === activeId) || null;
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        activeId,
        conversations: conversations.slice(0, MAX_CONVERSATIONS)
      }));
    } catch (error) {
      if (notice) notice.textContent = "Não foi possível salvar. O armazenamento deste navegador pode estar cheio.";
      console.warn("NASH: falha ao salvar conversas.", error);
    }
  }

  function addMessage(role, content) {
    const node = document.createElement("div");
    node.className = `message ${role === "user" ? "user-message" : "nash-message"}`;
    node.textContent = content;
    list.appendChild(node);
    list.scrollTop = list.scrollHeight;
    return node;
  }

  function renderMessages() {
    list.replaceChildren();
    const chat = activeConversation();
    if (!chat || chat.messages.length === 0) {
      addMessage("assistant", "Nova conversa iniciada. Qual é a missão?");
      return;
    }
    chat.messages.forEach((message) => addMessage(message.role, message.content));
  }

  function renderConversationList() {
    conversationList.replaceChildren();
    conversations.forEach((chat) => {
      const item = document.createElement("div");
      item.className = "conversation-item";
      item.classList.toggle("active", chat.id === activeId);

      const open = document.createElement("button");
      open.type = "button";
      open.className = "conversation-open";
      open.textContent = chat.title || "Nova conversa";
      open.disabled = busy;
      open.setAttribute("aria-current", chat.id === activeId ? "page" : "false");
      open.addEventListener("click", () => {
        if (busy || chat.id === activeId) return;
        activeId = chat.id;
        persist();
        renderConversationList();
        renderMessages();
        setStatus("Conversa aberta", false);
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "conversation-delete";
      remove.textContent = "×";
      remove.title = "Excluir conversa";
      remove.setAttribute("aria-label", `Excluir ${chat.title || "conversa"}`);
      remove.disabled = busy;
      remove.addEventListener("click", () => {
        if (busy) return;
        conversations = conversations.filter((entry) => entry.id !== chat.id);
        if (activeId === chat.id) {
          activeId = conversations[0]?.id || null;
        }
        if (!activeId) createConversation();
        persist();
        renderConversationList();
        renderMessages();
      });

      item.append(open, remove);
      conversationList.appendChild(item);
    });
  }

  function createConversation() {
    const chat = { id: makeId(), title: "Nova conversa", messages: [], updatedAt: Date.now() };
    conversations.unshift(chat);
    conversations = conversations.slice(0, MAX_CONVERSATIONS);
    activeId = chat.id;
    persist();
    renderConversationList();
    renderMessages();
    return chat;
  }

  function loadConversations() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (stored && Array.isArray(stored.conversations)) {
        conversations = stored.conversations
          .filter((chat) => chat && typeof chat.id === "string" && Array.isArray(chat.messages))
          .map((chat) => ({
            id: chat.id,
            title: typeof chat.title === "string" ? chat.title.slice(0, 60) : "Conversa",
            updatedAt: Number(chat.updatedAt) || Date.now(),
            messages: chat.messages.filter((message) =>
              message && ["user", "assistant"].includes(message.role) &&
              typeof message.content === "string"
            ).slice(-MAX_MESSAGES)
          }))
          .slice(0, MAX_CONVERSATIONS);
        activeId = conversations.some((chat) => chat.id === stored.activeId)
          ? stored.activeId : conversations[0]?.id || null;
      } else {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]");
        if (Array.isArray(legacy) && legacy.length) {
          conversations = [{
            id: makeId(),
            title: "Conversa anterior",
            messages: legacy.filter((message) =>
              message && ["user", "assistant"].includes(message.role) &&
              typeof message.content === "string"
            ).slice(-MAX_MESSAGES),
            updatedAt: Date.now()
          }];
          activeId = conversations[0].id;
          localStorage.removeItem(LEGACY_KEY);
        }
      }
    } catch (error) {
      console.warn("NASH: histórico inválido; iniciando uma nova conversa.", error);
      conversations = [];
      activeId = null;
    }

    if (!activeId || !activeConversation()) createConversation();
    else {
      renderConversationList();
      renderMessages();
    }
    persist();
  }

  async function sendMessage(content) {
    if (busy) return;
    const chat = activeConversation();
    if (!chat) return;

    busy = true;
    input.disabled = true;
    renderConversationList();
    const sendButton = form.querySelector("button[type='submit']");
    if (sendButton) sendButton.disabled = true;

    chat.messages.push({ role: "user", content });
    chat.messages = chat.messages.slice(-MAX_MESSAGES);
    if (chat.title === "Nova conversa") {
      chat.title = content.replace(/\s+/g, " ").slice(0, 38) || "Nova conversa";
    }
    chat.updatedAt = Date.now();
    renderMessages();
    persist();

    const pending = addMessage("assistant", "NASH está processando...");
    setStatus("Processando", false);
    if (notice) notice.textContent = "Conectando ao motor de inteligência...";

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: chat.messages.slice(-20) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || `Falha na API (${response.status}).`);
        error.code = data.code;
        throw error;
      }
      pending.textContent = data.reply;
      chat.messages.push({ role: "assistant", content: data.reply });
      chat.messages = chat.messages.slice(-MAX_MESSAGES);
      chat.updatedAt = Date.now();
      persist();
      setStatus("Motor conectado", true);
      if (notice) notice.textContent = "Conversa salva neste dispositivo.";
    } catch (error) {
      pending.textContent = error.message || "Falha ao conectar ao NASH.";
      setStatus(error.code === "AI_NOT_CONFIGURED" ? "Configuração pendente" : "Conexão indisponível", false);
      if (notice) notice.textContent = "Mensagem mantida no histórico. Verifique a configuração do motor e tente novamente.";
    } finally {
      busy = false;
      input.disabled = false;
      if (sendButton) sendButton.disabled = false;
      renderConversationList();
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
      createConversation();
      setStatus("Nova conversa", false);
      if (notice) notice.textContent = "Nova conversa criada. As outras continuam salvas neste dispositivo.";
      input.focus();
    });
  }

  loadConversations();
  fetch("/api/chat")
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (data?.status === "online") setStatus(data.ai === "configured" ? "Motor disponível" : "API online · IA pendente", data.ai === "configured");
    })
    .catch(() => setStatus("Modo local", false));

  console.log("NASH CORE: múltiplas conversas inicializadas.");
});
