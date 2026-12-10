/* FASE 5 — Lote O (owner no ledger): author opcional na criação do
 * schedule -> herdado pelo job -> owner do registro do ledger.
 * Sem author, o job nasce sem autor e o registro omite o owner
 * (nunca inventado).
 *
 * Harness copiado do molde de tests/memory-durable-restart.test.js:
 * NashMemory REAL sobre storage em memória, com o executor de fundo
 * injetado emitindo um passo delta.plan concluído com evidência.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";
import { buildToolFingerprint } from "../src/durable-task-policy.js";

const SCHEDULES_KEY = "nash:recurring-schedules:v1";
const JOBS_KEY = "nash:durable-jobs:v1";
const WORK_LEDGER_KEY = "nash:durable-work-ledger:v1";

function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async deleteAlarm() {},
    async setAlarm() {},
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const transaction = {
          get: async key => structuredClone(records.get(key)),
          put: async (key, value) => records.set(key, structuredClone(value)),
          delete: async key => records.delete(key),
          list: async () => new Map([...records].map(([key, value]) => [key, structuredClone(value)])),
        };
        return callback(transaction);
      });
      transactionTail = run.catch(() => {});
      return run;
    },
  };
  return storage;
}

async function emitCompletedPlanStep(onStep, objective) {
  const toolId = "delta.plan";
  const inputFingerprint = await buildToolFingerprint(toolId, { mode: "direct", objective });
  const result = { plan: "Evidência determinística para " + objective };
  await onStep({ stage: "tool_started", toolId, inputFingerprint, status: "running" });
  await onStep({ stage: "tool_finished", toolId, inputFingerprint, status: "completed", result });
  return { toolId, status: "completed", result: { status: "completed", output: result } };
}

function makeInstance(storage) {
  return new NashMemory({ storage }, { NASH_BUILD_REVISION: "test-revision" }, {
    runBackgroundAgentJob: async ({ onStep }) => {
      const step = await emitCompletedPlanStep(onStep, "tarefa do schedule");
      return { answer: "Plano executado.", steps: [step], stopped: "final" };
    },
  });
}

async function postSchedule(instance, schedule) {
  const response = await instance.fetch(new Request("https://nash.internal/schedules", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, schedule }),
  }));
  return { status: response.status, body: await response.json() };
}

const validSchedule = (overrides = {}) => ({
  title: "Auditoria semanal",
  input: "Auditar a fila de tarefas.",
  intervalMs: 15 * 60 * 1000,
  ...overrides,
});

test("schedule owner: author fashionbat é gravado na criação", async () => {
  const storage = durableStorageHarness();
  const instance = makeInstance(storage);
  const { status, body } = await postSchedule(instance, validSchedule({ author: "fashionbat" }));
  assert.equal(status, 200);
  assert.equal(body.schedules.length, 1);
  assert.equal(body.schedules[0].author, "fashionbat");
});

test("schedule owner: author inválido rejeita a criação (400)", async () => {
  const storage = durableStorageHarness();
  const instance = makeInstance(storage);
  const { status } = await postSchedule(instance, validSchedule({ author: "gpt" }));
  assert.equal(status, 400);
  const record = await storage.get(SCHEDULES_KEY);
  assert.equal(record, undefined);
});

test("schedule owner: sem author, o schedule nasce sem o campo (nunca default)", async () => {
  const storage = durableStorageHarness();
  const instance = makeInstance(storage);
  const { status, body } = await postSchedule(instance, validSchedule());
  assert.equal(status, 200);
  assert.equal(body.schedules.length, 1);
  assert.equal(body.schedules[0].author, undefined);
  assert.equal("author" in body.schedules[0], false);
});

async function runDueSchedule(author) {
  const storage = durableStorageHarness();
  const instance = makeInstance(storage);
  await storage.put(SCHEDULES_KEY, {
    schedules: [{
      id: "schedule-1",
      title: "Auditoria semanal",
      input: "Auditar a fila de tarefas.",
      ...(author ? { author } : {}),
      intervalMs: 15 * 60 * 1000,
      enabled: true,
      status: "scheduled",
      runs: 0,
      nextRunAt: new Date(Date.now() - 1000).toISOString(),
      lastRunAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }],
    version: 1,
    updatedAt: new Date().toISOString(),
  });
  await instance.alarm();
  const jobs = (await storage.get(JOBS_KEY)).jobs;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].status, "completed");
  const ledger = await storage.get(WORK_LEDGER_KEY);
  assert.ok(ledger && Array.isArray(ledger.records));
  return { jobs, ledger };
}

test("schedule owner: job herda o author e o ledger carrega o owner", async () => {
  const { jobs, ledger } = await runDueSchedule("fashionbat");
  assert.equal(jobs[0].author, "fashionbat");
  assert.equal(ledger.records.length, 1);
  assert.equal(ledger.records[0].owner, "fashionbat");
  assert.equal(ledger.records[0].toolId, "delta.plan");
});

test("schedule owner: sem author, o job não tem autor e o ledger omite o owner", async () => {
  const { jobs, ledger } = await runDueSchedule(null);
  assert.equal(jobs[0].author, undefined);
  assert.equal("author" in jobs[0], false);
  assert.equal(ledger.records.length, 1);
  assert.equal(ledger.records[0].owner, undefined);
  assert.equal("owner" in ledger.records[0], false);
});
