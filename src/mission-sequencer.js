import { containsNashCheckpointTruncation } from "./checkpoints.js";
export const MAX_MISSION_STEPS = 8;

export const NASH_CONTINUOUS_EXECUTION_POLICY = [
  "PROTOCOLO DE EXECUÇÃO CONTÍNUA NASH — PRIORIDADE MÁXIMA:",
  "1. Converta objetivos grandes em etapas ordenadas com critérios de aceitação observáveis.",
  "2. Execute somente a primeira etapa ainda não verificada; não pule etapas.",
  "3. Uma etapa só é concluída quando o executor retorna sucesso e entrega evidência rastreável; plano, intenção ou saída vazia não contam.",
  "4. Registre checkpoint, resultado e próximo passo após cada etapa; retome do primeiro item incompleto.",
  "5. Em falha, permaneça na etapa, diagnostique e aplique engenharia reversa, inversa e direta, respeitando limites.",
  "6. Em bloqueio externo, marque a etapa como bloqueada e não declare a missão concluída.",
  "7. Consulte checkpoints e evidências antes de repetir trabalho já verificado.",
  "8. Processe missões em lotes limitados e retomáveis.",
  "9. Continue enquanto houver etapas executáveis e limites seguros.",
  "10. Nunca alegue execução em segundo plano sem worker/fila persistente ativo."
].join("\n");

const NEGATIVE_MISSION_STATES = new Set([
  "blocked", "cancelled", "canceled", "error", "failed", "incomplete",
  "pending", "queued", "running", "unknown",
]);
const NON_EVIDENCE_METADATA_KEYS = new Set([
  "status", "state", "success", "ok", "completed", "verified",
  "runId", "toolId", "contractVersion", "timestamps", "startedAt", "completedAt",
]);

function hasMissionEvidenceValue(value, seen) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some(entry => hasMissionEvidenceValue(entry, seen));
  if (value.error || value.success === false || value.ok === false ||
      value.completed === false || value.verified === false) return false;
  for (const key of ["status", "state"]) {
    if (typeof value[key] === "string" && NEGATIVE_MISSION_STATES.has(value[key].trim().toLowerCase())) return false;
  }
  return Object.entries(value).some(([key, entry]) =>
    key !== "error" && !NON_EVIDENCE_METADATA_KEYS.has(key) && hasMissionEvidenceValue(entry, seen)
  );
}

export function hasMissionEvidence(value) {
  if (value === null || value === undefined || containsNashCheckpointTruncation(value)) return false;
  return hasMissionEvidenceValue(value, new WeakSet());
}

// Uma etapa registrada como concluída continua concluída na retomada.
// mission.run verifica a evidência contra a saída bruta do executor ANTES
// de registrar status "completed"; o resultado guardado no checkpoint é um
// registro compactado (uma saída larga vira marcador de truncamento, e um
// relatório de estado como {state: "completed"} é metadado, não evidência).
// Revalidar a conclusão contra o valor compactado confundiria perda de
// compactação com perda de evidência. O status do checkpoint é o resultado
// autoritativo; só um resultado ausente reabre a etapa. Aceita tanto o
// formato de checkpoint ({stage, status, result}) quanto o de resultado
// restaurado ({status, output}).
export function isRecordedMissionStepCompleted(record) {
  if (!record || typeof record !== "object" || record.status !== "completed") return false;
  if (record.stage !== undefined && record.stage !== "step_finished") return false;
  const evidence = record.result !== undefined ? record.result : record.output;
  return evidence !== null && evidence !== undefined;
}

export function getNextMissionStep(steps) {
  if (!Array.isArray(steps) || !steps.length) return { status: "invalid", reason: "A missão precisa conter etapas." };
  const terminal = new Set(["verified", "completed"]);
  const blocked = new Set(["blocked", "failed"]);
  const firstOpen = steps.findIndex(step => !step || !terminal.has(step.status));
  if (firstOpen < 0) return { status: "completed", nextIndex: null, reason: "Todas as etapas possuem estado terminal de conclusão." };
  const step = steps[firstOpen];
  if (blocked.has(step?.status)) return { status: step.status, nextIndex: firstOpen, reason: "A etapa atual precisa ser resolvida antes de avançar." };
  return { status: "execute", nextIndex: firstOpen, reason: "Executar somente a primeira etapa ainda não verificada." };
}

export function canAdvanceMission(steps, completedIndex, evidenceVerified = false) {
  if (!Array.isArray(steps) || !Number.isInteger(completedIndex) || completedIndex < 0 || completedIndex >= steps.length) return false;
  if (!evidenceVerified || !["verified", "completed"].includes(steps[completedIndex]?.status)) return false;
  if (steps.slice(0, completedIndex).some(step => !["verified", "completed"].includes(step?.status))) return false;
  return true;
}

export function isMissionStepCountValid(count) {
  return Number.isInteger(count) && count >= 1 && count <= MAX_MISSION_STEPS;
}

/* NASH DUO — autoria da missão (auditoria Nashverse §7/§9). O Mission
 * Engine já EXISTE; o registro ganha só três campos, todos opcionais e
 * retrocompatíveis: owner (quem coordena a missão; o NASH por padrão),
 * author (quem executou a etapa; o NASH por padrão) e reviewedBy (quem
 * revisou o resultado da etapa; null até haver revisão). Registros
 * antigos sem esses campos continuam válidos: os leitores assumem
 * owner "nash", author "nash" e reviewedBy null. Valores já presentes
 * e válidos são preservados; só o ausente ou inválido ganha o default. */
export const DUO_MISSION_AUTHORS = ["nash", "fashionbat"];

export function withMissionStepAuthorship(record, authorship = {}) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return record;
  const pick = (given, current) =>
    DUO_MISSION_AUTHORS.includes(given) ? given
    : DUO_MISSION_AUTHORS.includes(current) ? current : "nash";
  const reviewedBy =
    DUO_MISSION_AUTHORS.includes(authorship.reviewedBy) ? authorship.reviewedBy
    : DUO_MISSION_AUTHORS.includes(record.reviewedBy) ? record.reviewedBy : null;
  return { ...record, owner: pick(authorship.owner, record.owner), author: pick(authorship.author, record.author), reviewedBy };
}
