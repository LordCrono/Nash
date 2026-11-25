/** Read-only mission snapshot reconciliation with optional checkpoint-ledger checks. */
import { ledgerFingerprint, validateCheckpointLedger, detectLedgerDivergence } from "./checkpoint-ledger.js";

export function reconcileMissionSnapshot({ missions = [], checkpoints = [], ledgerRecords = [] } = {}) {
  if (!Array.isArray(missions) || !Array.isArray(checkpoints) || !Array.isArray(ledgerRecords)) return { status: "invalid_input", findings: [], digest: null, executionStarted: false, mutated: false };
  const findings = [], seen = new Set();
  for (const mission of missions) {
    if (!mission || typeof mission !== "object" || typeof mission.id !== "string" || !mission.id.trim()) { findings.push({ type: "invalid_mission" }); continue; }
    if (seen.has(mission.id)) { findings.push({ type: "duplicate_mission_id", missionId: mission.id }); continue; }
    seen.add(mission.id);
    if (!["planned", "blocked", "completed", "cancelled", "paused"].includes(mission.status)) findings.push({ type: "invalid_status", missionId: mission.id, status: mission.status ?? null });
    if (mission.status === "completed" && !(mission.evidence && typeof mission.evidence === "object" && Object.keys(mission.evidence).length)) findings.push({ type: "completed_without_evidence", missionId: mission.id });
  }
  const byMission = new Map();
  for (const checkpoint of checkpoints) {
    if (!checkpoint || typeof checkpoint !== "object" || typeof checkpoint.missionId !== "string" || !checkpoint.missionId.trim()) { findings.push({ type: "invalid_checkpoint" }); continue; }
    if (byMission.has(checkpoint.missionId)) findings.push({ type: "duplicate_checkpoint", missionId: checkpoint.missionId });
    else byMission.set(checkpoint.missionId, checkpoint);
  }
  for (const mission of missions) if (mission && typeof mission.id === "string" && mission.status === "completed" && !byMission.has(mission.id)) findings.push({ type: "missing_checkpoint", missionId: mission.id });
  for (const checkpoint of checkpoints) if (checkpoint && typeof checkpoint.missionId === "string" && !missions.some((mission) => mission && mission.id === checkpoint.missionId)) findings.push({ type: "orphan_checkpoint", missionId: checkpoint.missionId });
  findings.push(...validateCheckpointLedger(ledgerRecords).findings, ...detectLedgerDivergence(checkpoints, ledgerRecords).findings);
  let digest = null;
  try { digest = ledgerFingerprint({ missions, checkpoints, ledgerRecords }); }
  catch { findings.push({ type: "invalid_snapshot_payload" }); }
  return { status: findings.length ? "inconsistent" : "consistent", findings, digest, executionStarted: false, mutated: false };
}

export function isReconciliationIdempotent(snapshot) {
  const first = reconcileMissionSnapshot(snapshot), second = reconcileMissionSnapshot(snapshot);
  return first.digest === second.digest && ledgerFingerprint(first.findings) === ledgerFingerprint(second.findings) && first.mutated === false && second.mutated === false;
}
