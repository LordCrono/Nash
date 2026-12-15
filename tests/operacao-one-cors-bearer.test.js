import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

/* OPERAÇÃO ONE fatia 1A — CORS + Bearer para o PWA publicado.
 * Contrato: só https://lordcrono.github.io (ou NASH_PWA_ORIGIN), só nas
 * rotas da fatia (health/login/session/logout/chat POST+GET conforme a
 * rota; chats/memory cross-origin só GET), Bearer = mesmo token HMAC/TTL
 * do cookie de sessão. Fora da fatia, same-origin estrito mesmo com
 * Bearer válido; anônimo continua rejeitado. */

const PWA_ORIGIN = "https://lordcrono.github.io";
const EVIL_ORIGIN = "https://evil.example";
const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";

function makeEnv(extra = {}) {
  return {
    NASH_LOGIN_PASSWORD: password,
    NASH_SESSION_SECRET: sessionSecret,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
    AI: { async run() { return { response: "Olá! Estou funcionando." }; } },
    ...extra,
  };
}
const env = makeEnv();
const memoryEnv = makeEnv({
  NASH_MEMORY: {
    idFromName(name) { return name; },
    get() {
      return {
        async fetch(input) {
          return Response.json({ ok: true, path: new URL(input).pathname });
        },
      };
    },
  },
});

const req = (path, options = {}) => new Request("https://nash.example" + path, options);
const pwa = (extra = {}) => ({ origin: PWA_ORIGIN, ...extra });

async function loginFromPwa(loginEnv = env) {
  const response = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: pwa({ "content-type": "application/json" }),
    body: JSON.stringify({ password }),
  }), loginEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(typeof body.token, "string");
  return body.token;
}

async function forgeToken(expirySeconds) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
  const payload = expirySeconds + "." + nonce;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(sessionSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = Buffer.from(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
  ).toString("base64url");
  return payload + "." + signature;
}

test("1A: health aceita a origem do PWA com CORS exato e rejeita outra origem sem CORS", async () => {
  const allowed = await worker.fetch(req("/api/health", { headers: pwa() }), env);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), PWA_ORIGIN);
  assert.match(allowed.headers.get("vary") || "", /Origin/);
  assert.equal(allowed.headers.get("access-control-allow-credentials"), null);

  const denied = await worker.fetch(req("/api/health", { headers: { origin: EVIL_ORIGIN } }), env);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);

  const sameOrigin = await worker.fetch(req("/api/health", { headers: { origin: "https://nash.example" } }), env);
  assert.equal(sameOrigin.status, 200);
  assert.equal(sameOrigin.headers.get("access-control-allow-origin"), null);
});

test("1A: preflight só para origem do PWA, rota/método da fatia e headers permitidos", async () => {
  const preflight = (path, origin, method, headers) => worker.fetch(req(path, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": method,
      ...(headers ? { "access-control-request-headers": headers } : {}),
    },
  }), env);

  const chat = await preflight("/api/chat", PWA_ORIGIN, "POST", "authorization, content-type");
  assert.equal(chat.status, 204);
  assert.equal(chat.headers.get("access-control-allow-origin"), PWA_ORIGIN);
  assert.equal(chat.headers.get("access-control-allow-methods"), "POST");
  assert.equal(chat.headers.get("access-control-allow-headers"), "Authorization, Content-Type");

  const chats = await preflight("/api/chats", PWA_ORIGIN, "GET", "authorization");
  assert.equal(chats.status, 204);
  assert.equal(chats.headers.get("access-control-allow-methods"), "GET");

  for (const [path, origin, method, headers] of [
    ["/api/chat", EVIL_ORIGIN, "POST", "authorization, content-type"],
    ["/api/tools", PWA_ORIGIN, "GET", "authorization"],
    ["/api/chats/abc", PWA_ORIGIN, "PUT", "authorization, content-type"],
    ["/api/memory", PWA_ORIGIN, "PUT", "authorization, content-type"],
    ["/api/chat", PWA_ORIGIN, "POST", "authorization, x-custom-header"],
  ]) {
    const denied = await preflight(path, origin, method, headers);
    assert.equal(denied.status, 403, path + " " + method + " " + origin);
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
  }
});

test("1A: login do PWA devolve token Bearer (mesmo HMAC/TTL) e mantém o cookie; same-origin não expõe token", async () => {
  const response = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: pwa({ "content-type": "application/json" }),
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), PWA_ORIGIN);
  assert.match(response.headers.get("set-cookie") || "", /nash_session=/);
  assert.match(response.headers.get("set-cookie") || "", /HttpOnly/);
  const body = await response.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.tokenType, "Bearer");
  assert.equal(body.expiresIn, 8 * 60 * 60);
  // O token do corpo é o mesmo valor da sessão do cookie.
  const cookieToken = /nash_session=([^;]+)/.exec(response.headers.get("set-cookie"))[1];
  assert.equal(body.token, cookieToken);

  const sameOrigin = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(sameOrigin.status, 200);
  assert.deepEqual(await sameOrigin.json(), { authenticated: true });
});

test("1A: Bearer válido autentica session, chat, chats GET, memory GET e logout a partir do PWA", async () => {
  const token = await loginFromPwa(memoryEnv);
  const auth = pwa({ authorization: "Bearer " + token });

  const session = await worker.fetch(req("/api/session", { headers: auth }), memoryEnv);
  assert.equal(session.status, 200);
  assert.deepEqual(await session.json(), { authenticated: true });
  assert.equal(session.headers.get("access-control-allow-origin"), PWA_ORIGIN);

  const chat = await worker.fetch(req("/api/chat", {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Olá, NASH!" }] }),
  }), env);
  assert.equal(chat.status, 200);
  assert.equal(chat.headers.get("access-control-allow-origin"), PWA_ORIGIN);

  const chats = await worker.fetch(req("/api/chats", { headers: auth }), memoryEnv);
  assert.equal(chats.status, 200);
  assert.equal(chats.headers.get("access-control-allow-origin"), PWA_ORIGIN);

  const memory = await worker.fetch(req("/api/memory", { headers: auth }), memoryEnv);
  assert.equal(memory.status, 200);
  assert.equal(memory.headers.get("access-control-allow-origin"), PWA_ORIGIN);

  const logout = await worker.fetch(req("/api/logout", { method: "POST", headers: auth }), memoryEnv);
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { authenticated: false });
});

test("1A: Bearer inválido, adulterado ou expirado é rejeitado; anônimo continua rejeitado", async () => {
  const token = await loginFromPwa();
  const expired = await forgeToken(Math.floor(Date.now() / 1000) - 60);
  const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");

  for (const bad of ["lixo", tampered, expired]) {
    const session = await worker.fetch(req("/api/session", {
      headers: pwa({ authorization: "Bearer " + bad }),
    }), env);
    assert.equal(session.status, 401);
    assert.equal(session.headers.get("access-control-allow-origin"), PWA_ORIGIN);
  }

  const anonymousChat = await worker.fetch(req("/api/chat", {
    method: "POST",
    headers: pwa({ "content-type": "application/json" }),
    body: JSON.stringify({ messages: [{ role: "user", content: "Olá" }] }),
  }), env);
  assert.equal(anonymousChat.status, 401);
  assert.equal(anonymousChat.headers.get("access-control-allow-origin"), PWA_ORIGIN);

  for (const path of ["/api/session", "/api/chats", "/api/memory"]) {
    const anonymous = await worker.fetch(req(path, { headers: pwa() }), memoryEnv);
    assert.equal(anonymous.status, 401, path);
  }

  const anonymousLogout = await worker.fetch(req("/api/logout", { method: "POST", headers: pwa() }), env);
  assert.equal(anonymousLogout.status, 401);

  const wrongPassword = await worker.fetch(req("/api/login", {
    method: "POST",
    headers: pwa({ "content-type": "application/json" }),
    body: JSON.stringify({ password: "wrong-password" }),
  }), env);
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.headers.get("access-control-allow-origin"), PWA_ORIGIN);
});

test("1A: fora da fatia continua same-origin estrito mesmo com Bearer válido", async () => {
  const token = await loginFromPwa(memoryEnv);
  const auth = pwa({ authorization: "Bearer " + token, "content-type": "application/json" });

  const cases = [
    ["/api/tools", { headers: auth }],
    ["/api/command", { method: "POST", headers: auth, body: JSON.stringify({ command: "oi" }) }],
    ["/api/core/plan", { method: "POST", headers: auth, body: JSON.stringify({ command: "oi" }) }],
    ["/api/chats/abc", { method: "PUT", headers: auth, body: "{}" }],
    ["/api/chats/abc", { method: "DELETE", headers: auth }],
    ["/api/memory", { method: "PUT", headers: auth, body: JSON.stringify({ content: "x", expectedVersion: 0 }) }],
    ["/api/memory/search", { headers: auth }],
    ["/api/backup", { headers: auth }],
    ["/api/constructor", { headers: auth }],
  ];
  for (const [path, options] of cases) {
    const denied = await worker.fetch(req(path, options), memoryEnv);
    assert.equal(denied.status, 403, path + " " + (options.method || "GET"));
    assert.equal(denied.headers.get("access-control-allow-origin"), null, path);
  }

  // Bearer válido de outra origem qualquer também não entra na fatia.
  const evilChat = await worker.fetch(req("/api/chat", {
    method: "POST",
    headers: { origin: EVIL_ORIGIN, authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Olá" }] }),
  }), env);
  assert.equal(evilChat.status, 403);
  assert.equal(evilChat.headers.get("access-control-allow-origin"), null);
});

test("1A: NASH_PWA_ORIGIN troca a origem aceita e valor inválido fecha a porta", async () => {
  const customEnv = makeEnv({ NASH_PWA_ORIGIN: "https://pwa.example" });
  const custom = await worker.fetch(req("/api/health", { headers: { origin: "https://pwa.example" } }), customEnv);
  assert.equal(custom.status, 200);
  assert.equal(custom.headers.get("access-control-allow-origin"), "https://pwa.example");

  const defaultDenied = await worker.fetch(req("/api/health", { headers: pwa() }), customEnv);
  assert.equal(defaultDenied.status, 403);
  assert.equal(defaultDenied.headers.get("access-control-allow-origin"), null);

  const invalidEnv = makeEnv({ NASH_PWA_ORIGIN: "*" });
  const invalid = await worker.fetch(req("/api/health", { headers: pwa() }), invalidEnv);
  assert.equal(invalid.status, 403);
  assert.equal(invalid.headers.get("access-control-allow-origin"), null);
});
