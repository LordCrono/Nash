/* NASH90s F4 — Contract 7: Task Scheduler.
 *
 * The Task Scheduler owns durable-ish job lifecycle: schedule, list, get,
 * cancel, pause, resume, retry and "what is due now". State transitions and
 * retry timing reuse the existing policy in src/durable-task-policy.js
 * (transitionDurableTask, buildRetrySchedule, isDurableTaskRetryDue,
 * buildTaskFingerprint) instead of duplicating the rules. This provider
 * keeps jobs in memory; the Durable Object queue in src/memory.js
 * (NashMemory jobs) is the production backend and a follow-up adapter.
 *
 * Contract (TASK_SCHEDULER_CONTRACT):
 *   schedule({ title, input, runAt?, intervalMs?, permissions? }) -> Promise<job>
 *     title ≤ 120 chars, input ≤ 2000 chars (same limits as tasks.manage).
 *     runAt: ISO date for a one-off run (default: now). intervalMs: repeat.
 *   list() -> job[] (insertion order, without internal fields leaking)
 *   get(id) -> job | null
 *   cancel(id) / pause(id) / resume(id) -> { ok, job? , error? }
 *   fail(id, error) -> { ok, job?, error? } — records an execution failure
 *     (the runtime calls this when a job's execution fails); only a failed
 *     job can be retried.
 *   retry(id) -> { ok, job?, error? } — re-queues a failed/blocked job
 *     with the next retry delay from the durable-task policy.
 *   due(now = Date.now()) -> job[] — queued jobs whose runAt passed, plus
 *     retrying jobs whose retry time arrived.
 *   Jobs are plain records: { id, title, input, fingerprint, status,
 *     runAt, intervalMs, retryCount, nextAttemptAt, createdAt, updatedAt }.
 */

import { assertContract } from "./contracts.js";
import {
  buildRetrySchedule, buildTaskFingerprint, isDurableTaskRetryDue,
  transitionDurableTask,
} from "../durable-task-policy.js";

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
