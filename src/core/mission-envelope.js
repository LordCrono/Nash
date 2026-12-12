/* NASH ∞ CORE-3 — MissionEnvelope + ContextPacket.
 *
 * One versioned mission object shared by the durable scheduler, durable
 * CORE memory, agents, tools, assets, checkpoints and evidence. This is an
 * additive layer over the existing NashMemory queue/memory: it creates no
 * second queue and no second memory. Bytes stay outside the envelope;
 * AssetRef/EvidenceRef carry references, hashes and provenance only.
 */

import { containsLikelySecret } from "../command-channel.js";
import { normalizeBackgroundPermissions } from "../background-permissions.js";

export const MISSION_ENVELOPE_CONTRACT = "nash-mission-envelope";
export const MISSION_ENVELOPE_VERSION = 1;
export const CONTEXT_PACKET_CONTRACT = "nash-context-packet";
export const CONTEXT_PACKET_VERSION = 1;

export const MISSION_ORIGINS = Object.freeze([
  "chat", "command", "schedule", "studio", "music", "system",
]);
export const MISSION_PERSONAS = Object.freeze(["nash", "fashionbat"]);
export const MISSION_STATUSES = Object.freeze([
  "planning", "awaiting_approval", "queued", "running", "checkpointed",
  "paused", "blocked", "completed", "failed", "cancelled",
]);
export const AGENT_ROLES = Object.freeze([
  "planner", "researcher", "programmer", "analyst", "music", "image",
  "video", "automation", "reviewer",
]);
export const PERMISSION_TIERS = Object.freeze({
  0: "read_or_planning",
  1: "reversible_own_space_write",
  2: "scarce_resource_or_generation",
  3: "external_effect",
  4: "critical_or_irreversible",
});

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STEP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const ASSET_KINDS = new Set(["audio", "image", "video", "document", "code", "workflow", "other"]);
const ASSET_STORAGE = new Set(["r2", "do-meta", "local", "colab-ephemeral", "external"]);
const ASSET_RIGHTS = new Set(["owner", "generated", "licensed", "licensed-research-only", "unknown"]);
const ASSET_RETENTION = new Set(["permanent", "project", "temporary"]);
const RESULT_STATUSES = new Set(["completed", "failed", "blocked", "incomplete"]);
const MAX_STEPS = 32;
const MAX_ASSETS = 32;
const MAX_EVIDENCE = 64;
const MAX_MEMORY_REFS = 24;
const MAX_ENVELOPE_BYTES = 30_000;

const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const clone = value => JSON.parse(JSON.stringify(value));

function fail(message) {
  throw new TypeError(`MissionEnvelope: ${message}`);
}

function boundedString(value, field, max, { required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${field} é obrigatório.`);
    return null;
  }
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    fail(`${field} inválido — esperado texto de até ${max} caracteres.`);
  }
  return value.trim();
}

function optionalId(value, field) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !ID_PATTERN.test(value)) fail(`${field} inválido.`);
  return value;
}

function stringList(value, field, { maxItems = 24, maxLength = 500 } = {}) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) fail(`${field} inválido.`);
  return value.map((item, index) => boundedString(item, `${field}[${index}]`, maxLength));
}

function assertNoSecret(value, field) {
  const serialized = JSON.stringify(value);
  if (serialized && containsLikelySecret(serialized)) {
    fail(`${field} parece conter uma credencial; segredos nunca entram no envelope/contexto.`);
  }
}

function boundedJson(value, field, maxBytes = 8_000) {
  if (value === undefined) return {};
  if (!isRecord(value)) fail(`${field} deve ser um objeto JSON.`);
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    fail(`${field} não é serializável em JSON.`);
  }
  if (!serialized || new TextEncoder().encode(serialized).byteLength > maxBytes) {
    fail(`${field} excede ${maxBytes} bytes.`);
  }
  assertNoSecret(value, field);
  return clone(value);
}

export function normalizeAssetRef(asset, field = "asset") {
  if (!isRecord(asset)) fail(`${field} inválido.`);
  const assetId = boundedString(asset.assetId, `${field}.assetId`, 128);
  if (!ID_PATTERN.test(assetId)) fail(`${field}.assetId inválido.`);
  if (!ASSET_KINDS.has(asset.kind)) fail(`${field}.kind inválido.`);
  if (!ASSET_STORAGE.has(asset.storage)) fail(`${field}.storage inválido.`);
  const rights = asset.rights ?? "unknown";
  const retention = asset.retention ?? "project";
  if (!ASSET_RIGHTS.has(rights)) fail(`${field}.rights inválido.`);
  if (!ASSET_RETENTION.has(retention)) fail(`${field}.retention inválido.`);
  if (asset.sha256 !== undefined && asset.sha256 !== null &&
      (typeof asset.sha256 !== "string" || !SHA256_PATTERN.test(asset.sha256))) {
    fail(`${field}.sha256 inválido.`);
  }
  if (asset.bytes !== undefined && asset.bytes !== null &&
      (!Number.isSafeInteger(asset.bytes) || asset.bytes < 0)) {
    fail(`${field}.bytes inválido.`);
  }
  const normalized = {
    assetId,
    kind: asset.kind,
    sha256: asset.sha256 ? asset.sha256.toLowerCase() : null,
    bytes: asset.bytes ?? null,
    mime: boundedString(asset.mime, `${field}.mime`, 128, { required: false }),
    storage: asset.storage,
    provenance: boundedJson(asset.provenance ?? {}, `${field}.provenance`, 2_000),
    rights,
    retention,
  };
  assertNoSecret(normalized, field);
  return normalized;
}

export function normalizeEvidenceRef(evidence, field = "evidence", now = () => Date.now()) {
  if (!isRecord(evidence)) fail(`${field} inválido.`);
  const check = boundedString(evidence.check, `${field}.check`, 80);
  if (!STEP_ID_PATTERN.test(check)) fail(`${field}.check inválido.`);
  const value = evidence.value === undefined ? null : evidence.value;
  if (value !== null && typeof value !== "string" && typeof value !== "number" &&
      typeof value !== "boolean" && !isRecord(value) && !Array.isArray(value)) {
    fail(`${field}.value inválido.`);
  }
  if (typeof value === "string" && value.length > 1_000) fail(`${field}.value excede 1000 caracteres.`);
  const at = evidence.at ?? new Date(now()).toISOString();
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) fail(`${field}.at inválido.`);
  const normalized = {
    evidenceId: optionalId(evidence.evidenceId, `${field}.evidenceId`),
    check,
    value: clone(value),
    at: new Date(at).toISOString(),
    stepId: evidence.stepId === undefined || evidence.stepId === null
      ? null
      : boundedString(evidence.stepId, `${field}.stepId`, 64),
    asset: evidence.asset ? normalizeAssetRef(evidence.asset, `${field}.asset`) : null,
  };
  if (normalized.stepId && !STEP_ID_PATTERN.test(normalized.stepId)) fail(`${field}.stepId inválido.`);
  assertNoSecret(normalized, field);
  return normalized;
}

function normalizePermissionGrant(input = {}) {
  if (!isRecord(input)) fail("permissions deve ser um objeto.");
  const background = normalizeBackgroundPermissions(input.background ?? []);
  if (background === null) fail("permissions.background contém permissão desconhecida.");
  const maxTier = input.maxTier ?? 1;
  if (!Number.isSafeInteger(maxTier) || maxTier < 0 || maxTier > 4) {
    fail("permissions.maxTier deve ser inteiro entre 0 e 4.");
  }
  const approvals = stringList(input.approvals ?? [], "permissions.approvals", {
    maxItems: 32,
    maxLength: 128,
  });
  for (const approval of approvals) {
    if (!ID_PATTERN.test(approval)) fail("permissions.approvals contém referência inválida.");
  }
  return {
    background,
    maxTier,
    paidInferenceConsent: input.paidInferenceConsent === true,
    approvals: [...new Set(approvals)],
  };
}

function normalizeBudget(input = {}) {
  if (!isRecord(input)) fail("budget deve ser um objeto.");
  const numberOrNull = (value, field) => {
    if (value === undefined || value === null) return null;
    if (!Number.isFinite(value) || value < 0) fail(`${field} inválido.`);
    return value;
  };
  return {
    paidInference: input.paidInference === true,
    gpuMinutes: numberOrNull(input.gpuMinutes, "budget.gpuMinutes"),
    modelCalls: numberOrNull(input.modelCalls, "budget.modelCalls"),
    maxCostBRL: numberOrNull(input.maxCostBRL, "budget.maxCostBRL") ?? 0,
  };
}

const TIER_BY_CLASSIFICATION = Object.freeze({
  read_only: 0,
  mutating: 1,
  confirmation: 2,
  forbidden: 4,
});
const SCARCE_TOOLS = new Set([
  "image.generate", "comfyui.generate", "video.submit", "audio.synthesize",
  "audio.transcribe", "voice.realtime", "chat.reply",
]);
const EXTERNAL_TOOLS = new Set(["google.oauth"]);
const CRITICAL_TOOLS = new Set(["library.delete", "assets.manage"]);
const PAID_OR_QUOTA_TOOLS = new Set([
  "image.generate", "audio.transcribe", "audio.synthesize", "voice.realtime", "chat.reply",
]);

function modalitiesFor(tool) {
  const text = `${tool.category || ""} ${tool.id || ""}`.toLowerCase();
  const modalities = new Set(["text"]);
  if (/image|comfyui/.test(text)) modalities.add("image");
  if (/video/.test(text)) modalities.add("video");
  if (/audio|voice/.test(text)) modalities.add("audio");
  if (/storage|library|assets|document/.test(text)) modalities.add("document");
  if (/development|code/.test(text)) modalities.add("code");
  return [...modalities];
}

/** Additive descriptor over the existing registry entry. Unknown or
 *  forbidden tools are classified conservatively; availability is copied,
 *  never upgraded by this layer. */
export function describeTool(tool, permissionManager = null) {
  if (!isRecord(tool) || typeof tool.id !== "string") fail("tool descriptor exige uma ferramenta do registry.");
  const classification = permissionManager?.classify
    ? permissionManager.classify(tool.id)
    : "forbidden";
  let tier = TIER_BY_CLASSIFICATION[classification] ?? 4;
  if (SCARCE_TOOLS.has(tool.id)) tier = Math.max(tier, 2);
  if (EXTERNAL_TOOLS.has(tool.id)) tier = Math.max(tier, 3);
  if (CRITICAL_TOOLS.has(tool.id)) tier = 4;
  const confirmation = permissionManager?.requiresConfirmation
    ? permissionManager.requiresConfirmation(tool.id)
    : null;
  return {
    toolId: tool.id,
    name: tool.name || tool.id,
    category: tool.category || "unknown",
    availability: tool.availability || "blocked",
    dispatch: tool.dispatch || "not_connected",
    executor: tool.executor || "unknown",
    executorKind: /comfyui|video/.test(tool.id)
      ? "external-gpu"
      : /durable|memory/.test(String(tool.executor || ""))
        ? "durable-object"
        : /google|openai|network/.test(String(tool.executor || ""))
          ? "external-api"
          : "worker",
    tier,
    tierName: PERMISSION_TIERS[tier],
    classification,
    confirmation,
    costClass: PAID_OR_QUOTA_TOOLS.has(tool.id) ? "paid-or-quota" : "free-or-local",
    modalities: modalitiesFor(tool),
    inputs: Array.isArray(tool.input) ? [...tool.input] : [],
    outputs: Array.isArray(tool.output) ? [...tool.output] : [],
    evidence: ["status", "output-or-error"],
    idempotent: ["core.plan", "singularity.plan", "delta.plan", "compute.inspect"].includes(tool.id),
  };
}

function normalizeAgentTask(step, index, { toolRegistry, permissionManager, permissions, budget }) {
  const field = `plan.steps[${index}]`;
  if (!isRecord(step)) fail(`${field} inválido.`);
  const stepId = boundedString(step.stepId, `${field}.stepId`, 64);
  if (!STEP_ID_PATTERN.test(stepId)) fail(`${field}.stepId inválido.`);
  const role = step.role ?? "planner";
  if (!AGENT_ROLES.includes(role)) fail(`${field}.role inválido.`);
  const toolId = step.toolId === undefined || step.toolId === null
    ? null
    : boundedString(step.toolId, `${field}.toolId`, 96);
  const tool = toolId ? toolRegistry?.get?.(toolId) : null;
  if (toolId && !tool) fail(`${field}.toolId não existe no registry: ${toolId}.`);
  const descriptor = tool ? describeTool(tool, permissionManager) : null;
  const declaredTier = step.permissionTier;
  if (declaredTier !== undefined &&
      (!Number.isSafeInteger(declaredTier) || declaredTier < 0 || declaredTier > 4)) {
    fail(`${field}.permissionTier inválido.`);
  }
  const permissionTier = Math.max(declaredTier ?? 0, descriptor?.tier ?? 0);
  const dependsOn = stringList(step.dependsOn ?? [], `${field}.dependsOn`, {
    maxItems: MAX_STEPS,
    maxLength: 64,
  });
  for (const dependency of dependsOn) {
    if (!STEP_ID_PATTERN.test(dependency) || dependency === stepId) {
      fail(`${field}.dependsOn contém dependência inválida.`);
    }
  }
  const evidenceRequired = stringList(step.evidenceRequired ?? [], `${field}.evidenceRequired`, {
    maxItems: 16,
    maxLength: 80,
  });
  for (const check of evidenceRequired) {
    if (!STEP_ID_PATTERN.test(check)) fail(`${field}.evidenceRequired contém check inválido.`);
  }
  const timeoutMs = step.timeoutMs ?? null;
  if (timeoutMs !== null && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0)) {
    fail(`${field}.timeoutMs inválido.`);
  }
  const retryMax = step.retry?.max ?? 0;
  if (!Number.isSafeInteger(retryMax) || retryMax < 0 || retryMax > 5) {
    fail(`${field}.retry.max inválido.`);
  }
  const approvalRef = optionalId(step.approvalRef, `${field}.approvalRef`);
  const blockers = [];
  if (descriptor && descriptor.dispatch !== "connected") blockers.push("tool_not_dispatchable");
  if (descriptor && descriptor.availability === "blocked") blockers.push("tool_blocked");
  if (permissionTier > permissions.maxTier) blockers.push("permission_tier_not_granted");
  if (permissionTier >= 3 && !approvalRef) blockers.push("human_approval_required");
  if (descriptor?.confirmation && !approvalRef && !permissions.approvals.includes(stepId)) {
    blockers.push("confirmation_required");
  }
  if (descriptor?.costClass === "paid-or-quota" &&
      !(budget.paidInference && permissions.paidInferenceConsent)) {
    blockers.push("paid_or_quota_consent_required");
  }
  return {
    stepId,
    role,
    toolId,
    tool: descriptor,
    input: boundedJson(step.input ?? {}, `${field}.input`),
    dependsOn: [...new Set(dependsOn)],
    parallelGroup: optionalId(step.parallelGroup, `${field}.parallelGroup`),
    permissionTier,
    approvalRef,
    timeoutMs,
    retry: { max: retryMax },
    acceptance: boundedString(step.acceptance, `${field}.acceptance`, 1_000),
    evidenceRequired,
    status: blockers.length ? "blocked" : "pending",
    blockers,
    attempts: 0,
    result: null,
  };
}

function validateDag(steps) {
  const byId = new Map();
  for (const step of steps) {
    if (byId.has(step.stepId)) fail(`plan.steps contém stepId duplicado: ${step.stepId}.`);
    byId.set(step.stepId, step);
  }
  for (const step of steps) {
    for (const dependency of step.dependsOn) {
      if (!byId.has(dependency)) fail(`dependência inexistente: ${step.stepId} -> ${dependency}.`);
    }
  }
  const visiting = new Set();
  const visited = new Set();
  const visit = stepId => {
    if (visiting.has(stepId)) fail("plan.steps contém ciclo de dependências.");
    if (visited.has(stepId)) return;
    visiting.add(stepId);
    for (const dependency of byId.get(stepId).dependsOn) visit(dependency);
    visiting.delete(stepId);
    visited.add(stepId);
  };
  for (const step of steps) visit(step.stepId);
}

function normalizeMemoryRefs(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_MEMORY_REFS) fail("context.memory inválido.");
  return value.map((item, index) => {
    const field = `context.memory[${index}]`;
    if (!isRecord(item)) fail(`${field} inválido.`);
    const kind = item.kind ?? "fact";
    if (!["preference", "decision", "fact", "episode"].includes(kind)) fail(`${field}.kind inválido.`);
    const normalized = {
      recordId: boundedString(item.recordId, `${field}.recordId`, 128),
      kind,
      excerpt: boundedString(item.excerpt, `${field}.excerpt`, 500),
      provenance: boundedString(item.provenance, `${field}.provenance`, 500),
    };
    if (!ID_PATTERN.test(normalized.recordId)) fail(`${field}.recordId inválido.`);
    assertNoSecret(normalized, field);
    return normalized;
  });
}

export function createMissionEnvelope(input = {}, {
  toolRegistry = null,
  permissionManager = null,
  createId = () => crypto.randomUUID(),
  now = () => Date.now(),
} = {}) {
  if (!isRecord(input)) fail("entrada deve ser um objeto.");
  const objective = boundedString(input.objective, "objective", 2_000);
  const origin = input.origin ?? "chat";
  const persona = input.persona ?? "nash";
  if (!MISSION_ORIGINS.includes(origin)) fail("origin inválido.");
  if (!MISSION_PERSONAS.includes(persona)) fail("persona inválida.");
  const permissions = normalizePermissionGrant(input.permissions ?? {});
  const budget = normalizeBudget(input.budget ?? {});
  const rawSteps = input.plan?.steps ?? input.steps ?? [];
  if (!Array.isArray(rawSteps) || rawSteps.length > MAX_STEPS) fail("plan.steps inválido.");
  const steps = rawSteps.map((step, index) => normalizeAgentTask(step, index, {
    toolRegistry,
    permissionManager,
    permissions,
    budget,
  }));
  validateDag(steps);
  const assets = (input.assets ?? []).map((asset, index) => normalizeAssetRef(asset, `assets[${index}]`));
  if (assets.length > MAX_ASSETS) fail("assets excede o limite.");
  if (new Set(assets.map(asset => asset.assetId)).size !== assets.length) fail("assets contém assetId duplicado.");
  const evidence = (input.evidence ?? []).map((item, index) =>
    normalizeEvidenceRef(item, `evidence[${index}]`, now));
  if (evidence.length > MAX_EVIDENCE) fail("evidence excede o limite.");
  const timestamp = new Date(now()).toISOString();
  const missionId = optionalId(input.missionId, "missionId") || createId();
  const contextId = optionalId(input.contextId, "contextId") || createId();
  if (!ID_PATTERN.test(missionId) || !ID_PATTERN.test(contextId)) fail("missionId/contextId inválido.");
  const contextInput = isRecord(input.context) ? input.context : {};
  const envelope = {
    contract: MISSION_ENVELOPE_CONTRACT,
    version: MISSION_ENVELOPE_VERSION,
    missionId,
    projectId: optionalId(input.projectId, "projectId"),
    objective,
    origin,
    persona,
    status: steps.some(step => step.blockers.length) ? "blocked" : "planning",
    plan: { version: 1, steps },
    context: {
      contract: CONTEXT_PACKET_CONTRACT,
      version: CONTEXT_PACKET_VERSION,
      contextId,
      missionId,
      assembledAt: timestamp,
      goal: boundedString(contextInput.goal ?? objective, "context.goal", 2_000),
      acceptanceCriteria: stringList(
        contextInput.acceptanceCriteria ?? steps.map(step => step.acceptance),
        "context.acceptanceCriteria",
        { maxItems: MAX_STEPS, maxLength: 1_000 },
      ),
      project: input.projectId ? {
        id: input.projectId,
        kind: boundedString(contextInput.projectKind ?? "other", "context.projectKind", 40),
        summaryRef: optionalId(contextInput.projectSummaryRef, "context.projectSummaryRef"),
      } : null,
      memory: normalizeMemoryRefs(contextInput.memory),
      assetIds: assets.map(asset => asset.assetId),
      constraints: stringList(contextInput.constraints ?? ["R$ 0"], "context.constraints", {
        maxItems: 24,
        maxLength: 500,
      }),
      priorResults: [],
      openQuestions: stringList(contextInput.openQuestions ?? [], "context.openQuestions", {
        maxItems: 24,
        maxLength: 500,
      }),
    },
    permissions,
    budget,
    assets,
    evidence,
    checkpoint: {
      cursor: 0,
      stage: "started",
      completedStepIds: [],
      blockedStepIds: steps.filter(step => step.blockers.length).map(step => step.stepId),
      nextStepId: steps.find(step => !step.blockers.length && !step.dependsOn.length)?.stepId || null,
      hash: null,
    },
    scheduler: { jobId: null, status: null, checkpoint: null },
    revision: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  assertNoSecret(envelope, "envelope");
  if (new TextEncoder().encode(JSON.stringify(envelope)).byteLength > MAX_ENVELOPE_BYTES) {
    fail(`envelope excede ${MAX_ENVELOPE_BYTES} bytes; use referências, não cópias.`);
  }
  return envelope;
}

export function normalizeAgentResult(result, step, now = () => Date.now()) {
  if (!isRecord(result)) fail("AgentResult inválido.");
  if (result.stepId !== step.stepId) fail("AgentResult.stepId não corresponde à etapa.");
  if (!RESULT_STATUSES.has(result.status)) fail("AgentResult.status inválido.");
  const evidence = (result.evidence ?? []).map((item, index) =>
    normalizeEvidenceRef({ ...item, stepId: item.stepId ?? step.stepId }, `result.evidence[${index}]`, now));
  if (evidence.length > MAX_EVIDENCE) fail("result.evidence excede o limite.");
  if (result.status === "completed") {
    const checks = new Set(evidence.map(item => item.check));
    const missing = step.evidenceRequired.filter(check => !checks.has(check));
    if (missing.length) {
      fail(`etapa concluída sem evidência obrigatória: ${missing.join(", ")}.`);
    }
  }
  const usage = isRecord(result.usage) ? result.usage : {};
  const usageNumber = (value, field) => {
    if (value === undefined || value === null) return 0;
    if (!Number.isFinite(value) || value < 0) fail(`${field} inválido.`);
    return value;
  };
  const normalized = {
    stepId: step.stepId,
    status: result.status,
    output: boundedJson(result.output ?? {}, "result.output"),
    evidence,
    failure: result.failure ? {
      category: boundedString(result.failure.category, "result.failure.category", 80),
      retryable: result.failure.retryable === true,
      message: boundedString(result.failure.message ?? "Falha sem mensagem.", "result.failure.message", 1_000),
    } : null,
    usage: {
      modelCalls: usageNumber(usage.modelCalls, "result.usage.modelCalls"),
      gpuSeconds: usageNumber(usage.gpuSeconds, "result.usage.gpuSeconds"),
      costBRL: usageNumber(usage.costBRL, "result.usage.costBRL"),
    },
    recordedAt: new Date(now()).toISOString(),
  };
  if (normalized.status === "completed" && normalized.failure) {
    fail("AgentResult completed não pode carregar failure.");
  }
  if (["failed", "blocked"].includes(normalized.status) && !normalized.failure) {
    fail(`AgentResult ${normalized.status} exige failure.category/message.`);
  }
  assertNoSecret(normalized, "result");
  return normalized;
}

function missionKey(missionId) {
  if (typeof missionId !== "string" || !ID_PATTERN.test(missionId)) fail("missionId inválido.");
  return `mission:${missionId}`;
}

function deriveStatus(envelope) {
  const steps = envelope.plan.steps;
  if (steps.length && steps.every(step => step.status === "completed")) return "completed";
  if (steps.some(step => step.status === "failed")) return "failed";
  if (steps.some(step => step.status === "blocked" || step.blockers.length)) return "blocked";
  if (steps.some(step => ["completed", "incomplete"].includes(step.status))) return "checkpointed";
  return envelope.scheduler.jobId ? "queued" : "planning";
}

export function createCoreMissionService({
  taskScheduler,
  memoryProvider,
  toolRegistry = null,
  permissionManager = null,
  observability = null,
  createId = () => crypto.randomUUID(),
  now = () => Date.now(),
} = {}) {
  if (!taskScheduler || typeof taskScheduler.schedule !== "function" ||
      typeof taskScheduler.get !== "function") {
    fail("serviço exige taskScheduler do CORE.");
  }
  if (!memoryProvider || typeof memoryProvider.get !== "function" ||
      typeof memoryProvider.put !== "function" || typeof memoryProvider.list !== "function") {
    fail("serviço exige memoryProvider do CORE.");
  }
  const locks = new Map();
  const observe = async (name, fields) => {
    if (!observability?.event) return false;
    try {
      await observability.event(name, fields);
      return true;
    } catch {
      // Mission state is already durable; observability failure must not
      // turn a persisted mission into a false failure or duplicate it.
      return false;
    }
  };
  const withLock = (missionId, operation) => {
    const previous = locks.get(missionId) || Promise.resolve();
    const run = previous.catch(() => {}).then(operation);
    locks.set(missionId, run.catch(() => {}));
    return run;
  };

  async function persist(envelope) {
    envelope.updatedAt = new Date(now()).toISOString();
    if (new TextEncoder().encode(JSON.stringify(envelope)).byteLength > MAX_ENVELOPE_BYTES) {
      fail(`envelope excede ${MAX_ENVELOPE_BYTES} bytes; use referências, não cópias.`);
    }
    await memoryProvider.put(missionKey(envelope.missionId), envelope);
    return clone(envelope);
  }

  async function readStored(missionId) {
    const envelope = await memoryProvider.get(missionKey(missionId));
    return envelope ? clone(envelope) : null;
  }

  const service = {
    contract: MISSION_ENVELOPE_CONTRACT,
    version: MISSION_ENVELOPE_VERSION,

    async create(input = {}, { schedule = true, runAt, idempotencyKey } = {}) {
      const envelope = createMissionEnvelope(input, {
        toolRegistry,
        permissionManager,
        createId,
        now,
      });
      return withLock(envelope.missionId, async () => {
        const existing = await readStored(envelope.missionId);
        if (existing) {
          if (existing.objective !== envelope.objective || existing.projectId !== envelope.projectId) {
            fail("missionId já existe com objetivo/projeto diferente.");
          }
          return service.get(envelope.missionId);
        }
        await persist(envelope);
        if (!schedule) return clone(envelope);
        try {
          const job = await taskScheduler.schedule({
            title: envelope.objective.slice(0, 120),
            input: JSON.stringify({
              kind: MISSION_ENVELOPE_CONTRACT,
              missionId: envelope.missionId,
              contextId: envelope.context.contextId,
              projectId: envelope.projectId,
              objective: envelope.objective.slice(0, 1_200),
            }),
            runAt,
            permissions: envelope.permissions.background,
            idempotencyKey: idempotencyKey || `mission-${envelope.missionId}`,
            paidInferenceConsent:
              envelope.budget.paidInference && envelope.permissions.paidInferenceConsent,
          });
          envelope.scheduler = {
            jobId: job.id,
            status: job.status,
            checkpoint: job.checkpoint || null,
          };
          envelope.status = deriveStatus(envelope);
          envelope.revision += 1;
          const persisted = await persist(envelope);
          await observe("mission.created", {
            missionId: persisted.missionId,
            projectId: persisted.projectId,
            status: persisted.status,
            jobId: persisted.scheduler.jobId,
            steps: persisted.plan.steps.length,
          });
          return persisted;
        } catch (error) {
          envelope.status = "blocked";
          envelope.checkpoint.stage = "scheduler_blocked";
          envelope.evidence.push(normalizeEvidenceRef({
            check: "scheduler-error",
            value: String(error?.message || error).slice(0, 1_000),
          }, "evidence.scheduler", now));
          envelope.revision += 1;
          await persist(envelope);
          throw error;
        }
      });
    },

    async get(missionId) {
      const envelope = await readStored(missionId);
      if (!envelope) return null;
      if (envelope.scheduler?.jobId) {
        const job = await taskScheduler.get(envelope.scheduler.jobId);
        if (job) {
          envelope.scheduler.status = job.status;
          envelope.scheduler.checkpoint = job.checkpoint || null;
          if (["paused", "cancelled", "failed", "completed"].includes(job.status) &&
              envelope.status !== "completed") {
            envelope.status = job.status;
          }
        }
      }
      return envelope;
    },

    async list() {
      const keys = await memoryProvider.list("mission:");
      const missions = [];
      for (const key of keys) {
        const envelope = await memoryProvider.get(key);
        if (envelope?.contract === MISSION_ENVELOPE_CONTRACT) missions.push(clone(envelope));
      }
      return missions.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    },

    async contextForStep(missionId, stepId) {
      const envelope = await service.get(missionId);
      if (!envelope) return null;
      const step = envelope.plan.steps.find(item => item.stepId === stepId);
      if (!step) fail(`etapa não encontrada: ${stepId}.`);
      const completed = new Set(envelope.checkpoint.completedStepIds);
      const unmetDependencies = step.dependsOn.filter(dependency => !completed.has(dependency));
      return {
        ...clone(envelope.context),
        assembledAt: new Date(now()).toISOString(),
        step: clone(step),
        assets: clone(envelope.assets),
        permissions: clone(envelope.permissions),
        budget: clone(envelope.budget),
        checkpoint: clone(envelope.checkpoint),
        ready: unmetDependencies.length === 0 && step.blockers.length === 0,
        unmetDependencies,
      };
    },

    async recordStepResult(missionId, result, { expectedRevision } = {}) {
      return withLock(missionId, async () => {
        const envelope = await readStored(missionId);
        if (!envelope) fail("missão não encontrada.");
        if (expectedRevision !== undefined && expectedRevision !== envelope.revision) {
          fail(`revisão obsoleta: esperado ${expectedRevision}, atual ${envelope.revision}.`);
        }
        const step = envelope.plan.steps.find(item => item.stepId === result?.stepId);
        if (!step) fail(`etapa não encontrada: ${String(result?.stepId)}.`);
        const completed = new Set(envelope.checkpoint.completedStepIds);
        const unmet = step.dependsOn.filter(dependency => !completed.has(dependency));
        if (unmet.length && result.status === "completed") {
          fail(`etapa não pode concluir antes das dependências: ${unmet.join(", ")}.`);
        }
        if (step.blockers.length && result.status === "completed") {
          fail(`etapa bloqueada não pode ser concluída: ${step.blockers.join(", ")}.`);
        }
        const normalized = normalizeAgentResult(result, step, now);
        step.result = normalized;
        step.status = normalized.status;
        step.attempts = (step.attempts || 0) + 1;
        envelope.evidence = [...envelope.evidence, ...normalized.evidence].slice(-MAX_EVIDENCE);
        envelope.checkpoint.completedStepIds = envelope.plan.steps
          .filter(item => item.status === "completed")
          .map(item => item.stepId);
        envelope.checkpoint.blockedStepIds = envelope.plan.steps
          .filter(item => item.status === "blocked" || item.blockers.length)
          .map(item => item.stepId);
        envelope.checkpoint.cursor = envelope.checkpoint.completedStepIds.length;
        const completedIds = new Set(envelope.checkpoint.completedStepIds);
        envelope.checkpoint.nextStepId = envelope.plan.steps.find(step =>
          ["pending", "incomplete"].includes(step.status) &&
          !step.blockers.length &&
          step.dependsOn.every(dependency => completedIds.has(dependency)))?.stepId || null;
        envelope.checkpoint.stage = normalized.status === "completed"
          ? "tool_finished"
          : normalized.status;
        envelope.context.priorResults = envelope.plan.steps
          .filter(item => item.result)
          .map(item => ({
            stepId: item.stepId,
            status: item.result.status,
            evidenceChecks: item.result.evidence.map(evidence => evidence.check),
            recordedAt: item.result.recordedAt,
          }));
        envelope.status = deriveStatus(envelope);
        envelope.revision += 1;
        const persisted = await persist(envelope);
        await observe("mission.step_recorded", {
          missionId: persisted.missionId,
          projectId: persisted.projectId,
          stepId: normalized.stepId,
          status: normalized.status,
          missionStatus: persisted.status,
          evidenceChecks: normalized.evidence.map(item => item.check),
        });
        return persisted;
      });
    },
  };
  return Object.freeze(service);
}
