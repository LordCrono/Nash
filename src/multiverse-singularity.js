const VALID_TARGETS = new Set(["linux", "windows", "android", "auto"]);
const MAX_STALE_MS = 5 * 60 * 1000;
function safeRecord(v) { return v && typeof v === "object" && !Array.isArray(v); }
/** Pure policy layer: no probes, provisioning, launching or resource consumption. */
export function coordinateMultiverse({ target = "auto", mission = "", requiredCapabilities = [], inventory = [], now = Date.now() } = {}) {
  if (!VALID_TARGETS.has(target) || typeof mission !== "string" || !mission.trim() ||
      !Array.isArray(requiredCapabilities) || requiredCapabilities.length > 20 ||
      requiredCapabilities.some(c => typeof c !== "string" || !c.trim()))
    return { status: "invalid", selected: null, reason: "Entrada inválida para coordenação." };
  if (!Array.isArray(inventory) || inventory.length > 10 || !Number.isFinite(now))
    return { status: "invalid", selected: null, reason: "Inventário inválido." };
  const candidates = inventory.filter(item => safeRecord(item) &&
    VALID_TARGETS.has(item.platform) && item.platform !== "auto" &&
    (target === "auto" || item.platform === target) &&
    item.detected === true && item.available === true && item.authorized === true &&
    item.free === true && item.running === true &&
    typeof item.checkedAt === "number" && now >= item.checkedAt &&
    now - item.checkedAt <= MAX_STALE_MS && Array.isArray(item.capabilities) &&
    requiredCapabilities.every(cap => item.capabilities.includes(cap)));
  const preference = { linux: 0, windows: 1, android: 2 };
  candidates.sort((a, b) => preference[a.platform] - preference[b.platform] || a.platform.localeCompare(b.platform));
  const selected = candidates[0] || null;
  if (!selected) return { engine: "NASH SINGULARITY / MULTIVERSE", status: "blocked", selected: null,
    mission: mission.trim(), target, reason: "Nenhum ambiente atende aos requisitos, disponibilidade recente, autorização e condição gratuita.",
    requiredCapabilities, executionStarted: false };
  return { engine: "NASH SINGULARITY / MULTIVERSE", status: "selected_not_executed", selected: selected.platform,
    mission: mission.trim(), target, reason: "Ambiente elegível selecionado por evidência recente; seleção não inicia execução.",
    requiredCapabilities, executionStarted: false, evidence: { detected: selected.detected, available: selected.available,
    authorized: selected.authorized, free: selected.free, running: selected.running, checkedAt: selected.checkedAt },
    nextAction: "Solicitar autorização explícita para execução e usar adaptador limitado à missão." };
}