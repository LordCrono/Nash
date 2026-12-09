import test from "node:test";
import assert from "node:assert/strict";
import {
  listAgents,
  getAgent,
  registerAgent,
  updateAgent,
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
  const updated = await updateAgent(storage, "fashionbat", { dailyQuota: 50, enabled: false }, { now: T0 });
  assert.equal(updated.error, undefined);
  assert.equal(updated.agent.dailyQuota, 50);
  assert.equal(updated.agent.enabled, false);
  assert.equal(updated.agent.id, "fashionbat");
  assert.equal(updated.agent.seeded, true);
  const back = await updateAgent(storage, "fashionbat", { dailyQuota: 100, enabled: true }, { now: T0 });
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
