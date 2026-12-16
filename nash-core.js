/**
 * NASH CORE — cliente do backend (OPERAÇÃO ONE, fatia 1B)
 * --------------------------------------------------------
 * Ponte app <-> CORE: o PWA publicado conversa com o Worker do Nash
 * (login por senha -> token Bearer de sessão) em vez de depender só
 * do provedor gratuito direto do navegador.
 *
 * Contrato (1A, PR #268): CORS só para https://lordcrono.github.io;
 * POST /api/login devolve { token, tokenType:"Bearer", expiresIn };
 * rotas da fatia: GET health, POST login, GET session, POST logout,
 * POST chat, GET chats, GET memory — Bearer válido; anônimo rejeitado.
 *
 * Regras:
 * - Token só no localStorage deste aparelho; nunca exibido, nunca
 *   logado, nenhum segredo em código. A API pública só expõe
 *   hasToken() (sim/não), nunca o valor.
 * - Status é sempre de chamada real (health/session). Sem resposta,
 *   "offline" honesto — nada de métrica inventada.
 * - Erro para a tela é curto e humano; corpo cru do servidor (JSON)
 *   nunca é devolvido para exibição.
 * - Enquanto a ponte (1A) não estiver no ar no servidor, health pode
 *   responder 403 de origem: isso é reportado como "ponte não
 *   liberada no servidor ainda", e o chat cai para a rota gratuita.
 */
(function (global) {
  "use strict";

  var DEFAULT_URL = "https://nash-preview-mcp.craftg131.workers.dev";
  var URL_KEY = "nash:core:url";
  var TOKEN_KEY = "nash:core:token";
  var TOKEN_EXP_KEY = "nash:core:token-exp";

  function store() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }
  function getItem(key) {
    var s = store();
    try { return s ? s.getItem(key) : null; } catch (e) { return null; }
  }
  function setItem(key, value) {
    var s = store();
    try { if (s) s.setItem(key, value); } catch (e) {}
  }
  function removeItem(key) {
    var s = store();
    try { if (s) s.removeItem(key); } catch (e) {}
  }

  // Só https (http só em localhost, para teste local). URL inválida
  // volta para o padrão — nunca manda senha/token para endereço torto.
  function normalizeUrl(raw) {
    if (!raw || typeof raw !== "string") return DEFAULT_URL;
    var value = raw.trim().replace(/\/+$/, "");
    try {
      var u = new URL(value);
      var local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
      if (u.protocol !== "https:" && !(local && u.protocol === "http:")) {
        return DEFAULT_URL;
      }
      return u.origin;
    } catch (e) {
      return DEFAULT_URL;
    }
  }

  function getUrl() {
    return normalizeUrl(getItem(URL_KEY) || DEFAULT_URL);
  }
  function setUrl(raw) {
    var url = normalizeUrl(raw);
    setItem(URL_KEY, url);
    return url;
  }

  function token() {
    var value = getItem(TOKEN_KEY);
    if (!value) return null;
    var exp = parseInt(getItem(TOKEN_EXP_KEY) || "0", 10);
    if (exp && Date.now() >= exp) {
      clearToken();
      return null;
    }
    return value;
  }
  function hasToken() { return !!token(); }
  function clearToken() {
    removeItem(TOKEN_KEY);
    removeItem(TOKEN_EXP_KEY);
  }

  function humanError(status, context) {
    if (status === 401) {
      return context === "login"
        ? "Senha incorreta."
        : "Sessão do CORE expirada — entre de novo em Configurar.";
    }
    if (status === 403) {
      return "O servidor ainda não liberou a ponte para este app (deploy da OPERAÇÃO ONE pendente).";
    }
    if (status === 400 && context === "chat") {
      return "O servidor recusou o histórico da conversa (formato ou tamanho).";
    }
    if (status === 429) return "Muitas tentativas — aguarde um pouco e tente de novo.";
    if (status >= 500) return "O servidor do Nash respondeu com erro — tente de novo em instantes.";
    return "O servidor do Nash não aceitou a chamada agora.";
  }

  function request(path, options) {
    options = options || {};
    var headers = { "Content-Type": "application/json" };
    var current = options.auth ? token() : null;
    if (current) headers["Authorization"] = "Bearer " + current;

    var timeoutMs = options.timeoutMs || 20000;
    var controller = null;
    var timer = null;
    if (typeof AbortController !== "undefined") {
      controller = new AbortController();
      timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    }

    return global.fetch(getUrl() + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { status: res.status, ok: res.ok, data: data };
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      var offline = new Error("Sem conexão com o servidor do Nash agora.");
      offline.code = "core-offline";
      offline.cause = err && err.name ? err.name : "network";
      throw offline;
    });
  }

  // Health não exige login: prova se o servidor está no ar e se a
  // ponte já foi liberada para a origem deste app.
  function health() {
    return request("/api/health").then(function (res) {
      if (res.ok && res.data) {
        return {
          online: true,
          bridge: true,
          aiConfigured: res.data.aiConfigured === true,
          authConfigured: res.data.authConfigured === true,
          memoryConfigured: res.data.memoryConfigured === true
        };
      }
      return { online: res.status !== 0, bridge: false, status: res.status,
               message: humanError(res.status, "health") };
    }, function () {
      return { online: false, bridge: false,
               message: "Sem conexão com o servidor do Nash agora." };
    });
  }

  // Estado real para a tela: offline | sem-ponte | online | logado.
  function status() {
    return health().then(function (h) {
      if (!h.online) return { state: "offline", label: "CORE offline", detail: h.message };
      if (!h.bridge) return { state: "sem-ponte", label: "CORE sem ponte ainda", detail: h.message };
      if (!hasToken()) {
        return { state: "online", label: "CORE online · sem login",
                 detail: "Entre com a senha do Nash para o chat usar seu backend." };
      }
      return request("/api/session", { auth: true }).then(function (res) {
        if (res.ok) {
          return { state: "logado", label: "CORE online · logado",
                   detail: "Chat preferindo seu backend." };
        }
        if (res.status === 401) clearToken();
        return { state: "online", label: "CORE online · sem login",
                 detail: humanError(res.status, "session") };
      }, function () {
        return { state: "offline", label: "CORE offline",
                 detail: "Sem conexão com o servidor do Nash agora." };
      });
    });
  }

  function login(password) {
    if (!password) {
      var empty = new Error("Digite a senha do Nash.");
      empty.code = "core-login";
      return Promise.reject(empty);
    }
    return request("/api/login", { method: "POST", body: { password: password } })
      .then(function (res) {
        if (res.ok && res.data && typeof res.data.token === "string" && res.data.token) {
          var ttl = parseInt(res.data.expiresIn, 10);
          setItem(TOKEN_KEY, res.data.token);
          setItem(TOKEN_EXP_KEY, String(Date.now() + (ttl > 0 ? ttl : 28800) * 1000));
          return { ok: true };
        }
        var err = new Error(humanError(res.status, "login"));
        err.code = "core-login";
        err.status = res.status;
        throw err;
      });
  }

  function logout() {
    var done = function () { clearToken(); return { ok: true }; };
    if (!hasToken()) return Promise.resolve(done());
    return request("/api/logout", { method: "POST", auth: true, body: {} })
      .then(done, done);
  }

  // Contrato do servidor (validateMessages no Worker): só papéis
  // user/assistant, no máximo 10 mensagens, cada uma até 4.000
  // caracteres, total até 12.000, última do usuário. O app monta o
  // histórico com uma mensagem system + até 20 itens (buildHistory),
  // então o cliente adapta aqui — a persona vive no servidor, a
  // system local não atravessa. Sem isso o servidor responde 400
  // sempre (foi o que aconteceu no iPhone em 2026-12-15 02:12).
  function sanitizeMessages(messages) {
    var clean = [];
    (Array.isArray(messages) ? messages : []).forEach(function (item) {
      if (!item || (item.role !== "user" && item.role !== "assistant")) return;
      if (typeof item.content !== "string") return;
      var content = item.content.trim();
      if (!content) return;
      if (content.length > 4000) content = content.slice(0, 4000);
      clean.push({ role: item.role, content: content });
    });
    clean = clean.slice(-10);
    var total = clean.reduce(function (sum, m) { return sum + m.content.length; }, 0);
    while (clean.length > 1 && total > 12000) {
      total -= clean[0].content.length;
      clean.shift();
    }
    return clean;
  }

  // Chat via CORE. Devolve { text, model, provider:"core" } ou lança
  // erro humano com .code — quem chama decide o fallback visível.
  function chat(messages) {
    if (!hasToken()) {
      var err = new Error("CORE sem login.");
      err.code = "core-sem-login";
      return Promise.reject(err);
    }
    return request("/api/chat", {
      method: "POST", auth: true, timeoutMs: 60000,
      body: { messages: sanitizeMessages(messages) }
    }).then(function (res) {
      if (res.ok && res.data && typeof res.data.reply === "string" && res.data.reply.trim()) {
        return {
          text: res.data.reply,
          model: typeof res.data.model === "string" ? res.data.model : null,
          provider: "core"
        };
      }
      if (res.status === 401) clearToken();
      var err = new Error(humanError(res.status, "chat"));
      err.code = res.status === 401 ? "core-sessao-expirada" : "core-chat";
      err.status = res.status;
      throw err;
    });
  }

  /* Team Chat Etapa 4: inbox da casa com autoria/destinatário.
   * Histórico é do servidor; sem login, erro humano honesto. */
  function teamMessages(limit) {
    if (!hasToken()) return Promise.reject(Object.assign(new Error("Entre no CORE para ver a equipe."), { code: "core-sem-login" }));
    return request("/api/inbox/messages?limit=" + (limit || 100), { auth: true }).then(function (res) {
      if (res.ok && res.data && Array.isArray(res.data.messages)) return res.data.messages;
      if (res.status === 401) clearToken();
      throw Object.assign(new Error(humanError(res.status, "team")), { status: res.status });
    });
  }
  function teamSend(texto, destinatario) {
    if (!hasToken()) return Promise.reject(Object.assign(new Error("Entre no CORE para falar com a equipe."), { code: "core-sem-login" }));
    return request("/api/inbox/messages", {
      method: "POST", auth: true, timeoutMs: 90000,
      body: { texto: texto, destinatario: destinatario || "equipe",
              idempotencyKey: "team-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) }
    }).then(function (res) {
      if (res.ok && res.data && res.data.message) return res.data;
      if (res.status === 401) clearToken();
      throw Object.assign(new Error(humanError(res.status, "team")), { status: res.status });
    });
  }
  function teamIdentity() {
    if (!hasToken()) return Promise.reject(Object.assign(new Error("Entre no CORE."), { code: "core-sem-login" }));
    return request("/api/team-identity", { auth: true }).then(function (res) {
      if (res.ok && res.data && res.data.identity) return res.data.identity;
      throw Object.assign(new Error(humanError(res.status, "team")), { status: res.status });
    });
  }

  var api = {
    DEFAULT_URL: DEFAULT_URL,
    getUrl: getUrl,
    setUrl: setUrl,
    normalizeUrl: normalizeUrl,
    hasToken: hasToken,
    health: health,
    status: status,
    login: login,
    logout: logout,
    chat: chat,
    teamMessages: teamMessages,
    teamSend: teamSend,
    teamIdentity: teamIdentity
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.NashCore = api;
})(typeof window !== "undefined" ? window : globalThis);
