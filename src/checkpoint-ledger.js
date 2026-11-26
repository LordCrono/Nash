/** Versioned read-only checkpoint ledger with monotonic revisions and divergence detection. */
const stable = (value, seen = new WeakSet()) => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "object") throw new TypeError("checkpoint must be JSON-safe");
  if (seen.has(value)) throw new TypeError("checkpoint must not contain cycles");
  seen.add(value);
  let result;
  if (Array.isArray(value)) result = value.map((item) => stable(item, seen));
  else if (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) {
    result = Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key], seen)]));
  } else throw new TypeError("checkpoint must contain plain JSON objects");
  seen.delete(value);
  return result;
};

export const ledgerFingerprint = (value) => JSON.stringify(stable(value));
const validMissionId = (value) => typeof value === "string" && value.trim().length > 0;
const validCheckpoint = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function isStructurallyValidRecord(record) {
  return record && typeof record === "object" && record.schemaVersion === 1 &&
    validMissionId(record.missionId) && Number.isSafeInteger(record.revision) && record.revision >= 1 &&
    typeof record.fingerprint === "string" && validCheckpoint(record.checkpoint);
}

function isIntegrityValidRecord(record) {
  if (!isStructurallyValidRecord(record)) return false;
  try { return record.fingerprint === ledgerFingerprint(record.checkpoint); }
  catch { return false; }
}

function validateCheckpointLedgerUnsafe(records = []) {
  if (!Array.isArray(records)) return { status: "invalid_input", findings: [{ type: "invalid_ledger" }], mutated: false };
  const findings = [], last = new Map(), ids = new Set();
  for (const record of records) {
    if (!isStructurallyValidRecord(record)) { findings.push({ type: "invalid_record" }); continue; }
    if (!isIntegrityValidRecord(record)) findings.push({ type: "fingerprint_mismatch", missionId: record.missionId, revision: record.revision });
    const key = record.missionId + ":" + record.revision;
    if (ids.has(key)) findings.push({ type: "duplicate_revision", missionId: record.missionId, revision: record.revision });
    ids.add(key);
    const previous = last.get(record.missionId);
    if (previous && record.revision <= previous.revision) findings.push({ type: "non_monotonic_revision", missionId: record.missionId, revision: record.revision, previousRevision: previous.revision });
    if (!previous || record.revision > previous.revision) last.set(record.missionId, record);
  }
  return { status: findings.length ? "inconsistent" : "consistent", findings, mutated: false };
}

export function validateCheckpointLedger(records = []) {
  try { return validateCheckpointLedgerUnsafe(records); }
  catch { return { status: "inconsistent", findings: [{ type: "invalid_record_payload" }], mutated: false }; }
}

export function createCheckpointLedgerRecord({ missionId, revision, checkpoint } = {}) {
  if (!validMissionId(missionId) || !Number.isSafeInteger(revision) || revision < 1 || !validCheckpoint(checkpoint)) throw new TypeError("invalid ledger record input");
  const normalized = stable(checkpoint);
  return { schemaVersion: 1, missionId, revision, fingerprint: ledgerFingerprint(normalized), checkpoint: normalized };
}

function detectLedgerDivergenceUnsafe(checkpoints = [], ledgerRecords = []) {
  if (!Array.isArray(checkpoints) || !Array.isArray(ledgerRecords)) return { status: "invalid_input", findings: [{ type: "invalid_divergence_input" }], mutated: false };
  const findings = [], latest = new Map();
  for (const record of ledgerRecords) {
    if (!isIntegrityValidRecord(record)) continue;
    const previous = latest.get(record.missionId);
    if (!previous || record.revision > previous.revision) latest.set(record.missionId, record);
  }
  for (const checkpoint of checkpoints) {
    if (!checkpoint || typeof checkpoint !== "object" || typeof checkpoint.missionId !== "string") continue;
    const record = latest.get(checkpoint.missionId);
    if (!record) continue;
    let actualFingerprint;
    try { actualFingerprint = ledgerFingerprint(checkpoint); }
    catch { findings.push({ type: "invalid_checkpoint_payload", missionId: checkpoint.missionId }); continue; }
    if (actualFingerprint !== record.fingerprint) findings.push({ type: "checkpoint_divergence", missionId: checkpoint.missionId, revision: record.revision, expectedFingerprint: record.fingerprint, actualFingerprint });
  }
  for (const record of latest.values()) if (!checkpoints.some((checkpoint) => checkpoint && checkpoint.missionId === record.missionId)) findings.push({ type: "ledger_checkpoint_missing", missionId: record.missionId, revision: record.revision });
  return { status: findings.length ? "divergent" : "consistent", findings, mutated: false };
}

export function detectLedgerDivergence(checkpoints = [], ledgerRecords = []) {
  try { return detectLedgerDivergenceUnsafe(checkpoints, ledgerRecords); }
  catch { return { status: "divergent", findings: [{ type: "invalid_divergence_payload" }], mutated: false }; }
}
