// Deterministic, read-only mission planner. It never executes missions or allocates resources.
const STATES = new Set(["pending","blocked","completed","cancelled"]);
const invalid = () => ({status:"invalid",plan:[],executionStarted:false});
const valid = m => m&&typeof m==="object"&&typeof m.id==="string"&&m.id.trim()&&!STATES.has(undefined)&&STATES.has(m.status)&&Number.isFinite(m.priority)&&Array.isArray(m.dependsOn)&&m.dependsOn.every(x=>typeof x==="string")&&Number.isFinite(m.createdAt);

export function planMissions(input={}) {
 try {
  const {missions=[],now=Date.now()} = input ?? {};
  if(!Array.isArray(missions)||missions.length>100||!Number.isFinite(now)) return invalid();
  const ids=new Set();
  if(missions.some(m=>!valid(m)||ids.has(m.id)||!ids.add(m.id))) return invalid();
  if(missions.some(m=>m.dependsOn.some(d=>!ids.has(d)||d===m.id))) return invalid();
  const byId=new Map(missions.map(m=>[m.id,m]));
  const visiting=new Set(),visited=new Set();
  function cycle(id){if(visiting.has(id))return true;if(visited.has(id))return false;visiting.add(id);const m=byId.get(id);for(const d of m.dependsOn)if(cycle(d))return true;visiting.delete(id);visited.add(id);return false;}
  if(missions.some(m=>cycle(m.id))) return invalid();
  const sorted=[...missions].sort((a,b)=>b.priority-a.priority||a.createdAt-b.createdAt||a.id.localeCompare(b.id)),statusById=new Map(missions.map(m=>[m.id,m.status]));
  const plan=sorted.map(m=>m.status!=="pending"?{id:m.id,status:m.status,reason:"Mission is not pending."}:m.dependsOn.some(d=>statusById.get(d)!=="completed")?{id:m.id,status:"blocked",reason:"Dependencies not completed."}:{id:m.id,status:"ready",reason:"Eligible for explicit approval; planner does not execute."});
  return {status:"ok",plan,executionStarted:false,generatedAt:now};
 } catch {
  return invalid();
 }
}
