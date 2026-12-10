/* MULTIVERSE — Adapter por plataforma (Fase 6, K-16).
 *
 * O adapter SÓ consome evidência informada pelo chamador: valida o frescor
 * (5 min) e devolve o candidato. Ele NUNCA sonda o ambiente, NUNCA executa
 * nada — `executionStarted` é sempre `false`. Evidência velha ou inválida
 * devolve `detected: false` com o motivo (fail-closed): sem evidência
 * fresca, nenhum ambiente é considerado detectado.
 *
 * Evidência (entrada, dado puro do chamador):
 *   { platform: "linux" | "windows" | "android",
 *     available: boolean, authorized: boolean, free: boolean,
 *     running: boolean, capabilities: string[], checkedAt: ISO string,
 *     hostId?: string }
 * Candidato (saída):
 *   { detected, platform, available, authorized, free, running,
 *     capabilities[], executionStarted: false, checkedAt, ageMs, reason }
 *
 * Referência: PRs draft #204 (Linux), #205 (Windows), #206 (Android) —
 * o padrão já provado nelas, reimplementado aqui sem sondagem.
 */

export const MULTIVERSE_PLATFORMS = ["linux", "windows", "android"];
export const EVIDENCE_MAX_AGE_MS = 5 * 60 * 1000;
export const MAX_CAPABILITIES = 32;
export const CAPABILITY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

function evidenceAgeMs(checkedAt, now) {
  const checked = checkedAt instanceof Date ? checkedAt.getTime() : Date.parse(checkedAt);
  if (!Number.isFinite(checked)) return null;
  const nowMs = now instanceof Date ? now.getTime() : now ? Date.parse(now) : Date.now();
  return Number.isFinite(nowMs) ? nowMs - checked : null;
}

/* Valida a evidência sem executar nada. Devolve { valid, errors[] }. */
export function validateEvidence(evidence, { now } = {}) {
  const errors = [];
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) {
    return { valid: false, errors: ["Evidência inválida: use um objeto."] };
  }
  if (!MULTIVERSE_PLATFORMS.includes(evidence.platform)) {
    errors.push(`Plataforma inválida: ${evidence.platform}.`);
  }
  for (const field of ["available", "authorized", "free", "running"]) {
    if (typeof evidence[field] !== "boolean") errors.push(`Campo inválido: ${field} deve ser true/false.`);
  }
  if (!Array.isArray(evidence.capabilities)) {
    errors.push("Capabilities inválidas: use uma lista.");
  } else {
    if (evidence.capabilities.length > MAX_CAPABILITIES) errors.push(`Capabilities acima do limite (${MAX_CAPABILITIES}).`);
    const seen = new Set();
    for (const capability of evidence.capabilities) {
      if (typeof capability !== "string" || !CAPABILITY_PATTERN.test(capability)) {
        errors.push(`Capability inválida: ${capability}.`);
        break;
      }
      if (seen.has(capability)) { errors.push(`Capability duplicada: ${capability}.`); break; }
      seen.add(capability);
    }
  }
  if (typeof evidence.hostId !== "undefined" && (typeof evidence.hostId !== "string" || !evidence.hostId.trim() || evidence.hostId.length > 128)) {
    errors.push("hostId inválido.");
  }
  const ageMs = evidenceAgeMs(evidence.checkedAt, now);
  if (ageMs === null) {
    errors.push("checkedAt inválido: use uma data ISO.");
  } else if (ageMs < 0) {
    errors.push("checkedAt no futuro: evidência inválida.");
  } else if (ageMs > EVIDENCE_MAX_AGE_MS) {
    errors.push(`Evidência velha: ${Math.round(ageMs / 1000)}s (máx. ${EVIDENCE_MAX_AGE_MS / 1000}s).`);
  }
  return { valid: errors.length === 0, errors };
}

function undetectedCandidate(platform, reason) {
  return {
    detected: false,
    platform: typeof platform === "string" ? platform : null,
    available: false,
    authorized: false,
    free: false,
    running: false,
    capabilities: [],
    executionStarted: false,
    checkedAt: null,
    ageMs: null,
    reason,
  };
}

/* Adapta a evidência em candidato. Nunca sonda, nunca executa. */
export function adaptEnvironment(evidence, { now } = {}) {
  const { valid, errors } = validateEvidence(evidence, { now });
  if (!valid) return undetectedCandidate(evidence?.platform, errors[0]);
  const ageMs = evidenceAgeMs(evidence.checkedAt, now);
  return {
    detected: true,
    platform: evidence.platform,
    available: evidence.available,
    authorized: evidence.authorized,
    free: evidence.free,
    running: evidence.running,
    capabilities: [...new Set(evidence.capabilities)].sort(),
    executionStarted: false,
    checkedAt: new Date(evidence.checkedAt).toISOString(),
    ageMs,
    hostId: typeof evidence.hostId === "string" ? evidence.hostId : null,
    reason: null,
  };
}
