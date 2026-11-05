import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";

function createMemory() {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
    transaction: async callback => callback({
      get: async key => values.get(key),
      put: async (key, value) => { values.set(key, structuredClone(value)); },
    }),
  };
  return new NashMemory({ storage }, {});
}

const request = run => new Request("https://nash-memory.internal/tool-runs", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ run }),
});

test("tool run storage checkpoints execution and replaces it with its terminal result", async () => {
  const memory = createMemory();
  const started = {
    contractVersion: 1, runId: "12345678-1234-1234-1234-123456789012",
    toolId: "core.plan", status: "running", output: null, error: null,
    timestamps: { startedAt: "2026-11-05T00:00:00.000Z", completedAt: null },
  };
  let response = await memory.fetch(request(started));
  assert.equal(response.status, 200);

  const completed = {
    ...started, status: "completed", output: { intent: "planning" },
    timestamps: { ...started.timestamps, completedAt: "2026-11-05T00:00:01.000Z" },
  };
  response = await memory.fetch(request(completed));
  assert.equal(response.status, 200);

  response = await memory.fetch(new Request("https://nash-memory.internal/tool-runs"));
  const history = await response.json();
  assert.equal(history.runs.length, 1);
  assert.equal(history.runs[0].status, "completed");
  assert.deepEqual(history.runs[0].output, { intent: "planning" });
});

test("tool run storage rejects duplicate terminal updates and possible secrets", async () => {
  const memory = createMemory();
  const run = {
    contractVersion: 1, runId: "12345678-1234-1234-1234-123456789012",
    toolId: "core.plan", status: "completed", output: null, error: null,
    timestamps: { startedAt: "2026-11-05T00:00:00.000Z", completedAt: "2026-11-05T00:00:01.000Z" },
  };
  assert.equal((await memory.fetch(request(run))).status, 200);
  assert.equal((await memory.fetch(request(run))).status, 409);
  const secretRun = { ...run, runId: "22345678-1234-1234-1234-123456789012", error: { message: "api_key=abcdefghijklmnop" } };
  assert.equal((await memory.fetch(request(secretRun))).status, 400);
});

test("tool run storage accepts monotonic running checkpoints and then a terminal mission result", async () => {
  const memory = createMemory();
  const runId = "32345678-1234-1234-1234-123456789012";
  const base = {
    contractVersion: 1, runId, toolId: "mission.run", status: "running",
    timestamps: { startedAt: "2026-11-05T00:00:00.000Z", completedAt: null },
  };
  const send = run => memory.fetch(request(run));
  assert.equal((await send({ ...base, output: null })).status, 200);
  assert.equal((await send({ ...base, output: { checkpoint: { sequence: 1, stage: "step_started", stepIndex: 0 } } })).status, 200);
  assert.equal((await send({ ...base, output: { checkpoint: { sequence: 2, stage: "step_finished", stepIndex: 0 } } })).status, 200);
  assert.equal((await send({ ...base, output: { checkpoint: { sequence: 2, stage: "duplicate" } } })).status, 409);
  const terminal = { ...base, status: "completed", output: { completed: true }, timestamps: { ...base.timestamps, completedAt: "2026-11-05T00:00:05.000Z" } };
  assert.equal((await send(terminal)).status, 200);
  const history = await (await memory.fetch(new Request("https://nash-memory.internal/tool-runs"))).json();
  assert.equal(history.runs.length, 1);
  assert.equal(history.runs[0].status, "completed");
});


test("verified work ledger persists idempotently and rejects unverified claims", async () => {
  const memory = createMemory();
  const record = {
    fingerprint: 'delta.audit:{"focus":"fila"}',
    toolId: "delta.audit",
    input: { focus: "fila" },
    status: "verified",
    revision: "deployment-abc",
    evidence: { verified: true, references: [{ type: "test", reference: "run:123", verified: true }] },
    completedAt: "2026-11-05T00:00:00.000Z",
  };
  const send = payload => memory.fetch(new Request("https://nash-memory.internal/work-ledger", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  }));
  assert.equal((await send({ record })).status, 200);
  assert.equal((await send({ record: { ...record, evidence: { verified: false, references: [] } } })).status, 400);
  assert.equal((await send({ record })).status, 200);
  const stored = await (await memory.fetch(new Request("https://nash-memory.internal/work-ledger"))).json();
  assert.equal(stored.records.length, 1);
  assert.equal(stored.records[0].revision, "deployment-abc");
  assert.equal(stored.records[0].status, "verified");
});
