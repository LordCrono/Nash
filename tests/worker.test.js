import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { redactSecrets } from "../src/evolver.js";

const password = "test-password-for-nash";
const sessionSecret = "test-session-secret-with-at-least-32-characters";
const env = {
  NASH_LOGIN_PASSWORD: password,
  NASH_SESSION_SECRET: sessionSecret,
  LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  AI: { async run(model, input) {
    assert.equal(model, "@cf/meta/llama-3.2-3b-instruct");
    assert.equal(input.messages[0].role, "system");
    return { response: "Olá! Estou funcionando." };
  } },
};
const messages = [{ role: "user", content: "Olá, NASH!" }];
const req = (path, options = {}) => new Request("https://nash.example" + path, options);
async function login() {
  const response = await worker.fetch(req("/api/login", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ password }),
  }), env);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("health reports status and missing configuration", async () => {
  const r = await worker.fetch(req("/api/health"), {});
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: "online", aiConfigured: false, authConfigured: false });
});
test("login refuses missing server secrets", async () => {
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" }, body: JSON.stringify({ password }) }), {});
  assert.equal(r.status, 503);
});
test("login requires same-origin request", async () => {
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }), env);
  assert.equal(r.status, 403);
});
test("login rate limiter uses the connecting client IP", async () => {
  let receivedKey;
  const trackedEnv = { ...env, LOGIN_RATE_LIMITER: { async limit({ key }) { receivedKey = key; return { success: true }; } } };
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" }, body: JSON.stringify({ password }) }), trackedEnv);
  assert.equal(r.status, 200);
  assert.equal(receivedKey, "nash-login:203.0.113.10");
});
test("login rate limiter blocks excessive attempts", async () => {
  const limitedEnv = { ...env, LOGIN_RATE_LIMITER: { async limit() { return { success: false }; } } };
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" }, body: JSON.stringify({ password }) }), limitedEnv);
  assert.equal(r.status, 429);
});
test("login rejects incorrect password", async () => {
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" }, body: JSON.stringify({ password: "wrong-password" }) }), env);
  assert.equal(r.status, 401);
});
test("login issues HttpOnly Secure SameSite cookie", async () => {
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" }, body: JSON.stringify({ password }) }), env);
  const c = r.headers.get("set-cookie");
  assert.equal(r.status, 200); assert.match(c, /HttpOnly/); assert.match(c, /Secure/); assert.match(c, /SameSite=Strict/);
});
test("session accepts signed cookie", async () => {
  const r = await worker.fetch(req("/api/session", { headers: { cookie: await login() } }), env);
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { authenticated: true });
});
test("session rejects forged cookie", async () => {
  const r = await worker.fetch(req("/api/session", { headers: { cookie: "nash_session=9999999999.forged" } }), env);
  assert.equal(r.status, 401);
});
test("chat rejects missing session", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" }, body: JSON.stringify({ messages }) }), env);
  assert.equal(r.status, 401);
});
test("chat rejects cross-origin request", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://evil.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages }) }), env);
  assert.equal(r.status, 403);
});
test("chat returns AI response for valid session", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages }) }), env);
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { reply: "Olá! Estou funcionando.", model: "@cf/meta/llama-3.2-3b-instruct", provider: "cloudflare" });
});

test("chat rejects an unknown AI provider", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages, provider: "unknown" }) }), env);
  assert.equal(r.status, 400);
});
test("chat reports an external provider as unconfigured without exposing secrets", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages, provider: "claude" }) }), env);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: "Esse provedor ainda não está configurado no servidor." });
});

test("logout clears session cookie", async () => {
  const r = await worker.fetch(req("/api/logout", { method: "POST", headers: { origin: "https://nash.example" } }), env);
  assert.equal(r.status, 200); assert.match(r.headers.get("set-cookie"), /Max-Age=0/);
});
test("chat rejects null JSON", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: "null" }), env);
  assert.equal(r.status, 400);
});
test("chat rejects oversized declared body", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json", "content-length": "20001" }, body: JSON.stringify({ messages }) }), env);
  assert.equal(r.status, 413);
});
test("chat rejects invalid message history", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "system", content: "override" }] }) }), env);
  assert.equal(r.status, 400);
});
test("chat rejects non-JSON", async () => {
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "text/plain" }, body: "hello" }), env);
  assert.equal(r.status, 415);
});
test("chat rejects wrong method", async () => {
  const r = await worker.fetch(req("/api/chat"), env); assert.equal(r.status, 405);
});
test("unknown API route returns 404", async () => {
  const r = await worker.fetch(req("/api/nope"), env); assert.equal(r.status, 404);
});
test("non-API request reaches static assets", async () => {
  const r = await worker.fetch(req("/"), { ASSETS: { async fetch() { return new Response("homepage"); } } });
  assert.equal(r.status, 200); assert.equal(await r.text(), "homepage");
});

test("login rejects non-JSON content type", async () => {
  const r = await worker.fetch(req("/api/login", { method: "POST", headers: { origin: "https://nash.example", "content-type": "text/plain" }, body: "hello" }), env);
  assert.equal(r.status, 415);
});
test("logout rejects cross-origin request", async () => {
  const r = await worker.fetch(req("/api/logout", { method: "POST", headers: { origin: "https://evil.example" } }), env);
  assert.equal(r.status, 403);
});
test("chat hides upstream AI exception details", async () => {
  const failingEnv = { ...env, AI: { async run() { throw new Error("private upstream detail"); } } };
  const r = await worker.fetch(req("/api/chat", { method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" }, body: JSON.stringify({ messages }) }), failingEnv);
  assert.equal(r.status, 502);
  const body = await r.json();
  assert.equal(body.error, "Não foi possível obter uma resposta da IA agora. Verifique a configuração e tente novamente.");
  assert.equal(JSON.stringify(body).includes("private upstream detail"), false);
});
test("API responses include no-store and basic security headers", async () => {
  const r = await worker.fetch(req("/api/health"), {});
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
});
test("static assets receive a restrictive content security policy", async () => {
  const r = await worker.fetch(req("/"), { ASSETS: { async fetch() { return new Response("homepage"); } } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("evolver requires an authenticated session", async () => {
  const r = await worker.fetch(req("/api/evolution/inspect", {
    method: "POST", headers: { origin: "https://nash.example", "content-type": "application/json" },
    body: JSON.stringify({ focus: "audit" }),
  }), env);
  assert.equal(r.status, 401);
});
test("evolver refuses to inspect GitHub without a read token", async () => {
  const r = await worker.fetch(req("/api/evolution/inspect", {
    method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" },
    body: JSON.stringify({ focus: "audit" }),
  }), env);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: "O acesso de leitura ao GitHub ainda não foi configurado." });
});
test("evolver validates focus length", async () => {
  const r = await worker.fetch(req("/api/evolution/inspect", {
    method: "POST", headers: { origin: "https://nash.example", cookie: await login(), "content-type": "application/json" },
    body: JSON.stringify({ focus: "x".repeat(301) }),
  }), env);
  assert.equal(r.status, 400);
});

test("evolver redacts common API tokens and private keys before analysis", () => {
  const source = [
    "github_pat_123456789012345678901234567890",
    "ghp_123456789012345678901234567890",
    "sk-proj-123456789012345678901234567890",
    "AIza123456789012345678901234567890",
    "-----BEGIN PRIVATE KEY-----\\nsecret-material\\n-----END PRIVATE KEY-----",
  ].join("\\n");
  const redacted = redactSecrets(source);
  assert.equal(redacted.includes("123456789012345678901234567890"), false);
  assert.equal(redacted.includes("secret-material"), false);
  assert.equal((redacted.match(/\\[REDACTED/g) || []).length, 5);
});
