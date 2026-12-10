import test from "node:test";
import assert from "node:assert/strict";
import {
  recordAuditEntry,
  listAuditEntries,
  GATEWAY_AUDIT_KEY,
  MAX_AUDIT_ENTRIES,
} from "../../src/universal-gateway/audit-log.js";
import { sha256Hex } from "../../src/universal-gateway/agent-auth.js";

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
const SECRET_INPUT = "sk-secreto-que-nunca-pode-aparecer-no-log-987654321";

test("Audit log: entry carries agentId, tool, status and timestamp — input only as hash", async () => {
  const storage = createStorage();
  const recorded = await recordAuditEntry(storage, {
    agentId: "chatgpt",
    tool: "nash_chat",
    input: { prompt: SECRET_INPUT, model: "gpt-5" },
    status: "ok",
    now: T0,
  });
  assert.equal(recorded.error, undefined);
  const entry = recorded.entry;
  assert.equal(typeof entry.id, "string");
  assert.equal(entry.agentId, "chatgpt");
  assert.equal(entry.tool, "nash_chat");
  assert.equal(entry.status, "ok");
  assert.equal(entry.timestamp, T0);
  assert.equal(entry.inputHash, `sha256:${await sha256Hex(JSON.stringify({ prompt: SECRET_INPUT, model: "gpt-5" }))}`);
  // The input in clear text is nowhere in the stored record.
  const raw = storage.raw(GATEWAY_AUDIT_KEY);
  assert.equal(JSON.stringify(raw).includes(SECRET_INPUT), false, "a entrada em claro não está no log");
  assert.equal(JSON.stringify(raw).includes("gpt-5"), false, "nem o resto da entrada está no log");
});

test("Audit log: same input hashes the same, different input hashes differently", async () => {
  const storage = createStorage();
  const a = await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: { x: 1 }, status: "ok", now: T0 });
  const b = await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: { x: 1 }, status: "ok", now: T0 });
  const c = await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: { x: 2 }, status: "ok", now: T0 });
  assert.equal(a.entry.inputHash, b.entry.inputHash);
  assert.notEqual(a.entry.inputHash, c.entry.inputHash);
  assert.equal(a.entry.id === b.entry.id, false, "ids únicos por entrada");
});

test("Audit log: scope own isolates per agent, scope owner sees everything", async () => {
  const storage = createStorage();
  await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: {}, status: "ok", now: T0 });
  await recordAuditEntry(storage, { agentId: "claude", tool: "nash_chat", input: {}, status: "ok", now: T0 });
  await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_dispatch_task", input: {}, status: "denied", now: T0 });

  const own = await listAuditEntries(storage, { scope: "own", agentId: "chatgpt" });
  assert.equal(own.total, 2);
  assert.equal(own.entries.every((entry) => entry.agentId === "chatgpt"), true);

  const other = await listAuditEntries(storage, { scope: "own", agentId: "claude" });
  assert.equal(other.total, 1);

  const owner = await listAuditEntries(storage, { scope: "owner" });
  assert.equal(owner.total, 3);
  assert.equal(owner.entries.map((entry) => entry.tool).join(","), "nash_chat,nash_chat,nash_dispatch_task");
});

test("Audit log: invalid scope and own without agentId are refused", async () => {
  const storage = createStorage();
  assert.match((await listAuditEntries(storage, { scope: "tudo" })).error, /Escopo inválido/);
  assert.match((await listAuditEntries(storage, { scope: "own" })).error, /agentId obrigatório/);
  assert.match((await recordAuditEntry(storage, { tool: "nash_chat", input: {}, status: "ok", now: T0 })).error, /agentId inválido/);
  assert.match((await recordAuditEntry(storage, { agentId: "chatgpt", input: {}, status: "ok", now: T0 })).error, /tool inválida/);
  assert.match((await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: {}, now: T0 })).error, /status inválido/);
});

test("Audit log: cap keeps only the newest 500 entries", async () => {
  const storage = createStorage();
  for (let i = 0; i < MAX_AUDIT_ENTRIES + 5; i++) {
    await recordAuditEntry(storage, { agentId: "chatgpt", tool: "nash_chat", input: { i }, status: "ok", now: T0 });
  }
  const listed = await listAuditEntries(storage, { scope: "owner" });
  assert.equal(listed.total, MAX_AUDIT_ENTRIES);
  // The first 5 (i = 0..4) were dropped; the oldest kept is i = 5.
  const raw = storage.raw(GATEWAY_AUDIT_KEY);
  assert.equal(raw.entries.length, MAX_AUDIT_ENTRIES);
  const hashes = new Set(raw.entries.map((entry) => entry.inputHash));
  assert.equal(hashes.has(`sha256:${await sha256Hex(JSON.stringify({ i: 0 }))}`), false);
  assert.equal(hashes.has(`sha256:${await sha256Hex(JSON.stringify({ i: 5 }))}`), true);
});
