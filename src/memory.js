import { redactSecrets, inspectRepository, evaluateStudyReport } from "./evolver.js";
import { callExternalProvider } from "./inference.js";
import { NASH_PERSONALITY_PROMPT } from "./personality.js";
import { runBackgroundAgentJob } from "./background-agent.js";
import { hasMissionEvidence } from "./mission-sequencer.js";
import { ownsBackgroundLease } from "./background-lease.js";
import { buildStableFingerprint, buildTaskFingerprint, buildToolFingerprint, classifyDurableTaskFailure, buildRetrySchedule, isDurableTaskRetryDue, transitionDurableTask } from "./durable-task-policy.js";
import { createDurableWorkLedgerRecord, isDurableWorkLedgerRecordShape, MAX_DURABLE_WORK_LEDGER_RECORDS, MAX_DURABLE_WORK_LEDGER_RESULT_BYTES } from "./durable-work-ledger.js";
import { normalizeBackgroundPermissions } from "./background-permissions.js";
const MEMORY_KEY = "nash:owner-memory:v1";
const STUDY_KEY = "nash:study-journal:v1";
const JOBS_KEY = "nash:durable-jobs:v1";
const JOB_AUDIT_HEAD_KEY = "nash:durable-job-audit:v1:head";
const JOB_AUDIT_EVENT_PREFIX = "nash:durable-job-audit:v1:event:";
const MAX_DURABLE_JOB_AUDIT_EVENTS = 5000;
const SCHEDULES_KEY = "nash:recurring-schedules:v1";
const NOTIFICATIONS_KEY = "nash:notifications:v1";
const MAX_SCHEDULES = 30;
const MIN_SCHEDULE_INTERVAL_MS = 15 * 60 * 1000;
const MAX_SCHEDULE_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const CONVERSATION_KEY = "nash:conversation-archive:v1";
const CHAT_INDEX_KEY = "nash:chats:index:v1";
const chatRecordKey = id => "nash:chat:v1:" + id;
const GOOGLE_TOKEN_KEY = "nash:google-refresh-token:v1";
const TOOL_RUNS_KEY = "nash:tool-runs:v1";
const WORK_LEDGER_KEY = "nash:durable-work-ledger:v1";
const TOOL_RUN_LEASES_KEY = "nash:tool-run-leases:v1";
const MAX_TOOL_RUN_LEASE_MS = 5 * 60 * 1000;
const AUTONOMY_KEY = "nash:background-evolution:v1";
const PASSWORD_KEY = "nash:owner-password:v1";
const AUTONOMY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const emptyAutonomy = () => ({ enabled: false, intervalMs: AUTONOMY_INTERVAL_MS, version: 0, status: "disabled", nextRunAt: null, lastStartedAt: null, lastCompletedAt: null, lastError: null, lastEvaluation: null });
const MAX_TOOL_RUNS = 100;
const CONVERSATION_PAGE_SIZE = 20;
const conversationPageKey = index => CONVERSATION_KEY + ":page:" + index;
const MAX_JOBS = 50;
const JOB_STATUSES = new Set(["queued", "running", "checkpointed", "retrying", "paused", "blocked", "completed", "failed", "cancelled"]);
const JOB_TRANSITIONS = {
  queued: new Set(["running", "paused", "blocked", "cancelled", "failed"]),
  running: new Set(["checkpointed", "retrying", "paused", "blocked", "completed", "failed", "cancelled"]),
  checkpointed: new Set(["running", "retrying", "paused", "blocked", "cancelled", "failed"]),
  retrying: new Set(["running", "paused", "blocked", "failed", "cancelled"]),
  paused: new Set(["queued", "cancelled"]),
  blocked: new Set(["queued", "cancelled"]),
  failed: new Set(["queued", "retrying", "cancelled"]),
  completed: new Set(),
  cancelled: new Set(),
};
const MAX_STUDY_ENTRIES = 30;
const MAX_STUDY_ENTRY_CHARS = 6000;
const MAX_MEMORY_CHARS = 8000;
const MAX_BODY_BYTES = 34000;
const MAX_BACKUP_BYTES = 1500000;
const BACKUP_FORMAT = "nash-backup";
const BACKUP_VERSION = 1;
const DURABLE_SHA256_FINGERPRINT = /^sha256:[a-f0-9]{64}$/;

function isBackupStorageKey(key) {
  return key === MEMORY_KEY || key === STUDY_KEY || key === JOBS_KEY || key === SCHEDULES_KEY ||
    key === NOTIFICATIONS_KEY || key === CONVERSATION_KEY || key === CHAT_INDEX_KEY ||
    key === TOOL_RUNS_KEY || key === WORK_LEDGER_KEY || key === AUTONOMY_KEY ||
    /^nash:conversation-archive:v1:page:\d+$/.test(key) ||
    /^nash:chat:v1:[a-f0-9-]{16,64}$/i.test(key);
}

function isPlainRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

const DURABLE_JOB_AUDIT_HASH = /^sha256:[a-f0-9]{64}$/;
const DURABLE_JOB_AUDIT_EVENTS = new Set([
  "task_queued", "task_started", "task_reclaimed", "step_started", "step_completed",
  "step_reused", "step_failed", "result_checkpointed", "task_completed",
  "task_retry_scheduled", "task_blocked", "task_failed", "task_paused",
  "task_resumed", "task_retry_requested", "task_cancelled",
]);
const DURABLE_JOB_AUDIT_STAGES = new Set([
  "started", "tool_started", "tool_finished", "tool_reused", "result_ready",
  "completed", "retry_scheduled", "blocked", "failed", "paused",
  "resume_requested", "cancelled",
]);
const durableJobAuditEventKey = sequence =>
  JOB_AUDIT_EVENT_PREFIX + String(sequence).padStart(16, "0");
const emptyDurableJobAuditHead = () => ({
  version: 1,
  nextSequence: 1,
  retainedFromSequence: 1,
  headHash: null,
  updatedAt: null,
});

function isDurableJobAuditHead(value) {
  if (!isPlainRecord(value) || value.version !== 1 ||
      !Number.isSafeInteger(value.nextSequence) || value.nextSequence < 1 ||
      !Number.isSafeInteger(value.retainedFromSequence) || value.retainedFromSequence < 1 ||
      value.retainedFromSequence > value.nextSequence) return false;
  if (value.nextSequence === 1) return value.retainedFromSequence === 1 && value.headHash === null;
  return value.retainedFromSequence <= value.nextSequence - 1 &&
    DURABLE_JOB_AUDIT_HASH.test(value.headHash || "");
}

function durableJobAuditHashInput(event) {
  const { hash, ...body } = event;
  return { kind: "nash-durable-job-audit-event-v1", ...body };
}

function isDurableJobAuditEvent(value, sequence) {
  const failure = value?.failureKind && value?.failureReason
    ? normalizeDurableFailure({ kind: value.failureKind, reason: value.failureReason })
    : null;
  return isPlainRecord(value) && value.version === 1 && value.sequence === sequence &&
    typeof value.id === "string" && value.id.length <= 64 &&
    typeof value.jobId === "string" && value.jobId.length > 0 && value.jobId.length <= 128 &&
    typeof value.missionId === "string" && value.missionId.length > 0 && value.missionId.length <= 128 &&
    DURABLE_JOB_AUDIT_EVENTS.has(value.event) &&
    ["user", "scheduler", "executor"].includes(value.actor) &&
    (value.fromStatus === null || JOB_STATUSES.has(value.fromStatus)) &&
    (value.toStatus === null || JOB_STATUSES.has(value.toStatus)) &&
    (value.stage === null || DURABLE_JOB_AUDIT_STAGES.has(value.stage)) &&
    (value.stepId === null || (typeof value.stepId === "string" && /^step-[1-8]$/.test(value.stepId))) &&
    (value.toolId === null || (typeof value.toolId === "string" && /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(value.toolId))) &&
    Number.isSafeInteger(value.attempt) && value.attempt >= 0 &&
    Number.isSafeInteger(value.retryCount) && value.retryCount >= 0 &&
    ((value.failureKind === null && value.failureReason === null) || Boolean(failure)) &&
    (value.resultHash === null || DURABLE_JOB_AUDIT_HASH.test(value.resultHash)) &&
    typeof value.occurredAt === "string" && Number.isFinite(Date.parse(value.occurredAt)) &&
    (value.previousHash === null || DURABLE_JOB_AUDIT_HASH.test(value.previousHash)) &&
    DURABLE_JOB_AUDIT_HASH.test(value.hash || "");
}

async function appendDurableJobAuditEvent(transaction, input) {
  const storedHead = await transaction.get(JOB_AUDIT_HEAD_KEY);
  if (!storedHead) {
    const existingEvents = await transaction.list({ prefix: JOB_AUDIT_EVENT_PREFIX, limit: 1 });
    if (existingEvents?.size) {
      throw new Error("NASH_DURABLE_AUDIT_CORRUPT: registros de auditoria existem sem cabeçalho.");
    }
  }
  const head = storedHead || emptyDurableJobAuditHead();
  if (!isDurableJobAuditHead(head)) {
    throw new Error("NASH_DURABLE_AUDIT_CORRUPT: cabeçalho do histórico de missões inválido.");
  }

  const previousSequence = head.nextSequence - 1;
  if (previousSequence > 0) {
    const previous = await transaction.get(durableJobAuditEventKey(previousSequence));
    if (!isDurableJobAuditEvent(previous, previousSequence) ||
        previous.hash !== head.headHash ||
        await buildStableFingerprint(durableJobAuditHashInput(previous)) !== previous.hash) {
      throw new Error("NASH_DURABLE_AUDIT_CORRUPT: cadeia de auditoria inconsistente; alteração de estado bloqueada.");
    }
  } else if (head.headHash !== null) {
    throw new Error("NASH_DURABLE_AUDIT_CORRUPT: raiz da cadeia de auditoria inválida.");
  }

  const job = isPlainRecord(input?.job) ? input.job : {};
  const jobId = typeof job.id === "string" ? job.id : input?.jobId;
  const missionId = typeof job.missionId === "string" ? job.missionId : jobId;
  const event = input?.event;
  const actor = input?.actor || "executor";
  if (typeof jobId !== "string" || !jobId.trim() || jobId.length > 128 ||
      typeof missionId !== "string" || !missionId.trim() || missionId.length > 128 ||
      !DURABLE_JOB_AUDIT_EVENTS.has(event) ||
      !["user", "scheduler", "executor"].includes(actor)) {
    throw new Error("NASH_DURABLE_AUDIT_INVALID: evento de auditoria fora do contrato.");
  }

  const failure = normalizeDurableFailure(input.failure);
  const sequence = head.nextSequence;
  const payload = {
    version: 1,
    sequence,
    id: crypto.randomUUID(),
    jobId,
    missionId,
    event,
    actor,
    fromStatus: JOB_STATUSES.has(input.fromStatus) ? input.fromStatus : null,
    toStatus: JOB_STATUSES.has(input.toStatus) ? input.toStatus : null,
    stage: DURABLE_JOB_AUDIT_STAGES.has(input.stage) ? input.stage : null,
    stepId: typeof input.stepId === "string" && /^step-[1-8]$/.test(input.stepId) ? input.stepId : null,
    toolId: typeof input.toolId === "string" && /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(input.toolId) ? input.toolId : null,
    attempt: Number.isSafeInteger(input.attempt) && input.attempt >= 0 ? input.attempt : 0,
    retryCount: Number.isSafeInteger(input.retryCount) && input.retryCount >= 0 ? input.retryCount : 0,
    failureKind: failure?.kind || null,
    failureReason: failure?.reason || null,
    resultHash: DURABLE_JOB_AUDIT_HASH.test(input.resultHash || "") ? input.resultHash : null,
    occurredAt: new Date().toISOString(),
    previousHash: head.headHash,
  };
  const hash = await buildStableFingerprint(durableJobAuditHashInput(payload));
  const entry = { ...payload, hash };
  await transaction.put(durableJobAuditEventKey(sequence), entry);

  const nextSequence = sequence + 1;
  const retainedFromSequence = Math.max(1, nextSequence - MAX_DURABLE_JOB_AUDIT_EVENTS);
  if (sequence > MAX_DURABLE_JOB_AUDIT_EVENTS) {
    await transaction.delete(durableJobAuditEventKey(sequence - MAX_DURABLE_JOB_AUDIT_EVENTS));
  }
  await transaction.put(JOB_AUDIT_HEAD_KEY, {
    version: 1,
    nextSequence,
    retainedFromSequence,
    headHash: hash,
    updatedAt: payload.occurredAt,
  });
  return entry;
}

async function readDurableJobAudit(storage, limit = 100, before = null) {
  return storage.transaction(async transaction => {
    const storedHead = await transaction.get(JOB_AUDIT_HEAD_KEY);
    if (!storedHead) {
      const existingEvents = await transaction.list({ prefix: JOB_AUDIT_EVENT_PREFIX, limit: 1 });
      const hasOrphanedEvents = Boolean(existingEvents?.size);
      if (!hasOrphanedEvents && before !== null && before > 1) return { invalidCursor: true };
      return {
        version: 1,
        nextSequence: 1,
        retainedFromSequence: 1,
        headHash: null,
        nextBeforeSequence: null,
        events: [],
        integrity: {
          valid: !hasOrphanedEvents,
          scope: "page",
          reason: hasOrphanedEvents ? "missing_head" : null,
        },
      };
    }
    const head = storedHead;
    if (!isDurableJobAuditHead(head)) {
      return {
        version: 1, events: [],
        integrity: { valid: false, scope: "page", reason: "invalid_head" },
      };
    }
    if (before !== null && before > head.nextSequence) return { invalidCursor: true };

    const lastSequence = head.nextSequence - 1;
    const endSequence = before === null ? lastSequence : Math.min(lastSequence, before - 1);
    if (endSequence < head.retainedFromSequence) {
      return {
        version: 1,
        nextSequence: head.nextSequence,
        retainedFromSequence: head.retainedFromSequence,
        headHash: head.headHash,
        nextBeforeSequence: null,
        events: [],
        integrity: {
          valid: true,
          scope: "page",
          reason: endSequence < 0 ? null : "cursor_before_retention",
          checkedFromSequence: null,
          checkedToSequence: null,
        },
      };
    }

    const firstSequence = Math.max(head.retainedFromSequence, endSequence - limit + 1);
    const events = [];
    let previousHash = null;
    let valid = true;
    for (let sequence = firstSequence; sequence <= endSequence; sequence += 1) {
      const entry = await transaction.get(durableJobAuditEventKey(sequence));
      if (!isDurableJobAuditEvent(entry, sequence)) { valid = false; break; }
      if (sequence === firstSequence) {
        if (sequence === 1 ? entry.previousHash !== null : !DURABLE_JOB_AUDIT_HASH.test(entry.previousHash || "")) {
          valid = false;
          break;
        }
      } else if (entry.previousHash !== previousHash) {
        valid = false;
        break;
      }
      const expectedHash = await buildStableFingerprint(durableJobAuditHashInput(entry));
      if (expectedHash !== entry.hash) { valid = false; break; }
      events.push(entry);
      previousHash = entry.hash;
    }
    if (events.length !== endSequence - firstSequence + 1) valid = false;
    if (valid && endSequence === lastSequence && previousHash !== head.headHash) valid = false;

    const safeEvents = valid ? events.map(entry => ({
      sequence: entry.sequence,
      id: entry.id,
      jobId: entry.jobId,
      missionId: entry.missionId,
      event: entry.event,
      actor: entry.actor,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      stage: entry.stage,
      stepId: entry.stepId,
      toolId: entry.toolId,
      attempt: entry.attempt,
      retryCount: entry.retryCount,
      failureKind: entry.failureKind,
      failureReason: entry.failureReason,
      resultHash: entry.resultHash,
      occurredAt: entry.occurredAt,
      previousHash: entry.previousHash,
      hash: entry.hash,
    })) : [];

    return {
      version: 1,
      nextSequence: head.nextSequence,
      retainedFromSequence: head.retainedFromSequence,
      headHash: head.headHash,
      nextBeforeSequence: firstSequence > head.retainedFromSequence ? firstSequence : null,
      events: safeEvents,
      integrity: {
        valid,
        scope: "page",
        checkedFromSequence: firstSequence,
        checkedToSequence: endSequence,
      },
    };
  });
}


function validateBackupRecordValue(key, value) {
  const validMessage = item => isPlainRecord(item) &&
    ["user", "assistant"].includes(item.role) &&
    typeof item.content === "string" && item.content.trim().length > 0 &&
    item.content.length <= 4000;
  // Conversation pages are arrays, so validate them before the record-only cases.
  if (key.startsWith(CONVERSATION_KEY + ":page:")) {
    return /^nash:conversation-archive:v1:page:\d+$/.test(key) &&
      Array.isArray(value) && value.length <= CONVERSATION_PAGE_SIZE && value.every(validMessage);
  }
  if (!isPlainRecord(value)) return false;
  const validVersion = Number.isSafeInteger(value.version) && value.version >= 0;
  if (key === MEMORY_KEY) {
    return typeof value.content === "string" && value.content.length <= MAX_MEMORY_CHARS && validVersion;
  }
  if (key === JOBS_KEY) {
    return Array.isArray(value.jobs) && value.jobs.length <= MAX_JOBS && validVersion &&
      value.jobs.every(item => isPlainRecord(item) && typeof item.id === "string" && JOB_STATUSES.has(item.status) &&
      (item.permissions === undefined || normalizeBackgroundPermissions(item.permissions) !== null) &&
      (item.paidInferenceConsent === undefined || typeof item.paidInferenceConsent === "boolean"));
  }
  if (key === SCHEDULES_KEY) {
    return Array.isArray(value.schedules) && value.schedules.length <= MAX_SCHEDULES && validVersion &&
      value.schedules.every(item => isPlainRecord(item) && typeof item.id === "string" &&
        typeof item.title === "string" && typeof item.input === "string" &&
        Number.isSafeInteger(item.intervalMs) && item.intervalMs >= MIN_SCHEDULE_INTERVAL_MS &&
        item.intervalMs <= MAX_SCHEDULE_INTERVAL_MS && typeof item.enabled === "boolean" &&
        (item.permissions === undefined || normalizeBackgroundPermissions(item.permissions) !== null) &&
        (item.paidInferenceConsent === undefined || typeof item.paidInferenceConsent === "boolean"));
  }
  if (key === WORK_LEDGER_KEY) return Array.isArray(value.records) && value.records.length <= MAX_DURABLE_WORK_LEDGER_RECORDS &&
    validVersion && value.records.every(isDurableWorkLedgerRecordShape);
  if (key === AUTONOMY_KEY) return typeof value.enabled === "boolean" && validVersion;
  if (key === STUDY_KEY) {
    return Array.isArray(value.entries) && value.entries.length <= MAX_STUDY_ENTRIES && validVersion &&
      value.entries.every(item => isPlainRecord(item) && typeof item.title === "string" &&
        typeof item.content === "string" && item.content.length <= MAX_STUDY_ENTRY_CHARS);
  }
  if (key === NOTIFICATIONS_KEY) {
    return Array.isArray(value.items) && value.items.length <= 100 && validVersion &&
      value.items.every(item => isPlainRecord(item) && typeof item.id === "string" && typeof item.read === "boolean");
  }
  if (key === CONVERSATION_KEY) {
    if (!validVersion) return false;
    if (Array.isArray(value.messages)) return value.messages.length <= 100000 && value.messages.every(validMessage);
    return Number.isSafeInteger(value.messageCount) && value.messageCount >= 0;
  }
  if (key === CHAT_INDEX_KEY) {
    return Array.isArray(value.chats) && value.chats.length <= 60 &&
      value.chats.every(item => isPlainRecord(item) && typeof item.id === "string" &&
        /^[a-f0-9-]{16,64}$/i.test(item.id) && typeof item.title === "string" &&
        item.title.trim().length > 0 && item.title.length <= 48 &&
        typeof item.updatedAt === "string" && Number.isFinite(Date.parse(item.updatedAt)) &&
        Number.isSafeInteger(item.messageCount) && item.messageCount >= 0 && item.messageCount <= 200);
  }
  if (key.startsWith("nash:chat:v1:")) {
    const id = key.slice("nash:chat:v1:".length);
    return value.id === id && /^[a-f0-9-]{16,64}$/i.test(id) &&
      typeof value.title === "string" && value.title.trim().length > 0 &&
      value.title.length <= 48 && Array.isArray(value.messages) && value.messages.length <= 200 &&
      value.messages.every(validMessage) && typeof value.updatedAt === "string" &&
      Number.isFinite(Date.parse(value.updatedAt));
  }
  if (key === TOOL_RUNS_KEY) {
    const allowedStatuses = new Set(["running", "pending", "completed", "failed", "invalid", "unsupported"]);
    return Array.isArray(value.runs) && value.runs.length <= MAX_TOOL_RUNS && validVersion &&
      value.runs.every(item => isPlainRecord(item) && typeof item.runId === "string" &&
        /^[a-f0-9-]{16,64}$/i.test(item.runId) && typeof item.toolId === "string" &&
        allowedStatuses.has(item.status) && JSON.stringify(item).length <= 8000);
  }
  return true;
}

async function backupChecksum(records) {
  const canonical = JSON.stringify([...records].sort((a, b) => a.key.localeCompare(b.key)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const emptyRecord = () => ({ content: "", version: 0, updatedAt: null });

const DURABLE_FAILURE_REASONS = Object.freeze({
  blocked: new Set(["authorization", "quota", "configuration", "paid_inference_consent"]),
  transient: new Set(["temporary_provider_or_network_failure"]),
  lease_lost: new Set(["lease_replaced"]),
  unverified: new Set(["execution_unverified"]),
  permanent: new Set(["non_retryable_execution_failure", "external_executor_failed"]),
});

function normalizeDurableFailure(value) {
  if (!isPlainRecord(value) || typeof value.kind !== "string" || typeof value.reason !== "string") return null;
  const allowedReasons = Object.prototype.hasOwnProperty.call(DURABLE_FAILURE_REASONS, value.kind)
    ? DURABLE_FAILURE_REASONS[value.kind]
    : null;
  return allowedReasons?.has(value.reason)
    ? { kind: value.kind, reason: value.reason }
    : null;
}

function durableFailureToError(value) {
  const failure = normalizeDurableFailure(value);
  if (!failure) {
    return new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: checkpoint de falha sem classificação íntegra; replay recusado.");
  }
  if (failure.kind === "blocked") {
    return new Error("NASH_BACKGROUND_BLOCKED_" + failure.reason.toUpperCase() + ": falha recuperada do checkpoint durável.");
  }
  if (failure.kind === "transient") {
    return Object.assign(
      new Error("NASH_BACKGROUND_TRANSIENT: falha transitória recuperada do checkpoint durável."),
      { status: 503, retryable: true }
    );
  }
  if (failure.kind === "lease_lost") {
    return new Error("NASH_BACKGROUND_LEASE_LOST: checkpoint pertence a uma execução substituída.");
  }
  if (failure.kind === "unverified") {
    return new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: falha sem evidência verificável recuperada do checkpoint.");
  }
  return new Error("NASH_BACKGROUND_PERMANENT: falha permanente recuperada do checkpoint durável.");
}

function summarizeLedgerCheckpointSteps(steps) {
  return (Array.isArray(steps) ? steps : []).slice(0, 8).map(step => {
    const summary = {
      stepId: typeof step?.stepId === "string" ? step.stepId : null,
      toolId: typeof step?.toolId === "string" ? step.toolId : null,
      status: typeof step?.status === "string" ? step.status : "unknown",
      inputFingerprint: typeof step?.inputFingerprint === "string" ? step.inputFingerprint : null,
      resultHash: typeof step?.resultHash === "string" ? step.resultHash : null,
      ledgerReused: step?.ledgerReused === true,
      sourceMissionId: typeof step?.sourceMissionId === "string" ? step.sourceMissionId : null,
      sourceStepId: typeof step?.sourceStepId === "string" ? step.sourceStepId : null,
    };
    const failure = normalizeDurableFailure(step?.failure);
    if (failure) summary.failure = failure;
    return summary;
  });
}

async function hasCompleteDurableStepEvidence({ missionId, steps, completedResults, cursor }) {
  if (typeof missionId !== "string" || !missionId.trim() ||
      !Array.isArray(steps) || steps.length > 8 ||
      !Array.isArray(completedResults) || completedResults.length !== steps.length ||
      !Number.isSafeInteger(cursor) || cursor !== steps.length) return false;

  const stepIds = new Set();
  const fingerprints = new Set();
  for (const step of steps) {
    if (!isPlainRecord(step) || typeof step.stepId !== "string" || !step.stepId.trim() ||
        typeof step.toolId !== "string" || !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(step.toolId) ||
        step.status !== "completed" ||
        !DURABLE_SHA256_FINGERPRINT.test(step.inputFingerprint || "") ||
        !DURABLE_SHA256_FINGERPRINT.test(step.resultHash || "") ||
        stepIds.has(step.stepId) || fingerprints.has(step.inputFingerprint)) return false;

    stepIds.add(step.stepId);
    fingerprints.add(step.inputFingerprint);
    const matches = completedResults.filter(item => isPlainRecord(item) &&
      item.stepId === step.stepId && item.toolId === step.toolId &&
      item.inputFingerprint === step.inputFingerprint);
    if (matches.length !== 1) return false;

    const evidence = matches[0];
    if (evidence.verified !== true || evidence.resultHash !== step.resultHash ||
        !hasMissionEvidence(evidence.result) ||
        await buildStableFingerprint(evidence.result) !== step.resultHash) return false;

    if (step.ledgerReused === true) {
      if (evidence.ledgerReused !== true ||
          typeof step.sourceMissionId !== "string" || !step.sourceMissionId ||
          typeof step.sourceStepId !== "string" || !step.sourceStepId ||
          evidence.sourceMissionId !== step.sourceMissionId ||
          evidence.sourceStepId !== step.sourceStepId) return false;
    } else if (evidence.ledgerReused === true) {
      return false;
    }
  }
  return true;
}

async function isValidResultReadyCheckpoint(checkpoint, expectedMissionId) {
  if (!isPlainRecord(checkpoint) || checkpoint.stage !== "result_ready" || checkpoint.truncated === true) return false;
  if (typeof expectedMissionId !== "string" || !expectedMissionId.trim() ||
      checkpoint.missionId !== expectedMissionId ||
      typeof checkpoint.result !== "string" || !checkpoint.result.trim() ||
      new TextEncoder().encode(checkpoint.result).byteLength > 6000 ||
      !hasMissionEvidence(checkpoint.result) ||
      !DURABLE_SHA256_FINGERPRINT.test(checkpoint.resultHash || "")) return false;

  const expectedResultHash = await buildStableFingerprint({
    missionId: expectedMissionId,
    result: checkpoint.result,
  });
  if (checkpoint.resultHash !== expectedResultHash) return false;

  return hasCompleteDurableStepEvidence({
    missionId: expectedMissionId,
    steps: checkpoint.steps,
    completedResults: checkpoint.completedResults,
    cursor: checkpoint.cursor,
  });
}

async function isValidResultReadyJob(job) {
  if (!isPlainRecord(job)) return false;
  const missionId = job.missionId || job.id;
  if (!(await isValidResultReadyCheckpoint(job.checkpoint, missionId))) return false;

  const summarizedSteps = summarizeLedgerCheckpointSteps(job.steps);
  if (JSON.stringify(summarizedSteps) !== JSON.stringify(job.checkpoint.steps) ||
      !Array.isArray(job.completedResults) ||
      JSON.stringify(job.completedResults) !== JSON.stringify(job.checkpoint.completedResults)) return false;

  return hasCompleteDurableStepEvidence({
    missionId,
    steps: summarizedSteps,
    completedResults: job.completedResults,
    cursor: job.cursor,
  });
}

function ledgerReuseCheckpointMetadata(steps) {
  const reused = steps.filter(step => step.ledgerReused === true);
  const latest = reused[reused.length - 1] || null;
  return {
    ledgerReused: reused.length > 0,
    ledgerReuseSources: reused.map(step => ({
      stepId: step.stepId,
      toolId: step.toolId,
      inputFingerprint: step.inputFingerprint,
      sourceMissionId: step.sourceMissionId,
      sourceStepId: step.sourceStepId,
    })),
    sourceMissionId: latest?.sourceMissionId || null,
    sourceStepId: latest?.sourceStepId || null,
  };
}

export class NashMemory {
  constructor(ctx, env, dependencies = {}) {
    this.ctx = ctx;
    this.env = env;
    this.runBackgroundAgentJob = dependencies.runBackgroundAgentJob || runBackgroundAgentJob;
  }

  async enqueueDueSchedules() {
    const now = Date.now();
    await this.ctx.storage.transaction(async transaction => {
      const schedulesRecord = await transaction.get(SCHEDULES_KEY) || { schedules: [], version: 0, updatedAt: null };
      const jobsRecord = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
      let changed = false;
      let jobs = [...jobsRecord.jobs];
      const schedules = [];
      for (const schedule of schedulesRecord.schedules) {
        if (!schedule.enabled || Date.parse(schedule.nextRunAt) > now) {
          schedules.push(schedule);
          continue;
        }
        if (jobs.length >= MAX_JOBS) {
          const terminal = jobs.filter(item => ["completed", "failed", "cancelled"].includes(item.status));
          const removeCount = Math.min(terminal.length, jobs.length - MAX_JOBS + 1);
          const removeIds = new Set(terminal.slice(0, removeCount).map(item => item.id));
          jobs = jobs.filter(item => !removeIds.has(item.id));
        }
        if (jobs.length >= MAX_JOBS) {
          schedules.push({ ...schedule, status: "capacity_blocked",
            nextRunAt: new Date(now + schedule.intervalMs).toISOString(), updatedAt: new Date(now).toISOString() });
          continue;
        }
        const permissions = normalizeBackgroundPermissions(schedule.permissions);
        if (permissions === null) {
          schedules.push({ ...schedule, enabled: false, status: "blocked_permissions",
            updatedAt: new Date(now).toISOString() });
          continue;
        }
        const scheduledFor = schedule.nextRunAt;
        const id = crypto.randomUUID();
        const createdAt = new Date(now).toISOString();
        const fingerprint = await buildTaskFingerprint({
          title: schedule.title,
          input: schedule.input,
          idempotencyKey: schedule.id + ":" + scheduledFor,
        });
        jobs.push({
          id,
          missionId: crypto.randomUUID(),
          fingerprint,
          title: schedule.title,
          input: schedule.input,
          permissions,
          paidInferenceConsent: schedule.paidInferenceConsent === true,
          scheduleId: schedule.id,
          status: "queued",
          steps: [],
          cursor: 0,
          completedResults: [],
          retryCount: 0,
          attempts: 0,
          checkpoint: null,
          nextAttemptAt: null,
          revision: typeof this.env.CF_VERSION_METADATA?.id === "string"
            ? this.env.CF_VERSION_METADATA.id
            : typeof this.env.NASH_BUILD_REVISION === "string" ? this.env.NASH_BUILD_REVISION : null,
          createdAt,
          updatedAt: createdAt,
        });
        await appendDurableJobAuditEvent(transaction, {
          job: jobs[jobs.length - 1], event: "task_queued", actor: "scheduler",
          fromStatus: null, toStatus: "queued",
        });
        changed = true;
        schedules.push({ ...schedule, status: "scheduled", runs: (schedule.runs || 0) + 1,
          lastRunAt: createdAt, nextRunAt: new Date(now + schedule.intervalMs).toISOString(), updatedAt: createdAt });
      }
      if (changed) {
        await transaction.put(JOBS_KEY, { jobs, version: jobsRecord.version + 1, updatedAt: new Date(now).toISOString() });
        await transaction.put(SCHEDULES_KEY, { schedules, version: schedulesRecord.version + 1, updatedAt: new Date(now).toISOString() });
      } else if (schedules.some((item, i) => item.status !== schedulesRecord.schedules[i]?.status)) {
        await transaction.put(SCHEDULES_KEY, { ...schedulesRecord, schedules, version: schedulesRecord.version + 1, updatedAt: new Date(now).toISOString() });
      }
    });
  }

  async scheduleNextAlarm() {
    const now = Date.now();
    const jobs = await this.ctx.storage.get(JOBS_KEY) || { jobs: [] };
    const schedules = await this.ctx.storage.get(SCHEDULES_KEY) || { schedules: [] };
    const autonomy = await this.ctx.storage.get(AUTONOMY_KEY) || emptyAutonomy();
    const activeLeases = jobs.jobs
      .filter(job => job.status === "running" && Number.isFinite(job.leaseUntil) && job.leaseUntil > now)
      .map(job => job.leaseUntil);
    if (activeLeases.length) {
      await this.ctx.storage.setAlarm(Math.max(now + 250, Math.min(...activeLeases)));
      return;
    }
    const taskExecutionPending = jobs.jobs.some(job =>
      ["queued", "running", "checkpointed", "retrying"].includes(job.status)
    );
    const candidates = [];
    for (const job of jobs.jobs) {
      if (["queued", "checkpointed"].includes(job.status)) candidates.push(now + 1000);
      else if (job.status === "retrying") {
        const parsedNextAttempt = typeof job.nextAttemptAt === "string" ? Date.parse(job.nextAttemptAt) : Number.NaN;
        const retryAt = Number.isFinite(job.retryAt) ? job.retryAt : Number.NaN;
        const next = Number.isFinite(parsedNextAttempt) ? parsedNextAttempt : retryAt;
        candidates.push(Number.isFinite(next) ? next : now + 1000);
      }
      else if (job.status === "running") candidates.push(Number.isFinite(job.leaseUntil) ? job.leaseUntil : now + 1000);
    }
    for (const item of schedules.schedules) if (item.enabled && Number.isFinite(Date.parse(item.nextRunAt))) candidates.push(Date.parse(item.nextRunAt));
    // Mission retries and queued work have priority over autonomous study.
    if (!taskExecutionPending && autonomy.enabled && Number.isFinite(Date.parse(autonomy.nextRunAt))) {
      candidates.push(Date.parse(autonomy.nextRunAt));
    }
    if (candidates.length) await this.ctx.storage.setAlarm(Math.max(now + 250, Math.min(...candidates)));
    else if (typeof this.ctx.storage.deleteAlarm === "function") await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    await this.enqueueDueSchedules();
    const current = await this.ctx.storage.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
    const now = Date.now();
    const active = current.jobs.find(job => job.status === "running" && Number.isFinite(job.leaseUntil) && job.leaseUntil > now);
    if (active) {
      await this.scheduleNextAlarm();
      return;
    }
    const expiredRunningIndex = current.jobs.findIndex(job =>
      job.status === "running" && (!Number.isFinite(job.leaseUntil) || job.leaseUntil <= now)
    );
    const index = expiredRunningIndex >= 0
      ? expiredRunningIndex
      : current.jobs.findIndex(job => ["queued", "checkpointed"].includes(job.status) || isDurableTaskRetryDue(job, now));
    if (index < 0) {
      const waitingRetry = current.jobs.some(item => item.status === "retrying");
      if (waitingRetry) {
        await this.scheduleNextAlarm();
        return;
      }
      await this.runAutonomousEvolution();
      await this.scheduleNextAlarm();
      return;
    }
    const job = current.jobs[index];
    // Fence every alarm attempt so an expired worker cannot overwrite a newer lease owner.
    const executionId = crypto.randomUUID();
    const started = await this.ctx.storage.transaction(async transaction => {
      const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
      const currentJob = record.jobs.find(item => item.id === job.id);
      const claimNow = Date.now();
      const activeOther = record.jobs.some(item => item.id !== job.id && item.status === "running" &&
        Number.isFinite(item.leaseUntil) && item.leaseUntil > claimNow);
      const expiredLease = currentJob?.status === "running" && (!Number.isFinite(currentJob.leaseUntil) || currentJob.leaseUntil <= claimNow);
      if (!currentJob || activeOther || (!["queued", "retrying", "checkpointed"].includes(currentJob.status) && !expiredLease)) return null;
      const jobs = record.jobs.map(item => item.id === job.id ? {
        ...item,
        status: "running",
        missionId: item.missionId || item.id,
        steps: Array.isArray(item.steps) ? item.steps : [],
        cursor: Number.isSafeInteger(item.cursor) ? item.cursor : 0,
        completedResults: Array.isArray(item.completedResults) ? item.completedResults : [],
        retryCount: Number.isSafeInteger(item.retryCount) ? item.retryCount : 0,
        revision: item.revision || null,
        executionId,
        retryAt: null,
        nextAttemptAt: null,
        checkpoint: item.checkpoint?.stage === "result_ready" ||
          (item.checkpoint?.stage === "tool_finished" && item.checkpoint.status !== "completed")
          ? item.checkpoint
          : { stage: "started", resumed: Boolean(item.checkpoint), missionId: item.missionId || item.id, cursor: Number.isSafeInteger(item.cursor) ? item.cursor : 0, startedAt: new Date().toISOString() },
        leaseUntil: Date.now() + 120000,
        error: null,
        updatedAt: new Date().toISOString(),
      } : item);
      const next = { jobs, version: record.version + 1, updatedAt: new Date().toISOString() };
      await transaction.put(JOBS_KEY, next);
      const claimedJob = jobs.find(item => item.id === job.id);
      await appendDurableJobAuditEvent(transaction, {
        job: claimedJob,
        event: currentJob.status === "running" ? "task_reclaimed" : "task_started",
        actor: "executor",
        fromStatus: currentJob.status,
        toStatus: "running",
        stage: "started",
        attempt: claimedJob.attempts,
        retryCount: claimedJob.retryCount,
      });
      return claimedJob;
    });
    if (!started) { await this.scheduleNextAlarm(); return; }
    await this.ctx.storage.setAlarm(started.leaseUntil);

    try {
      const savedToolFailure = started.checkpoint?.stage === "tool_finished" && started.checkpoint.status !== "completed";
      if (savedToolFailure) {
        throw durableFailureToError(started.checkpoint.failure);
      }
      const hasSavedResultReady = started.checkpoint?.stage === "result_ready";
      let result = hasSavedResultReady ? started.checkpoint.result : "";
      let resultHash = hasSavedResultReady ? started.checkpoint.resultHash : null;
      if (hasSavedResultReady && !(await isValidResultReadyJob(started))) {
        throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: checkpoint result_ready não contém etapas completas, evidências e hashes íntegros.");
      }
      if (!hasSavedResultReady) {
        const workLedgerRecord = await this.ctx.storage.get(WORK_LEDGER_KEY) || { records: [], version: 0, updatedAt: null };
        const execution = await this.runBackgroundAgentJob({
          input: started.input,
          env: this.env,
          completedResults: started.completedResults,
          workLedgerRecords: Array.isArray(workLedgerRecord.records) ? workLedgerRecord.records : [],
          revision: started.revision,
          cursor: started.cursor,
          permissions: started.permissions,
          paidInferenceConsent: started.paidInferenceConsent === true,
          onStep: async checkpoint => {
            const rawResult = checkpoint.result === undefined || checkpoint.result === null
              ? null
              : typeof checkpoint.result === "string" ? checkpoint.result : JSON.stringify(checkpoint.result);
            const redacted = rawResult === null ? null : redactSecrets(rawResult);
            const truncated = typeof redacted === "string" && new TextEncoder().encode(redacted).byteLength > MAX_DURABLE_WORK_LEDGER_RESULT_BYTES;
            let safeResult = null;
            if (redacted !== null && !truncated) {
              if (typeof checkpoint.result === "string") safeResult = redacted;
              else {
                try { safeResult = JSON.parse(redacted); } catch { safeResult = redacted; }
              }
            }
            const resultHash = safeResult === null ? null : await buildStableFingerprint(safeResult);
            let checkpointStepId = null;
            await this.ctx.storage.transaction(async transaction => {
              const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
              const currentJob = record.jobs.find(item => item.id === job.id);
              if (!currentJob || !ownsBackgroundLease(currentJob, executionId)) {
                throw new Error("NASH_BACKGROUND_LEASE_LOST: execução substituída; checkpoint antigo bloqueado.");
              }
              const steps = Array.isArray(currentJob.steps) ? [...currentJob.steps] : [];
              const completedResults = Array.isArray(currentJob.completedResults) ? [...currentJob.completedResults] : [];
              const fingerprint = typeof checkpoint.inputFingerprint === "string" ? checkpoint.inputFingerprint : null;
              let stepIndex = fingerprint ? steps.findIndex(item => item.inputFingerprint === fingerprint) : -1;
              if (checkpoint.stage === "tool_started" && stepIndex < 0) {
                stepIndex = steps.length;
                checkpointStepId = "step-" + (stepIndex + 1);
                steps.push({ stepId: checkpointStepId, toolId: checkpoint.toolId, inputFingerprint: fingerprint,
                  status: "running", startedAt: new Date().toISOString() });
              } else if (checkpoint.stage === "tool_started") {
                checkpointStepId = steps[stepIndex].stepId || "step-" + (stepIndex + 1);
                const resumedStep = { ...steps[stepIndex], toolId: checkpoint.toolId, inputFingerprint: fingerprint,
                  status: "running", resultHash: null, completedAt: null, startedAt: new Date().toISOString() };
                delete resumedStep.failure;
                steps[stepIndex] = resumedStep;
              } else if (stepIndex < 0) {
                stepIndex = steps.length;
                checkpointStepId = "step-" + (stepIndex + 1);
                steps.push({ stepId: checkpointStepId, toolId: checkpoint.toolId, inputFingerprint: fingerprint, status: "running" });
              } else {
                checkpointStepId = steps[stepIndex].stepId || "step-" + (stepIndex + 1);
              }
              if (["tool_finished", "tool_reused"].includes(checkpoint.stage)) {
                const failure = normalizeDurableFailure(checkpoint.failure);
                const step = { ...steps[stepIndex], toolId: checkpoint.toolId, inputFingerprint: fingerprint,
                  status: truncated ? "incomplete" : checkpoint.status,
                  resultHash, reused: checkpoint.reused === true,
                  ledgerReused: checkpoint.ledgerReused === true,
                  sourceMissionId: typeof checkpoint.sourceMissionId === "string" ? checkpoint.sourceMissionId : null,
                  sourceStepId: typeof checkpoint.sourceStepId === "string" ? checkpoint.sourceStepId : null,
                  completedAt: checkpoint.status === "completed" && !truncated ? new Date().toISOString() : null };
                if (failure) step.failure = failure;
                else delete step.failure;
                steps[stepIndex] = step;
                if (step.status === "completed" && safeResult !== null && fingerprint) {
                  const entry = { stepId: step.stepId, toolId: step.toolId, inputFingerprint: fingerprint,
                    result: safeResult, resultHash, verified: true, reused: checkpoint.reused === true,
                    ledgerReused: checkpoint.ledgerReused === true,
                    sourceMissionId: typeof checkpoint.sourceMissionId === "string" ? checkpoint.sourceMissionId : null,
                    sourceStepId: typeof checkpoint.sourceStepId === "string" ? checkpoint.sourceStepId : null,
                    completedAt: step.completedAt };
                  const existing = completedResults.findIndex(item => item.inputFingerprint === fingerprint);
                  if (existing >= 0) completedResults[existing] = entry;
                  else completedResults.push(entry);
                }
              }
              const cursor = steps.filter(item => item.status === "completed").length;
              const savedAt = new Date().toISOString();
              const jobs = record.jobs.map(item => item.id === job.id ? {
                ...item,
                steps,
                cursor,
                completedResults,
                checkpoint: {
                  stage: checkpoint.stage,
                  missionId: currentJob.missionId || currentJob.id,
                  stepId: checkpointStepId,
                  cursor,
                  inputFingerprint: fingerprint,
                  toolId: checkpoint.toolId,
                  status: truncated ? "incomplete" : checkpoint.status,
                  ...(normalizeDurableFailure(checkpoint.failure) ? { failure: normalizeDurableFailure(checkpoint.failure) } : {}),
                  ledgerReused: checkpoint.ledgerReused === true,
                  sourceMissionId: typeof checkpoint.sourceMissionId === "string" ? checkpoint.sourceMissionId : null,
                  sourceStepId: typeof checkpoint.sourceStepId === "string" ? checkpoint.sourceStepId : null,
                  result: truncated ? { __nashCheckpointTruncated: true } : safeResult,
                  resultHash,
                  truncated,
                  savedAt,
                },
                leaseUntil: Date.now() + 120000,
                updatedAt: savedAt,
              } : item);
              await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt: savedAt });
              const auditEvent = checkpoint.stage === "tool_started"
                ? "step_started"
                : checkpoint.stage === "tool_reused" || checkpoint.ledgerReused === true
                  ? "step_reused"
                  : checkpoint.status === "completed" && !truncated && safeResult !== null
                    ? "step_completed"
                    : "step_failed";
              await appendDurableJobAuditEvent(transaction, {
                job: currentJob,
                event: auditEvent,
                actor: "executor",
                fromStatus: currentJob.status,
                toStatus: currentJob.status,
                stage: checkpoint.stage,
                stepId: checkpointStepId,
                toolId: checkpoint.toolId,
                attempt: currentJob.attempts,
                retryCount: currentJob.retryCount,
                failure: checkpoint.failure,
                resultHash,
              });
              if (checkpoint.stage === "tool_finished" && checkpoint.status === "completed" && !truncated && safeResult !== null && resultHash) {
                const workRecord = createDurableWorkLedgerRecord({
                  fingerprint,
                  toolId: checkpoint.toolId,
                  revision: currentJob.revision,
                  missionId: currentJob.missionId || currentJob.id,
                  stepId: checkpointStepId,
                  result: safeResult,
                  resultHash,
                  completedAt: savedAt,
                });
                if (workRecord) {
                  const currentLedger = await transaction.get(WORK_LEDGER_KEY) || { records: [], version: 0, updatedAt: null };
                  const records = Array.isArray(currentLedger.records) ? currentLedger.records.filter(isDurableWorkLedgerRecordShape) : [];
                  const ledgerVersion = Number.isSafeInteger(currentLedger.version) && currentLedger.version >= 0 ? currentLedger.version : 0;
                  const existingIndex = records.findIndex(item => item.fingerprint === workRecord.fingerprint && item.revision === workRecord.revision);
                  if (existingIndex >= 0) records[existingIndex] = workRecord;
                  else records.push(workRecord);
                  await transaction.put(WORK_LEDGER_KEY, {
                    records: records.slice(-MAX_DURABLE_WORK_LEDGER_RECORDS),
                    version: ledgerVersion + 1,
                    updatedAt: savedAt,
                  });
                }
              }
            });
            await this.ctx.storage.setAlarm(Date.now() + 120000);
            if (truncated) throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: checkpoint evidence truncated.");
          },
        });
        if (!execution || execution.stopped !== "final" || !Array.isArray(execution.steps) ||
            execution.steps.length > 8 ||
            execution.steps.some(step => step?.status !== "completed" || step?.truncated === true || !hasMissionEvidence(step?.result))) {
          throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: há etapas pendentes, bloqueadas, falhas ou incompletas.");
        }
        const finalAnswer = typeof execution.answer === "string" ? redactSecrets(execution.answer) : "";
        if (!finalAnswer.trim()) throw new Error("O agente de tarefas não retornou um resultado textual válido.");
        if (new TextEncoder().encode(finalAnswer).byteLength > 6000) {
          throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: resultado final excede o limite de persistência; truncamento recusado.");
        }
        result = finalAnswer;
        resultHash = await buildStableFingerprint({ missionId: started.missionId || started.id, result });
        await this.ctx.storage.transaction(async transaction => {
          const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
          const currentJob = record.jobs.find(item => item.id === job.id);
          if (!currentJob || !ownsBackgroundLease(currentJob, executionId)) {
            throw new Error("NASH_BACKGROUND_LEASE_LOST: execução substituída antes de salvar o resultado.");
          }
          const missionId = currentJob.missionId || currentJob.id;
          const checkpointSteps = summarizeLedgerCheckpointSteps(currentJob.steps);
          const checkpoint = {
            stage: "result_ready",
            missionId,
            result,
            resultHash,
            cursor: currentJob.cursor || 0,
            steps: checkpointSteps,
            ...ledgerReuseCheckpointMetadata(checkpointSteps),
            completedResults: currentJob.completedResults || [],
            generatedAt: new Date().toISOString(),
          };
          const candidateJob = { ...currentJob, checkpoint };
          if (!(await isValidResultReadyJob(candidateJob))) {
            throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: checkpoint result_ready não corresponde à fila e a todas as etapas concluídas com evidência verificável.");
          }
          const jobs = record.jobs.map(item => item.id === job.id ? {
            ...item,
            checkpoint,
            updatedAt: new Date().toISOString(),
          } : item);
          await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt: new Date().toISOString() });
          await appendDurableJobAuditEvent(transaction, {
            job: currentJob,
            event: "result_checkpointed",
            actor: "executor",
            fromStatus: currentJob.status,
            toStatus: currentJob.status,
            stage: "result_ready",
            attempt: currentJob.attempts,
            retryCount: currentJob.retryCount,
            resultHash,
          });
        });
      }
      await this.ctx.storage.transaction(async transaction => {
        const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
        const currentJob = record.jobs.find(item => item.id === job.id);
        if (!currentJob || !ownsBackgroundLease(currentJob, executionId)) return;
        if (!(await isValidResultReadyJob(currentJob))) {
          throw new Error("NASH_BACKGROUND_EXECUTION_UNVERIFIED: checkpoint result_ready perdeu integridade ou divergiu da fila antes da conclusão.");
        }
        const checkpointSteps = summarizeLedgerCheckpointSteps(currentJob.steps);
        const jobs = record.jobs.map(item => item.id === job.id ? {
          ...item,
          status: "completed",
          result,
          retryAt: null,
          nextAttemptAt: null,
          executionId: null,
          leaseUntil: null,
          error: null,
          checkpoint: {
            stage: "completed",
            status: "completed",
            missionId: currentJob.missionId || currentJob.id,
            cursor: currentJob.cursor || 0,
            retryCount: Number.isSafeInteger(currentJob.retryCount) ? currentJob.retryCount : 0,
            revision: currentJob.revision || null,
            nextAttemptAt: null,
            resultHash,
            steps: checkpointSteps,
            completedResults: currentJob.completedResults || [],
            ...ledgerReuseCheckpointMetadata(checkpointSteps),
            completedAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        } : item);
        const updatedAt = new Date().toISOString();
        await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt });
        await appendDurableJobAuditEvent(transaction, {
          job: currentJob,
          event: "task_completed",
          actor: "executor",
          fromStatus: currentJob.status,
          toStatus: "completed",
          stage: "completed",
          attempt: currentJob.attempts,
          retryCount: currentJob.retryCount,
          resultHash,
        });
        const notificationRecord = await transaction.get(NOTIFICATIONS_KEY) || { items: [], version: 0, updatedAt: null };
        const notification = { id: crypto.randomUUID(), jobId: job.id, type: "task_completed",
          title: "Tarefa concluída: " + currentJob.title, message: result.slice(0, 500),
          read: false, createdAt: updatedAt };
        const items = [notification, ...(notificationRecord.items || []).filter(item => item.jobId !== job.id)].slice(0, 100);
        await transaction.put(NOTIFICATIONS_KEY, { items, version: notificationRecord.version + 1, updatedAt });
      });
    } catch (error) {
      const outcome = await this.ctx.storage.transaction(async transaction => {
        const record = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
        const currentJob = record.jobs.find(item => item.id === job.id);
        if (!currentJob || !ownsBackgroundLease(currentJob, executionId)) return null;
        const classification = classifyDurableTaskFailure(error);
        if (classification.kind === "lease_lost") return null;
        const attempts = (currentJob.attempts || 0) + 1;
        const retryPlan = classification.kind === "transient"
          ? buildRetrySchedule(Number.isSafeInteger(currentJob.retryCount) ? currentJob.retryCount : 0)
          : { retry: false, retryCount: Number.isSafeInteger(currentJob.retryCount) ? currentJob.retryCount : 0, nextAttemptAt: null, retryAt: null };
        const retry = classification.kind === "transient" && retryPlan.retry;
        const status = classification.kind === "blocked" ? "blocked" : retry ? "retrying" : "failed";
        const safeError = redactSecrets(String(error?.message || error || "Falha desconhecida no executor.")).slice(0, 320);
        const updatedAt = new Date().toISOString();
        const jobs = record.jobs.map(item => item.id === job.id ? {
          ...item,
          status,
          attempts,
          retryCount: retryPlan.retryCount,
          retryAt: retryPlan.retryAt,
          nextAttemptAt: retryPlan.nextAttemptAt,
          blockedReason: status === "blocked" ? classification.reason : null,
          executionId: null,
          leaseUntil: null,
          error: status === "blocked"
            ? "Tarefa bloqueada (" + classification.reason + "); corrija a dependência e retome manualmente: " + safeError
            : retry
              ? "Falha transitória; nova tentativa agendada: " + safeError
              : classification.kind === "unverified"
                ? "Execução não comprovada; tarefa encerrada sem declarar sucesso: " + safeError
                : "Falha não recuperável do executor: " + safeError,
          checkpoint: currentJob.checkpoint?.stage === "result_ready" ? currentJob.checkpoint : {
            stage: status === "blocked" ? "blocked" : retry ? "retry_scheduled" : "failed",
            missionId: currentJob.missionId || currentJob.id,
            cursor: currentJob.cursor || 0,
            retryCount: retryPlan.retryCount,
            reason: classification.reason,
            failure: { kind: classification.kind, reason: classification.reason },
            failedAt: updatedAt,
          },
          updatedAt,
        } : item);
        await transaction.put(JOBS_KEY, { jobs, version: record.version + 1, updatedAt });
        await appendDurableJobAuditEvent(transaction, {
          job: currentJob,
          event: status === "blocked" ? "task_blocked" : retry ? "task_retry_scheduled" : "task_failed",
          actor: "executor",
          fromStatus: currentJob.status,
          toStatus: status,
          stage: status === "blocked" ? "blocked" : retry ? "retry_scheduled" : "failed",
          attempt: attempts,
          retryCount: retryPlan.retryCount,
          failure: classification,
        });
        if (!retry) {
          const notificationRecord = await transaction.get(NOTIFICATIONS_KEY) || { items: [], version: 0, updatedAt: null };
          const notification = { id: crypto.randomUUID(), jobId: job.id,
            type: status === "blocked" ? "task_blocked" : "task_failed",
            title: (status === "blocked" ? "Tarefa bloqueada: " : "Tarefa falhou: ") + currentJob.title,
            message: redactSecrets(String(error?.message || "Falha no executor.")).slice(0, 500),
            read: false, createdAt: updatedAt };
          const items = [notification, ...(notificationRecord.items || []).filter(item => item.jobId !== job.id)].slice(0, 100);
          await transaction.put(NOTIFICATIONS_KEY, { items, version: notificationRecord.version + 1, updatedAt });
        }
        return { retry, attempts, status };
      });
      console.error("NASH durable task execution failed:", redactSecrets(String(error?.message || error || "Falha desconhecida no executor.")).slice(0, 320));
      await this.scheduleNextAlarm();
      return;
    }

    await this.enqueueDueSchedules();
    const latest = await this.ctx.storage.get(JOBS_KEY) || { jobs: [] };
    if (!latest.jobs.some(item => ["queued", "retrying", "checkpointed"].includes(item.status))) {
      await this.runAutonomousEvolution();
    }
    await this.scheduleNextAlarm();
  }

  async runAutonomousEvolution() {
    const config = await this.ctx.storage.get(AUTONOMY_KEY) || emptyAutonomy();
    if (!config.enabled) return;
    const now = Date.now();
    const nextRun = config.nextRunAt ? Date.parse(config.nextRunAt) : 0;
    if (Number.isFinite(nextRun) && nextRun > now) {
      await this.ctx.storage.setAlarm(nextRun);
      return;
    }
    const startedAt = new Date(now).toISOString();
    const running = { ...config, status: "running", lastStartedAt: startedAt, lastError: null, version: config.version + 1 };
    await this.ctx.storage.put(AUTONOMY_KEY, running);
    const finish = async (patch, report = null) => {
      await this.ctx.storage.transaction(async transaction => {
        if (report) {
          const current = await transaction.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null };
          const entry = {
            id: crypto.randomUUID(),
            title: "Evolução autônoma NASH · " + new Date().toISOString().slice(0, 10),
            content: report.slice(0, MAX_STUDY_ENTRY_CHARS),
            source: "study-engine",
            createdAt: new Date().toISOString(),
          };
          await transaction.put(STUDY_KEY, {
            entries: [...current.entries, entry].slice(-MAX_STUDY_ENTRIES),
            version: current.version + 1,
            updatedAt: new Date().toISOString(),
          });
        }
        const latest = await transaction.get(AUTONOMY_KEY) || running;
        await transaction.put(AUTONOMY_KEY, { ...latest, ...patch, version: latest.version + 1 });
      });
      const updated = await this.ctx.storage.get(AUTONOMY_KEY);
      if (updated?.enabled && updated.nextRunAt) await this.ctx.storage.setAlarm(Date.parse(updated.nextRunAt));
    };
    if (!this.env.AI || typeof this.env.AI.run !== "function" || typeof this.env.GITHUB_READ_TOKEN !== "string" || !this.env.GITHUB_READ_TOKEN) {
      await finish({
        status: "blocked",
        lastError: !this.env.AI ? "Workers AI indisponível; ciclo gratuito não executado." : "GITHUB_READ_TOKEN não configurado; análise do repositório bloqueada.",
        nextRunAt: new Date(now + AUTONOMY_INTERVAL_MS).toISOString(),
      });
      return;
    }
    try {
      const result = await inspectRepository(this.env, "Ciclo autônomo diário: estude o código atual, identifique lacunas comprovadas, riscos e uma próxima melhoria pequena, reversível e testável. Não aplique mudanças nem publique código.");
      if (result.error || typeof result.report !== "string" || !result.report.trim()) {
        throw new Error(result.error || "O motor de estudo não retornou um relatório válido.");
      }
      const evaluation = evaluateStudyReport(result.report);
      const report = result.report + "\n\nCICLO AUTÔNOMO\nExecutado em: " + startedAt +
        "\nBranch analisada: " + (result.branch || "não informada") +
        "\nArquivos analisados: " + (result.filesAnalyzed || 0) +
        "\nCompletude estrutural: " + evaluation.score + "% (não verifica veracidade)." +
        "\nLimite: estudo e planejamento somente; nenhuma alteração de código, commit, PR ou deploy foi realizado.";
      await finish({
        status: "completed",
        lastCompletedAt: new Date().toISOString(),
        lastError: null,
        lastEvaluation: { score: evaluation.score, passed: evaluation.passed, total: evaluation.total },
        nextRunAt: new Date(Date.now() + AUTONOMY_INTERVAL_MS).toISOString(),
      }, redactSecrets(report));
    } catch (error) {
      const message = redactSecrets(String(error?.message || error || "Falha desconhecida no ciclo autônomo.")).slice(0, 320);
      await finish({
        status: "blocked",
        lastError: message,
        nextRunAt: new Date(Date.now() + AUTONOMY_INTERVAL_MS).toISOString(),
      });
      console.error("NASH autonomous evolution cycle failed:", message);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const isBackup = url.pathname === "/backup";
    const isStudy = url.pathname === "/study";
    const isJobs = url.pathname === "/jobs";
    const isJobsAudit = url.pathname === "/jobs/audit";
    const isSchedules = url.pathname === "/schedules";
    const isNotifications = url.pathname === "/notifications";
    const isConversation = url.pathname === "/conversations";
    const isChats = url.pathname === "/chats" || url.pathname.startsWith("/chats/");
    const isGoogleToken = url.pathname === "/google-token";
    const isToolRuns = url.pathname === "/tool-runs";
    const isToolRunLease = url.pathname === "/tool-runs/lease";
    const isAutonomy = url.pathname === "/autonomy";
    const isPassword = url.pathname === "/password";
    const isRecoveryCode = url.pathname === "/recovery-code";
    if (url.pathname !== "/memory" && !isBackup && !isStudy && !isJobs && !isJobsAudit && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isToolRunLease && !isAutonomy && !isPassword && !isRecoveryCode) return json({ error: "Rota interna não encontrada." }, 404);
    if (isBackup && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isJobsAudit && request.method !== "GET") return json({ error: "Método não permitido." }, 405);
    if (isStudy && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isJobs && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isToolRunLease && !["POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isSchedules && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isNotifications && !["GET", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isToolRuns && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isAutonomy && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isChats && !["GET", "PUT", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if ((isConversation || isGoogleToken) && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (!isBackup && !isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isToolRunLease && !isAutonomy && !isPassword && !isRecoveryCode && !["GET", "PUT", "DELETE"].includes(request.method)) {
      return json({ error: "Método não permitido." }, 405);
    }

    try {
      if (isJobsAudit) {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const rawBefore = url.searchParams.get("before");
        const before = rawBefore === null ? null : Number(rawBefore);
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200 ||
            (before !== null && (!Number.isSafeInteger(before) || before < 1)) ||
            [...url.searchParams.keys()].some(key => !["limit", "before"].includes(key))) {
          return json({ error: "Parâmetros de auditoria inválidos. Use limit entre 1 e 200 e before como cursor positivo." }, 400);
        }
        const audit = await readDurableJobAudit(this.ctx.storage, limit, before);
        if (audit.invalidCursor) return json({ error: "Cursor de auditoria fora da sequência disponível." }, 400);
        return json(audit, audit.integrity.valid ? 200 : 409);
      }
      if (isRecoveryCode) {
        if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 4096) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (body?.action === "clear") {
          await this.ctx.storage.delete("nash:owner-recovery-code:v1");
          return json({ cleared: true });
        }
        if (body?.action === "issue") {
          if (typeof body.codeHash !== "string" || !/^[a-f0-9]{64}$/.test(body.codeHash) ||
              !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= Date.now() ||
              body.expiresAt > Date.now() + 11 * 60 * 1000) return json({ error: "Código de recuperação inválido." }, 400);
          await this.ctx.storage.put("nash:owner-recovery-code:v1", { hash: body.codeHash, expiresAt: body.expiresAt, attempts: 0 });
          return json({ issued: true });
        }
        if (body?.action === "consume") {
          const password = body.password;
          if (typeof body.codeHash !== "string" || !/^[a-f0-9]{64}$/.test(body.codeHash) ||
              !password || typeof password.salt !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(password.salt) ||
              typeof password.hash !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(password.hash) ||
              !Number.isSafeInteger(password.iterations) || password.iterations < 100000 || password.iterations > 500000 ||
              typeof password.recoveryVersion !== "string" || !password.recoveryVersion || password.recoveryVersion.length > 80) {
            return json({ error: "Dados de recuperação inválidos." }, 400);
          }
          const outcome = await this.ctx.storage.transaction(async transaction => {
            const key = "nash:owner-recovery-code:v1";
            const current = await transaction.get(key);
            if (!current || current.expiresAt <= Date.now()) { await transaction.delete(key); return { invalid: true }; }
            if (current.attempts >= 5) { await transaction.delete(key); return { limited: true }; }
            let difference = 0;
            for (let i = 0; i < 64; i++) difference |= current.hash.charCodeAt(i) ^ body.codeHash.charCodeAt(i);
            if (difference !== 0) {
              const attempts = current.attempts + 1;
              if (attempts >= 5) await transaction.delete(key);
              else await transaction.put(key, { ...current, attempts });
              return { invalid: true, limited: attempts >= 5 };
            }
            await transaction.put(PASSWORD_KEY, { salt: password.salt, hash: password.hash, iterations: password.iterations,
              recoveryVersion: password.recoveryVersion, updatedAt: new Date().toISOString() });
            await transaction.delete(key);
            return { saved: true };
          });
          if (outcome.limited) return json({ error: "Limite de tentativas atingido." }, 429);
          if (outcome.invalid) return json({ error: "Código inválido ou expirado." }, 401);
          return json({ saved: true });
        }
        return json({ error: "Ação de recuperação inválida." }, 400);
      }
      if (isPassword) {
        if (request.method === "GET") return json({ record: await this.ctx.storage.get(PASSWORD_KEY) || null });
        if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2048) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body.salt !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(body.salt) ||
            typeof body.hash !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.hash) ||
            !Number.isSafeInteger(body.iterations) || body.iterations < 100000 || body.iterations > 500000 ||
            typeof body.recoveryVersion !== "string" || !body.recoveryVersion || body.recoveryVersion.length > 80) {
          return json({ error: "Registro de senha inválido." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(PASSWORD_KEY);
          if (current?.recoveryVersion === body.recoveryVersion) return { used: true };
          await transaction.put(PASSWORD_KEY, { salt: body.salt, hash: body.hash, iterations: body.iterations,
            recoveryVersion: body.recoveryVersion, updatedAt: new Date().toISOString() });
          return { saved: true };
        });
        return outcome.used ? json({ error: "Código de recuperação já utilizado." }, 409) : json({ saved: true });
      }
      if (isBackup) {
        if (request.method === "GET") {
          const stored = await this.ctx.storage.list();
          const records = [...stored.entries()].filter(([key]) => isBackupStorageKey(key))
            .map(([key, value]) => ({ key, value })).sort((a, b) => a.key.localeCompare(b.key));
          const serialized = JSON.stringify(records);
          if (new TextEncoder().encode(serialized).byteLength > MAX_BACKUP_BYTES) return json({ error: "O backup excede o limite de exportação. Reduza o histórico antes de exportar." }, 413);
          if (redactSecrets(serialized) !== serialized) return json({ error: "O backup contém conteúdo que parece uma credencial. Remova esse conteúdo antes de exportar." }, 422);
          return json({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(),
            records, checksum: await backupChecksum(records) });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > MAX_BACKUP_BYTES) return json({ error: "O arquivo de backup excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > MAX_BACKUP_BYTES) return json({ error: "O arquivo de backup excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "Arquivo de backup JSON inválido." }, 400); }
        if (!body || body.format !== BACKUP_FORMAT || body.version !== BACKUP_VERSION ||
            !Array.isArray(body.records) || body.records.length > 1000 ||
            typeof body.checksum !== "string" || !/^[a-f0-9]{64}$/.test(body.checksum)) return json({ error: "Formato de backup incompatível ou inválido." }, 400);
        const seen = new Set();
        for (const record of body.records) {
          if (!record || typeof record !== "object" || Array.isArray(record) || typeof record.key !== "string" ||
              !isBackupStorageKey(record.key) || seen.has(record.key) || record.value === undefined) return json({ error: "O backup contém uma chave duplicada ou não permitida." }, 400);
          seen.add(record.key);
        }
        if (redactSecrets(JSON.stringify(body.records)) !== JSON.stringify(body.records)) return json({ error: "O backup contém conteúdo que parece uma credencial." }, 422);
        if (await backupChecksum(body.records) !== body.checksum) return json({ error: "A integridade do backup não confere. Nenhum dado foi alterado." }, 422);
        if (body.records.some(record => !validateBackupRecordValue(record.key, record.value))) {
          return json({ error: "O backup contém dados persistentes com estrutura inválida. Nenhum dado foi alterado." }, 400);
        }
        const records = body.records.map(record => {
          if (record.key === JOBS_KEY) {
            const value = structuredClone(record.value);
            if (!value || !Array.isArray(value.jobs)) throw new Error("Fila de tarefas inválida no backup.");
            const jobs = value.jobs.map(item => ["queued", "running", "retrying", "checkpointed"].includes(item.status)
              ? { ...item, status: "cancelled", leaseUntil: null, error: "Tarefa cancelada durante restauração segura do backup.",
                  checkpoint: { stage: "cancelled_by_restore", restoredAt: new Date().toISOString() } } : item);
            return { key: record.key, value: { ...value, jobs, updatedAt: new Date().toISOString() } };
          }
          if (record.key === SCHEDULES_KEY) {
            const value = structuredClone(record.value);
            if (!value || !Array.isArray(value.schedules)) throw new Error("Agenda inválida no backup.");
            value.schedules = value.schedules.map(item => ({ ...item, enabled: false, status: "paused" }));
            return { key: record.key, value };
          }
          if (record.key === AUTONOMY_KEY) {
            const value = structuredClone(record.value);
            return { key: record.key, value: { ...value, enabled: false, status: "disabled", nextRunAt: null } };
          }
          return record;
        });
        await this.ctx.storage.transaction(async transaction => {
          const existing = await transaction.list();
          for (const key of existing.keys()) if (isBackupStorageKey(key)) await transaction.delete(key);
          for (const record of records) await transaction.put(record.key, record.value);
        });
        await this.scheduleNextAlarm();
        return json({ restored: true, records: records.length, checksum: body.checksum,
          safety: { schedulesPaused: true, autonomyDisabled: true, credentialsExcluded: true } });
      }
      if (isNotifications) {
        if (request.method === "GET") return json(await this.ctx.storage.get(NOTIFICATIONS_KEY) || { items: [], version: 0, updatedAt: null });
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2048) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 ||
            (body.readAll !== true && (typeof body.id !== "string" || body.read !== true))) {
          return json({ error: "Informe a versão e uma notificação válida para marcar como lida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(NOTIFICATIONS_KEY) || { items: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          if (!body.readAll && !current.items.some(item => item.id === body.id)) return { missing: true };
          const updatedAt = new Date().toISOString();
          const items = current.items.map(item => body.readAll || item.id === body.id
            ? { ...item, read: true, readAt: item.readAt || updatedAt } : item);
          const record = { items, version: current.version + 1, updatedAt };
          await transaction.put(NOTIFICATIONS_KEY, record);
          return { record };
        });
        if (outcome.conflict) return json({ error: "As notificações foram atualizadas. Recarregue a lista.", version: outcome.version }, 409);
        if (outcome.missing) return json({ error: "Notificação não encontrada." }, 404);
        return json(outcome.record);
      }
      if (isSchedules) {
        if (request.method === "GET") return json(await this.ctx.storage.get(SCHEDULES_KEY) || { schedules: [], version: 0, updatedAt: null });
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 6000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) return json({ error: "Versão da agenda inválida." }, 400);
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(SCHEDULES_KEY) || { schedules: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          let schedules = [...current.schedules];
          if (request.method === "POST") {
            const item = body.schedule;
            const startAt = item?.startAt === undefined ? Date.now() + MIN_SCHEDULE_INTERVAL_MS : Date.parse(item.startAt);
            if (!item || typeof item !== "object" || Array.isArray(item) ||
                typeof item.title !== "string" || !item.title.trim() || item.title.trim().length > 120 ||
                typeof item.input !== "string" || !item.input.trim() || item.input.trim().length > 2000 ||
                redactSecrets(item.input) !== item.input ||
                normalizeBackgroundPermissions(item.permissions) === null ||
                (item.paidInferenceConsent !== undefined && typeof item.paidInferenceConsent !== "boolean") ||
                !Number.isSafeInteger(item.intervalMs) || item.intervalMs < MIN_SCHEDULE_INTERVAL_MS || item.intervalMs > MAX_SCHEDULE_INTERVAL_MS ||
                !Number.isFinite(startAt) || startAt < Date.now() - 60000 || startAt > Date.now() + MAX_SCHEDULE_INTERVAL_MS) return { invalid: true };
            if (schedules.length >= MAX_SCHEDULES) return { capacity: true };
            schedules.push({ id: crypto.randomUUID(), title: item.title.trim(), input: item.input.trim(),
              permissions: normalizeBackgroundPermissions(item.permissions),
              paidInferenceConsent: item.paidInferenceConsent === true,
              intervalMs: item.intervalMs, enabled: true, status: "scheduled", runs: 0,
              nextRunAt: new Date(startAt).toISOString(), lastRunAt: null,
              createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
          } else {
            const id = typeof body.id === "string" ? body.id : "";
            const index = schedules.findIndex(item => item.id === id);
            if (index < 0) return { missing: true };
            if (typeof body.enabled !== "boolean") return { invalid: true };
            schedules[index] = { ...schedules[index], enabled: body.enabled,
              status: body.enabled ? "scheduled" : "paused",
              nextRunAt: body.enabled ? new Date(Date.now() + schedules[index].intervalMs).toISOString() : schedules[index].nextRunAt,
              updatedAt: new Date().toISOString() };
          }
          const record = { schedules, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(SCHEDULES_KEY, record);
          return { record };
        });
        if (outcome.conflict) return json({ error: "A agenda foi atualizada em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        if (outcome.capacity) return json({ error: "Limite de 30 agendamentos atingido." }, 429);
        if (outcome.missing) return json({ error: "Agendamento não encontrado." }, 404);
        if (outcome.invalid) return json({ error: "Agendamento inválido. Intervalo permitido: 15 minutos a 30 dias." }, 400);
        await this.scheduleNextAlarm();
        return json(outcome.record);
      }
      if (isAutonomy) {
        if (request.method === "GET") return json(await this.ctx.storage.get(AUTONOMY_KEY) || emptyAutonomy());
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2048) return json({ error: "Configuração acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || typeof body.enabled !== "boolean" ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Informe enabled e expectedVersion válidos." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(AUTONOMY_KEY) || emptyAutonomy();
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const next = {
            ...current,
            enabled: body.enabled,
            status: body.enabled ? "scheduled" : "disabled",
            nextRunAt: body.enabled ? new Date(Date.now() - 1000).toISOString() : null,
            lastError: null,
            version: current.version + 1,
          };
          await transaction.put(AUTONOMY_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "A configuração mudou. Atualize antes de salvar.", version: outcome.version }, 409);
        if (body.enabled) await this.ctx.storage.setAlarm(Date.now() + 1000);
        return json(outcome.record);
      }
      if (isGoogleToken) {
      if (request.method === "GET") {
        const encrypted = await this.ctx.storage.get(GOOGLE_TOKEN_KEY) || null;
        return json({ encrypted, connected: Boolean(encrypted) });
      }
      if (request.method === "DELETE") {
        await this.ctx.storage.delete(GOOGLE_TOKEN_KEY);
        return json({ deleted: true, connected: false });
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 12000) return json({ error: "Credencial criptografada acima do limite." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (typeof body?.encrypted !== "string" || !/^[A-Za-z0-9_-]{40,10000}$/.test(body.encrypted)) {
        return json({ error: "Credencial criptografada inválida." }, 400);
      }
      await this.ctx.storage.put(GOOGLE_TOKEN_KEY, body.encrypted);
      return json({ stored: true, connected: true });
    }

    if (isChats) {
      const chatId = url.pathname === "/chats" ? null : decodeURIComponent(url.pathname.slice("/chats/".length));
      if (chatId !== null && !/^[a-f0-9-]{16,64}$/i.test(chatId)) return json({ error: "Identificador de conversa inválido." }, 400);
      if (request.method === "GET" && chatId === null) {
        const reconciled = await this.ctx.storage.transaction(async transaction => {
          const records = await transaction.list({ prefix: "nash:chat:v1:" });
          const chats = [];
          for (const [recordKey, record] of records) {
            const id = recordKey.slice("nash:chat:v1:".length);
            if (!/^[a-f0-9-]{16,64}$/i.test(id) || !isPlainRecord(record) || record.id !== id ||
                typeof record.title !== "string" || !record.title.trim() || record.title.length > 48 ||
                !Array.isArray(record.messages) || record.messages.length > 200 ||
                !record.messages.every(item => isPlainRecord(item) && ["user", "assistant"].includes(item.role) &&
                  typeof item.content === "string" && item.content.trim().length > 0 && item.content.length <= 4000) ||
                typeof record.updatedAt !== "string" || !Number.isFinite(Date.parse(record.updatedAt))) continue;
            chats.push({ id, title: record.title, updatedAt: record.updatedAt, messageCount: record.messages.length });
          }
          chats.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
          const nextChats = chats.slice(0, 60);
          const retained = new Set(nextChats.map(chat => chat.id));
          for (const chat of chats) {
            if (!retained.has(chat.id)) await transaction.delete(chatRecordKey(chat.id));
          }
          const current = await transaction.get(CHAT_INDEX_KEY);
          const previous = Array.isArray(current?.chats) ? current.chats : [];
          let updatedAt = current?.updatedAt || null;
          if (JSON.stringify(previous) !== JSON.stringify(nextChats)) {
            updatedAt = new Date().toISOString();
            await transaction.put(CHAT_INDEX_KEY, { chats: nextChats, updatedAt });
          }
          return { chats: nextChats, updatedAt };
        });
        return json(reconciled);
      }
      if (chatId === null) return json({ error: "Informe o identificador da conversa." }, 400);
      const key = chatRecordKey(chatId);
      if (request.method === "GET") {
        const chat = await this.ctx.storage.get(key);
        return chat ? json(chat) : json({ error: "Conversa não encontrada." }, 404);
      }
      if (request.method === "DELETE") {
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const index = await transaction.get(CHAT_INDEX_KEY) || { chats: [] };
          const currentChats = Array.isArray(index.chats) ? index.chats : [];
          await transaction.delete(key);
          const chats = currentChats.filter(item => item?.id !== chatId);
          const updatedAt = new Date().toISOString();
          await transaction.put(CHAT_INDEX_KEY, { chats, updatedAt });
          return chats;
        });
        return json({ deleted: true, chats: outcome });
      }
      const length = Number(request.headers.get("content-length") || 0);
      if (!Number.isSafeInteger(length) || length > 900000) return json({ error: "A conversa excede o limite permitido." }, 413);
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 900000) return json({ error: "A conversa excede o limite permitido." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) || body.id !== chatId ||
          typeof body.title !== "string" || !body.title.trim() || body.title.length > 48 ||
          !Array.isArray(body.messages) || body.messages.length > 200) return json({ error: "Estrutura da conversa inválida." }, 400);
      let total = 0;
      const messages = [];
      for (const item of body.messages) {
        if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" ||
            !item.content.trim() || item.content.length > 4000 || redactSecrets(item.content) !== item.content) {
          return json({ error: "Mensagem inválida, muito longa ou com possível credencial." }, 400);
        }
        total += item.content.length;
        if (total > 800000) return json({ error: "A conversa excede o limite de conteúdo." }, 413);
        messages.push({ role: item.role, content: item.content.trim() });
      }
      const record = { id: chatId, title: body.title.trim(), messages, updatedAt: new Date().toISOString() };
      const metadata = { id: chatId, title: record.title, updatedAt: record.updatedAt, messageCount: messages.length };
      await this.ctx.storage.transaction(async transaction => {
        const index = await transaction.get(CHAT_INDEX_KEY) || { chats: [] };
        const currentChats = Array.isArray(index.chats) ? index.chats : [];
        const nextChats = [metadata, ...currentChats.filter(item => item?.id !== chatId)]
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 60);
        const retained = new Set(nextChats.map(item => item.id));
        await transaction.put(key, record);
        await transaction.put(CHAT_INDEX_KEY, { chats: nextChats, updatedAt: record.updatedAt });
        for (const old of currentChats) {
          if (typeof old?.id === "string" && !retained.has(old.id)) await transaction.delete(chatRecordKey(old.id));
        }
      });
      return json(record);
    }

    if (isConversation) {
        if (request.method === "GET") {
          const current = await this.ctx.storage.get(CONVERSATION_KEY) || { messages: [], version: 0, updatedAt: null };
          const count = Number.isSafeInteger(current.messageCount) ? current.messageCount : (Array.isArray(current.messages) ? current.messages.length : 0);
          const limitValue = Number(url.searchParams.get("limit") || 100);
          const afterValue = Number(url.searchParams.get("after") || 0);
          if (!Number.isSafeInteger(limitValue) || limitValue < 1 || limitValue > 100 ||
              !Number.isSafeInteger(afterValue) || afterValue < 0 || afterValue > count) {
            return json({ error: "Cursor ou limite do histórico inválido." }, 400);
          }
          const endIndex = Math.min(count, afterValue + limitValue);
          let messages;
          if (Array.isArray(current.messages)) {
            messages = current.messages.slice(afterValue, endIndex);
          } else {
            messages = [];
            const firstPage = Math.floor(afterValue / CONVERSATION_PAGE_SIZE);
            const lastPage = endIndex > afterValue ? Math.floor((endIndex - 1) / CONVERSATION_PAGE_SIZE) : firstPage - 1;
            for (let pageIndex = firstPage; pageIndex <= lastPage; pageIndex += 1) {
              const page = await this.ctx.storage.get(conversationPageKey(pageIndex)) || [];
              const pageStart = pageIndex * CONVERSATION_PAGE_SIZE;
              const from = Math.max(0, afterValue - pageStart);
              const to = Math.min(page.length, endIndex - pageStart);
              messages.push(...page.slice(from, to));
            }
          }
          return json({
            messages,
            version: current.version || 0,
            messageCount: count,
            nextCursor: endIndex < count ? endIndex : null,
            updatedAt: current.updatedAt || null,
          });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 30000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 30000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (request.method === "POST") {
          if (!body || typeof body !== "object" || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 2) {
            return json({ error: "Lote de mensagens inválido." }, 400);
          }
          let total = 0;
          for (const item of body.messages) {
            if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" ||
                !item.content.trim() || item.content.length > 4000 || redactSecrets(item.content) !== item.content) {
              return json({ error: "Mensagem inválida, vazia, muito longa ou com possível credencial." }, 400);
            }
            total += item.content.length;
          }
          if (total > 8000 || body.messages[0].role !== "user" ||
              (body.messages.length === 2 && body.messages[1].role !== "assistant")) {
            return json({ error: "A sequência de mensagens não é válida." }, 400);
          }
        } else if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão esperada inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(CONVERSATION_KEY) || { messages: [], version: 0, updatedAt: null };
          const legacyMessages = Array.isArray(current.messages) ? current.messages : null;
          const messageCount = Number.isSafeInteger(current.messageCount) ? current.messageCount : (legacyMessages?.length || 0);
          if (request.method === "DELETE" && body.expectedVersion !== (current.version || 0)) {
            return { conflict: true, version: current.version || 0 };
          }
          if (request.method === "DELETE") {
            const pageCount = Math.ceil(messageCount / CONVERSATION_PAGE_SIZE);
            for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
              await transaction.delete(conversationPageKey(pageIndex));
            }
            const next = { messageCount: 0, version: (current.version || 0) + 1, updatedAt: new Date().toISOString() };
            await transaction.put(CONVERSATION_KEY, next);
            return { record: { messages: [], ...next } };
          }
          if (legacyMessages?.length) {
            for (let offset = 0, pageIndex = 0; offset < legacyMessages.length; offset += CONVERSATION_PAGE_SIZE, pageIndex += 1) {
              await transaction.put(conversationPageKey(pageIndex), legacyMessages.slice(offset, offset + CONVERSATION_PAGE_SIZE));
            }
          }
          const appended = body.messages.map(item => ({
            role: item.role,
            content: item.content.trim(),
            createdAt: new Date().toISOString(),
          }));
          let nextCount = messageCount;
          for (const item of appended) {
            const pageIndex = Math.floor(nextCount / CONVERSATION_PAGE_SIZE);
            const page = await transaction.get(conversationPageKey(pageIndex)) || [];
            page.push(item);
            await transaction.put(conversationPageKey(pageIndex), page);
            nextCount += 1;
          }
          const next = { messageCount: nextCount, version: (current.version || 0) + 1, updatedAt: new Date().toISOString() };
          await transaction.put(CONVERSATION_KEY, next);
          return { record: { messages: appended, ...next } };
        });
        if (outcome.conflict) return json({ error: "O histórico foi atualizado em outra solicitação. Atualize antes de apagar.", version: outcome.version }, 409);
        return json(outcome.record);
      }
      if (isToolRunLease) {
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 2000) return json({ error: "Solicitação de lease acima do limite." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2000) return json({ error: "Solicitação de lease acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        const allowedKeys = request.method === "POST"
          ? new Set(["rootRunId", "leaseId", "ttlMs"])
          : new Set(["rootRunId", "leaseId"]);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            Object.keys(body).some(key => !allowedKeys.has(key)) ||
            typeof body.rootRunId !== "string" || !/^[a-f0-9-]{16,64}$/i.test(body.rootRunId) ||
            typeof body.leaseId !== "string" || !/^[a-f0-9-]{16,64}$/i.test(body.leaseId)) {
          return json({ error: "Identificadores da lease inválidos." }, 400);
        }
        if (request.method === "POST") {
          const ttlMs = body.ttlMs === undefined ? 120000 : body.ttlMs;
          if (!Number.isSafeInteger(ttlMs) || ttlMs < 30000 || ttlMs > MAX_TOOL_RUN_LEASE_MS) {
            return json({ error: "Duração da lease fora do intervalo permitido." }, 400);
          }
          const now = Date.now();
          const outcome = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(TOOL_RUN_LEASES_KEY) || { leases: {}, updatedAt: null };
            const leases = { ...(current.leases || {}) };
            for (const [rootRunId, lease] of Object.entries(leases)) {
              if (!lease || !Number.isFinite(lease.expiresAt) || lease.expiresAt <= now) delete leases[rootRunId];
            }
            const existing = leases[body.rootRunId];
            if (existing && existing.leaseId !== body.leaseId) {
              return { claimed: false, expiresAt: existing.expiresAt };
            }
            const lease = {
              leaseId: body.leaseId,
              expiresAt: now + ttlMs,
              updatedAt: new Date(now).toISOString(),
            };
            leases[body.rootRunId] = lease;
            await transaction.put(TOOL_RUN_LEASES_KEY, { leases, updatedAt: lease.updatedAt });
            return { claimed: true, lease };
          });
          return json(outcome, outcome.claimed ? 200 : 409);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(TOOL_RUN_LEASES_KEY) || { leases: {}, updatedAt: null };
          const leases = { ...(current.leases || {}) };
          const existing = leases[body.rootRunId];
          if (!existing || existing.leaseId !== body.leaseId) return { released: false };
          delete leases[body.rootRunId];
          await transaction.put(TOOL_RUN_LEASES_KEY, { leases, updatedAt: new Date().toISOString() });
          return { released: true };
        });
        return json(outcome);
      }
      if (isToolRuns) {
        if (request.method === "GET") {
          const record = await this.ctx.storage.get(TOOL_RUNS_KEY) || { runs: [], version: 0, updatedAt: null };
          return json(record);
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 10000) return json({ error: "Registro de execução acima do limite." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 10000) return json({ error: "Registro de execução acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        const run = body?.run;
        if (!run || typeof run !== "object" || Array.isArray(run) ||
            typeof run.runId !== "string" || !/^[a-f0-9-]{16,64}$/i.test(run.runId) ||
            typeof run.toolId !== "string" || typeof run.status !== "string" ||
            !["running", "pending", "completed", "failed", "invalid", "unsupported"].includes(run.status) ||
            JSON.stringify(run).length > 8000 || redactSecrets(JSON.stringify(run)) !== JSON.stringify(run)) {
          return json({ error: "Registro de execução inválido ou contendo possível credencial." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(TOOL_RUNS_KEY) || { runs: [], version: 0, updatedAt: null };
          const existingIndex = current.runs.findIndex(item => item.runId === run.runId);
          let runs;
          if (existingIndex >= 0) {
            const existing = current.runs[existingIndex];
            if (existing.status !== "running") return { duplicate: true, record: current };
            if (run.status === "running") {
              const previousSequence = Number(existing.output?.checkpoint?.sequence || 0);
              const nextSequence = Number(run.output?.checkpoint?.sequence || 0);
              if (!Number.isSafeInteger(nextSequence) || nextSequence <= previousSequence) return { duplicate: true, record: current };
            }
            runs = [...current.runs];
            runs[existingIndex] = run;
          } else {
            runs = [...current.runs, run].slice(-MAX_TOOL_RUNS);
          }
          const record = { runs, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(TOOL_RUNS_KEY, record);
          return { record };
        });
        if (outcome.duplicate) return json({ error: "Esta execução já foi registrada." }, 409);
        return json(outcome.record);
      }
      if (isJobs) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 6000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 6000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão da fila inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(JOBS_KEY) || { jobs: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          let jobs = [...current.jobs];
          let auditPayload = null;
          if (request.method === "POST") {
            const task = body.task;
            if (!task || typeof task !== "object" || Array.isArray(task) ||
                typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 120 ||
                typeof task.input !== "string" || !task.input.trim() || task.input.trim().length > 2000 ||
                redactSecrets(task.input) !== task.input ||
                normalizeBackgroundPermissions(task.permissions) === null ||
                (task.paidInferenceConsent !== undefined && typeof task.paidInferenceConsent !== "boolean") ||
                (task.idempotencyKey !== undefined &&
                  (typeof task.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,120}$/.test(task.idempotencyKey) ||
                    redactSecrets(task.idempotencyKey) !== task.idempotencyKey))) {
              return { invalid: true };
            }
            const fingerprint = await buildTaskFingerprint({
              title: task.title.trim(),
              input: task.input.trim(),
              idempotencyKey: task.idempotencyKey || null,
            });
            const permissions = normalizeBackgroundPermissions(task.permissions);
            const paidInferenceConsent = task.paidInferenceConsent === true;
            const duplicate = jobs.find(item => item.fingerprint === fingerprint);
            if (duplicate) {
              const existingPermissions = normalizeBackgroundPermissions(duplicate.permissions);
              if (existingPermissions === null || JSON.stringify(existingPermissions) !== JSON.stringify(permissions) ||
                  (duplicate.paidInferenceConsent === true) !== paidInferenceConsent) {
                return { permissionConflict: true, existingJobId: duplicate.id };
              }
              return { duplicate, record: current };
            }
            const createdAt = new Date().toISOString();
            const id = crypto.randomUUID();
            jobs.push({
              id,
              missionId: crypto.randomUUID(),
              fingerprint,
              title: task.title.trim(),
              input: task.input.trim(),
              permissions,
              paidInferenceConsent,
              status: "queued",
              steps: [],
              cursor: 0,
              completedResults: [],
              retryCount: 0,
              attempts: 0,
              checkpoint: null,
              nextAttemptAt: null,
              revision: typeof this.env.CF_VERSION_METADATA?.id === "string"
                ? this.env.CF_VERSION_METADATA.id
                : typeof this.env.NASH_BUILD_REVISION === "string" ? this.env.NASH_BUILD_REVISION : null,
              createdAt,
              updatedAt: createdAt,
            });
            auditPayload = {
              job: jobs[jobs.length - 1], event: "task_queued", actor: "user",
              fromStatus: null, toStatus: "queued",
            };
            if (jobs.length > MAX_JOBS) {
              const overflow = jobs.length - MAX_JOBS;
              const terminal = jobs.filter(item => ["completed", "failed", "cancelled"].includes(item.status));
              const remove = new Set(terminal.slice(0, overflow).map(item => item.id));
              jobs = jobs.filter(item => !remove.has(item.id));
              if (jobs.length > MAX_JOBS) return { capacity: true };
            }
          } else {
            const id = typeof body.id === "string" ? body.id : "";
            const index = jobs.findIndex(job => job.id === id);
            if (index < 0) return { missing: true };
            const currentJob = jobs[index];
            const action = body.action || (body.status === "cancelled" ? "cancel" : null);
            if (Object.keys(body).some(key => !["expectedVersion", "id", "action", "status"].includes(key)) ||
                (body.status !== undefined && body.status !== "cancelled")) return { invalid: true };
            const transition = transitionDurableTask(currentJob, action);
            if (!transition.ok) return { invalidTransition: true, message: transition.error };
            jobs[index] = transition.job;
            auditPayload = {
              job: transition.job,
              event: action === "cancel" ? "task_cancelled"
                : action === "pause" ? "task_paused"
                  : action === "resume" ? "task_resumed" : "task_retry_requested",
              actor: "user",
              fromStatus: currentJob.status,
              toStatus: transition.job.status,
              stage: transition.job.checkpoint?.stage,
              attempt: transition.job.attempts,
              retryCount: transition.job.retryCount,
            };
          }
          const next = { jobs, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(JOBS_KEY, next);
          if (auditPayload) await appendDurableJobAuditEvent(transaction, auditPayload);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "A fila foi atualizada em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        if (outcome.duplicate) return json({ ...outcome.record, deduplicated: true, existingJobId: outcome.duplicate.id, existingStatus: outcome.duplicate.status });
        if (outcome.permissionConflict) return json({ error: "Já existe uma tarefa com o mesmo conteúdo, permissões ou consentimento de inferência paga diferentes. Use uma chave idempotencyKey nova para criar outra execução.", existingJobId: outcome.existingJobId }, 409);
        if (outcome.capacity) return json({ error: "A fila atingiu o limite de 50 tarefas ativas ou pendentes. Conclua ou cancele tarefas antes de adicionar outra." }, 429);
        if (outcome.missing) return json({ error: "Tarefa não encontrada." }, 404);
        if (outcome.invalidTransition) return json({ error: outcome.message || "Transição de estado não permitida." }, 409);
        if (outcome.invalid) return json({ error: "Tarefa ou ação inválida." }, 400);
        if (request.method === "POST" && !outcome.duplicate) {
          if (typeof this.ctx.storage.setAlarm === "function") await this.ctx.storage.setAlarm(Date.now() + 1000);
        } else if (request.method === "PATCH") {
          await this.scheduleNextAlarm();
        }
        return json(outcome.record);
      }
      if (isStudy) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão esperada inválida." }, 400);
        }
        let entry = null;
        if (request.method === "POST") {
          if (!body.entry || typeof body.entry !== "object" || Array.isArray(body.entry) ||
              typeof body.entry.title !== "string" || !body.entry.title.trim() || body.entry.title.length > 120 ||
              typeof body.entry.content !== "string" || !body.entry.content.trim() ||
              body.entry.content.length > MAX_STUDY_ENTRY_CHARS ||
              typeof body.entry.source !== "string" || !["study-engine", "operator"].includes(body.entry.source)) {
            return json({ error: "Registro de estudo inválido ou acima do limite." }, 400);
          }
          entry = {
            id: crypto.randomUUID(),
            title: body.entry.title.trim(),
            content: body.entry.content.trim(),
            source: body.entry.source,
            createdAt: new Date().toISOString(),
          };
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const next = {
            entries: request.method === "DELETE" ? [] : [...current.entries, entry].slice(-MAX_STUDY_ENTRIES),
            version: current.version + 1,
            updatedAt: new Date().toISOString(),
          };
          await transaction.put(STUDY_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "O diário foi atualizado em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        return json(outcome.record);
      }
      if (request.method === "GET") {
        const current = await this.ctx.storage.get(MEMORY_KEY) || emptyRecord();
        return json(current);
      }

      const length = Number(request.headers.get("content-length") || 0);
      if (!Number.isSafeInteger(length) || length > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
        return json({ error: "Versão esperada inválida." }, 400);
      }

      let content = "";
      if (request.method === "PUT") {
        if (typeof body.content !== "string") return json({ error: "O conteúdo da memória deve ser texto." }, 400);
        content = body.content.trim();
        if (!content || content.length > MAX_MEMORY_CHARS) {
          return json({ error: "A memória deve conter entre 1 e 8.000 caracteres." }, 400);
        }
      }

      // Version check and write must be one SQLite transaction. Without this,
      // two concurrent requests can both read the same version and overwrite
      // each other while both appear to have succeeded.
      const outcome = await this.ctx.storage.transaction(async transaction => {
        const current = await transaction.get(MEMORY_KEY) || emptyRecord();
        if (body.expectedVersion !== current.version) {
          return { conflict: true, version: current.version };
        }
        const next = {
          content,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        await transaction.put(MEMORY_KEY, next);
        return { record: next };
      });

      if (outcome.conflict) {
        return json({
          error: "A memória foi atualizada em outra solicitação. Recarregue antes de salvar.",
          version: outcome.version,
        }, 409);
      }
      return json(outcome.record);
    } catch (error) {
      console.error("NASH memory storage failed:", error);
      return json({ error: "Não foi possível acessar a memória persistente." }, 500);
    }
  }
}
