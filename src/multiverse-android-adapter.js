/** Read-only Android evidence adapter. Consumes supplied evidence only; no device discovery, bridge access, or launch. */
export function androidInventoryAdapter({ evidence, now = Date.now() } = {}) {
 if (!evidence || typeof evidence !== "object" || Array.isArray(evidence))
  return { status:"invalid", candidate:null, executionStarted:false };
 const checkedAt = typeof evidence.checkedAt === "number" ? evidence.checkedAt : Date.parse(evidence.checkedAt);
 if (!Number.isFinite(checkedAt) || !Number.isFinite(now) || now < checkedAt || now-checkedAt>300000)
  return { status:"stale_or_invalid", candidate:null, executionStarted:false };
 const candidate = {
  id: typeof evidence.id === "string" && evidence.id.trim() ? evidence.id.trim() : "android-evidence",
  platform:"android", checkedAt, detected:evidence.detected===true, available:evidence.available===true,
  authorized:evidence.authorized===true, free:evidence.free===true, running:evidence.running===true,
  capabilities:Array.isArray(evidence.capabilities)?[...new Set(evidence.capabilities.filter(x=>typeof x==="string"))].sort():[]
 };
 return {status:"ok",candidate,executionStarted:false,source:"provided_evidence_only"};
}
