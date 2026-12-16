/* MISSÃO Ω-02 — servidor de autorização OAuth próprio do Nash para o
 * conector MCP do ChatGPT. Mínimo e fechado:
 * - Registro dinâmico (DCR) só aceita redirects oficiais do ChatGPT (estável ou com callback_id).
 * - Authorize exige a senha do dono (verificação na borda, index.js).
 * - PKCE S256 quando presente (Mistral omite o challenge: senha do
 *   dono + redirect oficial exato + state seguram esse caminho).
 * - Tokens opacos: só o hash SHA-256 fica gravado no Durable Object.
 * - Escopo único "nash:gpt": criar missão/mensagem e ler a inbox.
 *   Nunca claim, resultado, transição, concluir ou aprovar.
 * Lógica pura sobre o estado { clients, codes, tokens }; o DO aplica
 * cada ação em transação. Nenhum secret novo é necessário. */

export const MCP_OAUTH_KEY = "nash:mcp-oauth:v1";
export const GPT_SCOPE = "nash:gpt";
export const CLAUDE_SCOPE = "nash:claude";
export const GROK_SCOPE = "nash:grok";
export const MISTRAL_SCOPE = "nash:mistral";
export const GEMINI_SCOPE = "nash:gemini";
export const HUGGINGCHAT_SCOPE = "nash:huggingchat";
export const PERPLEXITY_SCOPE = "nash:perplexity";
export const CURSOR_SCOPE = "nash:cursor";
export const ANTIGRAVITY_SCOPE = "nash:antigravity";
/* IAs convidadas da casa: planejam/consultam pela inbox, nunca
 * executam, concluem ou aprovam. Uma identidade por cliente. */
export const GUEST_IDENTITIES = ["gpt", "claude", "grok", "mistral", "gemini", "huggingchat", "perplexity", "cursor", "antigravity"];
export const MCP_SCOPES = [GPT_SCOPE, CLAUDE_SCOPE, GROK_SCOPE, MISTRAL_SCOPE, GEMINI_SCOPE, HUGGINGCHAT_SCOPE, PERPLEXITY_SCOPE, CURSOR_SCOPE, ANTIGRAVITY_SCOPE];
const IDENTITY_NAMES = { gpt: "ChatGPT", claude: "Claude", grok: "Grok", mistral: "Mistral", gemini: "Gemini", huggingchat: "HuggingChat", perplexity: "Perplexity", cursor: "Cursor", antigravity: "Antigravity" };
export const CLAUDE_REDIRECT = "https://claude.ai/api/mcp/auth_callback";
/* Callback oficial dos apps hospedados do Claude (claude.ai/Desktop/
 * mobile): valor fixo publicado pela Anthropic. Só esse caminho exato,
 * host claude.ai, https, sem query/fragmento. */
export function isClaudeRedirect(uri) {
  return uri === CLAUDE_REDIRECT;
}
export const GROK_REDIRECT = "https://grok.com/connectors-oauth-exchange-code/";
/* Callback do Grok web (grok.com/connectors), observado/documentado
 * publicamente; aceita com ou sem a barra final, nada além disso. */
export function isGrokRedirect(uri) {
  return uri === GROK_REDIRECT || uri === GROK_REDIRECT.slice(0, -1);
}
export const MISTRAL_REDIRECT = "https://callback.mistral.ai/v1/integrations_auth/oauth2_callback";
export const MISTRAL_DEBUGGER_REDIRECT = "https://console.mistral.ai/build/connectors/debugger/oauth-callback";
/* Callbacks do Mistral Vibe/Studio: o de produção fica em
 * callback.mistral.ai (não chat.mistral.ai) e o do debugger em
 * console.mistral.ai. Só esses caminhos exatos. */
export function isMistralRedirect(uri) {
  return uri === MISTRAL_REDIRECT || uri === MISTRAL_DEBUGGER_REDIRECT;
}
/* Gemini (custom apps): callback por conta Google. O DCR do Gemini
 * registra SEIS redirects de uma vez — hosts oficiais de produção,
 * sandbox e test, caminhos /r/ e /a/, mesmo connector-id
 * user_bound_custom-mcp-<id> (guia oficial do Google). Aceitar só o
 * de produção rejeitava o registro inteiro. Hosts/caminhos seguem
 * restritos a essa lista; nada fora dela. */
const GEMINI_REDIRECT_HOSTS = [
  "oauth-redirect.googleusercontent.com",
  "oauth-redirect-sandbox.googleusercontent.com",
  "oauth-redirect-test.googleusercontent.com",
];
export function isGeminiRedirect(uri) {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" &&
      GEMINI_REDIRECT_HOSTS.includes(url.hostname) &&
      !url.search && !url.hash && !url.username && !url.password &&
      /^\/(r|a)\/user_bound_custom-mcp-[A-Za-z0-9._-]{1,200}$/.test(url.pathname);
  } catch { return false; }
}
/* HuggingChat: identidade preparada, SEM redirect aceito. Docs
 * oficiais do chat-ui (MCP Tools) descrevem servidor do usuário só
 * com nome+URL (headers só em servidor base do admin) e não
 * documentam OAuth/callback para servidor customizado. Sem callback
 * oficial comprovado, nenhum redirect huggingface.co é aceito —
 * inventar caminho abriria a porta. Conectar exige prova na tela
 * do dono (campo header/OAuth) ou doc oficial nova. */
/* Perplexity: custom remote MCP connector oficial (Plugins > Add
 * custom > Add MCP connector > Remote), OAuth com DCR/discovery e
 * callback oficial exato abaixo (Help Center, atualizado
 * 2026-12-12). PORÉM custom MCP é limitado a Pro/Max/Enterprise
 * (Troubleshooting connectors oficial) — fora do R$0. Identidade
 * preparada, conexão NÃO provada e NÃO autorizada sem plano que o
 * dono já tenha; nunca assinar/pagar por isto. */
export const PERPLEXITY_REDIRECT = "https://www.perplexity.ai/rest/connections/oauth_callback";
export function isPerplexityRedirect(uri) {
  return uri === PERPLEXITY_REDIRECT;
}
/* Cursor: MCP remoto OAuth PKCE+DCR, callbacks oficiais web/desktop.
 * Bloqueio R$0/iPhone: desktop exige computador; agentes cloud/mobile
 * exigem plano pago. Identidade preparada, conexão NÃO provada. */
export const CURSOR_REDIRECT = "https://www.cursor.com/agents/mcp/oauth/callback";
export const CURSOR_DESKTOP_REDIRECT = "http://localhost:8787/callback";
export function isCursorRedirect(uri) {
  return uri === CURSOR_REDIRECT || uri === CURSOR_DESKTOP_REDIRECT;
}
/* Google Antigravity: MCP remoto Streamable HTTP + OAuth DCR/CIMD,
 * callbacks oficiais local e Remote Agents (docs antigravity.google).
 * Bloqueio R$0/iPhone: gratis so desktop (Mac/Windows/Linux, dono sem
 * computador); Remote Agents web/mobile exige Google AI Pro/Ultra pago.
 * Identidade preparada, conexao NAO provada. */
export const ANTIGRAVITY_REDIRECT = "https://antigravity.google/oauth-callback";
export const ANTIGRAVITY_REMOTE_REDIRECT = "https://antigravity.google.com/oauth/callback";
export function isAntigravityRedirect(uri) {
  return uri === ANTIGRAVITY_REDIRECT || uri === ANTIGRAVITY_REMOTE_REDIRECT;
}
export function identityForRedirect(uri) {
  if (isChatGptRedirect(uri)) return "gpt";
  if (isClaudeRedirect(uri)) return "claude";
  if (isGrokRedirect(uri)) return "grok";
  if (isMistralRedirect(uri)) return "mistral";
  if (isGeminiRedirect(uri)) return "gemini";
  if (isPerplexityRedirect(uri)) return "perplexity";
  if (isCursorRedirect(uri)) return "cursor";
  if (isAntigravityRedirect(uri)) return "antigravity";
  return null;
}
export function scopeForIdentity(identity) {
  return MCP_SCOPES.includes("nash:" + identity) ? "nash:" + identity : GPT_SCOPE;
}
export const CHATGPT_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
/* Sem issuer identification (RFC 9207) no metadata, o ChatGPT usa o
 * redirect com callback_id: https://chatgpt.com/connector/oauth/{id}.
 * Aceitamos as duas formas oficiais — só host chatgpt.com, sem query
 * nem fragmento — e o authorize/token exigem o redirect registrado. */
export function isChatGptRedirect(uri) {
  if (uri === CHATGPT_REDIRECT) return true;
  try {
    const url = new URL(uri);
    return url.protocol === "https:" && url.hostname === "chatgpt.com" &&
      !url.search && !url.hash && !url.username && !url.password &&
      /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname);
  } catch { return false; }
}
/* Clientes estáticos pré-registrados (Mistral/Gemini pedem ID+segredo
 * fixos no formulário). Só o hash SHA-256 do segredo fica no servidor;
 * o segredo em si vive fora do repo, com o dono. Redirect continua
 * restrito ao callback oficial da identidade e o authorize continua
 * exigindo a senha do dono — segredo sozinho não autoriza nada. */
export const STATIC_CLIENTS = {
  "nash-mistral": {
    identity: "mistral",
    secretHash: "6d8e3f2bf1f911798acb7e30a2e1abd546f4ebffe808ea5cff9fb10a3dd7468a",
  },
  "nash-gemini": {
    identity: "gemini",
    secretHash: "f144eb700dca5ede53340122f81e6bcf1860f3672a33a5856861e69934e086b3",
  },
};
async function staticSecretOk(client, secret) {
  if (typeof secret !== "string" || !secret) return false;
  const hash = await hashToken(secret);
  if (hash.length !== client.secretHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ client.secretHash.charCodeAt(i);
  return diff === 0;
}
const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CLIENTS = 50;
const MAX_TOKENS = 100;

export function emptyOAuthState() {
  return { clients: [], codes: [], tokens: [], diagnosticos: [] };
}

function fail(status, error, description) {
  return { status, body: { error, ...(description ? { error_description: description } : {}) }, changed: false };
}
/* Diagnóstico de conexão (consultável só por dono/Muse): últimas
 * tentativas DCR/authorize/token, aceitas e rejeitadas, com motivo,
 * host+path do redirect (sem query) e nomes dos campos presentes.
 * Nunca segredo, senha, code, token ou verifier. */
const MAX_DIAGNOSTICOS = 10;
function redirectHostPath(uri) {
  try {
    const url = new URL(uri);
    return { host: url.hostname, path: url.pathname.slice(0, 200) };
  } catch { return { host: null, path: null }; }
}
function recordDiagnostic(state, now, entry) {
  if (!Array.isArray(state.diagnosticos)) state.diagnosticos = [];
  state.diagnosticos.push({ em: new Date(now).toISOString(), ...entry });
  if (state.diagnosticos.length > MAX_DIAGNOSTICOS) {
    state.diagnosticos.splice(0, state.diagnosticos.length - MAX_DIAGNOSTICOS);
  }
}
function safeFields(input) {
  if (!input || typeof input !== "object") return [];
  return Object.keys(input).slice(0, 30);
}
function rejection(state, now, etapa, result, detail = {}) {
  recordDiagnostic(state, now, {
    etapa, resultado: "rejeitado",
    motivo: result.body.error + (result.body.error_description ? ": " + result.body.error_description : ""),
    ...detail,
  });
  return { ...result, changed: true };
}
function randomToken(bytes = 32) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function pkceMatches(verifier, challenge) {
  if (typeof verifier !== "string" || verifier.length < 43 || verifier.length > 128) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const computed = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (computed.length !== challenge.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) diff |= computed.charCodeAt(i) ^ challenge.charCodeAt(i);
  return diff === 0;
}
function prune(state, now) {
  state.codes = state.codes.filter(c => c.expiraEm > now);
  state.tokens = state.tokens.filter(t => t.expiraEm > now);
}

/* Ações aplicadas em transação pelo DO. `input` já validado na borda
 * quanto a formato; aqui ficam as regras de estado. */
export async function applyOAuthAction(state, action, input, now = Date.now(), staticClients = STATIC_CLIENTS) {
  if (!state || !Array.isArray(state.clients) || !Array.isArray(state.codes) || !Array.isArray(state.tokens)) {
    return fail(500, "server_error", "Estado OAuth inválido.");
  }
  prune(state, now);
  switch (action) {
    case "register-client": {
      const redirects = Array.isArray(input?.redirect_uris) ? input.redirect_uris : [];
      /* 1–8 redirects, todos oficiais da MESMA identidade (Gemini
       * registra seis de uma vez: 3 hosts × /r/+/a/). Escopo pedido é
       * ignorado: o escopo nasce da identidade do redirect — Mistral
       * pediu nash:gpt (primeiro anunciado) e não pode virar gpt. */
      const identity = redirects.length >= 1 && redirects.length <= 8 &&
        redirects.every(uri => identityForRedirect(uri) === identityForRedirect(redirects[0]))
        ? identityForRedirect(redirects[0]) : null;
      if (!identity) {
        return rejection(state, now, "register-client",
          fail(400, "invalid_redirect_uri", "Só redirects oficiais das IAs convidadas são aceitos."), {
            campos: safeFields(input),
            redirects: redirects.slice(0, 8).map(redirectHostPath),
            tokenEndpointAuthMethod: typeof input?.token_endpoint_auth_method === "string"
              ? input.token_endpoint_auth_method.slice(0, 40) : null,
            scopePedido: typeof input?.scope === "string" ? input.scope.slice(0, 80) : null,
          });
      }
      recordDiagnostic(state, now, {
        etapa: "register-client", resultado: "aceito", identidade: identity,
        campos: safeFields(input),
        redirects: redirects.map(redirectHostPath),
        tokenEndpointAuthMethod: typeof input?.token_endpoint_auth_method === "string"
          ? input.token_endpoint_auth_method.slice(0, 40) : null,
      });
      /* Cliente confidencial (Gemini/Mistral podem pedir): se o DCR
       * pede client_secret_basic/post, emite segredo (só hash fica)
       * e exige no token; "none"/ausente segue público com PKCE. */
      const authMethod = ["client_secret_basic", "client_secret_post"].includes(input?.token_endpoint_auth_method)
        ? input.token_endpoint_auth_method : "none";
      /* Reuso idempotente: mesmo redirect oficial da mesma identidade
       * devolve o cliente existente em vez de encher o registro a cada
       * tentativa de conexão (callbacks fixos: Claude/Grok/Mistral).
       * O authorize continua exigindo a senha do dono. */
      const existing = state.clients.find(c =>
        (c.identity || "gpt") === identity &&
        Array.isArray(c.redirect_uris) &&
        c.redirect_uris.length === redirects.length &&
        c.redirect_uris.every((uri, i) => uri === redirects[i]));
      if (existing) {
        /* Re-registro adota o método pedido agora: confidencial gira
         * o segredo e devolve o novo; "none" limpa o segredo. */
        let secret = null;
        if (authMethod !== "none") {
          secret = randomToken();
          existing.secretHash = await hashToken(secret);
        } else {
          delete existing.secretHash;
        }
        existing.authMethod = authMethod;
        return {
          status: 201, changed: true,
          body: {
            client_id: existing.client_id,
            ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
            client_id_issued_at: Math.floor(now / 1000),
            redirect_uris: existing.redirect_uris,
            client_name: existing.client_name,
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: authMethod,
            scope: scopeForIdentity(identity),
          },
        };
      }
      /* Registro cheio não pode travar IA nova: despeja os clientes
       * mais antigos sem código/token vivo (tentativas abandonadas).
       * Cliente com token vivo nunca é despejado; só se todos tiverem
       * token é que o registro recusa. */
      if (state.clients.length >= MAX_CLIENTS) {
        const busy = new Set([
          ...state.codes.map(c => c.client_id),
          ...state.tokens.map(t => t.client_id),
        ]);
        while (state.clients.length >= MAX_CLIENTS) {
          const index = state.clients.findIndex(c => !busy.has(c.client_id));
          if (index < 0) break;
          state.clients.splice(index, 1);
        }
        if (state.clients.length >= MAX_CLIENTS) {
          return fail(429, "temporarily_unavailable", "Limite de clientes registrados.");
        }
      }
      const secret = authMethod !== "none" ? randomToken() : null;
      const client = {
        client_id: "nash" + identity + "_" + crypto.randomUUID(),
        redirect_uris: redirects,
        identity,
        authMethod,
        ...(secret ? { secretHash: await hashToken(secret) } : {}),
        client_name: typeof input.client_name === "string" ? input.client_name.slice(0, 120) : (IDENTITY_NAMES[identity] || "Cliente MCP"),
        criadoEm: new Date(now).toISOString(),
      };
      state.clients.push(client);
      return {
        status: 201, changed: true,
        body: {
          client_id: client.client_id,
          ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
          client_id_issued_at: Math.floor(now / 1000),
          redirect_uris: client.redirect_uris,
          client_name: client.client_name,
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: authMethod,
          scope: scopeForIdentity(identity),
        },
      };
    }
    case "issue-code": {
      const staticClient = staticClients[input?.client_id];
      const client = staticClient
        ? (identityForRedirect(input.redirect_uri) === staticClient.identity
            ? { client_id: input.client_id, identity: staticClient.identity, redirect_uris: [input.redirect_uri] }
            : null)
        : state.clients.find(c => c.client_id === input?.client_id);
      const diag = {
        campos: safeFields(input),
        clientId: typeof input?.client_id === "string" ? input.client_id.slice(0, 80) : null,
        redirect: redirectHostPath(input?.redirect_uri),
        temChallenge: Boolean(input?.code_challenge),
      };
      if (!client) return rejection(state, now, "issue-code",
        fail(400, "invalid_client", "Cliente não registrado."), diag);
      /* Identidade do cliente manda: redirect de outra IA ou escopo
       * pedido incompatível (ex.: Mistral com scope=nash:gpt) nunca
       * emite código/token de outra identidade — escopo é derivado
       * do cliente registrado, o pedido é ignorado/normalizado. */
      if ((client.identity || "gpt") !== identityForRedirect(input.redirect_uri)) {
        return rejection(state, now, "issue-code",
          fail(400, "invalid_redirect_uri", "Redirect não pertence à identidade do cliente."), diag);
      }
      if (!client.redirect_uris.includes(input.redirect_uri)) {
        return rejection(state, now, "issue-code", fail(400, "invalid_redirect_uri"), diag);
      }
      /* PKCE: Mistral manda code_challenge_method=S256 SEM challenge.
       * Challenge ausente é aceito (senha do dono + redirect oficial
       * exato registrado + state seguem obrigatórios na borda; código
       * de uso único, 5 min). Challenge presente tem que ser S256
       * válido e o token exige o verifier correspondente. */
      const challenge = typeof input.code_challenge === "string" && input.code_challenge
        ? input.code_challenge : null;
      if (challenge && challenge.length < 43) {
        return rejection(state, now, "issue-code",
          fail(400, "invalid_request", "code_challenge inválido."), diag);
      }
      const code = randomToken();
      state.codes.push({
        hash: await hashToken(code),
        client_id: client.client_id,
        redirect_uri: input.redirect_uri,
        code_challenge: challenge,
        identity: client.identity || "gpt",
        scope: scopeForIdentity(client.identity),
        expiraEm: now + CODE_TTL_MS,
      });
      return { status: 200, changed: true, body: { code } };
    }
    case "exchange-code": {
      const hash = typeof input?.code === "string" ? await hashToken(input.code) : "";
      const index = state.codes.findIndex(c => c.hash === hash);
      if (index < 0) return fail(400, "invalid_grant", "Código inválido ou expirado.");
      const record = state.codes[index];
      const staticClient = staticClients[input.client_id];
      const registered = state.clients.find(c => c.client_id === input.client_id);
      const secretRecord = staticClient || (registered?.secretHash ? registered : null);
      if (secretRecord && !await staticSecretOk(secretRecord, input.client_secret)) {
        return fail(401, "invalid_client", "Segredo do cliente não confere.");
      }
      state.codes.splice(index, 1); // código é de uso único, mesmo se o PKCE falhar
      if (record.client_id !== input.client_id || record.redirect_uri !== input.redirect_uri) {
        return { ...fail(400, "invalid_grant", "Código não pertence a este cliente."), changed: true };
      }
      /* Verifier só é exigido quando o código nasceu com challenge;
       * código sem PKCE (Mistral) troca sem verifier. */
      if (record.code_challenge && !await pkceMatches(input.code_verifier, record.code_challenge)) {
        recordDiagnostic(state, now, {
          etapa: "exchange-code", resultado: "rejeitado", motivo: "invalid_grant: PKCE não confere.",
          campos: safeFields(input), temVerifier: Boolean(input?.code_verifier),
        });
        return { ...fail(400, "invalid_grant", "PKCE não confere."), changed: true };
      }
      return issueTokens(state, record.client_id, now, record.identity);
    }
    case "refresh": {
      const hash = typeof input?.refresh_token === "string" ? await hashToken(input.refresh_token) : "";
      const index = state.tokens.findIndex(t => t.hash === hash && t.tipo === "refresh");
      if (index < 0) return fail(400, "invalid_grant", "Refresh token inválido ou expirado.");
      const record = state.tokens[index];
      if (record.client_id !== input.client_id) return fail(400, "invalid_grant");
      const staticClient = staticClients[input.client_id];
      const registered = state.clients.find(c => c.client_id === input.client_id);
      const secretRecord = staticClient || (registered?.secretHash ? registered : null);
      if (secretRecord && !await staticSecretOk(secretRecord, input.client_secret)) {
        return fail(401, "invalid_client", "Segredo do cliente não confere.");
      }
      state.tokens.splice(index, 1); // rotação: refresh usado morre
      return issueTokens(state, record.client_id, now, record.identity);
    }
    case "verify-access": {
      const hash = typeof input?.token === "string" ? await hashToken(input.token) : "";
      const record = state.tokens.find(t => t.hash === hash && t.tipo === "access");
      if (!record) return fail(401, "invalid_token");
      return { status: 200, changed: false, body: { identity: record.identity || "gpt", scope: record.scope, client_id: record.client_id } };
    }
    case "record-rejection": {
      /* Rejeição detectada na borda (authorize GET/POST) antes do DO. */
      recordDiagnostic(state, now, {
        etapa: typeof input?.etapa === "string" ? input.etapa.slice(0, 40) : "authorize",
        resultado: "rejeitado",
        motivo: typeof input?.motivo === "string" ? input.motivo.slice(0, 200) : "invalid_request",
        campos: Array.isArray(input?.campos) ? input.campos.slice(0, 30).map(String) : [],
        redirect: redirectHostPath(input?.redirect_uri),
        clientId: typeof input?.client_id === "string" ? input.client_id.slice(0, 80) : null,
        responseType: typeof input?.response_type === "string" ? input.response_type.slice(0, 40) : null,
        codeChallengeMethod: typeof input?.code_challenge_method === "string"
          ? input.code_challenge_method.slice(0, 40) : null,
        temChallenge: Boolean(input?.temChallenge),
        temState: Boolean(input?.temState),
        scopePedido: typeof input?.scope === "string" ? input.scope.slice(0, 80) : null,
      });
      return { status: 200, changed: true, body: { ok: true } };
    }
    case "get-diagnostics": {
      const diagnosticos = Array.isArray(state.diagnosticos) ? state.diagnosticos : [];
      return {
        status: 200, changed: false,
        body: {
          diagnosticos,
          ultimaRejeicao: [...diagnosticos].reverse().find(d => d.resultado === "rejeitado") || null,
        },
      };
    }
    default:
      return fail(400, "invalid_request", "Ação OAuth desconhecida.");
  }
}

async function issueTokens(state, client_id, now, identity = "gpt") {
  const scope = scopeForIdentity(identity);
  if (state.tokens.length >= MAX_TOKENS) return fail(429, "temporarily_unavailable", "Limite de tokens ativos.");
  const access = randomToken();
  const refresh = randomToken();
  state.tokens.push(
    { hash: await hashToken(access), tipo: "access", client_id, identity, scope, expiraEm: now + ACCESS_TTL_MS },
    { hash: await hashToken(refresh), tipo: "refresh", client_id, identity, scope, expiraEm: now + REFRESH_TTL_MS },
  );
  return {
    status: 200, changed: true,
    body: {
      access_token: access,
      token_type: "Bearer",
      expires_in: Math.floor(ACCESS_TTL_MS / 1000),
      refresh_token: refresh,
      scope,
    },
  };
}
