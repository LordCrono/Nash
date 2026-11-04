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

test("MCP initialize negotiates protocol and exposes read-only tools capability", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 7, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } }), { NASH_MCP_TOKEN: token });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.id, 7);
  assert.equal(body.result.protocolVersion, "2025-06-18");
  assert.deepEqual(body.result.capabilities, { tools: {} });
  assert.equal(body.result.serverInfo.name, "nash-personal-assistant");
});

test("MCP tools/list contains only health, memory read, and repository inspection", async () => {
  const r = await handleMcp(request({ jsonrpc: "2.0", id: 8, method: "tools/list" }), { NASH_MCP_TOKEN: token });
  const body = await r.json();
  assert.deepEqual(body.result.tools.map(tool => tool.name), ["nash_health", "nash_memory_read", "nash_evolution_inspect"]);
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

test("MCP memory tool reads persisted owner memory without exposing write tools", async () => {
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
