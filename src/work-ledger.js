const isRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
}

export function buildWorkFingerprint(toolId, input = {}) {
  if (typeof toolId !== "string" || !/^[a-z][a-z0-9]*(?:\\.[a-z][a-z0-9]*){1,3}$/.test(toolId) || !isRecord(input)) {
    throw new TypeError("Ferramenta e entrada inválidas para identificar o trabalho.");
  }
  return toolId + ":" + JSON.stringify(stableValue(input));
}

export function validateWorkEvidence(evidence) {
  if (!isRecord(evidence) || evidence.verified !== true || !Array.isArray(evidence.references) || !evidence.references.length) {
    return { valid: false, reason: "A conclusão exige evidência verificada e referências rastreáveis." };
  }
  const references = evidence.references.filter(item =>
    isRecord(item) && item.verified === true &&
    typeof item.type === "string" && item.type.trim() &&
    typeof item.reference === "string" && item.reference.trim()
  );
  if (!references.length) return { valid: false, reason: "Nenhuma referência verificável foi fornecida." };
  return { valid: true, references: references.slice(0, 8).map(item => ({
    type: item.type.trim().slice(0, 40),
    reference: item.reference.trim().slice(0, 240),
    verified: true,
  })) };
}

export function getWorkDisposition({ toolId, input = {}, ledger = [], revision = null } = {}) {
  const fingerprint = buildWorkFingerprint(toolId, input);
  const records = Array.isArray(ledger) ? ledger : [];
  const matches = records.filter(item => item?.fingerprint === fingerprint);
  const latest = matches.at(-1);
  if (!latest) return { action: "execute", fingerprint, reason: "Ainda não há registro deste trabalho." };
  if (latest.status !== "verified") {
    return { action: "execute", fingerprint, reason: "O registro anterior não comprova conclusão." };
  }
  if (typeof revision !== "string" || !revision.trim()) {\n    return { action: "execute", fingerprint, reason: "Identificador da revisão atual indisponível; não é seguro reutilizar evidência anterior." };\n  }\n  if (latest.revision !== revision) {
    return { action: "execute", fingerprint, reason: "A revisão do código ou contexto mudou; a evidência anterior precisa ser revalidada." };
  }
  const evidence = validateWorkEvidence(latest.evidence);
  if (!evidence.valid) return { action: "execute", fingerprint, reason: evidence.reason };
  return {
    action: "skip",
    fingerprint,
    reason: "Trabalho idêntico já concluído e verificado nesta mesma revisão.",
    completedAt: latest.completedAt || null,
    evidence: evidence.references,
  };
}

export function createVerifiedWorkRecord({ toolId, input = {}, revision = null, evidence, completedAt = new Date().toISOString() } = {}) {
  const checked = validateWorkEvidence(evidence);
  if (!checked.valid) return { error: checked.reason };
  return {
    fingerprint: buildWorkFingerprint(toolId, input),
    toolId,
    input: stableValue(input),
    status: "verified",
    revision,
    evidence: { verified: true, references: checked.references },
    completedAt,
  };
}

export function summarizeWorkLedger(ledger = [], limit = 30) {
  const latestByFingerprint = new Map();
  for (const item of Array.isArray(ledger) ? ledger : []) {
    if (item && typeof item.fingerprint === "string") latestByFingerprint.set(item.fingerprint, item);
  }
  const records = [...latestByFingerprint.values()];
  const verified = records.filter(item => item.status === "verified" && validateWorkEvidence(item.evidence).valid);
  return {
    total: records.length,
    verified: verified.length,
    pending: records.length - verified.length,
    completed: verified.slice(-Math.max(0, Math.min(30, limit))).map(item => ({
      toolId: item.toolId,
      input: item.input,
      revision: item.revision,
      completedAt: item.completedAt,
      evidence: item.evidence.references,
    })),
  };
}
