import { buildStableFingerprint } from "./durable-task-policy.js";
import { DUO_MISSION_AUTHORS, hasMissionEvidence } from "./mission-sequencer.js";

export const MAX_DURABLE_WORK_LEDGER_RECORDS = 300;
export const MAX_DURABLE_WORK_LEDGER_RESULT_BYTES = 4096;

const REUSABLE_TOOL_IDS = new Set(["delta.plan"]);
const SHA256_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TOOL_ID_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){1,3}$/;
const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

function serializedResult(result) {
  try {
    const value = JSON.stringify(result);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export function isDurableWorkLedgerRecordShape(record) {
  if (!isRecord(record) || !SHA256_PATTERN.test(record.fingerprint || "") ||
      !TOOL_ID_PATTERN.test(record.toolId || "") || !REUSABLE_TOOL_IDS.has(record.toolId) ||
      typeof record.revision !== "string" || !record.revision.trim() || record.revision !== record.revision.trim() || record.revision.length > 160 ||
      typeof record.missionId !== "string" || !record.missionId.trim() || record.missionId.length > 120 ||
      typeof record.stepId !== "string" || !/^step-[1-8]$/.test(record.stepId) ||
      record.status !== "verified" || record.verificationScope !== "deterministic_plan_integrity" || !SHA256_PATTERN.test(record.resultHash || "") ||
      typeof record.completedAt !== "string" || !Number.isFinite(Date.parse(record.completedAt)) ||
      !isRecord(record.evidence) || record.evidence.verified !== true ||
      !Array.isArray(record.evidence.references) || record.evidence.references.length !== 2 ||
      /* FASE 5 — Lote E: owner é OPCIONAL. Registros antigos não o têm;
       * quando presente, tem de ser um autor do Duo — nunca inventado. */
      (record.owner !== undefined && !DUO_MISSION_AUTHORS.includes(record.owner))) {
    return false;
  }

  const serialized = serializedResult(record.result);
  if (!serialized || new TextEncoder().encode(serialized).byteLength > MAX_DURABLE_WORK_LEDGER_RESULT_BYTES ||
      !hasMissionEvidence(record.result)) return false;

  const [missionReference, hashReference] = record.evidence.references;
  return isRecord(missionReference) && missionReference.type === "mission_step" &&
    missionReference.reference === record.missionId + "/" + record.stepId &&
    missionReference.verified === true &&
    isRecord(hashReference) && hashReference.type === "result_sha256" &&
    hashReference.reference === record.resultHash && hashReference.verified === true;
}

export function createDurableWorkLedgerRecord({
  fingerprint, toolId, revision, missionId, stepId, result, resultHash,
  completedAt = new Date().toISOString(),
  /* FASE 5 — Lote E: owner opcional ("nash" | "fashionbat"). Só entra no
   * registro quando o chamador o conhece de fonte real; valor inválido
   * ou ausente é omitido, nunca inventado — ver o call site em
   * src/memory.js (a escrita do ledger). */
  owner,
} = {}) {
  if (!REUSABLE_TOOL_IDS.has(toolId)) return null;
  const record = {
    fingerprint,
    toolId,
    revision: typeof revision === "string" ? revision.trim() : revision,
    missionId,
    stepId,
    status: "verified",
    verificationScope: "deterministic_plan_integrity",
    result,
    resultHash,
    evidence: {
      verified: true,
      references: [
        { type: "mission_step", reference: missionId + "/" + stepId, verified: true },
        { type: "result_sha256", reference: resultHash, verified: true },
      ],
    },
    completedAt,
    ...(DUO_MISSION_AUTHORS.includes(owner) ? { owner } : {}),
  };
  return isDurableWorkLedgerRecordShape(record) ? record : null;
}

export async function findReusableDurableWorkLedgerRecord({
  fingerprint, toolId, revision, records = [],
} = {}) {
  if (!REUSABLE_TOOL_IDS.has(toolId) || !SHA256_PATTERN.test(fingerprint || "") ||
      typeof revision !== "string" || !revision.trim() || !Array.isArray(records)) return null;
  const normalizedRevision = revision.trim();

  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record?.fingerprint !== fingerprint || record?.toolId !== toolId || record?.revision !== normalizedRevision) continue;
    if (!isDurableWorkLedgerRecordShape(record)) continue;
    try {
      if (await buildStableFingerprint(record.result) !== record.resultHash) continue;
      return record;
    } catch {
      continue;
    }
  }
  return null;
}
