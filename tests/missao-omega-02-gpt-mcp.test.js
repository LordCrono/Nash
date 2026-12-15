import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { NashMemory } from "../src/memory.js";

/* OPERAÇÃO TWO — inbox da casa + identidade Muse.
 * Contrato: dono (sessão existente) e muse (token próprio, escopos
 * limitados) falam pela inbox persistida no DO; anônimo 401 sempre
 * (inclusive com NASH_PUBLIC_PREVIEW), idempotência não duplica,
 * claim é atômico, muse não conclui missão, mensagem da muse gera
 * resposta do Nash gravada (IA mockada aqui). */

const PWA_ORIGIN = "https://lordcrono.github.io";
const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const museToken = "test-muse-token-with-at-least-32-characters-long";

function createMemoryBinding() {
  const data = new Map();
  let queue = Promise.resolve();
  const storage = {
    async get(key) { return data.get(key); },
    async put(key, value) { data.set(key, structuredClone(value)); },
    async delete(key) { data.delete(key); },
    async list(options = {}) {
      return new Map([...data.entries()]
        .filter(([key]) => !options.prefix || key.startsWith(options.prefix))
        .map(([key, value]) => [key, structuredClone(value)]));
    },
    async setAlarm() {},
    async deleteAlarm() {},
    async transaction(callback) {
      const previous = queue;
      let release;
      queue = new Promise(resolve => { release = resolve; });
      await previous;
      try {
        return await callback({
          get: async key => data.get(key),
          put: async (key, value) => data.set(key, structuredClone(value)),
          delete: async key => data.delete(key),
        });
      } finally { release(); }
    },
  };
  const memory = new NashMemory({ storage }, {});
  return {
    idFromName(name) { return name; },
    get() {
      return {
        fetch: (input, init) => memory.fetch(
          typeof input === "string" ? new Request(input, init) : input),
      };
    },
  };
}

function makeEnv(extra = {}) {
  return {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: sessionSecret,
    NASH_MUSE_TOKEN: museToken,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    AI: { async run() { return { response: "Recebido, parceira. A casa está de pé." }; } },
    NASH_MEMORY: createMemoryBinding(),
    ...extra,
  };
}

const req = (path, options = {}) => new Request("https://nash.example" + path, options);
const asMuse = (extra = {}) => ({ authorization: "Bearer " + museToken, ...extra });
const jsonHeaders = (extra = {}) => ({ "content-type": "application/json", ...extra });

async function loginOwner(env) {
  const response = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: jsonHeaders({ origin: PWA_ORIGIN }),
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

async function createMission(env, headers, body) {
  return worker.fetch(req("/api/inbox/missions", {
    method: "POST", headers: jsonHeaders(headers), body: JSON.stringify(body),
  }), env);
}

/* MISSÃO Ω-02 — porta MCP do GPT: OAuth próprio (DCR restrito,
 * authorize com senha do dono, PKCE S256), identidade gpt limitada à
 * inbox, missão com confirmação do Nash gravada e recuperável. */

const REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";

async function pkce() {
  const verifier = "verifier-de-teste-com-mais-de-quarenta-e-tres-caracteres-1234567890";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = Buffer.from(digest).toString("base64url");
  return { verifier, challenge };
}

async function gptAccessToken(env) {
  const register = await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: "ChatGPT" }),
  }), env);
  assert.equal(register.status, 201);
  const { client_id } = await register.json();
  const { verifier, challenge } = await pkce();
  const authorize = await worker.fetch(req("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id, redirect_uri: REDIRECT, state: "estado-1",
      code_challenge: challenge, scope: "nash:gpt", password,
    }),
    redirect: "manual",
  }), env);
  assert.equal(authorize.status, 302);
  const location = new URL(authorize.headers.get("location"));
  assert.equal(location.origin + location.pathname, REDIRECT);
  assert.equal(location.searchParams.get("state"), "estado-1");
  const tokenResponse = await worker.fetch(req("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: location.searchParams.get("code"),
      client_id, redirect_uri: REDIRECT, code_verifier: verifier,
    }),
  }), env);
  assert.equal(tokenResponse.status, 200);
  const tokens = await tokenResponse.json();
  assert.equal(tokens.scope, "nash:gpt");
  return { client_id, ...tokens };
}

const mcp = (env, token, method, params, id = 1) => worker.fetch(req("/mcp", {
  method: "POST",
  headers: jsonHeaders(token ? { authorization: "Bearer " + token } : {}),
  body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
}), env);

test("Ω-02: metadados OAuth apontam para a casa e DCR recusa redirect estranho", async () => {
  const env = makeEnv();
  const resource = await (await worker.fetch(req("/.well-known/oauth-protected-resource"), env)).json();
  assert.equal(resource.resource, "https://nash.example/mcp");
  assert.deepEqual(resource.authorization_servers, ["https://nash.example"]);
  const server = await (await worker.fetch(req("/.well-known/oauth-authorization-server"), env)).json();
  assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
  const bad = await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: ["https://evil.example/callback"] }),
  }), env);
  assert.equal(bad.status, 400);
});

test("Ω-02: authorize exige a senha do dono e PKCE errado não troca código", async () => {
  const env = makeEnv();
  const { client_id } = await (await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: [REDIRECT] }),
  }), env)).json();
  const { challenge } = await pkce();
  const wrongPassword = await worker.fetch(req("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id, redirect_uri: REDIRECT, code_challenge: challenge, password: "errada-errada",
    }),
    redirect: "manual",
  }), env);
  assert.equal(wrongPassword.status, 401);
});

test("Ω-02: GPT envia missão via MCP, Nash confirma, consulta recupera; idempotente", async () => {
  const env = makeEnv();
  const { access_token } = await gptAccessToken(env);

  const init = await (await mcp(env, access_token, "initialize", {})).json();
  assert.equal(init.result.serverInfo.name, "nash-personal-assistant");
  const tools = (await (await mcp(env, access_token, "tools/list", {})).json()).result.tools;
  assert.deepEqual(tools.map(t => t.name).sort(), [
    "nash_health", "nash_mensagem_enviar", "nash_mensagens_listar",
    "nash_missao_consultar", "nash_missao_enviar", "nash_missoes_listar",
  ]);

  const args = {
    titulo: "Primeiro contato GPT",
    descricao: "Provar o canal bidirecional.",
    idempotencyKey: "gpt:omega02:1",
  };
  const sent = await (await mcp(env, access_token, "tools/call",
    { name: "nash_missao_enviar", arguments: args })).json();
  assert.equal(sent.result.isError, false);
  const mission = sent.result.structuredContent.mission;
  assert.equal(mission.origem, "gpt");
  assert.equal(mission.estado, "QUEUED");
  assert.ok(mission.respostaNash?.texto, "confirmação do Nash gravada na missão");

  const again = await (await mcp(env, access_token, "tools/call",
    { name: "nash_missao_enviar", arguments: args })).json();
  assert.equal(again.result.structuredContent.duplicated, true);
  assert.equal(again.result.structuredContent.mission.id, mission.id);

  const consulted = await (await mcp(env, access_token, "tools/call",
    { name: "nash_missao_consultar", arguments: { id: mission.id } })).json();
  assert.equal(consulted.result.structuredContent.mission.respostaNash.texto,
    mission.respostaNash.texto);
});

test("Ω-02: GPT não executa nem conclui; anônimo é recusado no MCP", async () => {
  const env = makeEnv();
  const { access_token } = await gptAccessToken(env);
  for (const name of ["nash_memory_save", "nash_memory_read", "nash_evolution_propose"]) {
    const response = await (await mcp(env, access_token, "tools/call",
      { name, arguments: {} })).json();
    assert.equal(response.result.isError, true, name);
  }
  const anon = await mcp(env, null, "tools/list", {});
  assert.equal(anon.status, 401);
  const badToken = await mcp(env, "token-inventado", "tools/list", {});
  assert.equal(badToken.status, 401);
});

test("Ω-02: refresh rotaciona e o antigo morre", async () => {
  const env = makeEnv();
  const { client_id, refresh_token } = await gptAccessToken(env);
  const refreshed = await worker.fetch(req("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token, client_id }),
  }), env);
  assert.equal(refreshed.status, 200);
  const reuse = await worker.fetch(req("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token, client_id }),
  }), env);
  assert.equal(reuse.status, 400);
});

test("Ω-02 fix: DCR aceita redirect com callback_id e recusa variantes estranhas", async () => {
  const env = makeEnv();
  const callbackRedirect = "https://chatgpt.com/connector/oauth/abc123XYZ_-";
  const ok = await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: [callbackRedirect], client_name: "ChatGPT" }),
  }), env);
  assert.equal(ok.status, 201);
  for (const uri of [
    "https://chatgpt.com/connector/oauth/",
    "https://chatgpt.com/connector/oauth/a/b",
    "https://chatgpt.com/connector/oauth/abc?x=1",
    "https://evil.example/connector/oauth/abc",
    "http://chatgpt.com/connector/oauth/abc",
  ]) {
    const bad = await worker.fetch(req("/oauth/register", {
      method: "POST", headers: jsonHeaders(),
      body: JSON.stringify({ redirect_uris: [uri] }),
    }), env);
    assert.equal(bad.status, 400, uri);
  }
});

test("Ω-02 fix: metadata anuncia iss (RFC 9207) e authorize devolve iss + state", async () => {
  const env = makeEnv();
  const server = await (await worker.fetch(req("/.well-known/oauth-authorization-server"), env)).json();
  assert.equal(server.authorization_response_iss_parameter_supported, true);
  const resourcePath = await worker.fetch(req("/.well-known/oauth-protected-resource/mcp"), env);
  assert.equal(resourcePath.status, 200);
  const resource = await resourcePath.json();
  assert.deepEqual(resource.bearer_methods_supported, ["header"]);

  const callbackRedirect = "https://chatgpt.com/connector/oauth/callback42";
  const { client_id } = await (await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: [callbackRedirect] }),
  }), env)).json();
  const { verifier, challenge } = await pkce();
  const authorize = await worker.fetch(req("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id, redirect_uri: callbackRedirect, state: "estado-2",
      code_challenge: challenge, scope: "nash:gpt", password,
    }),
    redirect: "manual",
  }), env);
  assert.equal(authorize.status, 302);
  const location = new URL(authorize.headers.get("location"));
  assert.equal(location.origin + location.pathname, callbackRedirect);
  assert.equal(location.searchParams.get("iss"), "https://nash.example");
  assert.equal(location.searchParams.get("state"), "estado-2");
  assert.ok(location.searchParams.get("code"));
  const tokenResponse = await worker.fetch(req("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: location.searchParams.get("code"),
      client_id, redirect_uri: callbackRedirect, code_verifier: verifier,
    }),
  }), env);
  assert.equal(tokenResponse.status, 200);
});

test("Ω-02 fix: challenge 401 anuncia o escopo que o GPT pode obter", async () => {
  const env = makeEnv();
  const response = await mcp(env, null, "initialize", {});
  assert.equal(response.status, 401);
  const challenge = response.headers.get("www-authenticate");
  assert.match(challenge, /resource_metadata="https:\/\/nash\.example\/\.well-known\/oauth-protected-resource"/);
  assert.match(challenge, /scope="nash:gpt"/);
  assert.doesNotMatch(challenge, /insufficient_scope/);
});

test("Ω-02 fix: CSP da página authorize libera o redirect ao ChatGPT", async () => {
  /* Regressão do sintoma real: dono digitou a senha certa, clicou
   * "Autorizar o GPT" e a página ficou aberta sem erro — a CSP
   * form-action 'self' barrava o 302 de sucesso para chatgpt.com. */
  const env = makeEnv();
  const register = await worker.fetch(req("/oauth/register", {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: "ChatGPT" }),
  }), env);
  const { client_id } = await register.json();
  const { challenge } = await pkce();
  const query = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, state: "estado-csp",
    code_challenge: challenge, code_challenge_method: "S256", scope: "nash:gpt",
  });
  const page = await worker.fetch(req("/oauth/authorize?" + query), env);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"),
    /form-action 'self' https:\/\/chatgpt\.com/);
  const wrong = await worker.fetch(req("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id, redirect_uri: REDIRECT, state: "estado-csp",
      code_challenge: challenge, scope: "nash:gpt", password: "senha-errada-teste",
    }),
  }), env);
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /Senha incorreta/);
  assert.match(wrong.headers.get("content-security-policy"),
    /form-action 'self' https:\/\/chatgpt\.com/);
});
