/** Deterministic mission ordering/planning only. No dispatch or execution. */
const valid = m => m && typeof m==="object" && typeof m.id==="string" && m.id.trim() && Number.isFinite(m.priority) && Array.isArray(m.requiredCapabilities);
const invalid = () => ({status:"invalid",plans:[],executionStarted:false});

export function planMissionQueue(input={}) {
 try {
  const {missions=[],inventory=[],now=Date.now()} = input ?? {};
  if(!Array.isArray(missions)||missions.length>100||!Array.isArray(inventory)||!Number.isFinite(now))
   return invalid();
  const ids=new Set();
  if(missions.some(m=>!valid(m)||ids.has(m.id)||m.requiredCapabilities.some(x=>typeof x!=="string"||!x.trim())||!ids.add(m.id)))
   return invalid();
  const ordered=[...missions].sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  const plans=ordered.map(m=>{
   const chosen=inventory.filter(c=>c&&c.detected===true&&c.available===true&&c.authorized===true&&c.free===true&&c.running===true&&
    typeof c.checkedAt==="number"&&now>=c.checkedAt&&now-c.checkedAt<=300000&&Array.isArray(c.capabilities)&&
    m.requiredCapabilities.every(x=>c.capabilities.includes(x))&&(m.target==="auto"||!m.target||m.target===c.platform))
    .sort((a,b)=>({linux:0,windows:1,android:2}[a.platform]??9)-({linux:0,windows:1,android:2}[b.platform]??9))[0]||null;
   return {missionId:m.id,priority:m.priority,status:chosen?"planned_not_executed":"blocked",selectedPlatform:chosen?.platform??null,executionStarted:false};
  });
  return {status:"planned",plans,executionStarted:false};
 } catch {
  return invalid();
 }
}
