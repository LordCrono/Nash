/** Read-only mission snapshot reconciliation. Invalid payloads fail closed. */
const stable = (value, seen = new WeakSet()) => {
 if (value === null || typeof value === "string" || typeof value === "boolean") return value;
 if (typeof value === "number" && Number.isFinite(value)) return value;
 if (typeof value !== "object") throw new TypeError("snapshot must be JSON-safe");
 if (seen.has(value)) throw new TypeError("snapshot must not contain cycles");
 seen.add(value);
 let result;
 if (Array.isArray(value)) result = value.map((item) => stable(item, seen));
 else if (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  result = Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key], seen)]));
 else throw new TypeError("snapshot must contain plain JSON objects");
 seen.delete(value);
 return result;
};
const fingerprint = (value) => JSON.stringify(stable(value));
const invalid = () => ({status:"invalid_input", findings:[{type:"invalid_snapshot"}], digest:null, executionStarted:false, mutated:false});
function reconcileMissionSnapshotUnsafe(snapshot = {}) {
 if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return invalid();
 const {missions = [], checkpoints = [], ledgerRecords = []} = snapshot;
 if (!Array.isArray(missions) || !Array.isArray(checkpoints) || !Array.isArray(ledgerRecords)) return invalid();
 const findings=[], seen=new Set();
 for(const mission of missions) {
  if(!mission||typeof mission!=="object"||typeof mission.id!=="string"||!mission.id.trim()) { findings.push({type:"invalid_mission"}); continue; }
  if(seen.has(mission.id)){findings.push({type:"duplicate_mission_id",missionId:mission.id});continue;} seen.add(mission.id);
  if(!["planned","blocked","completed","cancelled","paused"].includes(mission.status)) findings.push({type:"invalid_status",missionId:mission.id,status:mission.status??null});
  if(mission.status==="completed" && !(mission.evidence && typeof mission.evidence==="object" && Object.keys(mission.evidence).length)) findings.push({type:"completed_without_evidence",missionId:mission.id});
 }
 const byMission=new Map();
 for(const checkpoint of checkpoints) {
  if(!checkpoint||typeof checkpoint!=="object"||typeof checkpoint.missionId!=="string"||!checkpoint.missionId.trim()){findings.push({type:"invalid_checkpoint"});continue;}
  if(byMission.has(checkpoint.missionId)) findings.push({type:"duplicate_checkpoint",missionId:checkpoint.missionId});
  else byMission.set(checkpoint.missionId,checkpoint);
 }
 for(const mission of missions) if(mission&&typeof mission.id==="string"&&mission.status==="completed"&&!byMission.has(mission.id)) findings.push({type:"missing_checkpoint",missionId:mission.id});
 for(const checkpoint of checkpoints) if(checkpoint&&typeof checkpoint.missionId==="string"&&!missions.some(m=>m&&m.id===checkpoint.missionId)) findings.push({type:"orphan_checkpoint",missionId:checkpoint.missionId});
 let digest=null;
 try { digest=fingerprint({missions,checkpoints,ledgerRecords}); }
 catch { findings.push({type:"invalid_snapshot_payload"}); }
 return {status:findings.length?"inconsistent":"consistent",findings,digest,executionStarted:false,mutated:false};
}
export function reconcileMissionSnapshot(snapshot = {}) {
 try { return reconcileMissionSnapshotUnsafe(snapshot); } catch { return invalid(); }
}
export function isReconciliationIdempotent(snapshot) {
 const first=reconcileMissionSnapshot(snapshot), second=reconcileMissionSnapshot(snapshot);
 if (first.digest === null || second.digest === null) return false;
 try { return first.digest===second.digest && fingerprint(first.findings)===fingerprint(second.findings) && first.mutated===false && second.mutated===false; }
 catch { return false; }
}
