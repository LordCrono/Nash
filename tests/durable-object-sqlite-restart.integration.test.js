import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test from "node:test";

const enabled = process.env.NASH_DURABLE_SQLITE_INTEGRATION === "1" ||
  process.env.npm_lifecycle_event === "test:durable-sqlite";
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const wranglerBin = join(repoRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const configPath = join(repoRoot, "tests", "fixtures", "wrangler.durable-sqlite.jsonc");
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function findFreePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function redactToken(value, token) {
  return String(value || "").split(token).join("[redacted]");
}

async function stopRuntime(runtime) {
  if (!runtime?.child) return;
  const child = runtime.child;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gracefulExit = once(child, "exit").then(() => true).catch(() => true);
  child.kill("SIGTERM");
  let stopped = await Promise.race([gracefulExit, sleep(10000).then(() => false)]);
  if (!stopped && child.exitCode === null && child.signalCode === null) {
    const forcedExit = once(child, "exit").then(() => true).catch(() => true);
    child.kill("SIGKILL");
    stopped = await Promise.race([forcedExit, sleep(3000).then(() => false)]);
  }
  if (!stopped && child.exitCode === null && child.signalCode === null) {
    throw new Error("Wrangler process did not terminate; refusing to claim a process restart.");
  }
}

async function startRuntime(persistDir, token) {
  await access(wranglerBin).catch(() => {
    throw new Error("Wrangler is not installed. Run npm install --no-package-lock before this integration test.");
  });
  const port = await findFreePort();
  const args = [
    "dev", "--config", configPath, "--local", "--ip", "127.0.0.1", "--port", String(port),
    "--persist-to", persistDir, "--var", "NASH_DURABLE_TEST_TOKEN:" + token, "--log-level", "error",
  ];
  const child = spawn(process.execPath, [wranglerBin, ...args], {
    cwd: dirname(configPath),
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  let spawnError = null;
  child.once("error", error => { spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", chunk => { logs = (logs + chunk.toString()).slice(-12000); });
  }
  const runtime = {
    child,
    baseUrl: "http://127.0.0.1:" + port,
    token,
    get logs() { return redactToken(logs, token); },
  };
  const deadline = Date.now() + 60000;
  let lastError = "server not ready";
  while (Date.now() < deadline) {
    if (spawnError) throw new Error("Wrangler failed to start: " + String(spawnError));
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Wrangler exited before becoming ready. " + runtime.logs);
    }
    try {
      const response = await fetch(runtime.baseUrl + "/memory", {
        headers: { "x-nash-durable-test-token": token },
      });
      if (response.ok) return runtime;
      lastError = "HTTP " + response.status + " " + (await response.text()).slice(0, 300);
    } catch (error) {
      lastError = String(error);
    }
    await sleep(250);
  }
  await stopRuntime(runtime);
  throw new Error("Wrangler did not become ready (" + lastError + "). " + runtime.logs);
}

async function call(runtime, path, method = "GET", body) {
  const headers = { "x-nash-durable-test-token": runtime.token };
  const init = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(runtime.baseUrl + path, init);
  const raw = await response.text();
  let payload;
  try { payload = JSON.parse(raw); } catch { payload = { raw: raw.slice(0, 1000) }; }
  assert.ok(response.ok, "HTTP " + response.status + " from " + path + ": " + JSON.stringify(payload));
  return payload;
}

test("SQLite-backed Durable Object retains memory and recovers mission states after a Worker process restart", {
  skip: !enabled,
  timeout: 180000,
}, async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "nash-do-sqlite-restart-"));
  const persistDir = join(tempRoot, "state");
  const token = randomUUID();
  const memoryContent = "nash-sqlite-restart-" + randomUUID();
  const task = {
    title: "SQLite restart integration mission",
    input: "Persist this paused mission without invoking an inference provider.",
    idempotencyKey: "sqlite-restart-" + randomUUID(),
  };
  let runtime;
  try {
    runtime = await startRuntime(persistDir, token);
    const initialMemory = await call(runtime, "/memory");
    assert.equal(initialMemory.version, 0);
    const savedMemory = await call(runtime, "/memory", "PUT", { expectedVersion: 0, content: memoryContent });
    assert.equal(savedMemory.version, 1);
    assert.equal(savedMemory.content, memoryContent);

    const emptyQueue = await call(runtime, "/jobs");
    assert.equal(emptyQueue.version, 0);
    const pausedQueue = await call(runtime, "/jobs?pauseAfterCreate=1", "POST", {
      expectedVersion: emptyQueue.version,
      task,
    });
    const originalJob = pausedQueue.jobs?.find(job => job.fingerprint);
    assert.ok(originalJob, "the durable task was created");
    assert.equal(originalJob.status, "paused");
    assert.match(originalJob.missionId, /^[a-f0-9-]{36}$/i);
    assert.match(originalJob.fingerprint, /^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(originalJob.steps, []);
    assert.equal(originalJob.cursor, 0);
    assert.deepEqual(originalJob.completedResults, []);
    assert.equal(originalJob.retryCount, 0);
    assert.equal(originalJob.nextAttemptAt, null);

    const seeded = await call(runtime, "/__test/seed-recovery", "POST", {
      expectedVersion: pausedQueue.version,
    });
    const seededQueue = await call(runtime, "/jobs");
    const runningJob = seededQueue.jobs.find(job => job.id === seeded.runningJobId);
    const queuedJob = seededQueue.jobs.find(job => job.id === seeded.queuedJobId);
    const blockedJob = seededQueue.jobs.find(job => job.id === seeded.blockedJobId);
    assert.equal(runningJob?.status, "running");
    assert.ok(runningJob.leaseUntil < Date.now(), "the persisted running task has an expired lease");
    assert.equal(queuedJob?.status, "queued");
    assert.equal(blockedJob?.status, "blocked");
    assert.equal(blockedJob.nextAttemptAt, null);

    await stopRuntime(runtime);
    runtime = await startRuntime(persistDir, token);

    const restoredMemory = await call(runtime, "/memory");
    assert.equal(restoredMemory.content, memoryContent);
    assert.equal(restoredMemory.version, 1);
    const restoredQueue = await call(runtime, "/jobs");
    const restoredById = new Map(restoredQueue.jobs.map(job => [job.id, job]));
    for (const original of [originalJob, runningJob, queuedJob, blockedJob]) {
      const restored = restoredById.get(original.id);
      assert.ok(restored, "mission " + original.id + " survived the Worker process restart");
      for (const field of ["missionId", "fingerprint", "status", "steps", "cursor", "completedResults", "retryCount", "checkpoint", "nextAttemptAt", "retryAt", "revision", "executionId", "leaseUntil", "attempts", "blockedReason", "error"]) {
        assert.deepEqual(restored[field], original[field], field + " must survive restart");
      }
    }

    const restoredAlarm = await call(runtime, "/__test/get-alarm", "POST", {});
    assert.ok(Number.isFinite(restoredAlarm.alarmAt), "the Durable Object alarm deadline survived the Worker process restart");
    assert.equal(restoredAlarm.alarmAt, seeded.alarmAt, "the exact persisted alarm deadline must survive restart");
    assert.ok(restoredAlarm.alarmAt > Date.now(), "the persisted alarm is still scheduled in the future");

    const afterRunningRecovery = await call(runtime, "/__test/run-alarm", "POST", {});
    const recoveredRunning = afterRunningRecovery.jobs.find(job => job.id === runningJob.id);
    assert.equal(recoveredRunning.status, "completed");
    assert.equal(recoveredRunning.cursor, 1);
    assert.equal(recoveredRunning.steps[0].status, "completed");
    assert.equal(recoveredRunning.completedResults.length, 1);
    assert.equal(recoveredRunning.completedResults[0].verified, true);
    assert.equal(recoveredRunning.executionId, null);
    assert.equal(recoveredRunning.leaseUntil, null);
    assert.match(recoveredRunning.result, /recovered and completed/i);
    assert.equal(afterRunningRecovery.jobs.find(job => job.id === queuedJob.id).status, "queued");
    assert.equal(afterRunningRecovery.jobs.find(job => job.id === blockedJob.id).status, "blocked");

    const afterQueuedRecovery = await call(runtime, "/__test/run-alarm", "POST", {});
    assert.equal(afterQueuedRecovery.jobs.find(job => job.id === queuedJob.id).status, "completed");
    assert.equal(afterQueuedRecovery.jobs.find(job => job.id === blockedJob.id).status, "blocked");
    assert.equal(afterQueuedRecovery.jobs.find(job => job.id === originalJob.id).status, "paused");

    const duplicate = await call(runtime, "/jobs", "POST", {
      expectedVersion: afterQueuedRecovery.version,
      task,
    });
    assert.equal(duplicate.deduplicated, true);
    assert.equal(duplicate.existingJobId, originalJob.id);
    assert.equal(duplicate.version, afterQueuedRecovery.version);
  } finally {
    try {
      await stopRuntime(runtime);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
});
