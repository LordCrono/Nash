/* MISSÃO Ω-02 — servidor de autorização OAuth próprio do Nash para o
 * conector MCP do ChatGPT. Mínimo e fechado:
 * - Registro dinâmico (DCR) só aceita redirects oficiais do ChatGPT (estável ou com callback_id).
 * - Authorize exige a senha do dono (verificação na borda, index.js).
 * - PKCE S256 obrigatório; cliente público, sem secret de cliente.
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
/* IAs convidadas da casa: planejam/consultam pela inbox, nunca
 * executam, concluem ou aprovam. Uma identidade por cliente. */
export const GUEST_IDENTITIES = ["gpt", "claude", "grok", "mistral", "gemini"];
export const MCP_SCOPES = [GPT_SCOPE, CLAUDE_SCOPE, GROK_SCOPE, MISTRAL_SCOPE, GEMINI_SCOPE];
const IDENTITY_NAMES = { gpt: "ChatGPT", claude: "Claude", grok: "Grok", mistral: "Mistral", gemini: "Gemini" };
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
/* Gemini (custom apps): callback por conta Google em host oficial
 * oauth-redirect.googleusercontent.com, caminho restrito
 * /r/user_bound_custom-mcp-<id>. Ressalva: o Gemini pode pedir
 * client ID/secret em vez de DCR; o registro aqui cobre o DCR. */
export function isGeminiRedirect(uri) {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" &&
      url.hostname === "oauth-redirect.googleusercontent.com" &&
      !url.search && !url.hash && !url.username && !url.password &&
      /^\/r\/user_bound_custom-mcp-[A-Za-z0-9._-]{1,200}$/.test(url.pathname);
  } catch { return false; }
}
export function identityForRedirect(uri) {
  if (isChatGptRedirect(uri)) return "gpt";
  if (isClaudeRedirect(uri)) return "claude";
  if (isGrokRedirect(uri)) return "grok";
  if (isMistralRedirect(uri)) return "mistral";
  if (isGeminiRedirect(uri)) return "gemini";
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
  return { clients: [], codes: [], tokens: [] };
}

function fail(status, error, description) {
  return { status, body: { error, ...(description ? { error_description: description } : {}) }, changed: false };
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
      /* 1–4 redirects, todos oficiais da MESMA identidade (alguns
       * clientes registram mais de um callback). Escopo pedido é
       * ignorado: o escopo nasce da identidade do redirect — Mistral
       * pediu nash:gpt (primeiro anunciado) e não pode virar gpt. */
      const identity = redirects.length >= 1 && redirects.length <= 4 &&
        redirects.every(uri => identityForRedirect(uri) === identityForRedirect(redirects[0]))
        ? identityForRedirect(redirects[0]) : null;
      if (!identity) {
        return fail(400, "invalid_redirect_uri", "Só redirects oficiais das IAs convidadas são aceitos.");
      }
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
      if (!client) return fail(400, "invalid_client", "Cliente não registrado.");
      /* Identidade do cliente manda: redirect de outra IA ou escopo
       * pedido incompatível (ex.: Mistral com scope=nash:gpt) nunca
       * emite código/token de outra identidade — escopo é derivado
       * do cliente registrado, o pedido é ignorado/normalizado. */
      if ((client.identity || "gpt") !== identityForRedirect(input.redirect_uri)) {
        return fail(400, "invalid_redirect_uri", "Redirect não pertence à identidade do cliente.");
      }
      if (!client.redirect_uris.includes(input.redirect_uri)) return fail(400, "invalid_redirect_uri");
      if (typeof input.code_challenge !== "string" || input.code_challenge.length < 43) {
        return fail(400, "invalid_request", "PKCE S256 é obrigatório.");
      }
      const code = randomToken();
      state.codes.push({
        hash: await hashToken(code),
        client_id: client.client_id,
        redirect_uri: input.redirect_uri,
        code_challenge: input.code_challenge,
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
      if (!await pkceMatches(input.code_verifier, record.code_challenge)) {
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
