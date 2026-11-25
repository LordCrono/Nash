import { normalizeInventorySnapshot } from './multiverse-inventory.js';
import { coordinateMultiverse } from './multiverse-singularity.js';
export function coordinateSnapshot({ snapshot, target='auto', mission, requiredCapabilities=[], now=Date.now() }={}) {
 const normalized=normalizeInventorySnapshot(snapshot,now);
 if(normalized.status!=='ok') return {status:'invalid',selected:null,executionStarted:false,reason:'Snapshot inválido.'};
 const fresh=normalized.candidates.filter(c=>c.fresh);
 const result=coordinateMultiverse({target,mission,requiredCapabilities,inventory:fresh,now});
 return {...result,inventoryStatus:normalized.status,candidateCount:normalized.candidates.length,freshCandidateCount:fresh.length,executionStarted:false};
}
