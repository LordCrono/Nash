/* MULTIVERSE — Coordinator / Scheduler (Fase 6, K-17).
 *
 * UM só filtro de seleção e UM só planejador — não há dois planejadores
 * nem dois filtros (fusões D1/D2 decididas no mapa; quem reimplementar o
 * filtro viola este contrato).
 *
 * - coordinateMultiverse(inventory, { now }): filtro único — só ambientes
 *   detected/available/authorized/free/running, com evidência fresca de
 *   5 min, na preferência linux > windows > android.
 * - planMissionQueue({ missions, inventory, now }): um só planejador —
 *   ordena por prioridade, escolhe a plataforma por inventário, valida
 *   dependências e detecta ciclos (a validação de #203 vive aqui dentro,
 *   sem arquivo separado).
 * - reconcileSnapshots(snapshots, { ledgerRecords, now }): compara o
 *   fingerprint de cada snapshot com o ledger; divergência vai para
 *   `divergences[]` (a fonte de #211 foi descartada por subsumida em #210).
 *
 * Tudo dado puro: inventário e missões são fixtures trocáveis; nada aqui
 * sonda ou executa — a evidência chega pronta (K-16).
 */

import { adaptEnvironment, MULTIVERSE_PLATFORMS } from "./adapter.js";

export const PLATFORM_PREFERENCE = ["linux", "windows", "android"];

/* Filtro único de seleção. O inventário é uma lista de evidências (K-16);
 * cada uma é adaptada e só passa se elegível. */
export function coordinateMultiverse(inventory, { now } = {}) {
  if (!Array.isArray(inventory)) {
    return { environment: null, reason: "Inventário inválido: use uma lista de evidências." };
  }
  const candidates = inventory
    .map((evidence) => adaptEnvironment(evidence, { now }))
    .filter((candidate) => candidate.detected && candidate.available && candidate.authorized
      && candidate.free && candidate.running);
  for (const platform of PLATFORM_PREFERENCE) {
    const found = candidates.find((candidate) => candidate.platform === platform);
    if (found) return { environment: found, reason: null };
  }
  if (candidates.length > 0) return { environment: null, reason: "Nenhum ambiente elegível no inventário." };
  if (inventory.length === 0) return { environment: null, reason: "Inventário vazio." };
  return { environment: null, reason: "Nenhum ambiente elegível no inventário." };
}

/* Fingerprint determinístico de registros (FNV-1a, síncrono, sem crypto
 * assíncrono — funciona no Worker e no Node). */
export function fingerprintRecords(records) {
  const normalized = [...(Array.isArray(records) ? records : [])]
    .map((record) => (typeof record === "string" ? record : JSON.stringify(record)))
    .sort();
  const text = JSON.stringify(normalized);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function validateMissions(missions) {
  if (!Array.isArray(missions)) throw new TypeError("Missões inválidas: use uma lista.");
  const ids = new Set();
  for (const mission of missions) {
    if (!mission || typeof mission !== "object") throw new TypeError("Missão inválida: use um objeto.");
    if (typeof mission.id !== "string" || !mission.id.trim()) throw new TypeError("Missão sem id válido.");
    if (ids.has(mission.id)) throw new TypeError(`Missão duplicada: ${mission.id}.`);
    ids.add(mission.id);
    if (typeof mission.priority !== "number" || !Number.isFinite(mission.priority)) {
      throw new TypeError(`Prioridade inválida na missão ${mission.id}.`);
    }
    if (mission.platform !== undefined && mission.platform !== null
      && !MULTIVERSE_PLATFORMS.includes(mission.platform)) {
      throw new TypeError(`Plataforma inválida na missão ${mission.id}: ${mission.platform}.`);
    }
    if (mission.dependsOn !== undefined && !Array.isArray(mission.dependsOn)) {
      throw new TypeError(`dependsOn inválido na missão ${mission.id}: use uma lista.`);
    }
    for (const dep of mission.dependsOn || []) {
      if (typeof dep !== "string" || !ids.has(dep) && !missions.some((m) => m?.id === dep)) {
        throw new TypeError(`Dependência desconhecida na missão ${mission.id}: ${dep}.`);
      }
    }
  }
  return ids;
}

/* Detecta ciclos por DFS e devolve o ciclo nomeado, ou null. */
function findCycle(missions) {
  const byId = new Map(missions.map((mission) => [mission.id, mission]));
  const visiting = new Set();
  const done = new Set();
  const path = [];
  function visit(id) {
    if (done.has(id)) return null;
    if (visiting.has(id)) {
      const start = path.indexOf(id);
      return [...path.slice(start), id];
    }
    visiting.add(id);
    path.push(id);
    for (const dep of byId.get(id)?.dependsOn || []) {
      const cycle = visit(dep);
      if (cycle) return cycle;
    }
    path.pop();
    visiting.delete(id);
    done.add(id);
    return null;
  }
  for (const mission of missions) {
    const cycle = visit(mission.id);
    if (cycle) return cycle;
  }
  return null;
}

/* Um só planejador: ordem topológica por dependência, prioridade dentro
 * de cada nível, plataforma por inventário. Missão com dependência
 * cíclica é rejeitada com o ciclo nomeado. */
export function planMissionQueue({ missions, inventory = [], now } = {}) {
  validateMissions(missions);
  const cycle = findCycle(missions);
  if (cycle) throw new Error(`Ciclo de dependências: ${cycle.join(" → ")}.`);
  const eligible = new Map();
  for (const platform of PLATFORM_PREFERENCE) {
    const { environment } = coordinateMultiverse(
      inventory.filter((evidence) => evidence?.platform === platform), { now });
    if (environment) eligible.set(platform, environment);
  }
  const fallback = coordinateMultiverse(inventory, { now }).environment;
  const placed = new Set();
  const queue = [];
  const remaining = [...missions].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  while (remaining.length > 0) {
    const index = remaining.findIndex((mission) => (mission.dependsOn || []).every((dep) => placed.has(dep)));
    if (index < 0) throw new Error("Dependências sem ordem válida.");
    const [mission] = remaining.splice(index, 1);
    placed.add(mission.id);
    const platform = mission.platform || fallback?.platform || null;
    const environment = (platform ? eligible.get(platform) : null) || null;
    queue.push({
      id: mission.id,
      priority: mission.priority,
      platform,
      environment,
      dependsOn: [...(mission.dependsOn || [])],
    });
  }
  return queue;
}

/* Reconcilia snapshots com o ledger pelo fingerprint. ledgerRecords é um
 * mapa hostId → fingerprint (ou lista de { hostId, fingerprint }). */
export function reconcileSnapshots(snapshots, { ledgerRecords = {}, now } = {}) {
  const ledger = new Map();
  if (Array.isArray(ledgerRecords)) {
    for (const record of ledgerRecords) {
      if (record && typeof record.hostId === "string" && typeof record.fingerprint === "string") {
        ledger.set(record.hostId, record.fingerprint);
      }
    }
  } else if (ledgerRecords && typeof ledgerRecords === "object") {
    for (const [hostId, fingerprint] of Object.entries(ledgerRecords)) ledger.set(hostId, fingerprint);
  }
  const divergences = [];
  for (const snapshot of Array.isArray(snapshots) ? snapshots : []) {
    const hostId = snapshot?.hostId;
    if (typeof hostId !== "string" || !hostId) {
      divergences.push({ hostId: null, expected: null, actual: null, reason: "Snapshot sem hostId." });
      continue;
    }
    if (typeof snapshot.fingerprint !== "string" || !snapshot.fingerprint) {
      divergences.push({ hostId, expected: ledger.get(hostId) ?? null, actual: null, reason: "Fingerprint ausente." });
      continue;
    }
    const checked = snapshot.checkedAt ? Date.parse(snapshot.checkedAt) : NaN;
    const nowMs = now instanceof Date ? now.getTime() : now ? Date.parse(now) : Date.now();
    if (Number.isFinite(checked) && Number.isFinite(nowMs) && nowMs - checked > 5 * 60 * 1000) {
      divergences.push({ hostId, expected: ledger.get(hostId) ?? null, actual: snapshot.fingerprint, reason: "Snapshot velho." });
      continue;
    }
    if (!ledger.has(hostId)) {
      divergences.push({ hostId, expected: null, actual: snapshot.fingerprint, reason: "Sem registro no ledger." });
      continue;
    }
    if (ledger.get(hostId) !== snapshot.fingerprint) {
      divergences.push({ hostId, expected: ledger.get(hostId), actual: snapshot.fingerprint, reason: "Fingerprint divergente." });
    }
  }
  return { state: divergences.length === 0 ? "consistent" : "diverged", divergences };
}
