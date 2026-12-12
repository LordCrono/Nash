/* NASH90s F4 — Contract 7: Task Scheduler.
 *
 * The Task Scheduler owns durable-ish job lifecycle: schedule, list, get,
 * cancel, pause, resume, retry and "what is due now". State transitions and
 * retry timing reuse the existing policy in src/durable-task-policy.js
 * (transitionDurableTask, buildRetrySchedule, isDurableTaskRetryDue,
 * buildTaskFingerprint) instead of duplicating the rules. The in-memory
 * provider is the local/test fallback; createDurableObjectTaskScheduler
 * adapts the same contract to the production Durable Object queue in
 * src/memory.js (NashMemory jobs), including future runAt alarms.
 *
 * Contract (TASK_SCHEDULER_CONTRACT):
 *   schedule({ title, input, runAt?, intervalMs?, permissions?,
 *              idempotencyKey?, paidInferenceConsent? }) -> Promise<job>
 *     title ≤ 120 chars, input ≤ 2000 chars (same limits as tasks.manage).
 *     runAt: ISO date for a one-off run (default: now). intervalMs: repeat.
 *   list() -> Promise<job[]> (insertion order, without internal fields)
 *   get(id) -> Promise<job | null>
 *   cancel(id) / pause(id) / resume(id) -> Promise<{ ok, job?, error? }>
 *   fail(id, error) -> Promise<{ ok, job?, error? }> — records an
 *     execution failure; only a failed/blocked job can be retried.
 *   retry(id) -> Promise<{ ok, job?, error? }> — schedules a failed/blocked
 *     job with the next retry delay from the durable-task policy.
 *   due(now = Date.now()) -> Promise<job[]> — queued jobs whose runAt passed, plus
 *     retrying jobs whose retry time arrived.
 *   Jobs are plain records: { id, title, input, fingerprint, status,
 *     runAt, intervalMs, retryCount, nextAttemptAt, createdAt, updatedAt }.
 */

import { assertContract } from "./contracts.js";
import {
  buildRetrySchedule, buildTaskFingerprint, isDurableTaskRetryDue,
  transitionDurableTask,
} from "../durable-task-policy.js";
import { normalizeBackgroundPermissions } from "../background-permissions.js";

export const TASK_SCHEDULER_CONTRACT = "nash-task-scheduler";
export const TASK_SCHEDULER_VERSION = 1;
export const TASK_SCHEDULER_METHODS = Object.freeze(["schedule", "list", "get", "cancel", "pause", "resume", "fail", "retry", "due"]);

export function assertTaskScheduler(scheduler) {
  assertContract(scheduler, TASK_SCHEDULER_METHODS, TASK_SCHEDULER_CONTRACT);
  return true;
}

export function createInMemoryTaskScheduler({ createId = () => crypto.randomUUID(), now = () => Date.now() } = {}) {
  const jobs = new Map();
  const scheduler = {
    contract: TASK_SCHEDULER_CONTRACT,
    version: TASK_SCHEDULER_VERSION,
    async schedule({ title, input, runAt, intervalMs = null, permissions = [] } = {}) {
      if (typeof title !== "string" || !title.trim() || title.trim().length > 120) {
        throw new TypeError("Task Scheduler: title inválido — até 120 caracteres.");
      }
      if (typeof input !== "string" || !input.trim() || input.trim().length > 2000) {
        throw new TypeError("Task Scheduler: input inválido — até 2000 caracteres.");
      }
      const at = runAt === undefined ? now() : Date.parse(runAt);
      if (!Number.isFinite(at)) throw new TypeError("Task Scheduler: runAt inválido — esperado data ISO.");
      if (intervalMs !== null && (!Number.isSafeInteger(intervalMs) || intervalMs <= 0)) {
        throw new TypeError("Task Scheduler: intervalMs inválido — esperado inteiro positivo ou null.");
      }
      const id = createId();
      const fingerprint = await buildTaskFingerprint({ title, input, idempotencyKey: id + ":" + new Date(at).toISOString() });
      const timestamp = new Date(now()).toISOString();
      const job = {
        id, title: title.trim(), input: input.trim(), fingerprint,
        status: "queued", runAt: new Date(at).toISOString(), intervalMs,
        permissions: Array.isArray(permissions) ? [...permissions] : [],
        retryCount: 0, nextAttemptAt: null, retryAt: null,
        createdAt: timestamp, updatedAt: timestamp,
      };
      jobs.set(id, job);
      return { ...job };
    },
    list() {
      return [...jobs.values()].map(job => ({ ...job }));
    },
    get(id) {
      const job = jobs.get(id);
      return job ? { ...job } : null;
    },
    cancel(id) {
      return applyTransition(id, "cancel");
    },
    pause(id) {
      return applyTransition(id, "pause");
    },
    resume(id) {
      return applyTransition(id, "resume");
    },
    fail(id, error = "Execução falhou.") {
      const job = jobs.get(id);
      if (!job) return { ok: false, error: "Tarefa não encontrada." };
      if (["completed", "cancelled"].includes(job.status)) {
        return { ok: false, error: "Esta tarefa já está em estado terminal." };
      }
      const updated = {
        ...job,
        status: "failed",
        error: String(error || "Execução falhou.").slice(0, 500),
        executionId: null,
        leaseUntil: null,
        updatedAt: new Date(now()).toISOString(),
      };
      jobs.set(id, updated);
      return { ok: true, job: { ...updated } };
    },
    retry(id) {
      const job = jobs.get(id);
      if (!job) return { ok: false, error: "Tarefa não encontrada." };
      const transitioned = transitionDurableTask(job, "retry", now());
      if (!transitioned.ok) return transitioned;
      const schedule = buildRetrySchedule(job.retryCount, now());
      const updated = { ...transitioned.job };
      if (schedule.retry) {
        updated.retryCount = schedule.retryCount;
        updated.nextAttemptAt = schedule.nextAttemptAt;
        updated.retryAt = schedule.retryAt;
        updated.status = "retrying";
      }
      jobs.set(id, updated);
      return { ok: true, job: { ...updated } };
    },
    due(at = now()) {
      return [...jobs.values()]
        .filter(job => job.status === "queued" ? Date.parse(job.runAt) <= at : isDurableTaskRetryDue(job, at))
        .map(job => ({ ...job }));
    },
  };

  function applyTransition(id, action) {
    const job = jobs.get(id);
    if (!job) return { ok: false, error: "Tarefa não encontrada." };
    const transitioned = transitionDurableTask(job, action, now());
    if (!transitioned.ok) return transitioned;
    jobs.set(id, transitioned.job);
    return { ok: true, job: { ...transitioned.job } };
  }

  assertTaskScheduler(scheduler);
  return scheduler;
}


const DURABLE_JOBS_URL = "https://nash-memory.internal/jobs";
const MAX_OPTIMISTIC_ATTEMPTS = 5;

function validateScheduleInput({ title, input, runAt, intervalMs = null, permissions = [], idempotencyKey, paidInferenceConsent = false } = {}, now) {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120) {
    throw new TypeError("Task Scheduler: title inválido — até 120 caracteres.");
  }
  if (typeof input !== "string" || !input.trim() || input.trim().length > 2000) {
    throw new TypeError("Task Scheduler: input inválido — até 2000 caracteres.");
  }
  const at = runAt === undefined || runAt === null ? null : Date.parse(runAt);
  if (at !== null && !Number.isFinite(at)) throw new TypeError("Task Scheduler: runAt inválido — esperado data ISO.");
  if (intervalMs !== null && (!Number.isSafeInteger(intervalMs) || intervalMs <= 0)) {
    throw new TypeError("Task Scheduler: intervalMs inválido — esperado inteiro positivo ou null.");
  }
  const normalizedPermissions = normalizeBackgroundPermissions(permissions);
  if (normalizedPermissions === null) {
    throw new TypeError("Task Scheduler: permissions inválidas para execução em segundo plano.");
  }
  if (idempotencyKey !== undefined &&
      (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyKey))) {
    throw new TypeError("Task Scheduler: idempotencyKey inválida.");
  }
  if (typeof paidInferenceConsent !== "boolean") {
    throw new TypeError("Task Scheduler: paidInferenceConsent deve ser booleano.");
  }
  return {
    title: title.trim(),
    input: input.trim(),
    // Omitted runAt stays null in storage (= due immediately), which keeps
    // an idempotent replay identical instead of minting a new timestamp.
    runAt: at === null ? null : new Date(at).toISOString(),
    intervalMs,
    permissions: normalizedPermissions,
    idempotencyKey,
    paidInferenceConsent,
  };
}

function toSchedulerJob(job) {
  if (!job || typeof job !== "object") return null;
  return {
    id: job.id,
    title: job.title,
    input: job.input,
    fingerprint: job.fingerprint || null,
    status: job.status,
    runAt: job.runAt || job.createdAt || null,
    intervalMs: job.intervalMs ?? null,
    permissions: Array.isArray(job.permissions) ? [...job.permissions] : [],
    paidInferenceConsent: job.paidInferenceConsent === true,
    retryCount: Number.isSafeInteger(job.retryCount) ? job.retryCount : 0,
    attempts: Number.isSafeInteger(job.attempts) ? job.attempts : 0,
    nextAttemptAt: job.nextAttemptAt || null,
    retryAt: Number.isFinite(job.retryAt) ? job.retryAt : null,
    error: typeof job.error === "string" ? job.error : null,
    checkpoint: job.checkpoint && typeof job.checkpoint === "object" && !Array.isArray(job.checkpoint)
      ? structuredClone(job.checkpoint)
      : null,
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null,
  };
}

/**
 * Production Task Scheduler backed by NashMemory's durable jobs queue.
 * The binding/stub is resolved for every operation, so a recreated Durable
 * Object instance is picked up while its persistent storage remains the
 * source of truth. Recurring intervalMs is intentionally rejected here:
 * recurrence already has its own durable schedules store (/schedules), and
 * silently pretending a one-off job repeats would be a false capability.
 */
export function createDurableObjectTaskScheduler({ memoryBinding, memoryStub, now = () => Date.now() } = {}) {
  if (!memoryStub && !(memoryBinding && typeof memoryBinding.idFromName === "function" &&
      typeof memoryBinding.get === "function")) {
    throw new TypeError("Task Scheduler durável exige o binding NASH_MEMORY ou um stub do Durable Object.");
  }

  function resolveStub() {
    const stub = memoryStub || memoryBinding.get(memoryBinding.idFromName("nash-owner-memory"));
    if (!stub || typeof stub.fetch !== "function") {
      throw new Error("Task Scheduler durável: stub do Durable Object indisponível.");
    }
    return stub;
  }

  async function readQueue() {
    const response = await resolveStub().fetch(DURABLE_JOBS_URL);
    const record = await response.json().catch(() => null);
    if (!response.ok || !record || !Array.isArray(record.jobs) || !Number.isSafeInteger(record.version)) {
      throw new Error(record?.error || "Task Scheduler durável: fila persistente indisponível.");
    }
    return record;
  }

  async function mutate(buildBody) {
    let lastConflict = null;
    for (let attempt = 0; attempt < MAX_OPTIMISTIC_ATTEMPTS; attempt++) {
      const queue = await readQueue();
      const { method, body, selectJob } = buildBody(queue);
      const response = await resolveStub().fetch(DURABLE_JOBS_URL, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: queue.version, ...body }),
      });
      const record = await response.json().catch(() => null);
      if (response.ok && record && Array.isArray(record.jobs)) {
        return { ok: true, record, job: toSchedulerJob(selectJob(record, queue)) };
      }
      const isVersionConflict = response.status === 409 && Number.isSafeInteger(record?.version) &&
        !record?.existingJobId;
      if (!isVersionConflict) {
        return {
          ok: false,
          status: response.status,
          error: record?.error || "Task Scheduler durável: operação rejeitada pela fila persistente.",
          existingJobId: record?.existingJobId || null,
        };
      }
      lastConflict = record;
    }
    return {
      ok: false,
      status: 409,
      error: lastConflict?.error || "Task Scheduler durável: conflito de versão persistente na fila.",
    };
  }

  async function transition(id, patch) {
    if (typeof id !== "string" || !id) return { ok: false, error: "Tarefa não encontrada." };
    const result = await mutate(() => ({
      method: "PATCH",
      body: { id, ...patch },
      selectJob: record => record.jobs.find(job => job.id === id),
    }));
    return result.ok ? { ok: true, job: result.job } : { ok: false, error: result.error };
  }

  const scheduler = {
    contract: TASK_SCHEDULER_CONTRACT,
    version: TASK_SCHEDULER_VERSION,
    durable: true,
    async schedule(options = {}) {
      const task = validateScheduleInput(options, now);
      if (task.intervalMs !== null) {
        throw new TypeError("Task Scheduler durável: intervalMs recorrente usa o armazenamento de schedules do NashMemory; esta fila agenda execuções únicas com runAt.");
      }
      // A generated key makes optimistic-concurrency retries idempotent.
      // Callers that retry schedule() themselves should pass their own key.
      const idempotencyKey = task.idempotencyKey || crypto.randomUUID();
      const result = await mutate(queue => {
        const beforeIds = new Set(queue.jobs.map(job => job.id));
        return {
          method: "POST",
          body: { task: { ...task, idempotencyKey } },
          selectJob: record => record.existingJobId
            ? record.jobs.find(job => job.id === record.existingJobId)
            : record.jobs.find(job => !beforeIds.has(job.id)) || record.jobs.at(-1),
        };
      });
      if (!result.ok) throw new Error(result.error);
      return result.job;
    },
    async list() {
      const queue = await readQueue();
      return queue.jobs.map(toSchedulerJob);
    },
    async get(id) {
      const queue = await readQueue();
      return toSchedulerJob(queue.jobs.find(job => job.id === id));
    },
    cancel(id) {
      return transition(id, { action: "cancel" });
    },
    pause(id) {
      return transition(id, { action: "pause" });
    },
    resume(id) {
      return transition(id, { action: "resume" });
    },
    fail(id, error = "Execução falhou.") {
      return transition(id, { status: "failed", error: String(error || "Execução falhou.").slice(0, 500) });
    },
    retry(id) {
      return transition(id, { action: "retry_scheduled" });
    },
    async due(at = now()) {
      const jobs = await scheduler.list();
      return jobs.filter(job => job.status === "queued"
        ? Date.parse(job.runAt) <= at
        : isDurableTaskRetryDue(job, at));
    },
  };

  assertTaskScheduler(scheduler);
  return scheduler;
}
