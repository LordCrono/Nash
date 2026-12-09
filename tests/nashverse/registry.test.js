import test from "node:test";
import assert from "node:assert/strict";
import {
  listAgents,
  getAgent,
  registerAgent,
  updateAgent,
  updateAgentCredential,
  readRegistryAgents,
  removeAgent,
  handleRegistryRoute,
  defaultAgents,
  REGISTRY_KEY,
  MAX_AGENTS,
  DEFAULT_DAILY_QUOTA,
} from "../../src/nashverse/registry.js";
import { AUTONOMOUS_TOOL_ALLOWLIST, FASHIONBAT_TOOL_ALLOWLIST } from "../../src/agent-orchestrator.js";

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

const T0 = "2026-12-08T10:00:00.000Z";

test("Registry: first read seeds NASH + FashionBat with per-persona allowlists", async () => {
  const storage = createStorage();
  const list = await listAgents(storage, { now: T0 });
  assert.equal(list.agents.length, 2);
  const ids = list.agents.map((agent) => agent.id);
  assert.deepEqual(ids, ["nash", "fashionbat"]);
  const nash = list.agents[0];
  assert.equal(nash.name, "NASH");
  assert.equal(nash.personaPromptRef, "src/personality.js:NASH_PERSONALITY_PROMPT");
  assert.deepEqual(nash.allowlist, [...AUTONOMOUS_TOOL_ALLOWLIST].sort());
  assert.equal(nash.dailyQuota, DEFAULT_DAILY_QUOTA);
  assert.equal(nash.enabled, true);
  assert.equal(nash.seeded, true);
  const fashionbat = list.agents[1];
  assert.equal(fashionbat.personaPromptRef, "src/personality.js:FASHIONBAT_PERSONALITY_PROMPT");
  assert.deepEqual(fashionbat.allowlist, [...FASHIONBAT_TOOL_ALLOWLIST].sort());
  assert.equal(fashionbat.seeded, true);
  // The seed is durable: stored under the versioned registry key.
  const raw = storage.raw(REGISTRY_KEY);
  assert.equal(raw.agents.length, 2);
  assert.equal(raw.version, 1);
  // A second read does not reseed or duplicate.
  const again = await listAgents(storage, { now: T0 });
  assert.equal(again.agents.length, 2);
  assert.equal(again.version, 1);
});

test("Registry: getAgent returns one agent or null", async () => {
  const storage = createStorage();
  const nash = await getAgent(storage, "nash", { now: T0 });
  assert.equal(nash.id, "nash");
  assert.equal(await getAgent(storage, "inexistente", { now: T0 }), null);
});

test("Registry: registerAgent stores a new agent with validated fields", async () => {
  const storage = createStorage();
  const outcome = await registerAgent(storage, {
    id: "scout",
    name: "Scout",
    personaPromptRef: "src/personality.js:NASH_PERSONALITY_PROMPT",
    allowlist: ["network.fetch", "google.drive.search"],
    dailyQuota: 20,
    now: T0,
  });
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.agent.id, "scout");
  assert.equal(outcome.agent.name, "Scout");
  assert.deepEqual(outcome.agent.allowlist, ["google.drive.search", "network.fetch"]);
  assert.equal(outcome.agent.dailyQuota, 20);
  assert.equal(outcome.agent.enabled, true);
  assert.equal(outcome.agent.seeded, false);
  assert.equal(outcome.agent.createdAt, T0);
  const list = await listAgents(storage, { now: T0 });
  assert.equal(list.agents.length, 3);
});

test("Registry: registerAgent refuses duplicate ids, bad ids and tools outside the autonomous allowlist", async () => {
  const storage = createStorage();
  assert.match((await registerAgent(storage, { id: "nash", name: "Outro NASH", now: T0 })).error, /já registrado/);
  assert.match((await registerAgent(storage, { id: "NASH", name: "Maiúsculo", now: T0 })).error, /Id de agente inválido/);
  assert.match((await registerAgent(storage, { id: "", name: "Vazio", now: T0 })).error, /Id de agente inválido/);
  assert.match((await registerAgent(storage, { id: "x", name: "", now: T0 })).error, /Nome de agente inválido/);
  assert.match((await registerAgent(storage, { id: "x", name: "X", allowlist: ["tool.inexistente"], now: T0 })).error, /fora da allowlist autônoma/);
  assert.match((await registerAgent(storage, { id: "x", name: "X", allowlist: ["network.fetch", "network.fetch"], now: T0 })).error, /duplicada/);
  assert.match((await registerAgent(storage, { id: "x", name: "X", dailyQuota: -1, now: T0 })).error, /Teto diário inválido/);
  assert.match((await registerAgent(storage, { id: "x", name: "X", dailyQuota: 10001, now: T0 })).error, /Teto diário inválido/);
  assert.match((await registerAgent(storage, { id: "x", name: "X", enabled: "sim", now: T0 })).error, /enabled inválido/);
  const list = await listAgents(storage, { now: T0 });
  assert.equal(list.agents.length, 2, "nenhum agente inválido foi gravado");
});

test("Registry: registerAgent enforces the agent cap", async () => {
  const storage = createStorage();
  for (let i = 0; i < MAX_AGENTS - 2; i++) {
    const outcome = await registerAgent(storage, { id: `npc-${i}`, name: `NPC ${i}`, now: T0 });
    assert.equal(outcome.error, undefined);
  }
  const over = await registerAgent(storage, { id: "npc-extra", name: "Extra", now: T0 });
  assert.match(over.error, /Limite de agentes atingido/);
});

test("Registry: updateAgent changes quota, allowlist and enabled; id is immutable", async () => {
  const storage = createStorage();
  const updated = await updateAgent(storage, "fashionbat", { dailyQuota: 50, enabled: false }, { now: T0, isOwner: true });
  assert.equal(updated.error, undefined);
  assert.equal(updated.agent.dailyQuota, 50);
  assert.equal(updated.agent.enabled, false);
  assert.equal(updated.agent.id, "fashionbat");
  assert.equal(updated.agent.seeded, true);
  const back = await updateAgent(storage, "fashionbat", { dailyQuota: 100, enabled: true }, { now: T0, isOwner: true });
  assert.equal(back.agent.dailyQuota, 100);
  assert.equal(back.agent.enabled, true);

  const badQuota = await updateAgent(storage, "nash", { dailyQuota: 99999 }, { now: T0 });
  assert.match(badQuota.error, /Teto diário inválido/);
  const badTool = await updateAgent(storage, "nash", { allowlist: ["tool.inexistente"] }, { now: T0 });
  assert.match(badTool.error, /fora da allowlist autônoma/);
  const badField = await updateAgent(storage, "nash", { id: "outro" }, { now: T0 });
  assert.match(badField.error, /Campo desconhecido/);
  const missing = await updateAgent(storage, "inexistente", { dailyQuota: 10 }, { now: T0 });
  assert.equal(missing.error, "Agente não encontrado.");
  const nash = await getAgent(storage, "nash", { now: T0 });
  assert.equal(nash.dailyQuota, DEFAULT_DAILY_QUOTA, "atualização inválida não alterou o registro");
});

test("Registry: removeAgent deletes a custom agent but never a seed agent", async () => {
  const storage = createStorage();
  await registerAgent(storage, { id: "scout", name: "Scout", now: T0 });
  const removed = await removeAgent(storage, "scout", { now: T0 });
  assert.deepEqual(removed, { removed: true, id: "scout" });
  assert.equal(await getAgent(storage, "scout", { now: T0 }), null);
  const again = await removeAgent(storage, "scout", { now: T0 });
  assert.equal(again.error, "Agente não encontrado.");

  const seed = await removeAgent(storage, "nash", { now: T0 });
  assert.match(seed.error, /permanente/);
  const seed2 = await removeAgent(storage, "fashionbat", { now: T0 });
  assert.match(seed2.error, /permanente/);
  assert.equal((await listAgents(storage, { now: T0 })).agents.length, 2);
});

test("Registry: handleRegistryRoute covers list/get/create/update/delete", async () => {
  const storage = createStorage();
  const listed = await handleRegistryRoute(storage, { method: "GET", path: "/api/agents", now: T0 });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.agents.length, 2);

  const created = await handleRegistryRoute(storage, {
    method: "POST", path: "/api/agents",
    body: { id: "scout", name: "Scout", allowlist: ["network.fetch"], dailyQuota: 10 },
    now: T0,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.agent.id, "scout");

  const duplicate = await handleRegistryRoute(storage, {
    method: "POST", path: "/api/agents",
    body: { id: "scout", name: "Scout 2" },
    now: T0,
  });
  assert.equal(duplicate.status, 409);

  const got = await handleRegistryRoute(storage, { method: "GET", path: "/api/agents/scout", now: T0 });
  assert.equal(got.status, 200);
  assert.equal(got.body.agent.name, "Scout");

  const missing = await handleRegistryRoute(storage, { method: "GET", path: "/api/agents/inexistente", now: T0 });
  assert.equal(missing.status, 404);

  const patched = await handleRegistryRoute(storage, {
    method: "PATCH", path: "/api/agents/scout",
    body: { dailyQuota: 5, enabled: false },
    now: T0,
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.agent.dailyQuota, 5);
  assert.equal(patched.body.agent.enabled, false);

  const deleted = await handleRegistryRoute(storage, { method: "DELETE", path: "/api/agents/scout", now: T0 });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.removed, true);

  const deleteSeed = await handleRegistryRoute(storage, { method: "DELETE", path: "/api/agents/nash", now: T0 });
  assert.equal(deleteSeed.status, 400);

  const unknown = await handleRegistryRoute(storage, { method: "GET", path: "/api/outra", now: T0 });
  assert.equal(unknown.status, 404);
  const badMethod = await handleRegistryRoute(storage, { method: "DELETE", path: "/api/agents", now: T0 });
  assert.equal(badMethod.status, 405);
});

test("Registry: defaultAgents returns fresh copies (no shared mutation)", async () => {
  const first = defaultAgents(T0);
  first[0].allowlist.push("tool.inexistente");
  const second = defaultAgents(T0);
  assert.equal(second[0].allowlist.includes("tool.inexistente"), false);
});

/* U1 — credential fields: null by default, never leaked in the public view. */
test("Registry (U1): credential fields start null and hashes never leak in the public view", async () => {
  const storage = createStorage();
  const list = await listAgents(storage, { now: T0 });
  for (const agent of list.agents) {
    assert.equal(agent.credentialHash, undefined, "hash de credencial não vaza");
    assert.equal(agent.webhookSecretHash, undefined, "hash de segredo de webhook não vaza");
    assert.equal(agent.revokedAt, null);
    assert.equal(agent.webhookUrl, null);
  }
  const nash = await getAgent(storage, "nash", { now: T0 });
  assert.equal("credentialHash" in nash, false);
  assert.equal("webhookSecretHash" in nash, false);
  assert.equal(nash.revokedAt, null);
  // The internal view DOES carry the fields (agent-auth.js needs them).
  const internal = await readRegistryAgents(storage, { now: T0 });
  assert.equal(internal[0].credentialHash, null);
  assert.equal(internal[0].revokedAt, null);
  assert.equal(internal[0].webhookUrl, null);
  assert.equal(internal[0].webhookSecretHash, null);
  // A newly registered agent also starts with null credential fields.
  const scout = await registerAgent(storage, { id: "scout", name: "Scout", now: T0 });
  assert.equal(scout.agent.credentialHash, undefined);
  assert.equal(scout.agent.revokedAt, null);
  assert.equal(scout.agent.webhookUrl, null);
});

/* U1 — seed guard: allowlist/dailyQuota/enabled of a seed need the owner. */
test("Registry (U1): seed guard refuses protected changes without the owner, allows them with { isOwner: true }", async () => {
  const storage = createStorage();
  for (const patch of [{ dailyQuota: 50 }, { allowlist: ["network.fetch"] }, { enabled: false }]) {
    const refused = await updateAgent(storage, "fashionbat", patch, { now: T0 });
    assert.match(refused.error, /requer autorização do proprietário/);
  }
  const nash = await getAgent(storage, "nash", { now: T0 });
  assert.equal(nash.dailyQuota, DEFAULT_DAILY_QUOTA, "recusa não alterou o registro");
  assert.equal(nash.enabled, true);

  // With the owner, the same patches apply.
  const allowed = await updateAgent(storage, "fashionbat", { dailyQuota: 50, enabled: false }, { now: T0, isOwner: true });
  assert.equal(allowed.error, undefined);
  assert.equal(allowed.agent.dailyQuota, 50);
  assert.equal(allowed.agent.enabled, false);

  // Non-seed agents are unaffected by the guard.
  await registerAgent(storage, { id: "scout", name: "Scout", now: T0 });
  const scout = await updateAgent(storage, "scout", { dailyQuota: 7 }, { now: T0 });
  assert.equal(scout.error, undefined);
  assert.equal(scout.agent.dailyQuota, 7);

  // Name-only changes on a seed stay allowed without the owner.
  const renamed = await updateAgent(storage, "nash", { name: "NASH Prime" }, { now: T0 });
  assert.equal(renamed.error, undefined);
  assert.equal(renamed.agent.name, "NASH Prime");

  // Validation still runs first: an invalid value reports its validation
  // error, not the guard error.
  const badQuota = await updateAgent(storage, "nash", { dailyQuota: 99999 }, { now: T0 });
  assert.match(badQuota.error, /Teto diário inválido/);
});

/* U1 — updateAgentCredential: internal-only, credential fields only. */
test("Registry (U1): updateAgentCredential writes only credential fields and never leaks the hash", async () => {
  const storage = createStorage();
  const hash = "a".repeat(64);
  const saved = await updateAgentCredential(storage, "nash", { credentialHash: hash, revokedAt: "2026-12-09T05:00:00.000Z" }, { now: T0 });
  assert.equal(saved.error, undefined);
  assert.equal(saved.agent.credentialHash, undefined, "hash não vaza na resposta");
  assert.equal(saved.agent.revokedAt, "2026-12-09T05:00:00.000Z");
  // The raw record holds the hash (internal view only).
  const raw = storage.raw(REGISTRY_KEY);
  assert.equal(raw.agents[0].credentialHash, hash);
  // Clearing works: null overwrites.
  const cleared = await updateAgentCredential(storage, "nash", { credentialHash: null, revokedAt: null }, { now: T0 });
  assert.equal(cleared.error, undefined);
  assert.equal(storage.raw(REGISTRY_KEY).agents[0].credentialHash, null);
  // Validation: bad hash shape and bad date are refused.
  assert.match((await updateAgentCredential(storage, "nash", { credentialHash: "curto" })).error, /Hash de credencial inválido/);
  assert.match((await updateAgentCredential(storage, "nash", { revokedAt: "não-é-data" })).error, /Data de revogação inválida/);
  // Unknown agent is refused; credential fields are not patchable via updateAgent.
  assert.equal((await updateAgentCredential(storage, "inexistente", { revokedAt: T0 })).error, "Agente não encontrado.");
  assert.match((await updateAgent(storage, "nash", { credentialHash: hash }, { now: T0, isOwner: true })).error, /Campo desconhecido/);
  assert.match((await updateAgent(storage, "nash", { revokedAt: T0 }, { now: T0, isOwner: true })).error, /Campo desconhecido/);
});
