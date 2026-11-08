import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";

// Contract test: the Durable Object instance is recreated while its storage
// object remains the same, matching Cloudflare's persistent-storage boundary.
// This is not a substitute for a deployed Cloudflare SQLite integration test.
function durableStorageHarness() {
  const records = new Map();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async transaction(callback) {
      const transaction = {
        get: async key => structuredClone(records.get(key)),
        put: async (key, value) => records.set(key, structuredClone(value)),
        delete: async key => records.delete(key),
      };
      return callback(transaction);
    },
  };
  return storage;
}

test("MEMORY survives Durable Object instance recreation through persistent storage", async () => {
  const storage = durableStorageHarness();
  const firstInstance = new NashMemory({ storage }, {});
  const saved = await firstInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "checkpoint-memory-survives-restart" }),
  }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).version, 1);

  // Simulate isolate/object instance recreation without recreating storage.
  const restartedInstance = new NashMemory({ storage }, {});
  const restored = await restartedInstance.fetch(new Request("https://nash.internal/memory"));
  assert.equal(restored.status, 200);
  assert.deepEqual(await restored.json(), await (async () => ({
    content: "checkpoint-memory-survives-restart",
    version: 1,
    updatedAt: (await storage.get("nash:owner-memory:v1")).updatedAt,
  }))());
});

test("MEMORY rejects stale writes after instance recreation", async () => {
  const storage = durableStorageHarness();
  const firstInstance = new NashMemory({ storage }, {});
  const saved = await firstInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "first-version" }),
  }));
  assert.equal(saved.status, 200);

  const restartedInstance = new NashMemory({ storage }, {});
  const staleWrite = await restartedInstance.fetch(new Request("https://nash.internal/memory", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, content: "must-not-overwrite" }),
  }));
  assert.equal(staleWrite.status, 409);
  const current = await restartedInstance.fetch(new Request("https://nash.internal/memory"));
  assert.equal((await current.json()).content, "first-version");
});


test("durable task creation persists a queued job and schedules its alarm", async () => {
  const storage = durableStorageHarness();
  let alarmAt = null;
  storage.setAlarm = async timestamp => { alarmAt = timestamp; };
  const instance = new NashMemory({ storage }, {});
  const response = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, task: { title: "Recovery test", input: "Inspect the saved checkpoint" } }),
  }));
  assert.equal(response.status, 200);
  const record = await response.json();
  assert.equal(record.jobs.length, 1);
  assert.equal(record.jobs[0].status, "queued");
  assert.ok(alarmAt > Date.now());

  const restarted = new NashMemory({ storage }, {});
  const restored = await restarted.fetch(new Request("https://nash.internal/jobs"));
  const afterRestart = await restored.json();
  assert.equal(afterRestart.jobs[0].id, record.jobs[0].id);
  assert.equal(afterRestart.jobs[0].status, "queued");
});

test("durable task ledger rejects illegal transitions and stale queue writes", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, task: { title: "Transition test", input: "Verify state machine" } }),
  }));
  const record = await created.json();
  const id = record.jobs[0].id;

  const illegal = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, id, status: "completed" }),
  }));
  assert.equal(illegal.status, 409);

  const stale = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, id, status: "running" }),
  }));
  assert.equal(stale.status, 409);
  const current = await instance.fetch(new Request("https://nash.internal/jobs"));
  assert.equal((await current.json()).jobs[0].status, "queued");
});


test("alarm resumes an expired running lease and records a bounded retry when inference is unavailable", async () => {
  const storage = durableStorageHarness();
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const old = Date.now() - 1000;
  await storage.put("nash:durable-jobs:v1", {
    version: 4,
    updatedAt: new Date(old).toISOString(),
    jobs: [{
      id, title: "Expired worker", input: "Continue safely", status: "running",
      attempts: 0, executionId: "old-execution", leaseUntil: old,
      checkpoint: { stage: "started", resumed: true },
      createdAt: new Date(old).toISOString(), updatedAt: new Date(old).toISOString(),
    }],
  });
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  const instance = new NashMemory({ storage }, {});
  await instance.alarm();
  const record = await storage.get("nash:durable-jobs:v1");
  const job = record.jobs.find(item => item.id === id);
  assert.equal(job.status, "retrying");
  assert.equal(job.attempts, 1);
  assert.equal(job.checkpoint.stage, "retry_scheduled");
  assert.ok(job.retryAt > Date.now());
  assert.ok(nextAlarm >= job.retryAt);
});

test("alarm finalizes a saved result_ready checkpoint without invoking an inference provider", async () => {
  const storage = durableStorageHarness();
  const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await storage.put("nash:durable-jobs:v1", {
    version: 2,
    updatedAt: new Date().toISOString(),
    jobs: [{
      id, title: "Saved result", input: "This must not be re-executed",
      status: "checkpointed", attempts: 0, executionId: null, leaseUntil: null,
      checkpoint: { stage: "result_ready", result: "Resultado salvo e verificável.", steps: [] },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }],
  });
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  await instance.alarm();
  const record = await storage.get("nash:durable-jobs:v1");
  const job = record.jobs.find(item => item.id === id);
  assert.equal(job.status, "completed");
  assert.equal(job.result, "Resultado salvo e verificável.");
  assert.equal(job.checkpoint.stage, "completed");
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items[0].jobId, id);
  assert.equal(notifications.items[0].type, "task_completed");
});
