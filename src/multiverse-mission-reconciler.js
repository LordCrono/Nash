/** Read-only reconciliation of mission snapshots. Never mutates input or dispatches work. */
const stable = (v) => {
 if (Array.isArray(v)) return v.map(stable);
 if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
 return v;
};
const fingerprint = (v) => JSON.stringify(stable(v));
export function reconcileMissionSnapshot({missions=[], checkpoints=[]}={}) {
 if (!Array.isArray(missions)||!Array.isArray(checkpoints)) return {status:"invalid_input", findings:[], digest:null, executionStarted:false};
 const findings=[], seen=new Set();
 for(const m of missions) {
  if(!m||typeof m!=="object"||typeof m.id!=="string"||!m.id.trim()) { findings.push({type:"invalid_mission"}); continue; }
  if(seen.has(m.id)){findings.push({type:"duplicate_mission_id",missionId:m.id});continue;} seen.add(m.id);
  if(!["planned","blocked","completed","cancelled","paused"].includes(m.status)) findings.push({type:"invalid_status",missionId:m.id,status:m.status??null});
  if(m.status==="completed" && !(m.evidence && typeof m.evidence==="object" && Object.keys(m.evidence).length)) findings.push({type:"completed_without_evidence",missionId:m.id});
 }
 const byMission=new Map();
 for(const c of checkpoints) {
  if(!c||typeof c!=="object"||typeof c.missionId!=="string"||!c.missionId.trim()){findings.push({type:"invalid_checkpoint"});continue;}
  if(byMission.has(c.missionId)) findings.push({type:"duplicate_checkpoint",missionId:c.missionId});
  else byMission.set(c.missionId,c);
 }
 for(const m of missions) if(m&&typeof m.id==="string"&&m.status==="completed"&&!byMission.has(m.id)) findings.push({type:"missing_checkpoint",missionId:m.id});
 for(const c of checkpoints) if(c&&typeof c.missionId==="string"&&!missions.some(m=>m&&m.id===c.missionId)) findings.push({type:"orphan_checkpoint",missionId:c.missionId});
 const digest=fingerprint({missions,checkpoints});
 return {status:findings.length?"inconsistent":"consistent",findings,digest,executionStarted:false,mutated:false};
}
export function isReconciliationIdempotent(snapshot) {
 const first=reconcileMissionSnapshot(snapshot),second=reconcileMissionSnapshot(snapshot);
 return first.digest===second.digest && fingerprint(first.findings)===fingerprint(second.findings) && first.mutated===false && second.mutated===false;
}
