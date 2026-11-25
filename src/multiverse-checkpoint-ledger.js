/** Read-only versioned checkpoint ledger and reconciliation bridge. */
const canonical=(v)=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const stableFingerprint=(v)=>{const s=JSON.stringify(canonical(v));let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return "fnv1a-"+(h>>>0).toString(16).padStart(8,"0")+"-"+s.length;};
export function createLedgerRecord({missionId,revision,checkpoint}){return {missionId,revision,fingerprint:stableFingerprint(checkpoint),checkpoint};}
export function validateCheckpointLedger({missions=[],ledger=[]}={}){
 if(!Array.isArray(missions)||!Array.isArray(ledger))return {status:"invalid_input",findings:[],mutated:false};
 const findings=[],groups=new Map();
 for(const r of ledger){if(!r||typeof r!=="object"||typeof r.missionId!=="string"||!Number.isSafeInteger(r.revision)||r.revision<1||!r.checkpoint){findings.push({type:"invalid_ledger_record"});continue;}
 if(r.fingerprint!==stableFingerprint(r.checkpoint))findings.push({type:"fingerprint_mismatch",missionId:r.missionId,revision:r.revision});
 const g=groups.get(r.missionId)||[];g.push(r);groups.set(r.missionId,g);}
 for(const [id,records] of groups){records.sort((a,b)=>a.revision-b.revision);for(let i=1;i<records.length;i++)if(records[i].revision<=records[i-1].revision)findings.push({type:"non_monotonic_revision",missionId:id});}
 for(const m of missions){if(!m||typeof m.id!=="string")continue;const records=groups.get(m.id)||[];if(records.length){const latest=records.reduce((a,b)=>a.revision>b.revision?a:b);const cp=m.checkpoint??m.checkpointSnapshot;if(cp&&stableFingerprint(cp)!==latest.fingerprint)findings.push({type:"checkpoint_divergence",missionId:m.id,revision:latest.revision});}}
 for(const id of groups.keys())if(!missions.some(m=>m&&m.id===id))findings.push({type:"orphan_ledger",missionId:id});
 return {status:findings.length?"inconsistent":"consistent",findings,mutated:false};
}
export function reconcileWithLedger(snapshot,ledger=[]){
 const base=reconcileMissionSnapshot(snapshot);const validation=validateCheckpointLedger({missions:snapshot?.missions??[],ledger});
 return {...base,ledgerStatus:validation.status,findings:[...base.findings,...validation.findings],status:base.status==="consistent"&&validation.status==="consistent"?"consistent":"inconsistent",mutated:false,executionStarted:false};
}
import {reconcileMissionSnapshot} from "./multiverse-mission-reconciler.js";
