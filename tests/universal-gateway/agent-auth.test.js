import test from "node:test";
import assert from "node:assert/strict";
import {
  issueAgentToken,
  verifyAgentToken,
  revokeAgentToken,
  generateAgentToken,
  parseBearerToken,
  sha256Hex,
  MIN_AGENT_TOKEN_LENGTH,
} from "../../src/universal-gateway/agent-auth.js";
import { registerAgent } from "../../src/nashverse/registry.js";
import { REGISTRY_KEY } from "../../src/nashverse/registry.js";

function createStorage() {
  const values = new Map();
  const store = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
  };
  return {
    get: store.get,
    put: store.put,
    transaction: async (callback) => callback(store),
    keys: () => [...values.keys()],
    raw: (key) => values.get(key),
  };
}

const T0 = "2026-12-09T05:00:00.000Z";

test("Agent auth: token generation is opaque, 32 random bytes, base64url, ≥32 chars", () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const token = generateAgentToken();
    assert.equal(typeof token, "string");
    assert.ok(token.length >= MIN_AGENT_TOKEN_LENGTH, `token com ${token.length} chars`);
    assert.match(token, /^[A-Za-z0-9_-]+$/, "só caracteres base64url, sem padding");
    assert.equal(seen.has(token), false, "tokens não se repetem");
    seen.add(token);
  }
  assert.equal(parseBearerToken("Bearer abc123"), "abc123");
  assert.equal(parseBearerToken("bearer abc123"), "abc123");
  assert.equal(parseBearerToken("abc123"), null);
  assert.equal(parseBearerToken(null), null);
  assert.equal(parseBearerToken(""), null);
});

test("Agent auth: issue returns the token once and stores only its SHA-256 hash", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  const issued = await issueAgentToken(storage, "chatgpt", { now: T0 });
  assert.equal(issued.error, undefined);
  assert.equal(issued.agentId, "chatgpt");
  assert.equal(typeof issued.token, "string");
  assert.ok(issued.token.length >= MIN_AGENT_TOKEN_LENGTH);

  // The stored record holds the hash — never the token itself.
  const raw = storage.raw(REGISTRY_KEY);
  const stored = raw.agents.find((agent) => agent.id === "chatgpt");
  assert.equal(stored.credentialHash, await sha256Hex(issued.token));
  assert.equal(JSON.stringify(raw).includes(issued.token), false, "o token em claro não está no registro");
  assert.equal(stored.revokedAt, null);

  // Unknown agent and disabled agent are refused.
  assert.equal((await issueAgentToken(storage, "inexistente", { now: T0 })).error, "Agente não encontrado.");
  await registerAgent(storage, { id: "off", name: "Off", enabled: false, now: T0 });
  assert.match((await issueAgentToken(storage, "off", { now: T0 })).error, /desativado/);
});

test("Agent auth: verify accepts a valid token and maps it to the right agent", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  await registerAgent(storage, { id: "claude", name: "Claude", now: T0 });
  const a = await issueAgentToken(storage, "chatgpt", { now: T0 });
  const b = await issueAgentToken(storage, "claude", { now: T0 });

  const verifiedA = await verifyAgentToken(storage, a.token, { now: T0 });
  assert.equal(verifiedA.ok, true);
  assert.equal(verifiedA.agentId, "chatgpt");
  assert.equal(verifiedA.agent.name, "ChatGPT");
  assert.equal("credentialHash" in verifiedA.agent, false, "a verificação não devolve o hash");

  const verifiedB = await verifyAgentToken(storage, b.token, { now: T0 });
  assert.equal(verifiedB.ok, true);
  assert.equal(verifiedB.agentId, "claude");
});

test("Agent auth: verify rejects unknown, malformed and short tokens as 401", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  const issued = await issueAgentToken(storage, "chatgpt", { now: T0 });

  for (const bad of [generateAgentToken(), "token-aleatorio-qualquer", "curto", "", null, undefined, 123]) {
    const result = await verifyAgentToken(storage, bad, { now: T0 });
    assert.equal(result.ok, false);
    assert.equal(result.status, 401);
    assert.equal(result.code, "UNAUTHORIZED");
  }
  // The real token still works after the rejections.
  assert.equal((await verifyAgentToken(storage, issued.token, { now: T0 })).ok, true);
});

test("Agent auth: revoke stops the token immediately without affecting other agents", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  await registerAgent(storage, { id: "claude", name: "Claude", now: T0 });
  const a = await issueAgentToken(storage, "chatgpt", { now: T0 });
  const b = await issueAgentToken(storage, "claude", { now: T0 });

  const revoked = await revokeAgentToken(storage, "chatgpt", { now: T0 });
  assert.equal(revoked.error, undefined);
  assert.equal(revoked.revoked, true);
  assert.equal(revoked.agentId, "chatgpt");
  assert.equal(typeof revoked.revokedAt, "string");

  const dead = await verifyAgentToken(storage, a.token, { now: T0 });
  assert.equal(dead.ok, false);
  assert.equal(dead.status, 401);
  assert.equal(dead.code, "AGENT_REVOKED");
  // The other agent's token keeps working.
  assert.equal((await verifyAgentToken(storage, b.token, { now: T0 })).ok, true);
  // Revoking an unknown agent is refused.
  assert.equal((await revokeAgentToken(storage, "inexistente", { now: T0 })).error, "Agente não encontrado.");
});

test("Agent auth: reissue invalidates the previous token", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  const first = await issueAgentToken(storage, "chatgpt", { now: T0 });
  const second = await issueAgentToken(storage, "chatgpt", { now: T0 });
  assert.notEqual(first.token, second.token);
  assert.equal((await verifyAgentToken(storage, first.token, { now: T0 })).ok, false, "token anterior inválido");
  assert.equal((await verifyAgentToken(storage, second.token, { now: T0 })).ok, true, "token novo válido");
});

test("Agent auth: reissue after revocation clears the revocation", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  const first = await issueAgentToken(storage, "chatgpt", { now: T0 });
  await revokeAgentToken(storage, "chatgpt", { now: T0 });
  assert.equal((await verifyAgentToken(storage, first.token, { now: T0 })).ok, false);
  const second = await issueAgentToken(storage, "chatgpt", { now: T0 });
  assert.equal((await verifyAgentToken(storage, second.token, { now: T0 })).ok, true);
});

test("Agent auth: disabled agent's token stops verifying", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "chatgpt", name: "ChatGPT", now: T0 });
  const issued = await issueAgentToken(storage, "chatgpt", { now: T0 });
  assert.equal((await verifyAgentToken(storage, issued.token, { now: T0 })).ok, true);
  const { updateAgent } = await import("../../src/nashverse/registry.js");
  await updateAgent(storage, "chatgpt", { enabled: false }, { now: T0 });
  const result = await verifyAgentToken(storage, issued.token, { now: T0 });
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.code, "AGENT_DISABLED");
});

test("Agent auth: sha256Hex is deterministic and matches the known vector", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await sha256Hex("abc"), await sha256Hex("abc"));
  assert.notEqual(await sha256Hex("abc"), await sha256Hex("abd"));
});
