const RETRY_DELAYS_MS = Object.freeze([5000, 30000, 120000]);
export const MAX_DURABLE_TASK_RETRIES = RETRY_DELAYS_MS.length;

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

function canonicalize(value, active = new WeakSet()) {
  if (value === null || typeof value !== "object") return value;
  if (active.has(value)) throw new TypeError("Não é possível gerar fingerprint de uma estrutura circular.");

  active.add(value);
  try {
    if (Array.isArray(value)) return value.map(item => canonicalize(item, active));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Fingerprint aceita somente objetos JSON simples.");
    }
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key], active)]));
  } finally {
    // Only objects on the active recursion path indicate a true cycle.
    active.delete(value);
  }
}

export function stableSerialize(value) {
  const serialized = JSON.stringify(canonicalize(value));
  if (typeof serialized !== "string") throw new TypeError("Valor sem representação JSON estável.");
  return serialized;
}

export async function buildStableFingerprint(value) {
  if (!globalThis.crypto?.subtle) throw new Error("WebCrypto SHA-256 indisponível.");
  const bytes = new TextEncoder().encode(stableSerialize(value));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function buildTaskFingerprint({ title, input, idempotencyKey = null } = {}) {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120 ||
      typeof input !== "string" || !input.trim() || input.trim().length > 2000 ||
      (idempotencyKey !== null && (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyKey)))) {
    throw new TypeError("Dados inválidos para fingerprint da tarefa.");
  }
  return buildStableFingerprint({
    kind: "nash-durable-task-v1",
    title: title.trim(),
    input: input.trim(),
    idempotencyKey,
  });
}

export function buildToolFingerprint(toolId, input = {}) {
  if (typeof toolId !== "string" || !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/.test(toolId) || !isRecord(input)) {
    throw new TypeError("Ferramenta e entrada inválidas para fingerprint da etapa.");
  }
  return buildStableFingerprint({ kind: "nash-tool-step-v1", toolId, input });
}

export function classifyDurableTaskFailure(error) {
  const message = String(error?.message || error || "").slice(0, 1200);
  const code = String(error?.code || "").toUpperCase();
  const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status);

  if (code.includes("PAID_INFERENCE_CONSENT") || /NASH_BACKGROUND_BLOCKED_PAID_INFERENCE_CONSENT|paid_inference_consent_required/i.test(message)) {
    return { kind: "blocked", reason: "paid_inference_consent" };
  }
  if (code.includes("LEASE_LOST") || /NASH_BACKGROUND_LEASE_LOST/.test(message)) {
    return { kind: "lease_lost", reason: "lease_replaced" };
  }
  if (code.includes("EXECUTION_UNVERIFIED") || /NASH_BACKGROUND_EXECUTION_UNVERIFIED|checkpoint evidence truncated/i.test(message)) {
    return { kind: "unverified", reason: "execution_unverified" };
  }
  if (status === 401 || status === 403 || /NASH_BACKGROUND_BLOCKED_AUTHORIZATION|unauthori[sz]ed|forbidden|invalid (?:api )?key|credential rejected|authentication failed|access denied/i.test(message)) {
    return { kind: "blocked", reason: "authorization" };
  }
  if (status === 402 || status === 429 || /NASH_BACKGROUND_BLOCKED_QUOTA|quota|daily free allocation|neurons?.*allocation|rate.?limit|cota diária|too many requests|capacity temporarily exceeded/i.test(message)) {
    return { kind: "blocked", reason: "quota" };
  }
  if ([400, 404, 422].includes(status) || /NASH_BACKGROUND_BLOCKED_CONFIGURATION|binding unavailable|not configured|no authorized inference fallback|unsupported provider|missing .*configuration|invalid configuration|invalid model|model.*not found|não está configurado/i.test(message)) {
    const hasTransientProviderFailure = /HTTP (?:408|425|5\d\d)\b/i.test(message);
    if (!hasTransientProviderFailure) return { kind: "blocked", reason: "configuration" };
  }
  if (error?.retryable === true || /NASH_BACKGROUND_TRANSIENT/.test(message) || [408, 425, 500, 502, 503, 504].includes(status) ||
      /timed? ?out|timeout|ECONNRESET|ECONNREFUSED|EAI_AGAIN|fetch failed|socket hang up|temporarily unavailable|overloaded|HTTP (?:408|425|5\d\d)\b|upstream.*5\d\d/i.test(message)) {
    return { kind: "transient", reason: "temporary_provider_or_network_failure" };
  }
  return { kind: "permanent", reason: "non_retryable_execution_failure" };
}

export function buildRetrySchedule(retryCount, now = Date.now()) {
  if (!Number.isSafeInteger(retryCount) || retryCount < 0 || !Number.isFinite(now)) {
    throw new TypeError("Contagem de tentativas ou relógio inválido.");
  }
  const nextCount = retryCount + 1;
  if (nextCount > MAX_DURABLE_TASK_RETRIES) {
    return { retry: false, retryCount, nextAttemptAt: null, retryAt: null };
  }
  const retryAt = now + RETRY_DELAYS_MS[nextCount - 1];
  return { retry: true, retryCount: nextCount, nextAttemptAt: new Date(retryAt).toISOString(), retryAt };
}

export function isDurableTaskRetryDue(job, now = Date.now()) {
  if (job?.status !== "retrying") return false;
  const parsed = typeof job.nextAttemptAt === "string" ? Date.parse(job.nextAttemptAt) : Number.NaN;
  const dueAt = Number.isFinite(parsed) ? parsed : Number(job.retryAt);
  return !Number.isFinite(dueAt) || dueAt <= now;
}

export function transitionDurableTask(job, action, now = Date.now()) {
  if (!isRecord(job) || typeof action !== "string" || !Number.isFinite(now)) {
    return { ok: false, error: "Ação de tarefa inválida." };
  }
  const terminal = new Set(["completed", "cancelled"]);
  const timestamp = new Date(now).toISOString();
  if (action === "cancel") {
    if (terminal.has(job.status)) return { ok: false, error: "Esta tarefa já está em estado terminal." };
    return { ok: true, job: { ...job, status: "cancelled", executionId: null, leaseUntil: null, retryAt: null, nextAttemptAt: null,
      checkpoint: { ...(isRecord(job.checkpoint) ? job.checkpoint : {}), stage: "cancelled", cancelledAt: timestamp }, updatedAt: timestamp } };
  }
  if (action === "pause") {
    if (!["queued", "running", "checkpointed", "retrying"].includes(job.status)) {
      return { ok: false, error: "Somente tarefas pendentes ou em execução podem ser pausadas." };
    }
    return { ok: true, job: { ...job, status: "paused", executionId: null, leaseUntil: null, retryAt: null, nextAttemptAt: null,
      checkpoint: { ...(isRecord(job.checkpoint) ? job.checkpoint : {}), stage: "paused", pausedAt: timestamp }, updatedAt: timestamp } };
  }
  if (action === "resume" || action === "retry") {
    const allowed = action === "resume" ? ["paused", "blocked"] : ["failed", "blocked"];
    if (!allowed.includes(job.status)) return { ok: false, error: action === "resume"
      ? "Somente tarefas pausadas ou bloqueadas podem ser retomadas."
      : "Somente tarefas com falha ou bloqueadas podem ser repetidas manualmente." };
    const previousRetryCount = Number.isSafeInteger(job.retryCount) && job.retryCount >= 0 ? job.retryCount : 0;
    const resetRetryBudget = action === "retry" || job.status === "blocked";
    return { ok: true, job: {
      ...job,
      status: "queued",
      executionId: null,
      leaseUntil: null,
      retryAt: null,
      nextAttemptAt: null,
      retryCount: resetRetryBudget ? 0 : previousRetryCount,
      blockedReason: null,
      error: null,
      updatedAt: timestamp,
      checkpoint: {
        ...(isRecord(job.checkpoint) ? job.checkpoint : {}),
        stage: "resume_requested",
        resumedAt: timestamp,
        previousBlockedReason: typeof job.blockedReason === "string" ? job.blockedReason : null,
        previousRetryCount,
        retryBudgetReset: resetRetryBudget,
      },
    } };
  }
  return { ok: false, error: "Ação não permitida. Use cancel, pause, resume ou retry." };
}
