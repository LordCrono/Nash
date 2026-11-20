import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../src/memory.js";
import { buildStableFingerprint, buildToolFingerprint } from "../src/durable-task-policy.js";
import { createDurableWorkLedgerRecord } from "../src/durable-work-ledger.js";
import { runBackgroundAgentJob } from "../src/background-agent.js";

// Contract test: the Durable Object instance is recreated while its storage
// object remains the same, matching Cloudflare's persistent-storage boundary.
// This is not a substitute for a deployed Cloudflare SQLite integration test.
function durableStorageHarness() {
  const records = new Map();
  // Cloudflare Durable Object storage transactions are serialized and roll
  // back every write when the callback throws.
  let transactionTail = Promise.resolve();
  const storage = {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list(options = {}) {
      let entries = [...records].filter(([key]) => !options.prefix || key.startsWith(options.prefix));
      if (Number.isSafeInteger(options.limit)) entries = entries.slice(0, options.limit);
      return new Map(entries.map(([key, value]) => [key, structuredClone(value)]));
    },
    async deleteAlarm() {},
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const working = new Map([...records].map(([key, value]) => [key, structuredClone(value)]));
        const transaction = {
          get: async key => structuredClone(working.get(key)),
          put: async (key, value) => working.set(key, structuredClone(value)),
          delete: async key => working.delete(key),
          list: async (options = {}) => {
            let entries = [...working].filter(([key]) => !options.prefix || key.startsWith(options.prefix));
            if (Number.isSafeInteger(options.limit)) entries = entries.slice(0, options.limit);
            return new Map(entries.map(([key, value]) => [key, structuredClone(value)]));
          },
        };
        const result = await callback(transaction);
        records.clear();
        for (const [key, value] of working) records.set(key, value);
        return result;
      });
      transactionTail = run.catch(() => {});
      return run;
    },
  };
  return storage;
}

async function createVerifiedResultReadyCheckpoint(missionId, result = "Resultado salvo e verificável.") {
  const toolId = "delta.plan";
  const inputFingerprint = await buildToolFingerprint(toolId, {
    mode: "direct",
    objective: "Persisted result_ready evidence for " + missionId,
  });
  const evidenceResult = { plan: "Plano determinístico verificado para " + missionId };
  const resultHash = await buildStableFingerprint(evidenceResult);
  const stepId = "step-1";
  return {
    stage: "result_ready",
    missionId,
    result,
    resultHash: await buildStableFingerprint({ missionId, result }),
    cursor: 1,
    steps: [{
      stepId, toolId, status: "completed", inputFingerprint, resultHash,
      ledgerReused: false, sourceMissionId: null, sourceStepId: null,
    }],
    completedResults: [{
      stepId, toolId, inputFingerprint, result: evidenceResult, resultHash,
      verified: true, reused: false, ledgerReused: false,
      sourceMissionId: null, sourceStepId: null,
    }],
  };
}

async function emitCompletedPlanStep(onStep, objective) {
  const toolId = "delta.plan";
  const inputFingerprint = await buildToolFingerprint(toolId, { mode: "direct", objective });
  const result = { plan: "Evidência determinística para " + objective };
  await onStep({ stage: "tool_started", toolId, inputFingerprint, status: "running" });
  await onStep({ stage: "tool_finished", toolId, inputFingerprint, status: "completed", result });
  return { toolId, status: "completed", result: { status: "completed", output: result } };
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


test("alarm blocks missing inference configuration without retrying", async () => {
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
  assert.equal(job.status, "blocked");
  assert.equal(job.blockedReason, "configuration");
  assert.equal(job.attempts, 1);
  assert.equal(job.retryCount, 0);
  assert.equal(job.nextAttemptAt, null);
  assert.match(job.error, /bloqueada/i);
});

test("alarm finalizes a saved result_ready checkpoint only with complete verified evidence", async () => {
  const storage = durableStorageHarness();
  const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const checkpoint = await createVerifiedResultReadyCheckpoint(id);
  await storage.put("nash:durable-jobs:v1", {
    version: 2,
    updatedAt: new Date().toISOString(),
    jobs: [{
      id, missionId: id, title: "Saved result", input: "This must not be re-executed",
      status: "checkpointed", attempts: 0, executionId: null, leaseUntil: null,
      steps: structuredClone(checkpoint.steps), cursor: checkpoint.cursor,
      completedResults: structuredClone(checkpoint.completedResults),
      checkpoint,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }],
  });
  storage.setAlarm = async () => {};
  let executorCalls = 0;
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => { executorCalls += 1; throw new Error("O checkpoint válido não deve executar novamente."); },
  });
  await instance.alarm();
  const record = await storage.get("nash:durable-jobs:v1");
  const job = record.jobs.find(item => item.id === id);
  assert.equal(job.status, "completed");
  assert.equal(job.result, "Resultado salvo e verificável.");
  assert.equal(job.checkpoint.stage, "completed");
  assert.equal(job.checkpoint.steps[0].resultHash, checkpoint.steps[0].resultHash);
  assert.equal(executorCalls, 0);
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items[0].jobId, id);
  assert.equal(notifications.items[0].type, "task_completed");
});

test("alarm rejects result_ready checkpoints with empty, missing, failed or tampered evidence", async () => {
  const invalidCases = [
    ["empty steps", checkpoint => { checkpoint.steps = []; checkpoint.completedResults = []; checkpoint.cursor = 0; }],
    ["missing completed result", checkpoint => { checkpoint.completedResults = []; }],
    ["failed step", checkpoint => { checkpoint.steps[0].status = "failed"; }],
    ["unverified result", checkpoint => { checkpoint.completedResults[0].verified = false; }],
    ["tampered step hash", checkpoint => { checkpoint.completedResults[0].resultHash = "sha256:" + "0".repeat(64); }],
    ["truncated step result", checkpoint => { checkpoint.completedResults[0].result = { __nashCheckpointTruncated: true }; }],
    ["tampered final hash", checkpoint => { checkpoint.resultHash = "sha256:" + "0".repeat(64); }],
    ["missing final result", checkpoint => { checkpoint.result = ""; }],
    ["top-level queue mismatch", null, job => { job.steps[0].status = "failed"; }],
  ];

  for (const [name, mutateCheckpoint, mutateJob] of invalidCases) {
    const storage = durableStorageHarness();
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const checkpoint = await createVerifiedResultReadyCheckpoint(id);
    if (mutateCheckpoint) mutateCheckpoint(checkpoint);
    const queuedJob = {
      id, missionId: id, title: "Invalid saved result", input: "Must not be finalized",
      status: "checkpointed", attempts: 0, executionId: null, leaseUntil: null,
      steps: structuredClone(checkpoint.steps),
      cursor: checkpoint.cursor,
      completedResults: structuredClone(checkpoint.completedResults),
      checkpoint,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    if (mutateJob) mutateJob(queuedJob);
    await storage.put("nash:durable-jobs:v1", {
      version: 1,
      updatedAt: new Date().toISOString(),
      jobs: [queuedJob],
    });
    storage.setAlarm = async () => {};
    const instance = new NashMemory({ storage }, {});
    await instance.alarm();
    const job = (await storage.get("nash:durable-jobs:v1")).jobs.find(item => item.id === id);
    assert.equal(job.status, "failed", name);
    assert.match(job.error, /Execução não comprovada/i, name);
    assert.equal(job.retryCount, 0, name);
    const notifications = await storage.get("nash:notifications:v1");
    assert.equal(notifications?.items?.some(item => item.jobId === id && item.type === "task_completed") || false, false, name);
  }
});


test("alarm fences a slow worker after a newer lease owner completes", async () => {
  const storage = durableStorageHarness();
  const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, title: "Concurrent lease", input: "Run two overlapping workers",
      status: "queued", attempts: 0, executionId: null, leaseUntil: null,
      checkpoint: null, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    }],
  });
  storage.setAlarm = async () => {};

  let releaseOldWorker;
  let oldWorkerStarted;
  const started = new Promise(resolve => { oldWorkerStarted = resolve; });
  const oldWorkerGate = new Promise(resolve => { releaseOldWorker = resolve; });
  let calls = 0;
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => {
      calls += 1;
      if (calls === 1) {
        oldWorkerStarted();
        await oldWorkerGate;
        await onStep({ stage: "tool_finished", toolId: "old-worker", inputFingerprint: "sha256:old-worker", status: "completed", result: { evidence: "old" } });
        return { answer: "resultado antigo", steps: [{ toolId: "old-worker", status: "completed", result: { evidence: "old" } }], stopped: "final" };
      }
      const inputFingerprint = await buildToolFingerprint("delta.plan", { mode: "direct", objective: "new worker owns the lease" });
      const result = { plan: "new worker evidence" };
      await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint, status: "running" });
      await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint, status: "completed", result });
      return { answer: "resultado novo", steps: [{ toolId: "delta.plan", status: "completed", result: { status: "completed", output: result } }], stopped: "final" };
    },
  });

  const oldAlarm = instance.alarm();
  await started;
  await storage.transaction(async transaction => {
    const record = await transaction.get("nash:durable-jobs:v1");
    const jobs = record.jobs.map(item => item.id === id ? { ...item, leaseUntil: Date.now() - 1 } : item);
    await transaction.put("nash:durable-jobs:v1", { ...record, jobs, version: record.version + 1 });
  });

  await instance.alarm();
  let record = await storage.get("nash:durable-jobs:v1");
  let current = record.jobs.find(item => item.id === id);
  assert.equal(current.status, "completed");
  assert.equal(current.result, "resultado novo");
  assert.equal(current.checkpoint.stage, "completed");

  releaseOldWorker();
  await oldAlarm;
  record = await storage.get("nash:durable-jobs:v1");
  current = record.jobs.find(item => item.id === id);
  assert.equal(current.status, "completed");
  assert.equal(current.result, "resultado novo");
  assert.equal(current.checkpoint.stage, "completed");
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items.filter(item => item.jobId === id).length, 1);
  assert.equal(notifications.items[0].message, "resultado novo");
  assert.equal(calls, 2);
});


test("durable task creation stores mission fields and deduplicates an identical fingerprint", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const task = { title: "Auditar a fila", input: "Verificar estados persistentes" };
  const first = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, task }),
  }));
  assert.equal(first.status, 200);
  const created = await first.json();
  const job = created.jobs[0];
  assert.ok(job.missionId);
  assert.match(job.fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(job.cursor, 0);
  assert.deepEqual(job.steps, []);
  assert.deepEqual(job.completedResults, []);
  assert.equal(job.retryCount, 0);
  assert.equal(job.nextAttemptAt, null);

  const duplicate = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, task }),
  }));
  assert.equal(duplicate.status, 200);
  const duplicateRecord = await duplicate.json();
  assert.equal(duplicateRecord.deduplicated, true);
  assert.equal(duplicateRecord.existingJobId, job.id);
  assert.equal(duplicateRecord.jobs.length, 1);

  const intentionalRepeat = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, task: { ...task, idempotencyKey: "repeat-0001" } }),
  }));
  assert.equal(intentionalRepeat.status, 200);
  assert.equal((await intentionalRepeat.json()).jobs.length, 2);
});

test("durable task pause and resume preserve completed checkpoints", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, task: { title: "Pause test", input: "Preserve progress" } }),
  }));
  const record = await created.json();
  const id = record.jobs[0].id;

  const paused = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, id, action: "pause" }),
  }));
  assert.equal(paused.status, 200);
  assert.equal((await paused.json()).jobs[0].status, "paused");

  const resumed = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 2, id, action: "resume" }),
  }));
  assert.equal(resumed.status, 200);
  const resumedJob = (await resumed.json()).jobs[0];
  assert.equal(resumedJob.status, "queued");
  assert.equal(resumedJob.checkpoint.stage, "resume_requested");
});

test("transient provider failures use bounded backoff and persist nextAttemptAt", async () => {
  const storage = durableStorageHarness();
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  storage.deleteAlarm = async () => { nextAlarm = null; };
  const createdAt = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1, updatedAt: new Date(createdAt).toISOString(),
    jobs: [{ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "Transient", input: "Retry safely",
      status: "queued", attempts: 0, retryCount: 0, checkpoint: null, createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(createdAt).toISOString() }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => { throw Object.assign(new Error("Upstream temporarily unavailable"), { status: 503 }); },
  });
  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "retrying");
  assert.equal(job.retryCount, 1);
  assert.ok(Date.parse(job.nextAttemptAt) > Date.now());
  assert.equal(nextAlarm, job.retryAt);
});

test("alarm retries a transient network tool failure through the real background agent", async () => {
  const storage = durableStorageHarness();
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  storage.deleteAlarm = async () => { nextAlarm = null; };
  const now = Date.now();
  const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, missionId: id, title: "Transient network tool",
      input: "Consulte o endpoint e aguarde backoff se a rede falhar.",
      permissions: ["network.read"],
      paidInferenceConsent: true,
      status: "queued", attempts: 0, retryCount: 0, steps: [], cursor: 0,
      completedResults: [], checkpoint: null,
      createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    }],
  });
  const originalFetch = globalThis.fetch;
  let modelCalls = 0;
  globalThis.fetch = async () => { throw new Error("ECONNRESET"); };
  try {
    const instance = new NashMemory({ storage }, {
      NASH_NETWORK_ALLOWED_HOSTS: "api.example.com",
      AI: {
        async run() {
          modelCalls += 1;
          return {
            response: modelCalls === 1
              ? JSON.stringify({ action: "tool", toolId: "network.fetch", input: { url: "https://api.example.com/status" } })
              : JSON.stringify({ action: "final", answer: "A consulta falhou temporariamente." }),
          };
        },
      },
    });
    await instance.alarm();
  } finally {
    globalThis.fetch = originalFetch;
  }
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(modelCalls, 2);
  assert.equal(job.status, "retrying");
  assert.equal(job.retryCount, 1);
  assert.deepEqual(job.steps[0].failure, { kind: "transient", reason: "temporary_provider_or_network_failure" });
  assert.deepEqual(job.checkpoint.failure, { kind: "transient", reason: "temporary_provider_or_network_failure" });
  assert.match(job.error, /NASH_BACKGROUND_TRANSIENT/);
  assert.ok(Date.parse(job.nextAttemptAt) > Date.now());
  assert.equal(nextAlarm, job.retryAt);
});

test("alarm blocks a network quota response instead of scheduling a retry", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  storage.deleteAlarm = async () => {};
  const now = Date.now();
  const id = "edededed-eded-4ded-8ded-edededededed";
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, missionId: id, title: "Quota-blocked network tool",
      input: "Consulte o endpoint sem contornar limites.",
      permissions: ["network.read"],
      paidInferenceConsent: true,
      status: "queued", attempts: 0, retryCount: 0, steps: [], cursor: 0,
      completedResults: [], checkpoint: null,
      createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    }],
  });
  const originalFetch = globalThis.fetch;
  let modelCalls = 0;
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });
  try {
    const instance = new NashMemory({ storage }, {
      NASH_NETWORK_ALLOWED_HOSTS: "api.example.com",
      AI: {
        async run() {
          modelCalls += 1;
          return {
            response: modelCalls === 1
              ? JSON.stringify({ action: "tool", toolId: "network.fetch", input: { url: "https://api.example.com/status" } })
              : JSON.stringify({ action: "final", answer: "A consulta foi bloqueada por quota." }),
          };
        },
      },
    });
    await instance.alarm();
  } finally {
    globalThis.fetch = originalFetch;
  }
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(modelCalls, 2);
  assert.equal(job.status, "blocked");
  assert.equal(job.blockedReason, "quota");
  assert.equal(job.retryCount, 0);
  assert.equal(job.nextAttemptAt, null);
  assert.deepEqual(job.steps[0].failure, { kind: "blocked", reason: "quota" });
  assert.deepEqual(job.checkpoint.failure, { kind: "blocked", reason: "quota" });
  assert.match(job.error, /NASH_BACKGROUND_BLOCKED_QUOTA/);
});

test("alarm defers autonomous evolution while a durable task waits for its retry deadline", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  const retryAt = now + 60000;
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  storage.deleteAlarm = async () => { nextAlarm = null; };
  await storage.put("nash:durable-jobs:v1", {
    version: 2,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id: "12121212-1212-4121-8121-121212121212",
      missionId: "34343434-3434-4434-8434-343434343434",
      title: "Retry in backoff",
      input: "Continue only after the retry deadline",
      status: "retrying",
      retryCount: 1,
      retryAt,
      nextAttemptAt: new Date(retryAt).toISOString(),
      checkpoint: { stage: "retry_scheduled" },
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });
  await storage.put("nash:background-evolution:v1", {
    enabled: true,
    intervalMs: 86400000,
    version: 1,
    status: "scheduled",
    nextRunAt: new Date(now - 1000).toISOString(),
  });
  const instance = new NashMemory({ storage }, {});
  let autonomousRuns = 0;
  instance.runAutonomousEvolution = async () => { autonomousRuns += 1; };

  await instance.alarm();

  assert.equal(autonomousRuns, 0, "autonomous inference must not compete with a retry waiting in the queue");
  assert.equal((await storage.get("nash:durable-jobs:v1")).jobs[0].status, "retrying");
  assert.equal(nextAlarm, retryAt, "the next wake-up must be the retry deadline, not an overdue study cycle");
});

test("scheduleNextAlarm falls back to numeric retryAt when nextAttemptAt is malformed", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  const retryAt = now + 60000;
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  storage.deleteAlarm = async () => { nextAlarm = null; };
  await storage.put("nash:durable-jobs:v1", {
    version: 2,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id: "56565656-5656-4565-8565-565656565656",
      missionId: "78787878-7878-4787-8787-787878787878",
      title: "Legacy retry with malformed timestamp",
      input: "Wait for the persisted numeric retry deadline",
      status: "retrying",
      retryCount: 1,
      retryAt,
      nextAttemptAt: "not-a-date",
      checkpoint: { stage: "retry_scheduled" },
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });

  await new NashMemory({ storage }, {}).scheduleNextAlarm();

  assert.equal(nextAlarm, retryAt);
});

test("scheduleNextAlarm does not coerce a missing retryAt into an immediate alarm", async () => {
  const storage = durableStorageHarness();
  const now = Date.now();
  let nextAlarm = null;
  storage.setAlarm = async timestamp => { nextAlarm = timestamp; };
  storage.deleteAlarm = async () => { nextAlarm = null; };
  await storage.put("nash:durable-jobs:v1", {
    version: 2,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id: "67676767-6767-4676-8676-676767676767",
      missionId: "89898989-8989-4898-8989-898989898989",
      title: "Retry without a usable deadline",
      input: "Avoid a tight alarm loop",
      status: "retrying",
      retryCount: 1,
      retryAt: null,
      nextAttemptAt: "not-a-date",
      checkpoint: { stage: "retry_scheduled" },
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });

  await new NashMemory({ storage }, {}).scheduleNextAlarm();

  assert.ok(nextAlarm > now + 500, "invalid retry metadata must use the bounded recovery fallback");
  assert.ok(nextAlarm < now + 3000);
});

test("alarm persists per-step evidence, cursor and result hash before completion", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const createdAt = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1, updatedAt: new Date(createdAt).toISOString(),
    jobs: [{ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", title: "Evidence", input: "Run one verified step",
      status: "queued", attempts: 0, retryCount: 0, checkpoint: null, createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(createdAt).toISOString() }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => {
      const inputFingerprint = await buildToolFingerprint("delta.plan", { mode: "direct", objective: "Persist per-step evidence" });
      await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint, status: "running" });
      await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint, status: "completed", result: { plan: "etapa validada" } });
      return { answer: "Plano produzido e persistido.", steps: [{ toolId: "delta.plan", status: "completed", result: { status: "completed", output: { plan: "etapa validada" } } }], stopped: "final" };
    },
  });
  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "completed");
  assert.equal(job.cursor, 1);
  assert.equal(job.steps[0].status, "completed");
  assert.equal(job.completedResults[0].verified, true);
  assert.match(job.completedResults[0].resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(job.checkpoint.resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(job.checkpoint.status, "completed");
  assert.equal(job.checkpoint.completedResults.length, 1);
  assert.equal(job.checkpoint.completedResults[0].resultHash, job.completedResults[0].resultHash);
});


test("alarm refuses to complete a fresh mission when the executor returns no step evidence", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, missionId: id, title: "No executor evidence", input: "This cannot be completed by text alone",
      status: "queued", attempts: 0, retryCount: 0, steps: [], cursor: 0,
      completedResults: [], checkpoint: null, createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => ({
      answer: "Uma resposta textual sem etapa executada.",
      steps: [],
      stopped: "final",
    }),
  });
  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "failed");
  assert.equal(job.retryCount, 0);
  assert.match(job.error, /Execução não comprovada/i);
  assert.equal(job.checkpoint.stage, "failed");
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items[0].type, "task_failed");
});

test("alarm refuses to complete a mission when the final answer exceeds the durable result limit", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const createdAt = Date.now();
  const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(createdAt).toISOString(),
    jobs: [{
      id, title: "Oversized final answer", input: "Preserve complete evidence",
      status: "queued", attempts: 0, retryCount: 0, checkpoint: null,
      createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(createdAt).toISOString(),
    }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => {
      const toolInput = { mode: "direct", objective: "Verify an oversized final answer" };
      const inputFingerprint = await buildToolFingerprint("delta.plan", toolInput);
      const result = { plan: "The executor returned a complete deterministic result." };
      await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint, status: "running" });
      await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint, status: "completed", result });
      return {
        answer: "x".repeat(6001),
        steps: [{ toolId: "delta.plan", status: "completed", result: { status: "completed", output: result } }],
        stopped: "final",
      };
    },
  });

  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "failed");
  assert.equal(job.retryCount, 0);
  assert.equal(job.nextAttemptAt, null);
  assert.equal(job.checkpoint.stage, "failed");
  assert.match(job.error, /não comprovada/i);
  assert.equal(job.steps[0].status, "completed");
});

test("alarm recovers a legacy running job that has no lease metadata", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1, updatedAt: new Date(now).toISOString(),
    jobs: [{ id: "ffffffff-ffff-4fff-8fff-ffffffffffff", title: "Legacy orphan", input: "Recover after missing lease",
      status: "running", attempts: 0, checkpoint: { stage: "started" }, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => ({
      answer: "Tarefa retomada.",
      steps: [await emitCompletedPlanStep(onStep, "Recover legacy running job")],
      stopped: "final",
    }),
  });
  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "completed");
  assert.equal(job.missionId, job.id);
  assert.match(job.checkpoint.resultHash, /^sha256:[a-f0-9]{64}$/);
});


test("recurring schedule occurrences create fingerprinted durable missions", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const now = Date.now();
  await storage.put("nash:recurring-schedules:v1", {
    version: 1, updatedAt: new Date(now).toISOString(),
    schedules: [{ id: "schedule-0001", title: "Auditoria recorrente", input: "Verificar estado do NASH",
      intervalMs: 900000, enabled: true, status: "scheduled", runs: 0,
      nextRunAt: new Date(now - 1000).toISOString(), createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => ({
      answer: "Auditoria registrada.",
      steps: [await emitCompletedPlanStep(onStep, "Recurring schedule audit")],
      stopped: "final",
    }),
  });
  await instance.alarm();
  const jobs = await storage.get("nash:durable-jobs:v1");
  const schedule = await storage.get("nash:recurring-schedules:v1");
  assert.equal(jobs.jobs.length, 1);
  assert.ok(jobs.jobs[0].missionId);
  assert.match(jobs.jobs[0].fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(jobs.jobs[0].scheduleId, "schedule-0001");
  assert.equal(schedule.schedules[0].runs, 1);
});


test("durable Work Ledger persists verified deterministic results and passes them to the next mission", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  storage.deleteAlarm = async () => {};
  const fingerprint = await buildToolFingerprint("delta.plan", { command: "Create a deterministic plan" });
  const result = { plan: "A deterministic plan reused by the next mission." };
  const now = Date.now();
  const makeJob = (id, missionId) => ({
    id, missionId, fingerprint: "sha256:" + "a".repeat(64),
    title: "Work Ledger test", input: "Run the same deterministic plan",
    status: "queued", steps: [], cursor: 0, completedResults: [],
    retryCount: 0, attempts: 0, revision: "revision-a", checkpoint: null,
    executionId: null, leaseUntil: null,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
  });
  await storage.put("nash:durable-jobs:v1", {
    version: 1, updatedAt: new Date(now).toISOString(),
    jobs: [
      makeJob("11111111-1111-4111-8111-111111111111", "mission-first"),
      makeJob("22222222-2222-4222-8222-222222222222", "mission-second"),
    ],
  });

  const receivedLedgers = [];
  let executions = 0;
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep, workLedgerRecords, revision }) => {
      executions += 1;
      receivedLedgers.push({ records: workLedgerRecords, revision });
      if (executions === 1) {
        assert.equal(workLedgerRecords.length, 0);
        await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint: fingerprint, status: "running" });
        await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint: fingerprint, status: "completed", result });
      } else {
        assert.equal(workLedgerRecords.length, 1);
        await onStep({ stage: "tool_reused", toolId: "delta.plan", inputFingerprint: fingerprint, status: "completed",
          result, reused: true, ledgerReused: true, sourceMissionId: "mission-first", sourceStepId: "step-1" });
      }
      return {
        answer: "Resultado determinístico verificado.",
        steps: [{ toolId: "delta.plan", status: "completed", result }],
        stopped: "final",
      };
    },
  });

  await instance.alarm();
  const ledgerAfterFirstMission = await storage.get("nash:durable-work-ledger:v1");
  assert.equal(ledgerAfterFirstMission.records.length, 1);
  assert.equal(ledgerAfterFirstMission.records[0].missionId, "mission-first");
  assert.equal(ledgerAfterFirstMission.records[0].revision, "revision-a");
  assert.equal(ledgerAfterFirstMission.records[0].fingerprint, fingerprint);

  await instance.alarm();
  const queue = await storage.get("nash:durable-jobs:v1");
  assert.equal(receivedLedgers[1].revision, "revision-a");
  assert.equal(receivedLedgers[1].records.length, 1);
  assert.equal(queue.jobs[1].status, "completed");
  assert.equal(queue.jobs[1].steps[0].reused, true);
  assert.equal(queue.jobs[1].steps[0].ledgerReused, true);
  assert.equal(queue.jobs[1].steps[0].sourceMissionId, "mission-first");
  assert.equal(queue.jobs[1].steps[0].sourceStepId, "step-1");
  assert.equal((await storage.get("nash:durable-work-ledger:v1")).version, 1);
});


test("Work Ledger is written and reused through the real background agent and tool runtime", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  storage.deleteAlarm = async () => {};
  const toolId = "delta.plan";
  const toolInput = { mode: "direct", objective: "Organizar o planejamento técnico do projeto" };
  const fingerprint = await buildToolFingerprint(toolId, toolInput);
  let modelCalls = 0;
  const env = {
    NASH_MEMORY: {},
    AI: {
      async run() {
        modelCalls += 1;
        const decision = modelCalls % 2 === 1
          ? { action: "tool", toolId, input: toolInput }
          : { action: "final", answer: "Plano determinístico concluído e conferido." };
        return { response: JSON.stringify(decision) };
      },
    },
  };
  const now = Date.now();
  const makeJob = (id, missionId, revision, suffix) => ({
    id,
    missionId,
    fingerprint: "sha256:" + suffix.repeat(64),
    title: "Work Ledger runtime integration",
    input: "Use o executor autorizado para criar um plano de tarefa.",
    paidInferenceConsent: true,
    status: "queued",
    steps: [],
    cursor: 0,
    completedResults: [],
    retryCount: 0,
    attempts: 0,
    revision,
    checkpoint: null,
    executionId: null,
    leaseUntil: null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  });
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [
      makeJob("33333333-3333-4333-8333-333333333333", "mission-runtime-source", "revision-a", "3"),
      makeJob("44444444-4444-4444-8444-444444444444", "mission-runtime-reuse", "revision-a", "4"),
      makeJob("55555555-5555-4555-8555-555555555555", "mission-runtime-new-revision", "revision-b", "5"),
    ],
  });

  const instance = new NashMemory({ storage }, env, { runBackgroundAgentJob });

  await instance.alarm();
  let queue = await storage.get("nash:durable-jobs:v1");
  let ledger = await storage.get("nash:durable-work-ledger:v1");
  assert.equal(queue.jobs[0].status, "completed");
  assert.equal(queue.jobs[0].steps[0].toolId, toolId);
  assert.equal(queue.jobs[0].steps[0].status, "completed");
  assert.equal(ledger.records.length, 1);
  assert.equal(ledger.records[0].missionId, "mission-runtime-source");
  assert.equal(ledger.records[0].stepId, "step-1");
  assert.equal(ledger.records[0].fingerprint, fingerprint);
  assert.equal(ledger.records[0].revision, "revision-a");
  assert.equal(modelCalls, 2);

  await instance.alarm();
  queue = await storage.get("nash:durable-jobs:v1");
  ledger = await storage.get("nash:durable-work-ledger:v1");
  assert.equal(queue.jobs[1].status, "completed");
  assert.equal(queue.jobs[1].steps[0].ledgerReused, true);
  assert.equal(queue.jobs[1].steps[0].sourceMissionId, "mission-runtime-source");
  assert.equal(queue.jobs[1].steps[0].sourceStepId, "step-1");
  assert.equal(queue.jobs[1].checkpoint.ledgerReused, true);
  assert.equal(queue.jobs[1].checkpoint.sourceMissionId, "mission-runtime-source");
  assert.equal(queue.jobs[1].checkpoint.sourceStepId, "step-1");
  assert.equal(queue.jobs[1].checkpoint.steps[0].ledgerReused, true);
  assert.equal(queue.jobs[1].checkpoint.steps[0].sourceMissionId, "mission-runtime-source");
  assert.equal(queue.jobs[1].checkpoint.steps[0].sourceStepId, "step-1");
  assert.equal(ledger.records.length, 1);
  assert.equal(modelCalls, 4);

  await instance.alarm();
  queue = await storage.get("nash:durable-jobs:v1");
  ledger = await storage.get("nash:durable-work-ledger:v1");
  assert.equal(queue.jobs[2].status, "completed");
  assert.notEqual(queue.jobs[2].steps[0].ledgerReused, true);
  assert.equal(ledger.records.length, 2);
  assert.ok(ledger.records.some(record => record.revision === "revision-b"));
  assert.equal(modelCalls, 6);
});


test("Work Ledger survives validated backup export and restore", async () => {
  const sourceStorage = durableStorageHarness();
  const toolInput = { mode: "direct", objective: "Backup a deterministic Delta plan" };
  const fingerprint = await buildToolFingerprint("delta.plan", toolInput);
  const result = { plan: "A deterministic plan preserved in backup." };
  const resultHash = await buildStableFingerprint(result);
  const ledgerRecord = createDurableWorkLedgerRecord({
    fingerprint,
    toolId: "delta.plan",
    revision: "revision-backup",
    missionId: "mission-backup",
    stepId: "step-1",
    result,
    resultHash,
  });
  assert.ok(ledgerRecord);
  await sourceStorage.put("nash:durable-work-ledger:v1", {
    records: [ledgerRecord],
    version: 1,
    updatedAt: new Date().toISOString(),
  });

  const sourceMemory = new NashMemory({ storage: sourceStorage }, {});
  const exported = await sourceMemory.fetch(new Request("https://nash.internal/backup"));
  assert.equal(exported.status, 200);
  const backup = await exported.json();
  assert.ok(backup.records.some(record => record.key === "nash:durable-work-ledger:v1"));

  const restoredStorage = durableStorageHarness();
  const restoredMemory = new NashMemory({ storage: restoredStorage }, {});
  const restored = await restoredMemory.fetch(new Request("https://nash.internal/backup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(backup),
  }));
  assert.equal(restored.status, 200);
  const restoredLedger = await restoredStorage.get("nash:durable-work-ledger:v1");
  assert.equal(restoredLedger.records.length, 1);
  assert.deepEqual(restoredLedger.records[0], ledgerRecord);
});


test("alarm enforces a single active mission across distinct queued tasks", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  storage.deleteAlarm = async () => {};
  const now = Date.now();
  const makeJob = (id, input) => ({
    id,
    missionId: "mission-" + input,
    fingerprint: "sha256:" + (input === "first" ? "a" : "b").repeat(64),
    title: "Single-flight queue test",
    input,
    status: "queued",
    steps: [],
    cursor: 0,
    completedResults: [],
    retryCount: 0,
    attempts: 0,
    revision: "revision-single-flight",
    checkpoint: null,
    executionId: null,
    leaseUntil: null,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  });
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [
      makeJob("66666666-6666-4666-8666-666666666666", "first"),
      makeJob("77777777-7777-4777-8777-777777777777", "second"),
    ],
  });

  let active = 0;
  let maximumActive = 0;
  let executions = 0;
  let releaseFirst;
  let signalFirstStarted;
  const firstStarted = new Promise(resolve => { signalFirstStarted = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ input, onStep }) => {
      executions += 1;
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      try {
        if (input === "first") {
          signalFirstStarted();
          await firstGate;
        }
        const toolInput = { mode: "direct", objective: "single-flight-" + input };
        const inputFingerprint = await buildToolFingerprint("delta.plan", toolInput);
        const result = { plan: "Verified plan for " + input };
        await onStep({ stage: "tool_started", toolId: "delta.plan", inputFingerprint, status: "running" });
        await onStep({ stage: "tool_finished", toolId: "delta.plan", inputFingerprint, status: "completed", result });
        return {
          answer: "Mission " + input + " completed.",
          steps: [{ toolId: "delta.plan", status: "completed", result: { status: "completed", output: result } }],
          stopped: "final",
        };
      } finally {
        active -= 1;
      }
    },
  });

  const firstRun = instance.alarm();
  await firstStarted;
  await instance.alarm();

  let queue = await storage.get("nash:durable-jobs:v1");
  assert.equal(executions, 1);
  assert.equal(maximumActive, 1);
  assert.equal(queue.jobs[0].status, "running");
  assert.equal(queue.jobs[1].status, "queued");

  releaseFirst();
  await firstRun;
  await instance.alarm();

  queue = await storage.get("nash:durable-jobs:v1");
  assert.equal(queue.jobs[0].status, "completed");
  assert.equal(queue.jobs[1].status, "completed");
  assert.equal(executions, 2);
  assert.equal(maximumActive, 1);
});


test("durable task persists explicit permissions and rejects idempotent privilege changes", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const task = { title: "Permission audit", input: "Inspect only explicitly granted sources", permissions: ["network.read"] };
  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 0, task }),
  }));
  assert.equal(created.status, 200);
  const record = await created.json();
  assert.deepEqual(record.jobs[0].permissions, ["network.read"]);

  const conflicting = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, task: { ...task, permissions: ["google.gmail.read"] } }),
  }));
  assert.equal(conflicting.status, 409);
  assert.match((await conflicting.json()).error, /permissões diferentes/i);
  assert.equal((await storage.get("nash:durable-jobs:v1")).jobs.length, 1);

  const invalid = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedVersion: 1, task: { ...task, permissions: ["admin"] } }),
  }));
  assert.equal(invalid.status, 400);
});

test("alarm leaves a mission blocked when it requests an ungranted external tool", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const now = Date.now();
  const id = "90909090-9090-4090-8090-909090909090";
  await storage.put("nash:durable-jobs:v1", {
    version: 1, updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, missionId: id, title: "Private source access", input: "Pesquise meu Gmail.",
      permissions: [], paidInferenceConsent: true, status: "queued", attempts: 0, retryCount: 0,
      steps: [], cursor: 0, completedResults: [], checkpoint: null,
      createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    }],
  });
  let modelCalls = 0;
  const originalFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls += 1; throw new Error("external access must not happen"); };
  try {
    const instance = new NashMemory({ storage }, {
      AI: {
        async run() {
          modelCalls += 1;
          return {
            response: modelCalls === 1
              ? JSON.stringify({ action: "tool", toolId: "google.gmail.search", input: { query: "buscar mensagens" } })
              : JSON.stringify({ action: "final", answer: "Busca bloqueada." }),
          };
        },
      },
    });
    await instance.alarm();
    const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
    assert.equal(job.status, "blocked");
    assert.equal(job.blockedReason, "authorization");
    assert.equal(job.retryCount, 0);
    assert.equal(job.nextAttemptAt, null);
    assert.equal(job.checkpoint.stage, "blocked");
    assert.equal(modelCalls, 2);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("recurring schedules persist explicit permissions and pass them to queued missions", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const startAt = new Date(Date.now() - 1000).toISOString();
  const response = await instance.fetch(new Request("https://nash.internal/schedules", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: 0,
      schedule: {
        title: "Authorized network check",
        input: "Read the explicitly approved public endpoint",
        permissions: ["network.read"],
        paidInferenceConsent: true,
        intervalMs: 15 * 60 * 1000,
        startAt,
      },
    }),
  }));
  assert.equal(response.status, 200);
  const scheduleRecord = await response.json();
  assert.deepEqual(scheduleRecord.schedules[0].permissions, ["network.read"]);
  assert.equal(scheduleRecord.schedules[0].paidInferenceConsent, true);

  await instance.enqueueDueSchedules();
  const jobs = await storage.get("nash:durable-jobs:v1");
  assert.equal(jobs.jobs.length, 1);
  assert.deepEqual(jobs.jobs[0].permissions, ["network.read"]);
  assert.equal(jobs.jobs[0].paidInferenceConsent, true);
});


test("backup restore rejects unknown background mission permissions without mutating storage", async () => {
  const storage = durableStorageHarness();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date().toISOString(),
    jobs: [{
      id: "abababab-abab-4bab-8bab-abababababab",
      status: "queued",
      permissions: ["network.read"],
    }],
  });
  const instance = new NashMemory({ storage }, {});
  const exported = await instance.fetch(new Request("https://nash.internal/backup"));
  assert.equal(exported.status, 200);
  const backup = await exported.json();
  const jobsRecord = backup.records.find(item => item.key === "nash:durable-jobs:v1");
  assert.ok(jobsRecord);
  jobsRecord.value.jobs[0].permissions = ["admin"];

  const canonical = JSON.stringify([...backup.records].sort((a, b) => a.key.localeCompare(b.key)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  backup.checksum = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");

  const rejected = await instance.fetch(new Request("https://nash.internal/backup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(backup),
  }));
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /estrutura inválida/i);
  const current = await storage.get("nash:durable-jobs:v1");
  assert.deepEqual(current.jobs[0].permissions, ["network.read"]);
});


async function recoverExpiredToolFailureCheckpoint(failure = null) {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  storage.deleteAlarm = async () => {};
  const now = Date.now();
  const id = "abababab-abab-4bab-8bab-abababababab";
  const fingerprint = "sha256:" + "a".repeat(64);
  const step = {
    stepId: "step-1",
    toolId: "network.fetch",
    inputFingerprint: fingerprint,
    status: "failed",
    resultHash: null,
    ...(failure ? { failure } : {}),
  };
  const checkpoint = {
    stage: "tool_finished",
    missionId: id,
    stepId: "step-1",
    cursor: 0,
    inputFingerprint: fingerprint,
    toolId: "network.fetch",
    status: "failed",
    result: { code: "EXECUTOR_FAILED", message: "O executor falhou." },
    truncated: false,
    ...(failure ? { failure } : {}),
  };
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id,
      missionId: id,
      title: "Recover persisted executor failure",
      input: "Retome somente depois de classificar a falha já persistida.",
      permissions: ["network.read"],
      status: "running",
      attempts: 0,
      retryCount: 0,
      steps: [step],
      cursor: 0,
      completedResults: [],
      checkpoint,
      executionId: "expired-execution",
      leaseUntil: now - 1,
      retryAt: null,
      nextAttemptAt: null,
      revision: "revision-a",
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });
  let executorCalls = 0;
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => {
      executorCalls += 1;
      throw new Error("A execução não pode repetir uma ferramenta já registrada como falha.");
    },
  });
  await instance.alarm();
  return {
    job: (await storage.get("nash:durable-jobs:v1")).jobs[0],
    executorCalls,
  };
}

test("alarm recovers persisted authorization, quota, configuration and consent blocks without replaying the executor", async () => {
  for (const reason of ["authorization", "quota", "configuration", "paid_inference_consent"]) {
    const { job, executorCalls } = await recoverExpiredToolFailureCheckpoint({
      kind: "blocked",
      reason,
    });
    assert.equal(executorCalls, 0, reason);
    assert.equal(job.status, "blocked", reason);
    assert.equal(job.blockedReason, reason, reason);
    assert.equal(job.retryCount, 0, reason);
    assert.equal(job.attempts, 1, reason);
    assert.deepEqual(job.steps[0].failure, { kind: "blocked", reason }, reason);
    assert.deepEqual(job.checkpoint.failure, { kind: "blocked", reason }, reason);
  }
});

test("alarm applies backoff to a persisted transient tool failure without replaying the executor", async () => {
  const { job, executorCalls } = await recoverExpiredToolFailureCheckpoint({
    kind: "transient",
    reason: "temporary_provider_or_network_failure",
  });
  assert.equal(executorCalls, 0);
  assert.equal(job.status, "retrying");
  assert.equal(job.retryCount, 1);
  assert.equal(job.attempts, 1);
  assert.ok(Date.parse(job.nextAttemptAt) > Date.now());
  assert.deepEqual(job.steps[0].failure, {
    kind: "transient",
    reason: "temporary_provider_or_network_failure",
  });
  assert.deepEqual(job.checkpoint.failure, {
    kind: "transient",
    reason: "temporary_provider_or_network_failure",
  });
});

test("alarm fails closed on a legacy failed tool checkpoint without classification metadata", async () => {
  const { job, executorCalls } = await recoverExpiredToolFailureCheckpoint(null);
  assert.equal(executorCalls, 0);
  assert.equal(job.status, "failed");
  assert.equal(job.retryCount, 0);
  assert.match(job.error, /checkpoint de falha sem classificação íntegra/i);
  assert.deepEqual(job.checkpoint.failure, {
    kind: "unverified",
    reason: "execution_unverified",
  });
});

test("alarm fails closed on unknown persisted failure kinds without throwing or replaying", async () => {
  const { job, executorCalls } = await recoverExpiredToolFailureCheckpoint({
    kind: "toString",
    reason: "authorization",
  });
  assert.equal(executorCalls, 0);
  assert.equal(job.status, "failed");
  assert.equal(job.retryCount, 0);
  assert.deepEqual(job.checkpoint.failure, {
    kind: "unverified",
    reason: "execution_unverified",
  });
});

test("alarm completes a fresh response-only mission with a verified textual result", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const now = Date.now();
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id, missionId: id, title: "No executor evidence", input: "This cannot be completed by text alone",
      status: "queued", attempts: 0, retryCount: 0, steps: [], cursor: 0,
      completedResults: [], checkpoint: null, createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async () => ({
      answer: "Uma resposta textual sem etapa executada.",
      steps: [],
      stopped: "final",
    }),
  });
  await instance.alarm();
  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "completed");
  assert.equal(job.retryCount, 0);
  assert.equal(job.result, "Uma resposta textual sem etapa executada.");
  assert.equal(job.checkpoint.stage, "completed");
  assert.match(job.checkpoint.resultHash, /^sha256:[a-f0-9]{64}$/);
  const notifications = await storage.get("nash:notifications:v1");
  assert.equal(notifications.items[0].type, "task_completed");
});

test("alarm redacts provider credentials before logging durable executor failures", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const now = Date.now();
  const id = "abababab-abab-4bab-8bab-abababababab";
  await storage.put("nash:durable-jobs:v1", {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    jobs: [{
      id,
      missionId: id,
      title: "Redact executor diagnostics",
      input: "Fail with a synthetic provider credential",
      status: "queued",
      attempts: 0,
      retryCount: 0,
      steps: [],
      cursor: 0,
      completedResults: [],
      checkpoint: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    }],
  });

  const syntheticCredential = "sk-" + "A".repeat(32);
  const diagnostics = [];
  const originalConsoleError = console.error;
  console.error = (...values) => {
    diagnostics.push(values.map(value =>
      typeof value === "string" ? value : String(value?.message || value)
    ).join(" "));
  };

  try {
    const instance = new NashMemory({ storage }, {}, {
      runBackgroundAgentJob: async () => {
        throw new Error("Provider failure included " + syntheticCredential);
      },
    });
    await instance.alarm();
  } finally {
    console.error = originalConsoleError;
  }

  const logged = diagnostics.join("\n");
  assert.match(logged, /\[REDACTED API KEY\]/);
  assert.equal(logged.includes(syntheticCredential), false);

  const job = (await storage.get("nash:durable-jobs:v1")).jobs[0];
  assert.equal(job.status, "failed");
  assert.equal(job.error.includes(syntheticCredential), false);
  assert.match(job.error, /\[REDACTED API KEY\]/);
});

test("durable mission audit records lifecycle events with a verifiable hash chain and no task content", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const privateInput = "PRIVATE_AUDIT_INPUT_SENTINEL";
  const privateResult = "PRIVATE_AUDIT_RESULT_SENTINEL";
  const privateAnswer = "PRIVATE_AUDIT_FINAL_SENTINEL";
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ onStep }) => {
      const inputFingerprint = await buildToolFingerprint("delta.plan", {
        mode: "direct",
        objective: "durable-audit-ledger-test",
      });
      const result = { plan: privateResult };
      await onStep({
        stage: "tool_started",
        toolId: "delta.plan",
        inputFingerprint,
        status: "running",
      });
      await onStep({
        stage: "tool_finished",
        toolId: "delta.plan",
        inputFingerprint,
        status: "completed",
        result,
      });
      return {
        answer: privateAnswer,
        steps: [{
          toolId: "delta.plan",
          status: "completed",
          result: { status: "completed", output: result },
        }],
        stopped: "final",
      };
    },
  });

  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: 0,
      task: { title: "Private audit title", input: privateInput },
    }),
  }));
  assert.equal(created.status, 200);
  const queue = await created.json();
  const jobId = queue.jobs[0].id;

  await instance.alarm();

  // Recreate the Durable Object wrapper while retaining the same persistent storage.
  const restarted = new NashMemory({ storage }, {});
  const response = await restarted.fetch(new Request("https://nash.internal/jobs/audit?limit=100"));
  assert.equal(response.status, 200);
  const audit = await response.json();
  assert.equal(audit.integrity.valid, true);
  assert.equal(audit.events.length, 6);
  assert.deepEqual(audit.events.map(event => event.event), [
    "task_queued",
    "task_started",
    "step_started",
    "step_completed",
    "result_checkpointed",
    "task_completed",
  ]);
  assert.ok(audit.events.every(event => event.jobId === jobId));
  assert.deepEqual(audit.events.map(event => event.sequence), [1, 2, 3, 4, 5, 6]);
  assert.equal(audit.events[0].previousHash, null);
  for (let index = 1; index < audit.events.length; index += 1) {
    assert.equal(audit.events[index].previousHash, audit.events[index - 1].hash);
  }
  assert.equal(audit.headHash, audit.events.at(-1).hash);

  const latestPageResponse = await restarted.fetch(new Request("https://nash.internal/jobs/audit?limit=2"));
  const latestPage = await latestPageResponse.json();
  assert.equal(latestPage.integrity.valid, true);
  assert.deepEqual(latestPage.events.map(event => event.sequence), [5, 6]);
  assert.equal(latestPage.nextBeforeSequence, 5);

  const middlePageResponse = await restarted.fetch(new Request("https://nash.internal/jobs/audit?limit=2&before=5"));
  const middlePage = await middlePageResponse.json();
  assert.equal(middlePage.integrity.valid, true);
  assert.deepEqual(middlePage.events.map(event => event.sequence), [3, 4]);
  assert.equal(middlePage.nextBeforeSequence, 3);
  assert.equal(latestPage.events[0].previousHash, middlePage.events.at(-1).hash);

  const firstPageResponse = await restarted.fetch(new Request("https://nash.internal/jobs/audit?limit=2&before=3"));
  const firstPage = await firstPageResponse.json();
  assert.equal(firstPage.integrity.valid, true);
  assert.deepEqual(firstPage.events.map(event => event.sequence), [1, 2]);
  assert.equal(firstPage.nextBeforeSequence, null);
  assert.equal(middlePage.events[0].previousHash, firstPage.events.at(-1).hash);

  const invalidCursor = await restarted.fetch(new Request("https://nash.internal/jobs/audit?before=999"));
  assert.equal(invalidCursor.status, 400);

  const serialized = JSON.stringify(audit.events);
  for (const privateValue of [privateInput, privateResult, privateAnswer, "Private audit title"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
  for (const event of audit.events) {
    assert.equal(Object.hasOwn(event, "input"), false);
    assert.equal(Object.hasOwn(event, "result"), false);
    assert.equal(Object.hasOwn(event, "title"), false);
    assert.equal(Object.hasOwn(event, "error"), false);
  }
});

test("durable mission audit detects tampering and blocks subsequent task-state writes", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: 0,
      task: { title: "Audit tamper test", input: "Keep the task queued if the audit chain is altered." },
    }),
  }));
  assert.equal(created.status, 200);

  const eventKey = "nash:durable-job-audit:v1:event:0000000000000001";
  const originalEvent = await storage.get(eventKey);
  assert.equal(originalEvent.event, "task_queued");
  await storage.put(eventKey, { ...originalEvent, event: "task_failed" });

  const auditResponse = await instance.fetch(new Request("https://nash.internal/jobs/audit"));
  assert.equal(auditResponse.status, 409);
  const audit = await auditResponse.json();
  assert.equal(audit.integrity.valid, false);
  assert.deepEqual(audit.events, []);

  await assert.rejects(instance.alarm(), /NASH_DURABLE_AUDIT_CORRUPT/);
  const queue = await storage.get("nash:durable-jobs:v1");
  assert.equal(queue.jobs[0].status, "queued");
});

test("durable mission audit refuses to reset its sequence when the head record is missing", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {});
  const created = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: 0,
      task: { title: "Audit head loss", input: "Preserve the existing audit sequence." },
    }),
  }));
  assert.equal(created.status, 200);
  const before = await created.json();
  assert.equal(before.version, 1);

  await storage.delete("nash:durable-job-audit:v1:head");
  const read = await instance.fetch(new Request("https://nash.internal/jobs/audit"));
  assert.equal(read.status, 409);
  assert.equal((await read.json()).integrity.reason, "missing_head");

  const nextWrite = await instance.fetch(new Request("https://nash.internal/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: 1,
      task: { title: "Second audit task", input: "This write must roll back." },
    }),
  }));
  assert.equal(nextWrite.status, 500);
  const after = await storage.get("nash:durable-jobs:v1");
  assert.equal(after.version, 1);
  assert.equal(after.jobs.length, 1);
});


test("durable mission audit records manual lifecycle and blocked/transient executor outcomes", async () => {
  const storage = durableStorageHarness();
  storage.setAlarm = async () => {};
  const instance = new NashMemory({ storage }, {}, {
    runBackgroundAgentJob: async ({ input }) => {
      const blocked = input.includes("BLOCKED_AUDIT_FAILURE");
      const error = new Error(blocked ? "Forbidden by test fixture" : "Temporary upstream failure");
      error.status = blocked ? 403 : 503;
      throw error;
    },
  });

  const send = async (method, body) => {
    const response = await instance.fetch(new Request("https://nash.internal/jobs", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }));
    assert.equal(response.status, 200);
    return response.json();
  };

  let queue = await send("POST", {
    expectedVersion: 0,
    task: { title: "Manual audit lifecycle", input: "Pause, resume and cancel this task." },
  });
  const manualJob = queue.jobs[0];
  let version = queue.version;

  for (const action of ["pause", "resume", "cancel"]) {
    queue = await send("PATCH", { expectedVersion: version, id: manualJob.id, action });
    version = queue.version;
  }

  queue = await send("POST", {
    expectedVersion: version,
    task: { title: "Blocked audit failure", input: "BLOCKED_AUDIT_FAILURE" },
  });
  const blockedJob = queue.jobs.find(item => item.title === "Blocked audit failure");
  version = queue.version;

  queue = await send("POST", {
    expectedVersion: version,
    task: { title: "Transient audit failure", input: "TRANSIENT_AUDIT_FAILURE" },
  });
  const transientJob = queue.jobs.find(item => item.title === "Transient audit failure");

  await instance.alarm();
  await instance.alarm();

  let persisted = await storage.get("nash:durable-jobs:v1");
  assert.equal(persisted.jobs.find(item => item.id === blockedJob.id)?.status, "blocked");
  assert.equal(persisted.jobs.find(item => item.id === transientJob.id)?.status, "retrying");

  queue = await send("PATCH", {
    expectedVersion: persisted.version,
    id: blockedJob.id,
    action: "retry",
  });
  queue = await send("PATCH", {
    expectedVersion: queue.version,
    id: blockedJob.id,
    action: "cancel",
  });

  const response = await instance.fetch(new Request("https://nash.internal/jobs/audit?limit=100"));
  assert.equal(response.status, 200);
  const audit = await response.json();
  assert.equal(audit.integrity.valid, true);
  assert.deepEqual(audit.events.map(event => event.event), [
    "task_queued",
    "task_paused",
    "task_resumed",
    "task_cancelled",
    "task_queued",
    "task_queued",
    "task_started",
    "task_blocked",
    "task_started",
    "task_retry_scheduled",
    "task_retry_requested",
    "task_cancelled",
  ]);

  const blockedEvent = audit.events.find(event => event.event === "task_blocked");
  assert.equal(blockedEvent.jobId, blockedJob.id);
  assert.equal(blockedEvent.fromStatus, "running");
  assert.equal(blockedEvent.toStatus, "blocked");
  assert.equal(blockedEvent.failureKind, "blocked");
  assert.equal(blockedEvent.failureReason, "authorization");

  const retryEvent = audit.events.find(event => event.event === "task_retry_scheduled");
  assert.equal(retryEvent.jobId, transientJob.id);
  assert.equal(retryEvent.fromStatus, "running");
  assert.equal(retryEvent.toStatus, "retrying");
  assert.equal(retryEvent.failureKind, "transient");
  assert.equal(retryEvent.failureReason, "temporary_provider_or_network_failure");

  const manualRetryEvent = audit.events.find(event => event.event === "task_retry_requested");
  assert.equal(manualRetryEvent.jobId, blockedJob.id);
  assert.equal(manualRetryEvent.actor, "user");
  assert.equal(manualRetryEvent.fromStatus, "blocked");
  assert.equal(manualRetryEvent.toStatus, "queued");
  assert.equal(queue.jobs.find(item => item.id === blockedJob.id)?.status, "cancelled");
});
