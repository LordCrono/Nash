import test from "node:test";
import assert from "node:assert/strict";
import { handleMcp } from "../src/mcp.js";
import { NashMemory } from "../src/memory.js";

const token = "test-mcp-token-that-is-at-least-32-characters";
const request = (body, authorization = "Bearer " + token) => new Request("https://nash.example/mcp", {
  method: "POST",
  headers: { authorization, "content-type": "application/json" },
  body: JSON.stringify(body),
});

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function encode(value) { return b64url(new TextEncoder().encode(JSON.stringify(value))); }
async function oauthFixture(scope) {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "mcp-test-key", use: "sig", alg: "RS256" });
  const issuer = "https://nash-test.example/";
  const audience = "https://nash.example";
  const input = encode({ alg: "RS256", typ: "JWT", kid: "mcp-test-key" }) + "." +
    encode({ iss: issuer, aud: audience, scope, exp: Math.floor(Date.now() / 1000) + 300 });
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input));
  const accessToken = input + "." + b64url(new Uint8Array(signature));
  const fetcher = async () => Response.json({ keys: [jwk] });
  return { accessToken, fetcher, issuer, audience };
}

function memoryBinding() {
  const data = new Map();
  const instance = new NashMemory({
    storage: {
      async get(key) { return data.get(key); },
      async put(key, value) { data.set(key, structuredClone(value)); },
      async transaction(callback) {
        return callback({
          get: async key => data.get(key),
          put: async (key, value) => data.set(key, structuredClone(value)),
        });
      },
    },
  }, {});
  return { idFromName(name) { return name; }, get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; } };
}
const rateLimiter = { async limit() { return { success: true }; } };

test("MCP endpoint rejects missing and invalid bearer credentials", async () => {
  const env = { NASH_MCP_TOKEN: token };
  assert.equal((await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }, ""), env)).status, 401);
  assert.equal((await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }, "Bearer wrong"), env)).status, 401);
});

test("MCP tools/call returns OAuth linking challenge metadata", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "nash_health", arguments: {} } }, ""), {
    NASH_OAUTH_ISSUER: "https://nash-test.us.auth0.com/",
    NASH_MCP_AUDIENCE: "https://nash-preview.example.workers.dev",
    NASH_MCP_PUBLIC_URL: "https://nash-preview.example.workers.dev",
  });
  const body = await r.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result._meta["mcp/www_authenticate"][0], /oauth-protected-resource/);
});

test("MCP OAuth configuration requires the canonical public resource URL", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }), {
    NASH_OAUTH_ISSUER: "https://nash-test.us.auth0.com/",
    NASH_MCP_AUDIENCE: "https://nash-preview.example.workers.dev",
  });
  assert.equal(r.status, 503);
});

test("MCP endpoint refuses to start without a strong token", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }), { NASH_MCP_TOKEN: "short" });
  assert.equal(r.status, 503);
});

test("MCP initialize negotiates protocol and exposes tools capability", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 7, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } }), { NASH_MCP_TOKEN: token });
  const body = await r.json();
  assert.equal(body.result.protocolVersion, "2025-06-18");
  assert.equal(body.result.serverInfo.name, "nash-personal-assistant");
  assert.equal(body.result.serverInfo.version, "1.0.0");
});

test("MCP tools/list exposes scoped read and write tools", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 8, method: "tools/list" }), { NASH_MCP_TOKEN: token });
  const body = await r.json();
  assert.deepEqual(body.result.tools.map(tool => tool.name), ["nash_health", "nash_memory_read", "nash_evolution_inspect", "nash_memory_save", "nash_evolution_propose"]);
  assert.deepEqual(body.result.tools.find(tool => tool.name === "nash_memory_save")._meta.securitySchemes[0].scopes, ["nash:write"]);
});

test("MCP health tool returns configuration flags without secrets", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "nash_health", arguments: {} } }), {
    NASH_MCP_TOKEN: token, NASH_LOGIN_PASSWORD: "a-long-test-password",
    NASH_SESSION_SECRET: "a-session-secret-that-is-long-enough-for-tests", AI: {}, NASH_MEMORY: {},
  });
  const body = await r.json();
  assert.equal(body.result.structuredContent.status, "online");
  assert.equal(body.result.structuredContent.aiConfigured, true);
  assert.equal(body.result.structuredContent.memoryConfigured, true);
  assert.equal(body.result.structuredContent.mode, "read-only-fallback");
  assert.equal(JSON.stringify(body).includes(token), false);
});

test("MCP memory tool reads persisted owner memory", async () => {
  const binding = memoryBinding();
  await binding.get("nash-owner-memory").fetch("https://nash-memory.internal/memory", {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "SMOKE-7429", expectedVersion: 0 }),
  });
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "nash_memory_read", arguments: {} } }), {
    NASH_MCP_TOKEN: token, NASH_MEMORY: binding,
  });
  const body = await r.json();
  assert.equal(body.result.structuredContent.content, "SMOKE-7429");
  assert.equal(body.result.structuredContent.version, 1);
});

test("static fallback bearer cannot invoke write-scoped MCP tools", async () => {
  const r = await handleMcp(request({
    jsonrpc: "2.0", id: 11, method: "tools/call",
    params: { name: "nash_memory_save", arguments: { content: "blocked", expectedVersion: 0 } },
  }), { NASH_MCP_TOKEN: token, NASH_MEMORY: memoryBinding(), LOGIN_RATE_LIMITER: rateLimiter });
  const body = await r.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /permissão necessária/);
});

test("OAuth write scope saves memory with version checks and blocks credentials", async () => {
  const oauth = await oauthFixture("nash:read nash:write");
  const env = {
    NASH_OAUTH_ISSUER: oauth.issuer, NASH_MCP_PUBLIC_URL: oauth.audience, NASH_MCP_AUDIENCE: oauth.audience,
    NASH_MEMORY: memoryBinding(), LOGIN_RATE_LIMITER: rateLimiter,
  };
  const call = (id, args) => handleMcp(request({
    jsonrpc: "2.0", id, method: "tools/call", params: { name: "nash_memory_save", arguments: args },
  }, "Bearer " + oauth.accessToken), env, oauth.fetcher);
  const saved = await call(12, { content: "Memória autorizada", expectedVersion: 0 });
  const savedBody = await saved.json();
  assert.equal(savedBody.result.structuredContent.saved, true);
  assert.equal(savedBody.result.structuredContent.version, 1);
  const stale = await call(13, { content: "Versão antiga", expectedVersion: 0 });
  assert.equal((await stale.json()).result.isError, true);
  const secret = await call(14, { content: "password: \"supersecretvalue\"", expectedVersion: 1 });
  assert.equal((await secret.json()).result.isError, true);
});

test("OAuth read-only scope cannot invoke MCP memory save", async () => {
  const oauth = await oauthFixture("nash:read");
  const env = {
    NASH_OAUTH_ISSUER: oauth.issuer, NASH_MCP_PUBLIC_URL: oauth.audience, NASH_MCP_AUDIENCE: oauth.audience,
    NASH_MEMORY: memoryBinding(), LOGIN_RATE_LIMITER: rateLimiter,
  };
  const r = await handleMcp(request({
    jsonrpc: "2.0", id: 15, method: "tools/call",
    params: { name: "nash_memory_save", arguments: { content: "blocked", expectedVersion: 0 } },
  }, "Bearer " + oauth.accessToken), env, oauth.fetcher);
  assert.equal((await r.json()).result.isError, true);
});

test("MCP handles notifications without a JSON-RPC body", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", method: "notifications/initialized" }), { NASH_MCP_TOKEN: token });
  assert.equal(r.status, 202);
  assert.equal(await r.text(), "");
});

test("MCP rejects unsupported methods with JSON-RPC method-not-found", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 16, method: "resources/list" }), { NASH_MCP_TOKEN: token });
  assert.equal((await r.json()).error.code, -32601);
});
