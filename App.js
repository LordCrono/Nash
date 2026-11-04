document.addEventListener("DOMContentLoaded", () => {
  const byId = id => document.getElementById(id);
  const loginForm = byId("login-form"), password = byId("login-password"), loginPanel = byId("login-panel");
  const appContent = byId("app-content"), loginError = byId("login-error"), logout = byId("logout-button");
  const form = byId("chat-form"), input = byId("user-input"), messages = byId("messages");
  const notice = document.querySelector(".notice");
  const providerSelect = byId("ai-provider");
  if (!loginForm || !password || !loginPanel || !appContent || !form || !input || !messages) {
    console.error("NASH: elementos essenciais da interface não encontrados."); return;
  }
  const history = [];
  function showLogin(message = "") {
    loginPanel.hidden = false; appContent.hidden = true; loginError.textContent = message;
    password.value = ""; password.focus();
  }
  function showApp() {
    loginPanel.hidden = true; appContent.hidden = false; loginError.textContent = ""; input.focus();
  }
  function addMessage(content, role) {
    const node = document.createElement("div");
    node.className = "message " + (role === "user" ? "user-message" : "nash-message");
    node.textContent = content; messages.appendChild(node); messages.scrollTop = messages.scrollHeight;
  }
  async function checkSession() {
    try {
      const response = await fetch("/api/session", { credentials: "same-origin" });
      const data = await response.json();
      if (response.ok && data.authenticated) showApp(); else showLogin();
    } catch { showLogin("Não foi possível conectar ao servidor. Tente novamente."); }
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault(); if (!password.value) return;
    const button = loginForm.querySelector("button[type='submit']");
    button.disabled = true; loginError.textContent = "Verificando acesso...";
    try {
      const response = await fetch("/api/login", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ password: password.value }),
      });
      const data = await response.json();
      if (!response.ok) { loginError.textContent = data.error || "Não foi possível entrar."; password.select(); return; }
      showApp();
    } catch { loginError.textContent = "Falha de conexão. Tente novamente."; }
    finally { button.disabled = false; }
  });
  if (logout) logout.addEventListener("click", async () => {
    try { await fetch("/api/logout", { method: "POST", credentials: "same-origin" }); }
    finally { history.length = 0; messages.replaceChildren(); showLogin("Sessão encerrada."); }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault(); const message = input.value.trim(); if (!message) return input.focus();
    history.push({ role: "user", content: message }); addMessage(message, "user"); input.value = "";
    input.disabled = true; const button = form.querySelector("button[type='submit']"); button.disabled = true;
    if (notice) notice.textContent = "NASH está pensando...";
    try {
      const response = await fetch("/api/chat", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-10), provider: providerSelect ? providerSelect.value : "cloudflare" }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível obter uma resposta.");
      history.push({ role: "assistant", content: data.reply }); addMessage(data.reply, "assistant");
      if (notice) notice.textContent = "Conectado ao NASH CORE · " + (data.provider || "cloudflare").toUpperCase() + " · " + data.model;
    } catch (error) {
      addMessage(error.message || "Falha de conexão. Tente novamente.", "assistant");
      if (notice) notice.textContent = "Não foi possível conectar à IA.";
    } finally { input.disabled = false; button.disabled = false; input.focus(); }
  });
  checkSession(); console.log("NASH CORE: interface autenticada carregada.");
});
