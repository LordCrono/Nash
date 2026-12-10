/* NASHVERSE — Shared memory: decisions + user preferences (Fase 5, hub).
 *
 * Two NEW keys in the single NashMemory DO (auditoria Nashverse §1.5):
 *   - nash:decisions:v1 — { decisions: [...], version, updatedAt }.
 *     A decision is recorded when NASH and FashionBat disagree and resolve
 *     it — it is what makes the Duo collaboration auditable. Every
 *     decision carries its author (nash | fashionbat | duo) and, when it
 *     came out of a mission, the mission id.
 *   - nash:user-prefs:v1 — { prefs: {...}, version, updatedAt }. The
 *     user's hub preferences, kept apart from the 8 KB owner-memory blob
 *     so they never push it over its cap.
 *
 * Same mold as src/nashverse/notify.js: pure functions + a pure route
 * handler (handleSharedRoute); the Worker mount only translates
 * Request/Response.
 */

import { withStore, readRecord, writeRecord, isoNow, newId } from "./store.js";

export const DECISIONS_KEY = "nash:decisions:v1";
export const USER_PREFS_KEY = "nash:user-prefs:v1";
export const MAX_DECISIONS = 100;
export const MAX_DECISION_CHARS = 1000;
export const MAX_RATIONALE_CHARS = 2000;

export const DECISION_AUTHORS = ["nash", "fashionbat", "duo"];

export const PREF_KEYS = ["duoMode", "language", "notificationsEnabled"];
export const DUO_MODES = ["nash", "fashionbat", "duo"];
export const LANGUAGES = ["pt-BR", "en"];

export function defaultUserPrefs() {
  return { duoMode: "duo", language: "pt-BR", notificationsEnabled: true };
}

function emptyDecisionsRecord() {
  return { decisions: [], version: 0, updatedAt: null };
}

function validatePrefs(prefs) {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return "Preferências inválidas.";
  for (const [key, value] of Object.entries(prefs)) {
    if (!PREF_KEYS.includes(key)) return `Preferência desconhecida: ${key}.`;
    if (key === "duoMode" && !DUO_MODES.includes(value)) return `Modo Duo inválido: ${value}.`;
    if (key === "language" && !LANGUAGES.includes(value)) return `Idioma inválido: ${value}.`;
    if (key === "notificationsEnabled" && typeof value !== "boolean") return "notificationsEnabled inválido: use true/false.";
  }
  return null;
}

/* Record a decision. Returns { decision } or { error }. */
export async function recordDecision(storage, { decision, author, rationale = null, missionId = null, now } = {}) {
  if (!DECISION_AUTHORS.includes(author)) return { error: `Autor inválido: ${author}.` };
  if (typeof decision !== "string" || !decision.trim()) return { error: "Decisão vazia." };
  if (decision.length > MAX_DECISION_CHARS) return { error: `Decisão acima do limite (${MAX_DECISION_CHARS} caracteres).` };
  if (rationale !== null && (typeof rationale !== "string" || rationale.length > MAX_RATIONALE_CHARS)) {
    return { error: `Justificativa acima do limite (${MAX_RATIONALE_CHARS} caracteres).` };
  }
  if (missionId !== null && (typeof missionId !== "string" || !missionId.trim())) return { error: "missionId inválido." };
  const record = {
    id: newId(),
    decision: decision.trim(),
    author,
    rationale: typeof rationale === "string" && rationale.trim() ? rationale.trim() : null,
    missionId: typeof missionId === "string" ? missionId.trim() : null,
    createdAt: isoNow(now),
  };
  const saved = await withStore(storage, async (store) => {
    const current = await readRecord(store, DECISIONS_KEY, emptyDecisionsRecord());
    const decisions = [record, ...current.decisions].slice(0, MAX_DECISIONS);
    return writeRecord(store, DECISIONS_KEY, { ...current, decisions });
  });
  void saved;
  return { decision: record };
}

export async function listDecisions(storage, { author = null, missionId = null, limit = 20 } = {}) {
  const record = await readRecord(storage, DECISIONS_KEY, emptyDecisionsRecord());
  let decisions = [...record.decisions];
  if (author) decisions = decisions.filter((item) => item.author === author);
  if (missionId) decisions = decisions.filter((item) => item.missionId === missionId);
  return {
    decisions: decisions.slice(0, Math.max(1, Math.min(limit, MAX_DECISIONS))).map((item) => ({ ...item })),
    version: record.version,
    updatedAt: record.updatedAt,
  };
}

export async function getDecision(storage, id) {
  const record = await readRecord(storage, DECISIONS_KEY, emptyDecisionsRecord());
  const decision = record.decisions.find((item) => item.id === id);
  return decision ? { ...decision } : null;
}

export async function getUserPrefs(storage) {
  const record = await readRecord(storage, USER_PREFS_KEY, { prefs: defaultUserPrefs(), version: 0, updatedAt: null });
  const prefs = { ...defaultUserPrefs(), ...(record.prefs || {}) };
  for (const key of Object.keys(prefs)) if (!PREF_KEYS.includes(key)) delete prefs[key];
  return { prefs, version: record.version, updatedAt: record.updatedAt };
}

export async function setUserPrefs(storage, prefs) {
  const error = validatePrefs(prefs);
  if (error) return { error };
  const current = await getUserPrefs(storage);
  const next = { ...current.prefs, ...prefs };
  const saved = await withStore(storage, async (store) => {
    return writeRecord(store, USER_PREFS_KEY, { prefs: next });
  });
  return { prefs: saved.prefs, version: saved.version, updatedAt: saved.updatedAt };
}

/* Pure route handler for /api/shared/decisions* and /api/shared/prefs.
 * Returns { status, body }. */
export async function handleSharedRoute(storage, { method, path, body = null, now } = {}) {
  const normalized = typeof path === "string" ? path.replace(/\/+$/, "") || "/" : "/";
  if (normalized === "/api/shared/decisions") {
    if (method === "GET") {
      const query = body && typeof body === "object" && !Array.isArray(body) ? body : {};
      const limit = Number(query.limit);
      const list = await listDecisions(storage, {
        author: typeof query.author === "string" ? query.author : null,
        missionId: typeof query.missionId === "string" ? query.missionId : null,
        limit: Number.isFinite(limit) ? limit : 20,
      });
      return { status: 200, body: list };
    }
    if (method === "POST") {
      const outcome = await recordDecision(storage, { ...(body || {}), now });
      if (outcome.error) return { status: 400, body: { error: outcome.error } };
      return { status: 201, body: { decision: outcome.decision } };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  if (normalized.startsWith("/api/shared/decisions/")) {
    const id = decodeURIComponent(normalized.slice("/api/shared/decisions/".length));
    if (!id || id.includes("/")) return { status: 404, body: { error: "Decisão não encontrada." } };
    if (method !== "GET") return { status: 405, body: { error: "Método não permitido." } };
    const decision = await getDecision(storage, id);
    if (!decision) return { status: 404, body: { error: "Decisão não encontrada." } };
    return { status: 200, body: { decision } };
  }
  if (normalized === "/api/shared/prefs") {
    if (method === "GET") {
      const prefs = await getUserPrefs(storage);
      return { status: 200, body: prefs };
    }
    if (method === "PUT" || method === "PATCH") {
      const outcome = await setUserPrefs(storage, body?.prefs ?? body);
      if (outcome.error) return { status: 400, body: { error: outcome.error } };
      return { status: 200, body: outcome };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  return { status: 404, body: { error: "Rota não encontrada." } };
}
