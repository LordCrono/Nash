import { redactSecrets, inspectRepository, evaluateStudyReport } from "./evolver.js";
import { callExternalProvider } from "./inference.js";
import { NASH_PERSONALITY_PROMPT } from "./personality.js";
import { runBackgroundAgentJob } from "./background-agent.js";
import { hasMissionEvidence } from "./mission-sequencer.js";
import { ownsBackgroundLease } from "./background-lease.js";
import { buildStableFingerprint, buildTaskFingerprint, buildToolFingerprint, classifyDurableTaskFailure, buildRetrySchedule, isDurableTaskRetryDue, transitionDurableTask } from "./durable-task-policy.js";
import { createDurableWorkLedgerRecord, isDurableWorkLedgerRecordShape, MAX_DURABLE_WORK_LEDGER_RECORDS, MAX_DURABLE_WORK_LEDGER_RESULT_BYTES } from "./durable-work-ledger.js";
import { normalizeBackgroundPermissions } from "./background-permissions.js";
import { normalizeComfyRunnerSession } from "./comfyui-runner-session.js";
import { INBOX_KEY, emptyInbox, applyInboxAction } from "./inbox.js";
import { MCP_OAUTH_KEY, emptyOAuthState, applyOAuthAction } from "./mcp-oauth-server.js";
import { TEAM_IDENTITY_KEY, emptyTeamIdentity, applyTeamIdentityAction } from "./team-identity.js";
import { NEURON_BUDGET_KEY, normalizeNeuronBudget, decideNeuronBudget, recordNeuronUsage, markQuotaExhausted } from "./neuron-budget.js";
const MEMORY_KEY = "nash:owner-memory:v1";
const MEMORY_NOTES_KEY = "nash:memory-notes:v1";
const CORE_MEMORY_KEY = "nash:core-memory:v1";
const MAX_CORE_MEMORY_ENTRIES = 200;
const MAX_CORE_MEMORY_VALUE_BYTES = 32768;
const MAX_CORE_MEMORY_TOTAL_BYTES = 262144;
const CORE_OBSERVABILITY_KEY = "nash:core-observability:v1";
const MAX_CORE_OBSERVABILITY_EVENTS = 500;
const MAX_CORE_OBSERVABILITY_BYTES = 262144;
const MAX_MEMORY_NOTES = 100;
const MAX_MEMORY_NOTE_CHARS = 4000;
const MAX_MEMORY_PROJECT_CHARS = 64;
const MAX_MEMORY_SEARCH_RESULTS = 50;
const MAX_MEMORY_SEARCH_QUERY_CHARS = 200;
const STUDY_KEY = "nash:study-journal:v1";
const JOBS_KEY = "nash:durable-jobs:v1";
const SCHEDULES_KEY = "nash:recurring-schedules:v1";
const NOTIFICATIONS_KEY = "nash:notifications:v1";
const MAX_SCHEDULES = 30;
const MIN_SCHEDULE_INTERVAL_MS = 15 * 60 * 1000;
const MAX_SCHEDULE_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const CONVERSATION_KEY = "nash:conversation-archive:v1";
const CHAT_INDEX_KEY = "nash:chats:index:v1";
const chatRecordKey = id => "nash:chat:v1:" + id;
const GOOGLE_TOKEN_KEY = "nash:google-refresh-token:v1";
const COMFY_RUNNER_SESSION_KEY = "nash:comfy-runner-session:v1";
const COMFY_RUNNER_PENDING_KEY = "nash:comfy-runner-pending:v1";
const KAGGLE_TOKEN_KEY = "nash:kaggle-api-token:v1";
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
function durableJobRunAtMs(job) {
  const parsed = typeof job?.runAt === "string" ? Date.parse(job.runAt) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function isDurableJobDue(job, now = Date.now()) {
  if (!job || !["queued", "checkpointed"].includes(job.status)) return false;
  const runAt = durableJobRunAtMs(job);
  return runAt === null || runAt <= now;
}

const MAX_STUDY_ENTRIES = 30;
const MAX_STUDY_ENTRY_CHARS = 6000;
const MAX_MEMORY_CHARS = 8000;
const MAX_BODY_BYTES = 34000;
const MAX_BACKUP_BYTES = 1500000;
const BACKUP_FORMAT = "nash-backup";
const BACKUP_VERSION = 1;
const DURABLE_SHA256_FINGERPRINT = /^sha256:[a-f0-9]{64}$/;

function isBackupStorageKey(key) {
  return key === MEMORY_KEY || key === MEMORY_NOTES_KEY || key === CORE_MEMORY_KEY || key === CORE_OBSERVABILITY_KEY || key === STUDY_KEY || key === JOBS_KEY || key === SCHEDULES_KEY ||
    key === NOTIFICATIONS_KEY || key === CONVERSATION_KEY || key === CHAT_INDEX_KEY ||
    key === TOOL_RUNS_KEY || key === WORK_LEDGER_KEY || key === AUTONOMY_KEY ||
    /^nash:conversation-archive:v1:page:\d+$/.test(key) ||
    /^nash:chat:v1:[a-f0-9-]{16,64}$/i.test(key);
}

function safeEqualText(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

function isPlainRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function validateBackupRecordValue(key, value) {
  const validMessage = item => isPlainRecord(item) &&
    ["user", "assistant"].includes(item.role) &&
    typeof item.content === "string" && item.content.trim().length > 0 &&
    item.content.length <= 4000 &&
    /* NASH DUO (§7): autoria opcional; quando presente, só "nash" ou "fashionbat". */
    (item.author === undefined || ["nash", "fashionbat"].includes(item.author));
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
  if (key === CORE_MEMORY_KEY) {
    return validVersion && isPlainRecord(value.entries) &&
      Object.keys(value.entries).length <= MAX_CORE_MEMORY_ENTRIES &&
      Object.entries(value.entries).every(([entryKey, entry]) => entryKey.startsWith("core:") &&
        entryKey.length <= 517 && isPlainRecord(entry) &&
        typeof entry.updatedAt === "string" && Number.isFinite(Date.parse(entry.updatedAt)) &&
        Object.prototype.hasOwnProperty.call(entry, "value"));
  }
  if (key === CORE_OBSERVABILITY_KEY) {
    return validVersion && Array.isArray(value.events) &&
      value.events.length <= MAX_CORE_OBSERVABILITY_EVENTS &&
      value.events.every(item => isPlainRecord(item) &&
        typeof item.ts === "string" && Number.isFinite(Date.parse(item.ts)) &&
        ["info", "error"].includes(item.level) &&
        typeof item.name === "string" && item.name.length > 0 && item.name.length <= 160 &&
        isPlainRecord(item.fields));
  }
  if (key === MEMORY_NOTES_KEY) {
    return Array.isArray(value.notes) && value.notes.length <= MAX_MEMORY_NOTES && validVersion &&
      value.notes.every(isValidMemoryNote);
  }
  if (key === JOBS_KEY) {
    return Array.isArray(value.jobs) && value.jobs.length <= MAX_JOBS && validVersion &&
      value.jobs.every(item => isPlainRecord(item) && typeof item.id === "string" && JOB_STATUSES.has(item.status) &&
      (item.permissions === undefined || normalizeBackgroundPermissions(item.permissions) !== null) &&
      (item.paidInferenceConsent === undefined || typeof item.paidInferenceConsent === "boolean") &&
      (item.runAt === undefined || item.runAt === null ||
        (typeof item.runAt === "string" && Number.isFinite(Date.parse(item.runAt)))) &&
      (item.intervalMs === undefined || item.intervalMs === null) &&
      /* FASE 5 — Lote O: author opcional do job (proveniência do ledger). */
      (item.author === undefined || ["nash", "fashionbat"].includes(item.author)));
  }
  if (key === SCHEDULES_KEY) {
    return Array.isArray(value.schedules) && value.schedules.length <= MAX_SCHEDULES && validVersion &&
      value.schedules.every(item => isPlainRecord(item) && typeof item.id === "string" &&
        typeof item.title === "string" && typeof item.input === "string" &&
        Number.isSafeInteger(item.intervalMs) && item.intervalMs >= MIN_SCHEDULE_INTERVAL_MS &&
        item.intervalMs <= MAX_SCHEDULE_INTERVAL_MS && typeof item.enabled === "boolean" &&
        (item.permissions === undefined || normalizeBackgroundPermissions(item.permissions) !== null) &&
        (item.paidInferenceConsent === undefined || typeof item.paidInferenceConsent === "boolean") &&
        /* FASE 5 — Lote O: author opcional do schedule (molde das notas). */
        (item.author === undefined || ["nash", "fashionbat"].includes(item.author)));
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

// Memory v2 — notas por projeto (MEMORY_NOTES_KEY). O blob de 8 KB
// (MEMORY_KEY) continua sendo a nota padrão e não muda de formato.
const emptyMemoryNotes = () => ({ notes: [], version: 0, updatedAt: null });

function normalizeMemoryProject(value) {
  if (typeof value !== "string") return null;
  const project = value.trim();
  if (!project || project.length > MAX_MEMORY_PROJECT_CHARS) return null;
  return project;
}

function isValidMemoryNote(note) {
  return isPlainRecord(note) && typeof note.id === "string" && note.id.length > 0 &&
    typeof note.project === "string" && note.project.length > 0 &&
    note.project.length <= MAX_MEMORY_PROJECT_CHARS &&
    typeof note.content === "string" && note.content.length > 0 &&
    note.content.length <= MAX_MEMORY_NOTE_CHARS &&
    typeof note.createdAt === "string" && Number.isFinite(Date.parse(note.createdAt)) &&
    typeof note.updatedAt === "string" && Number.isFinite(Date.parse(note.updatedAt)) &&
    /* NASH DUO (§7): autoria opcional; quando presente, só "nash" ou "fashionbat". */
    (note.author === undefined || ["nash", "fashionbat"].includes(note.author));
}

/* NASHVERSE Fase 5 (hub): a busca também filtra por autor — a nota
 * carrega author ("nash" | "fashionbat", default "nash" para o histórico
 * sem autor). Sem o parâmetro, o comportamento é o de antes. */
function searchMemoryNotes(notes, query, project, author) {
  const needle = query.toLowerCase();
  const projectFilter = project ? project.toLowerCase() : null;
  const authorFilter = author ? author.toLowerCase() : null;
  return notes.filter(note => {
    if (projectFilter && note.project.toLowerCase() !== projectFilter) return false;
    if (authorFilter && (note.author || "nash").toLowerCase() !== authorFilter) return false;
    return note.project.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle);
  }).slice(0, MAX_MEMORY_SEARCH_RESULTS);
}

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
      !Array.isArray(steps) || steps.length < 1 || steps.length > 8 ||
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

/* Nashverse DO route — dispatched before the method guards below so
 * the pinned /memory guard line stays byte-identical (see
 * tests/password-recovery-wiring.test.js). Only POST reaches here. */
async function handleNashverseRoute(storage, request) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 8192) return json({ error: "Solicitação acima do limite." }, 413);
  let payload;
  try { payload = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
  const section = payload?.section;
  if (section !== "notify" && section !== "life" && section !== "social" && section !== "registry" && section !== "shared" && section !== "usage" && section !== "hub" && section !== "apk") {
    return json({ error: "Seção do Nashverse desconhecida." }, 404);
  }
  if (section === "hub") {
    const { handleHubRoute } = await import("./nashverse/hub.js");
    const outcome = await handleHubRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/hub",
    });
    return json(outcome.body, outcome.status);
  }
  if (section === "registry") {
    const { handleRegistryRoute } = await import("./nashverse/registry.js");
    const outcome = await handleRegistryRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/agents",
      body: payload.body ?? null,
    });
    return json(outcome.body, outcome.status);
  }
  if (section === "shared") {
    const { handleSharedRoute } = await import("./nashverse/shared.js");
    const outcome = await handleSharedRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/shared/prefs",
      body: payload.body ?? null,
    });
    return json(outcome.body, outcome.status);
  }
  /* FASE 5 — Lote E (fiação da autonomia): contador diário de chamadas
   * de modelo por assistente. Mount exato do header de
   * src/autonomy/usage-route.js. */
  if (section === "usage") {
    const { handleUsageRoute } = await import("./autonomy/usage-route.js");
    const outcome = await handleUsageRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/autonomy/usage",
      body: payload.body ?? null,
    });
    return json(outcome.body, outcome.status);
  }
  /* FASE 5 — Lote B (APK backend): status honesto do bridge APK.
   * Mount exato do header de src/nashverse/apk.js. */
  if (section === "apk") {
    const { handleApkRoute } = await import("./nashverse/apk.js");
    const outcome = await handleApkRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/apk/status",
      body: payload.body ?? null,
    });
    return json(outcome.body, outcome.status);
  }
  if (section === "notify") {
    const { handleNotifyRoute } = await import("./nashverse/notify.js");
    const outcome = await handleNotifyRoute(storage, {
      method: typeof payload.method === "string" ? payload.method : "GET",
      path: typeof payload.path === "string" ? payload.path : "/api/notify",
      body: payload.body ?? null,
    });
    return json(outcome.body, outcome.status);
  }
  if (section === "life") {
    const { getLifeRoomState, applySystemEvent } = await import("./nashverse/npc-life.js");
    if (payload.action === "read" || payload.method === "GET") {
      const limit = Number(payload.body?.limit);
      return json(await getLifeRoomState(storage, { limit: Number.isFinite(limit) ? limit : 20 }));
    }
    if (payload.action === "apply" || payload.method === "POST") {
      const outcome = await applySystemEvent(storage, payload.body?.event || payload.body);
      if (!outcome.accepted) return json({ error: outcome.reason }, 400);
      return json(outcome, 200);
    }
    return json({ error: "Ação da LIFE ROOM desconhecida." }, 404);
  }
  const { createPost, listPosts, getPost, addComment, addReaction } = await import("./nashverse/social.js");
  const action = payload.action;
  const query = payload.body && typeof payload.body === "object" && !Array.isArray(payload.body) ? payload.body : {};
  if (action === "list" || (payload.method === "GET" && payload.path === "/api/social")) {
    const limit = Number(query.limit);
    return json(await listPosts(storage, {
      author: typeof query.author === "string" ? query.author : null,
      category: typeof query.category === "string" ? query.category : null,
      limit: Number.isFinite(limit) ? limit : 20,
    }));
  }
  if (action === "create" || (payload.method === "POST" && payload.path === "/api/social")) {
    const outcome = await createPost(storage, {
      author: query.author,
      content: query.content,
      category: query.category,
      originEventId: query.originEventId ?? null,
      originMissionId: query.originMissionId ?? null,
    });
    if (outcome.error) return json({ error: outcome.error }, 400);
    return json(outcome, 201);
  }
  const socialId = typeof payload.path === "string" && payload.path.startsWith("/api/social/")
    ? payload.path.slice("/api/social/".length).split("/")[0] : "";
  if (action === "get" || (payload.method === "GET" && socialId)) {
    if (!socialId) return json({ error: "Publicação não encontrada." }, 404);
    const post = await getPost(storage, socialId);
    if (!post) return json({ error: "Publicação não encontrada." }, 404);
    return json(post);
  }
  if (action === "comment") {
    const outcome = await addComment(storage, socialId, { author: query.author, content: query.content });
    if (outcome.error) return json({ error: outcome.error }, outcome.error === "Publicação não encontrada." ? 404 : 400);
    return json(outcome, 201);
  }
  if (action === "react") {
    const outcome = await addReaction(storage, socialId, { author: query.author, kind: query.kind });
    if (outcome.error) return json({ error: outcome.error }, outcome.error === "Publicação não encontrada." ? 404 : 400);
    return json(outcome, 200);
  }
  return json({ error: "Ação social desconhecida." }, 404);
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
          /* FASE 5 — Lote O: o job herda o author do schedule quando
           * ele existe; schedule sem author gera job sem autor. */
          ...(typeof schedule.author === "string" ? { author: schedule.author } : {}),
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
      if (["queued", "checkpointed"].includes(job.status)) {
        const runAt = durableJobRunAtMs(job);
        candidates.push(runAt !== null && runAt > now ? runAt : now + 1000);
      }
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
      : current.jobs.findIndex(job => isDurableJobDue(job, now) || isDurableTaskRetryDue(job, now));
    if (index < 0) {
      const waitingRetry = current.jobs.some(item => item.status === "retrying" ||
        (["queued", "checkpointed"].includes(item.status) && !isDurableJobDue(item, now)));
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
      return jobs.find(item => item.id === job.id);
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
          /* FASE 5 — Lote G (portão): o DO passa o storage direto para
           * o agente de fundo contar suas chamadas via attemptModelCall. */
          storage: this.ctx.storage,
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
              if (checkpoint.stage === "tool_finished" && checkpoint.status === "completed" && !truncated && safeResult !== null && resultHash) {
                /* FASE 5 — Lote O: o owner do ledger vem do author do
                 * job (herdado do schedule na criação). Sem author no
                 * job, createDurableWorkLedgerRecord omite o owner —
                 * nunca inventado. Antes deste lote o campo existia
                 * mas não era preenchido aqui por falta de fonte. */
                const workRecord = createDurableWorkLedgerRecord({
                  fingerprint,
                  toolId: checkpoint.toolId,
                  revision: currentJob.revision,
                  missionId: currentJob.missionId || currentJob.id,
                  stepId: checkpointStepId,
                  result: safeResult,
                  resultHash,
                  completedAt: savedAt,
                  owner: currentJob.author,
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
      console.error("NASH durable task execution failed:", error);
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
    const isComfyRunnerSession = url.pathname === "/comfy-runner-session";
    const isKaggleToken = url.pathname === "/kaggle-token";
    const isMemorySearch = url.pathname === "/memory/search";
    const isMemoryNotes = url.pathname === "/memory/notes";
    const isNashverse = url.pathname === "/nashverse";
    const isCoreMemory = url.pathname === "/core-memory";
    const isCoreObservability = url.pathname === "/core-observability";
    const isInbox = url.pathname === "/inbox";
    const isMcpOAuth = url.pathname === "/mcp-oauth";
    const isTeamIdentity = url.pathname === "/team-identity";
    const isNeuronBudget = url.pathname === "/neuron-budget";
    if (url.pathname !== "/memory" && !isBackup && !isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isToolRunLease && !isAutonomy && !isPassword && !isRecoveryCode && !isComfyRunnerSession && !isKaggleToken && !isMemorySearch && !isMemoryNotes && !isNashverse && !isCoreMemory && !isCoreObservability && !isInbox && !isMcpOAuth && !isTeamIdentity && !isNeuronBudget) return json({ error: "Rota interna não encontrada." }, 404);
    if (isInbox) {
      /* OPERAÇÃO TWO: cada ação da inbox roda numa transação do DO —
       * claim e idempotência atômicos, sem motor novo. A autenticação
       * por identidade acontece na borda (index.js); aqui só chega ação
       * já autorizada com o ator resolvido. */
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 32768) {
          return json({ error: "Ação da inbox acima do limite." }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !["dono", "muse", "gpt", "claude", "grok", "mistral", "gemini", "huggingchat", "perplexity", "nash"].includes(body.actor) ||
            typeof body.action !== "string") {
          return json({ error: "Ação da inbox inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const state = await transaction.get(INBOX_KEY) || emptyInbox();
          const result = applyInboxAction(state, body.actor, body.action, body.input || {});
          if (result.changed) {
            state.version += 1;
            state.updatedAt = new Date().toISOString();
            await transaction.put(INBOX_KEY, state);
          }
          return result;
        });
        return json(outcome.body, outcome.status);
      } catch (error) {
        console.error("NASH inbox storage failed:", error);
        return json({ error: "Não foi possível acessar a inbox persistente." }, 500);
      }
    }
    if (isMcpOAuth) {
      /* MISSÃO Ω-02: estado do servidor OAuth do conector GPT, em
       * transação. Só a borda (index.js) chama, após validar formato;
       * tokens ficam só como hash. */
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 16384) {
          return json({ error: "Ação OAuth acima do limite." }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.action !== "string") {
          return json({ error: "Ação OAuth inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const state = await transaction.get(MCP_OAUTH_KEY) || emptyOAuthState();
          const result = await applyOAuthAction(state, body.action, body.input || {});
          if (result.changed) await transaction.put(MCP_OAUTH_KEY, state);
          return result;
        });
        return json(outcome.body, outcome.status);
      } catch (error) {
        console.error("NASH MCP OAuth storage failed:", error);
        return json({ error: "Não foi possível acessar o estado OAuth." }, 500);
      }
    }
    if (isTeamIdentity) {
      /* Ω-04: identidade central versionada, transação no DO.
       * Autenticação na borda (index.js); ator já resolvido. */
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      try {
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 16384) {
          return json({ error: "Ação de identidade acima do limite." }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            typeof body.actor !== "string" || typeof body.action !== "string") {
          return json({ error: "Ação de identidade inválida." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const state = await transaction.get(TEAM_IDENTITY_KEY) || emptyTeamIdentity();
          const result = applyTeamIdentityAction(state, body.actor, body.action, body.input || {});
          if (result.changed) await transaction.put(TEAM_IDENTITY_KEY, state);
          return result;
        });
        return json(outcome.body, outcome.status);
      } catch (error) {
        console.error("NASH team identity storage failed:", error);
        return json({ error: "Não foi possível acessar a identidade da equipe." }, 500);
      }
    }
    if (isNeuronBudget) {
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      try {
        const body = await request.json();
        const outcome = await this.ctx.storage.transaction(async transaction => {
          let record = normalizeNeuronBudget(await transaction.get(NEURON_BUDGET_KEY));
          if (body.action === "check") return decideNeuronBudget(record, body.priority, body.estimate);
          if (body.action === "record") { record = recordNeuronUsage(record, body.priority, body.neurons); await transaction.put(NEURON_BUDGET_KEY, record); return { recorded: true, used: record.used }; }
          if (body.action === "quota-exhausted") { record = markQuotaExhausted(record); await transaction.put(NEURON_BUDGET_KEY, record); return { marked: true, quotaExhaustedAt: record.quotaExhaustedAt }; }
          if (body.action === "status") return record;
          return { error: "Ação de orçamento inválida." };
        });
        return json(outcome, outcome.error ? 400 : 200);
      } catch { return json({ error: "Orçamento de neurons indisponível." }, 500); }
    }
    if (isNashverse) {
      if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
      try {
        return await handleNashverseRoute(this.ctx.storage, request);
      } catch (error) {
        console.error("NASH memory storage failed:", error);
        return json({ error: "Não foi possível acessar a memória persistente." }, 500);
      }
    }
    if (isBackup && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isStudy && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isJobs && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isToolRunLease && !["POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isComfyRunnerSession && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isKaggleToken && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isSchedules && !["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isNotifications && !["GET", "PATCH"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isToolRuns && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isAutonomy && !["GET", "POST"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isChats && !["GET", "PUT", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if ((isConversation || isGoogleToken) && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isMemorySearch && request.method !== "GET") return json({ error: "Método não permitido." }, 405);
    if (isMemoryNotes && !["POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isCoreMemory && !["GET", "PUT", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (isCoreObservability && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (!isBackup && !isStudy && !isJobs && !isSchedules && !isNotifications && !isConversation && !isChats && !isGoogleToken && !isToolRuns && !isToolRunLease && !isAutonomy && !isPassword && !isRecoveryCode && !isComfyRunnerSession && !isKaggleToken && !isMemorySearch && !isMemoryNotes && !isCoreMemory && !isCoreObservability && !["GET", "PUT", "DELETE"].includes(request.method)) {
      return json({ error: "Método não permitido." }, 405);
    }

    try {

      if (isCoreMemory) {
        const validCoreKey = key => typeof key === "string" && key.trim().length > 0 && key.length <= 512;
        const storageKey = key => "core:" + key;
        if (request.method === "GET") {
          const record = await this.ctx.storage.get(CORE_MEMORY_KEY) || { entries: {}, version: 0, updatedAt: null };
          const key = url.searchParams.get("key");
          if (key !== null) {
            if (!validCoreKey(key)) return json({ error: "Chave de memória do CORE inválida." }, 400);
            const entry = record.entries[storageKey(key)];
            return json({ key, value: entry ? entry.value : null, version: record.version });
          }
          const prefix = url.searchParams.get("prefix") || "";
          if (prefix.length > 512) return json({ error: "Prefixo de memória do CORE inválido." }, 400);
          const keys = Object.keys(record.entries)
            .map(entryKey => entryKey.slice("core:".length))
            .filter(entryKey => entryKey.startsWith(prefix));
          return json({ keys, version: record.version });
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > MAX_CORE_MEMORY_VALUE_BYTES + 4096) {
          return json({ error: "Valor de memória do CORE acima do limite." }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) || !validCoreKey(body.key) ||
            Object.keys(body).some(key => !["key", "value"].includes(key))) {
          return json({ error: "Chave de memória do CORE inválida." }, 400);
        }
        if (request.method === "PUT") {
          if (!Object.prototype.hasOwnProperty.call(body, "value") || body.value === undefined) {
            return json({ error: "Valor de memória do CORE ausente." }, 400);
          }
          const serialized = JSON.stringify(body.value);
          if (typeof serialized !== "string" ||
              new TextEncoder().encode(serialized).byteLength > MAX_CORE_MEMORY_VALUE_BYTES) {
            return json({ error: "Valor de memória do CORE acima do limite." }, 413);
          }
          if (redactSecrets(serialized) !== serialized) {
            return json({ error: "A memória do CORE não aceita credenciais ou segredos." }, 400);
          }
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(CORE_MEMORY_KEY) || { entries: {}, version: 0, updatedAt: null };
          const entries = { ...current.entries };
          const key = storageKey(body.key);
          if (request.method === "DELETE") {
            const existed = Object.prototype.hasOwnProperty.call(entries, key);
            if (!existed) return { existed: false, version: current.version };
            delete entries[key];
            const next = { entries, version: current.version + 1, updatedAt: new Date().toISOString() };
            await transaction.put(CORE_MEMORY_KEY, next);
            return { existed: true, version: next.version };
          }
          if (!Object.prototype.hasOwnProperty.call(entries, key) &&
              Object.keys(entries).length >= MAX_CORE_MEMORY_ENTRIES) {
            return { capacity: true };
          }
          entries[key] = { value: body.value, updatedAt: new Date().toISOString() };
          if (new TextEncoder().encode(JSON.stringify(entries)).byteLength > MAX_CORE_MEMORY_TOTAL_BYTES) {
            return { capacity: true };
          }
          const next = { entries, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(CORE_MEMORY_KEY, next);
          return { version: next.version };
        });
        if (outcome.capacity) return json({ error: "Memória do CORE atingiu o limite persistente." }, 429);
        return json(request.method === "DELETE"
          ? { key: body.key, deleted: outcome.existed, version: outcome.version }
          : { key: body.key, version: outcome.version });
      }
      if (isCoreObservability) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(CORE_OBSERVABILITY_KEY) ||
            { events: [], version: 0, updatedAt: null });
        }
        if (request.method === "DELETE") {
          const outcome = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(CORE_OBSERVABILITY_KEY) ||
              { events: [], version: 0, updatedAt: null };
            const next = { events: [], version: current.version + 1, updatedAt: new Date().toISOString() };
            await transaction.put(CORE_OBSERVABILITY_KEY, next);
            return next;
          });
          return json(outcome);
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 16384) {
          return json({ error: "Evento de observabilidade acima do limite." }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        const event = body?.event;
        const maxEvents = body?.maxEvents ?? MAX_CORE_OBSERVABILITY_EVENTS;
        if (!isPlainRecord(event) ||
            typeof event.ts !== "string" || !Number.isFinite(Date.parse(event.ts)) ||
            !["info", "error"].includes(event.level) ||
            typeof event.name !== "string" || !event.name.trim() || event.name.length > 160 ||
            !isPlainRecord(event.fields) ||
            !Number.isSafeInteger(maxEvents) || maxEvents < 1 ||
            maxEvents > MAX_CORE_OBSERVABILITY_EVENTS ||
            redactSecrets(JSON.stringify(event).replaceAll('"[redacted]"', '"[REDACTED SECRET]"')) !==
              JSON.stringify(event).replaceAll('"[redacted]"', '"[REDACTED SECRET]"')) {
          return json({ error: "Evento de observabilidade inválido ou contendo possível credencial." }, 400);
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(CORE_OBSERVABILITY_KEY) ||
            { events: [], version: 0, updatedAt: null };
          let events = [...current.events, event].slice(-maxEvents);
          while (events.length > 1 &&
              new TextEncoder().encode(JSON.stringify(events)).byteLength > MAX_CORE_OBSERVABILITY_BYTES) {
            events = events.slice(1);
          }
          const next = { events, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(CORE_OBSERVABILITY_KEY, next);
          return next;
        });
        return json({ ...outcome, event });
      }
      if (isKaggleToken) {
        if (request.method === "GET") {
          return json({ record: await this.ctx.storage.get(KAGGLE_TOKEN_KEY) || null });
        }
        if (request.method === "DELETE") {
          await this.ctx.storage.delete(KAGGLE_TOKEN_KEY);
          return json({ cleared: true });
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 4096) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (typeof body?.encryptedToken !== "string" || body.encryptedToken.length < 32 || body.encryptedToken.length > 1200 ||
            typeof body.kernelSlug !== "string" || !/^[a-z0-9_][a-z0-9_-]{1,49}\/[a-z0-9_][a-z0-9_-]{1,49}$/i.test(body.kernelSlug)) {
          return json({ error: "Credencial Kaggle ou identificador do kernel inválido." }, 400);
        }
        await this.ctx.storage.put(KAGGLE_TOKEN_KEY, {
          encryptedToken: body.encryptedToken,
          kernelSlug: body.kernelSlug.toLowerCase(),
          updatedAt: new Date().toISOString(),
        });
        return json({ saved: true });
      }
      if (isComfyRunnerSession) {
        if (request.method === "GET") {
          const session = await this.ctx.storage.get(COMFY_RUNNER_SESSION_KEY) || null;
          const pending = await this.ctx.storage.get(COMFY_RUNNER_PENDING_KEY) || null;
          return json({ session, pending });
        }
        if (request.method === "DELETE") {
          await this.ctx.storage.delete(COMFY_RUNNER_SESSION_KEY);
          await this.ctx.storage.delete(COMFY_RUNNER_PENDING_KEY);
          return json({ cleared: true });
        }
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 8192) return json({ error: "Solicitação acima do limite." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (body?.action === "issue") {
          if (typeof body.nonceHash !== "string" || !/^[a-f0-9]{64}$/.test(body.nonceHash) ||
              typeof body.sessionId !== "string" || !/^[a-f0-9-]{36}$/i.test(body.sessionId) ||
              typeof body.kernelSlug !== "string" || !/^[a-z0-9_][a-z0-9_-]{1,49}\/[a-z0-9_][a-z0-9_-]{1,49}$/i.test(body.kernelSlug) ||
              !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= Date.now() ||
              body.expiresAt > Date.now() + 2 * 60 * 60 * 1000) return json({ error: "Registro pendente inválido." }, 400);
          const issued = await this.ctx.storage.transaction(async transaction => {
            const active = await transaction.get(COMFY_RUNNER_SESSION_KEY);
            const current = await transaction.get(COMFY_RUNNER_PENDING_KEY);
            if (active && active.expiresAt > Date.now()) return false;
            if (current && current.expiresAt > Date.now()) return false;
            await transaction.put(COMFY_RUNNER_PENDING_KEY, {
              nonceHash: body.nonceHash, sessionId: body.sessionId.toLowerCase(),
              kernelSlug: body.kernelSlug.toLowerCase(), expiresAt: body.expiresAt, kernelId: null, version: null,
            });
            return true;
          });
          return issued ? json({ issued: true }) : json({ error: "Já existe uma sessão ComfyUI ativa ou em inicialização." }, 409);
        }
        if (body?.action === "attach") {
          if (typeof body.sessionId !== "string" || !Number.isSafeInteger(body.kernelId) || body.kernelId <= 0 ||
              !Number.isSafeInteger(body.version) || body.version <= 0) return json({ error: "Metadados do kernel inválidos." }, 400);
          const attached = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(COMFY_RUNNER_PENDING_KEY);
            if (!current || current.sessionId !== body.sessionId || current.expiresAt <= Date.now()) return false;
            await transaction.put(COMFY_RUNNER_PENDING_KEY, { ...current, kernelId: body.kernelId, version: body.version });
            return true;
          });
          return attached ? json({ attached: true }) : json({ error: "Registro pendente expirado." }, 409);
        }
        if (body?.action === "cancel") {
          const pending = await this.ctx.storage.get(COMFY_RUNNER_PENDING_KEY);
          if (pending && pending.sessionId === body.sessionId) await this.ctx.storage.delete(COMFY_RUNNER_PENDING_KEY);
          return json({ cancelled: true });
        }
        if (body?.action === "register") {
          if (typeof body.callbackNonce !== "string" || body.callbackNonce.length < 32 || body.callbackNonce.length > 128) {
            return json({ error: "Callback inválido." }, 400);
          }
          const nonceBytes = new TextEncoder().encode(body.callbackNonce);
          const nonceDigest = await crypto.subtle.digest("SHA-256", nonceBytes);
          const nonceHash = [...new Uint8Array(nonceDigest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
          const pending = await this.ctx.storage.get(COMFY_RUNNER_PENDING_KEY);
          if (!pending || pending.expiresAt <= Date.now() || pending.sessionId !== String(body.sessionId || "").toLowerCase() ||
              pending.kernelSlug !== String(body.kernelSlug || "").toLowerCase() || !safeEqualText(pending.nonceHash, nonceHash)) {
            return json({ error: "Callback expirado ou não autorizado." }, 401);
          }
          const normalized = normalizeComfyRunnerSession({
            sessionId: body.sessionId, endpoint: body.endpoint, gatewayToken: body.gatewayToken,
            kernelSlug: body.kernelSlug, expiresAt: body.expiresAt,
            kernelId: pending.kernelId ? String(pending.kernelId) : body.kernelId, version: pending.version || body.version,
          });
          if (!normalized || normalized.expiresAt > pending.expiresAt + 6 * 60 * 60 * 1000) {
            return json({ error: "Sessão ComfyUI inválida." }, 400);
          }
          const saved = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(COMFY_RUNNER_PENDING_KEY);
            if (!current || current.expiresAt <= Date.now() || current.nonceHash !== nonceHash ||
                current.sessionId !== normalized.sessionId || current.kernelSlug !== normalized.kernelSlug) return false;
            await transaction.put(COMFY_RUNNER_SESSION_KEY, normalized);
            await transaction.delete(COMFY_RUNNER_PENDING_KEY);
            return true;
          });
          return saved ? json({ registered: true }) : json({ error: "Callback já utilizado ou expirado." }, 409);
        }
        if (body?.action === "heartbeat") {
          if (typeof body.sessionId !== "string" || typeof body.gatewayToken !== "string") return json({ error: "Heartbeat inválido." }, 400);
          const saved = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(COMFY_RUNNER_SESSION_KEY);
            if (!current || current.expiresAt <= Date.now() || current.sessionId !== body.sessionId ||
                !safeEqualText(current.gatewayToken, body.gatewayToken)) return false;
            await transaction.put(COMFY_RUNNER_SESSION_KEY, { ...current, heartbeatAt: Date.now(), updatedAt: new Date().toISOString() });
            return true;
          });
          return saved ? json({ heartbeat: true }) : json({ error: "Sessão não autorizada ou expirada." }, 401);
        }
        if (body?.action === "retire-pending-terminal") {
          const terminalStates = new Set(["complete", "error", "cancel_acknowledged"]);
          if (typeof body.sessionId !== "string" || !/^[a-f0-9-]{36}$/i.test(body.sessionId) ||
              typeof body.kernelSlug !== "string" ||
              !new RegExp("^[a-z0-9_][a-z0-9_-]{1,49}/[a-z0-9_][a-z0-9_-]{1,49}$", "i").test(body.kernelSlug) ||
              !terminalStates.has(body.kernelState) ||
              !Number.isSafeInteger(body.expectedExpiresAt) ||
              !(body.expectedKernelId === null || (Number.isSafeInteger(body.expectedKernelId) && body.expectedKernelId > 0)) ||
              !(body.expectedVersion === null || (Number.isSafeInteger(body.expectedVersion) && body.expectedVersion > 0))) {
            return json({ error: "Snapshot pendente de reconciliação terminal inválido." }, 400);
          }
          const retired = await this.ctx.storage.transaction(async transaction => {
            const active = await transaction.get(COMFY_RUNNER_SESSION_KEY);
            const current = await transaction.get(COMFY_RUNNER_PENDING_KEY);
            if (active && active.expiresAt > Date.now()) return false;
            if (!current || current.sessionId !== body.sessionId || current.kernelSlug !== body.kernelSlug ||
                current.expiresAt !== body.expectedExpiresAt ||
                current.kernelId !== body.expectedKernelId || current.version !== body.expectedVersion) return false;
            await transaction.delete(COMFY_RUNNER_PENDING_KEY);
            return true;
          });
          return retired ? json({ retired: true }) : json({ error: "Registro pendente mudou ou já foi reconciliado." }, 409);
        }
        if (body?.action === "retire-terminal") {
          const terminalStates = new Set(["complete", "error", "cancel_acknowledged"]);
          if (typeof body.sessionId !== "string" || !/^[a-f0-9-]{36}$/i.test(body.sessionId) ||
              typeof body.kernelSlug !== "string" ||
              !/^[a-z0-9_][a-z0-9_-]{1,49}\/[a-z0-9_][a-z0-9_-]{1,49}$/i.test(body.kernelSlug) ||
              !terminalStates.has(body.kernelState) ||
              !(body.expectedHeartbeatAt === null || Number.isSafeInteger(body.expectedHeartbeatAt)) ||
              !Number.isSafeInteger(body.expectedExpiresAt)) {
            return json({ error: "Snapshot de reconciliação terminal inválido." }, 400);
          }
          const retired = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(COMFY_RUNNER_SESSION_KEY);
            if (!current || current.sessionId !== body.sessionId ||
                current.kernelSlug !== body.kernelSlug.toLowerCase() ||
                (Number.isFinite(current.heartbeatAt) ? current.heartbeatAt : null) !== body.expectedHeartbeatAt ||
                current.expiresAt !== body.expectedExpiresAt) return false;
            await transaction.delete(COMFY_RUNNER_SESSION_KEY);
            return true;
          });
          return retired ? json({ retired: true, kernelState: body.kernelState }) :
            json({ error: "A sessão mudou desde a consulta Kaggle; reconciliação recusada." }, 409);
        }
        return json({ error: "Ação de sessão inválida." }, 400);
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
                /* FASE 5 — Lote O: author opcional, molde de validação das
                 * notas ("nash" | "fashionbat"). Autor inválido rejeita
                 * a criação — nunca é normalizado para um autor válido. */
                (item.author !== undefined && !["nash", "fashionbat"].includes(item.author)) ||
                !Number.isSafeInteger(item.intervalMs) || item.intervalMs < MIN_SCHEDULE_INTERVAL_MS || item.intervalMs > MAX_SCHEDULE_INTERVAL_MS ||
                !Number.isFinite(startAt) || startAt < Date.now() - 60000 || startAt > Date.now() + MAX_SCHEDULE_INTERVAL_MS) return { invalid: true };
            if (schedules.length >= MAX_SCHEDULES) return { capacity: true };
            /* FASE 5 — Lote O: o author é OPCIONAL e só é gravado quando
             * o chamador o informou. Diferente das notas (que usam
             * "nash" como default), aqui NÃO há default: o author
             * alimenta o owner do ledger, que nunca pode ser inferido
             * — sem author no schedule, o job nasce sem autor e o
             * registro do ledger omite o owner. */
            schedules.push({ id: crypto.randomUUID(), title: item.title.trim(), input: item.input.trim(),
              ...(item.author === "nash" || item.author === "fashionbat" ? { author: item.author } : {}),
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
                !item.content.trim() || item.content.length > 4000 || redactSecrets(item.content) !== item.content ||
                (item.author !== undefined && !["nash", "fashionbat"].includes(item.author))) {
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
            /* NASH DUO (§7): a autoria do turno arquivado; assistente sem
             * autor informado herda "nash" (default retrocompatível). */
            ...(item.role === "assistant" ? { author: item.author === "fashionbat" ? "fashionbat" : "nash" } : {}),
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
          if (request.method === "POST") {
            const task = body.task;
            if (!task || typeof task !== "object" || Array.isArray(task) ||
                typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 120 ||
                typeof task.input !== "string" || !task.input.trim() || task.input.trim().length > 2000 ||
                redactSecrets(task.input) !== task.input ||
                normalizeBackgroundPermissions(task.permissions) === null ||
                (task.paidInferenceConsent !== undefined && typeof task.paidInferenceConsent !== "boolean") ||
                (task.runAt !== undefined && task.runAt !== null &&
                  (typeof task.runAt !== "string" || !Number.isFinite(Date.parse(task.runAt)))) ||
                (task.intervalMs !== undefined && task.intervalMs !== null) ||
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
            const runAt = task.runAt ? new Date(Date.parse(task.runAt)).toISOString() : null;
            const duplicate = jobs.find(item => item.fingerprint === fingerprint);
            if (duplicate) {
              const existingPermissions = normalizeBackgroundPermissions(duplicate.permissions);
              if (existingPermissions === null || JSON.stringify(existingPermissions) !== JSON.stringify(permissions) ||
                  (duplicate.paidInferenceConsent === true) !== paidInferenceConsent) {
                return { permissionConflict: true, existingJobId: duplicate.id };
              }
              const existingRunAt = duplicate.runAt ? new Date(Date.parse(duplicate.runAt)).toISOString() : null;
              if (existingRunAt !== runAt) return { scheduleConflict: true, existingJobId: duplicate.id };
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
              runAt,
              intervalMs: null,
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
            if (Object.keys(body).some(key => !["expectedVersion", "id", "action", "status", "error"].includes(key)) ||
                (body.error !== undefined && (body.status !== "failed" || typeof body.error !== "string" || body.error.length > 500))) return { invalid: true };
            const action = body.action || (body.status === "cancelled" ? "cancel" : null);
            if (action === "retry_scheduled") {
              if (body.status !== undefined) return { invalid: true };
              if (!["failed", "blocked"].includes(currentJob.status)) {
                return { invalidTransition: true, message: "Somente tarefas com falha ou bloqueadas podem ser repetidas." };
              }
              const retrySchedule = buildRetrySchedule(
                Number.isSafeInteger(currentJob.retryCount) ? currentJob.retryCount : 0,
              );
              if (!retrySchedule.retry) {
                return { invalidTransition: true, message: "Limite de repetições automáticas atingido." };
              }
              const timestamp = new Date().toISOString();
              jobs[index] = {
                ...currentJob,
                status: "retrying",
                retryCount: retrySchedule.retryCount,
                nextAttemptAt: retrySchedule.nextAttemptAt,
                retryAt: retrySchedule.retryAt,
                executionId: null,
                leaseUntil: null,
                error: null,
                checkpoint: { ...(currentJob.checkpoint && typeof currentJob.checkpoint === "object" && !Array.isArray(currentJob.checkpoint) ? currentJob.checkpoint : {}),
                  stage: "retry_scheduled", retryScheduledAt: timestamp },
                updatedAt: timestamp,
              };
            } else if (action) {
              if (body.status !== undefined && body.status !== "cancelled") return { invalid: true };
              const transition = transitionDurableTask(currentJob, action);
              if (!transition.ok) return { invalidTransition: true, message: transition.error };
              jobs[index] = transition.job;
            } else if (body.status !== undefined) {
              // Raw status transition on the internal state machine (used by the
              // dispatcher and internal callers): validate against JOB_TRANSITIONS
              // so an illegal transition is a 409 conflict, not a 400. A
              // transition into "failed" records the failed attempt, matching
              // the alarm's failure accounting.
              if (typeof body.status !== "string" || !JOB_STATUSES.has(body.status)) return { invalid: true };
              const allowed = JOB_TRANSITIONS[currentJob.status];
              if (!allowed || !allowed.has(body.status)) return { invalidTransition: true, message: "Transição de estado não permitida." };
              jobs[index] = {
                ...currentJob,
                status: body.status,
                ...(body.status === "failed" ? {
                  attempts: (currentJob.attempts || 0) + 1,
                  error: redactSecrets(body.error || "Execução falhou.").slice(0, 500),
                  executionId: null,
                  leaseUntil: null,
                  retryAt: null,
                  nextAttemptAt: null,
                } : {}),
                updatedAt: new Date().toISOString(),
              };
            } else {
              return { invalid: true };
            }
          }
          const next = { jobs, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(JOBS_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "A fila foi atualizada em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        if (outcome.duplicate) return json({ ...outcome.record, deduplicated: true, existingJobId: outcome.duplicate.id, existingStatus: outcome.duplicate.status });
        if (outcome.permissionConflict) return json({ error: "Já existe uma tarefa com o mesmo conteúdo, permissões ou consentimento de inferência paga diferentes. Use uma chave idempotencyKey nova para criar outra execução.", existingJobId: outcome.existingJobId }, 409);
        if (outcome.scheduleConflict) return json({ error: "Já existe uma tarefa idempotente com horário de execução diferente. Use uma chave idempotencyKey nova para criar outra execução.", existingJobId: outcome.existingJobId }, 409);
        if (outcome.capacity) return json({ error: "A fila atingiu o limite de 50 tarefas ativas ou pendentes. Conclua ou cancele tarefas antes de adicionar outra." }, 429);
        if (outcome.missing) return json({ error: "Tarefa não encontrada." }, 404);
        if (outcome.invalidTransition) return json({ error: outcome.message || "Transição de estado não permitida." }, 409);
        if (outcome.invalid) return json({ error: "Tarefa ou ação inválida." }, 400);
        if ((request.method === "POST" && !outcome.duplicate) || request.method === "PATCH") {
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
      if (isMemorySearch) {
        const query = (url.searchParams.get("q") || "").trim();
        if (!query || query.length > MAX_MEMORY_SEARCH_QUERY_CHARS) {
          return json({ error: "Informe um termo de busca de até 200 caracteres." }, 400);
        }
        const projectParam = url.searchParams.get("project");
        const project = projectParam === null ? null : projectParam.trim();
        if (project !== null && !project) return json({ error: "Projeto inválido." }, 400);
        /* NASHVERSE Fase 5 (hub): filtro por autor — a evidência exigida
         * pela auditoria (§5): /memory/search?author=fashionbat retorna
         * só as notas dela. Valor inválido é 400, nunca silenciado. */
        const authorParam = url.searchParams.get("author");
        const author = authorParam === null ? null : authorParam.trim().toLowerCase();
        if (author !== null && !["nash", "fashionbat"].includes(author)) {
          return json({ error: "Autora inválida: use nash ou fashionbat." }, 400);
        }
        const record = await this.ctx.storage.get(MEMORY_NOTES_KEY) || emptyMemoryNotes();
        const results = searchMemoryNotes(record.notes, query, project, author);
        return json({ query, project, author, total: results.length, notes: results });
      }
      if (isMemoryNotes) {
        if (request.method === "POST") {
          const raw = await request.text();
          if (new TextEncoder().encode(raw).byteLength > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
          let body;
          try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
          const project = normalizeMemoryProject(body?.project);
          const content = typeof body?.content === "string" ? body.content.trim() : "";
          if (!project || !content || content.length > MAX_MEMORY_NOTE_CHARS) {
            return json({ error: "A nota precisa de um projeto (até 64 caracteres) e conteúdo de 1 a 4.000 caracteres." }, 400);
          }
          if (redactSecrets(content) !== content) {
            return json({ error: "A nota parece conter uma credencial. Remova senhas, tokens e chaves antes de salvar." }, 400);
          }
          const now = new Date().toISOString();
          /* NASH DUO (§7): a nota carrega a autora, default "nash". */
          const note = { id: crypto.randomUUID(), project, content, author: body?.author === "fashionbat" ? "fashionbat" : "nash", createdAt: now, updatedAt: now };
          const saved = await this.ctx.storage.transaction(async transaction => {
            const current = await transaction.get(MEMORY_NOTES_KEY) || emptyMemoryNotes();
            const next = {
              notes: [...current.notes, note].slice(-MAX_MEMORY_NOTES),
              version: current.version + 1,
              updatedAt: new Date().toISOString(),
            };
            await transaction.put(MEMORY_NOTES_KEY, next);
            return { note, version: next.version };
          });
          return json({ note: saved.note, version: saved.version });
        }
        const id = url.searchParams.get("id") || "";
        if (!id) return json({ error: "Informe o id da nota." }, 400);
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(MEMORY_NOTES_KEY) || emptyMemoryNotes();
          const notes = current.notes.filter(note => note.id !== id);
          if (notes.length === current.notes.length) return { removed: false };
          const next = { notes, version: current.version + 1, updatedAt: new Date().toISOString() };
          await transaction.put(MEMORY_NOTES_KEY, next);
          return { removed: true, version: next.version };
        });
        return outcome.removed
          ? json({ removed: true, version: outcome.version })
          : json({ error: "Nota não encontrada." }, 404);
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
