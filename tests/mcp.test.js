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
  return btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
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
    },
  }, {});
  return { idFromName(name) { return name; }, get() { return { fetch: (input, init) => instance.fetch(new Request(input, init)) }; } };
}

test("MCP endpoint rejects missing and invalid bearer credentials", async () => {
  const env = { NASH_MCP_TOKEN: token };
  const missing = await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }, ""), env);
  assert.equal(missing.status, 401);
  const invalid = await handleMcp(request({ jsonrpc: "2.0", id: 1, method: "ping" }, "Bearer wrong"), env);
  assert.equal(invalid.status, 401);
});

test("MCP tools/call returns the OpenAI OAuth linking challenge metadata", async () => {
  const r = await handleMcp(request({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "nash_health", arguments: {} },
  }, ""), {
    NASH_OAUTH_ISSUER: "https://nash-test.us.auth0.com/",
    NASH_MCP_AUDIENCE: "https://nash-preview.example.workers.dev",
    NASH_MCP_PUBLIC_URL: "https://nash-preview.example.workers.dev",
  });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.result.isError, true);
  assert.equal(
    body.result._meta["mcp/www_authenticate"][0].includes("error_description="),
    true
  );
  assert.equal(
    body.result._meta["mcp/www_authenticate"][0].includes("/.well-known/oauth-protected-resource"),
    true
  );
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

test("MCP initialize negotiates protocol and exposes scoped tools capability", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 7, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } }), { NASH_MCP_TOKEN: token });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.id, 7);
  assert.equal(body.result.protocolVersion, "2025-06-18");
  assert.deepEqual(body.result.capabilities, { tools: {} });
  assert.equal(body.result.serverInfo.name, "nash-personal-assistant");
});

test("MCP tools/list exposes read tools and narrowly scoped write tools", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 8, method: "tools/list" }), { NASH_MCP_TOKEN: token });
  const body = await r.json();
  assert.deepEqual(body.result.tools.map(tool => tool.name), ["nash_health", "nash_memory_read", "nash_evolution_inspect", "nash_evolution_propose", "nash_memory_write", "nash_memory_clear"]);
});

test("MCP health tool returns configuration flags without secrets", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "nash_health", arguments: {} } }), {
    NASH_MCP_TOKEN: token,
    NASH_LOGIN_PASSWORD: "a-long-test-password",
    NASH_SESSION_SECRET: "a-session-secret-that-is-long-enough-for-tests",
    AI: {},
    NASH_MEMORY: {},
  });
  const body = await r.json();
  assert.equal(body.result.structuredContent.status, "online");
  assert.equal(body.result.structuredContent.aiConfigured, true);
  assert.equal(body.result.structuredContent.memoryConfigured, true);
  assert.equal(JSON.stringify(body).includes(token), false);
});

test("MCP memory read returns persisted owner memory", async () => {
  const binding = memoryBinding();
  const id = binding.idFromName("nash-owner-memory");
  await binding.get(id).fetch("https://nash-memory.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "SMOKE-7429", expectedVersion: 0 }),
  });
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "nash_memory_read", arguments: {} } }), {
    NASH_MCP_TOKEN: token, NASH_MEMORY: binding,
  });
  const body = await r.json();
  assert.equal(body.result.structuredContent.content, "SMOKE-7429");
  assert.equal(body.result.structuredContent.version, 1);
});


test("MCP memory save writes with optimistic version and blocks credentials", async () => {
  const binding = memoryBinding();
  const saved = await handleMcp(request({
    jsonrpc: "2.0", id: 20, method: "tools/call",
    params: { name: "nash_memory_save", arguments: { content: "Memória NASH autorizada", expectedVersion: 0 } },
  }), { NASH_MCP_TOKEN: token, NASH_MEMORY: binding });
  const body = await saved.json();
  assert.equal(body.result.structuredContent.saved, true);
  assert.equal(body.result.structuredContent.version, 1);

  const rejected = await handleMcp(request({
    jsonrpc: "2.0", id: 21, method: "tools/call",
    params: { name: "nash_memory_save", arguments: { content: "password: \"supersecretvalue\"", expectedVersion: 1 } },
  }), { NASH_MCP_TOKEN: token, NASH_MEMORY: binding });
  const rejectedBody = await rejected.json();
  assert.equal(rejectedBody.result.isError, true);
  assert.match(rejectedBody.result.content[0].text, /credencial/);
});

test("MCP evolution proposal is explicitly not applied", async () => {
  const r = await handleMcp(request({
    jsonrpc: "2.0", id: 22, method: "tools/call",
    params: { name: "nash_evolution_propose", arguments: { goal: "Melhorar documentação" } },
  }), { NASH_MCP_TOKEN: token, AI: {}, GITHUB_READ_TOKEN: "" });
  const body = await r.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /acesso de leitura ao GitHub/);
});

test("MCP handles notifications without returning a JSON-RPC body", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", method: "notifications/initialized" }), { NASH_MCP_TOKEN: token });
  assert.equal(r.status, 202);
  assert.equal(await r.text(), "");
});

test("MCP rejects unsupported methods with JSON-RPC method-not-found", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 11, method: "resources/list" }), { NASH_MCP_TOKEN: token });
  const body = await r.json();
  assert.equal(body.error.code, -32601);
});


test("MCP fallback bearer remains read-only and cannot mutate owner memory", async () => {
  const binding = memoryBinding();
  const r = await handleMcp(request({
    jsonrpc: "2.0", id: 20, method: "tools/call",
    params: { name: "nash_memory_write", arguments: { content: "não autorizado", expectedVersion: 0 } },
  }), {
    NASH_MCP_TOKEN: token,
    NASH_MEMORY: binding,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  });
  const body = await r.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /Autenticação necessária/);
});

test("MCP OAuth write scope can save and clear memory with optimistic version checks", async () => {
  const binding = memoryBinding();
  const oauth = await oauthFixture("nash:read nash:write");
  const env = {
    NASH_OAUTH_ISSUER: oauth.issuer,
    NASH_MCP_PUBLIC_URL: oauth.audience,
    NASH_MCP_AUDIENCE: oauth.audience,
    NASH_MEMORY: binding,
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  };
  const call = async (id, name, arguments_) => handleMcp(request({
    jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: arguments_ },
  }, "Bearer " + oauth.accessToken), env, oauth.fetcher);
  const saved = await call(21, "nash_memory_write", { content: "Memória autorizada", expectedVersion: 0 });
  const savedBody = await saved.json();
  assert.equal(savedBody.result.structuredContent.content, "Memória autorizada");
  assert.equal(savedBody.result.structuredContent.version, 1);
  const stale = await call(22, "nash_memory_clear", { expectedVersion: 0 });
  assert.equal((await stale.json()).result.isError, true);
  const cleared = await call(23, "nash_memory_clear", { expectedVersion: 1 });
  const clearedBody = await cleared.json();
  assert.equal(clearedBody.result.structuredContent.content, "");
  assert.equal(clearedBody.result.structuredContent.version, 2);
});

test("MCP rejects memory write when OAuth token only has read scope", async () => {
  const oauth = await oauthFixture("nash:read");
  const env = {
    NASH_OAUTH_ISSUER: oauth.issuer,
    NASH_MCP_PUBLIC_URL: oauth.audience,
    NASH_MCP_AUDIENCE: oauth.audience,
    NASH_MEMORY: memoryBinding(),
    LOGIN_RATE_LIMITER: { async limit() { return { success: true }; } },
  };
  const r = await handleMcp(request({
    jsonrpc: "2.0", id: 24, method: "tools/call",
    params: { name: "nash_memory_write", arguments: { content: "bloqueado", expectedVersion: 0 } },
  }, "Bearer " + oauth.accessToken), env, oauth.fetcher);
  assert.equal((await r.json()).result.isError, true);
});
