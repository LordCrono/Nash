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

const NON_SUCCESS_STATES = new Set([
  "failed", "failure", "blocked", "error", "cancelled", "canceled",
  "rejected", "pending", "queued", "running", "retrying", "not_started",
  "in_progress", "incomplete", "unknown",
]);

function containsTruncatedCheckpoint(value, seen = new WeakSet()) {
  if (!value || typeof value !== "object") return false;
  if (value.__nashCheckpointTruncated === true) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some(entry => containsTruncatedCheckpoint(entry, seen));
}

export function compactMissionCheckpointValue(value, depth = 0, seen = new WeakSet()) {
  const truncated = () => ({ __nashCheckpointTruncated: true });
  if (typeof value === "string") return value.length > 100 ? truncated() : value;
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return truncated();
  seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 2) return truncated();
    const items = value.map(item => compactMissionCheckpointValue(item, depth + 1, seen));
    if (items.some(item => item?.__nashCheckpointTruncated === true)) return truncated();
    seen.delete(value);
    return items;
  }
  if (depth >= 2) return truncated();
  const entries = Object.entries(value);
  if (entries.length > 4 || entries.some(([key]) =>
    /(?:datauri|binary|audioBytes|secret|password|credential|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization)/i.test(key)
  )) return truncated();
  const compacted = {};
  for (const [key, item] of entries) {
    const compactedItem = compactMissionCheckpointValue(item, depth + 1, seen);
    if (compactedItem?.__nashCheckpointTruncated === true) return truncated();
    compacted[key] = compactedItem;
  }
  seen.delete(value);
  return compacted;
}

export function hasMissionEvidence(value, seen = new WeakSet()) {
  if (value === null || value === undefined || containsTruncatedCheckpoint(value)) return false;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized.length > 0 && !NON_SUCCESS_STATES.has(normalized);
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (typeof value === "object") {
    if (seen.has(value)) return false;
    seen.add(value);
    if (Array.isArray(value)) return value.some(entry => hasMissionEvidence(entry, seen));
    if (value.error || value.completed === false || value.ok === false || value.success === false || value.verified === false) return false;
    const state = typeof value.status === "string" ? value.status : value.state;
    if (typeof state === "string" && NON_SUCCESS_STATES.has(state.trim().toLowerCase())) return false;
    return Object.entries(value).some(([key, entry]) =>
      !["error", "status", "state", "completed", "ok", "success", "verified"].includes(key) && hasMissionEvidence(entry, seen)
    );
  }
  return false;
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
