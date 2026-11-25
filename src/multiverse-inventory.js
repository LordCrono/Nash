// Read-only inventory snapshot normalizer. No host probing or execution.
const PLATFORMS = new Set(["linux", "windows", "android"]);
export function normalizeInventorySnapshot(input, now = Date.now()) {
  if (!input || typeof input !== "object" || !Array.isArray(input.candidates)) return { status: "invalid_snapshot", candidates: [] };
  const candidates = input.candidates.flatMap((item) => {
    if (!item || typeof item !== "object" || !PLATFORMS.has(item.platform) || typeof item.id !== "string" || !item.id.trim()) return [];
    const checkedAt = typeof item.checkedAt === "number" ? item.checkedAt : Date.parse(item.checkedAt);
    if (!Number.isFinite(checkedAt)) return [];
    const capabilities = Array.isArray(item.capabilities) ? [...new Set(item.capabilities.filter((x) => typeof x === "string"))].sort() : [];
    const fresh = now >= checkedAt && now - checkedAt <= 5 * 60 * 1000;
    return [{ id: item.id.trim(), platform: item.platform, checkedAt, detected: item.detected === true, available: item.available === true, authorized: item.authorized === true, free: item.free === true, running: item.running === true, fresh, capabilities }];
  });
  return { status: "ok", candidates: candidates.sort((a,b) => a.platform.localeCompare(b.platform) || a.id.localeCompare(b.id)) };
}
