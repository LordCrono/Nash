/* GAMEVERSE — Session (Fase 6, K-25).
 *
 * Máquina de estados da sessão de jogo, no mesmo molde do ciclo de vida
 * do runner Kaggle (sessão/heartbeat) e do storage do Nashverse (K-01):
 *
 *   idle → host_check → waiting_host → connecting → streaming
 *   streaming ⇄ paused · streaming|paused|connecting → reconnecting
 *   reconnecting → streaming · qualquer estado (exceto ended) → ended
 *
 * Cada transição registra motivo e timestamp no histórico; transição
 * inválida é REJEITADA (nunca corrigida silenciosamente). Sessão sem
 * heartbeat por HEARTBEAT_TIMEOUT_MS expira e é encerrada com o motivo
 * `timeout` (sweepExpiredGameSessions). Uma sessão nunca vê os dados de
 * outra: isolamento por sessionId. Jogo suportado: black-myth-wukong
 * (K-24); sem host, a sessão fica em host_check/waiting_host — nunca
 * "streaming" fingido.
 */

import { withStore, readRecord, writeRecord, isoNow, newId } from "./nashverse/store.js";

export const GAME_SESSIONS_KEY = "nash:gameverse-sessions:v1";
export const GAMEVERSE_GAME_IDS = ["black-myth-wukong"];
export const MAX_GAME_SESSIONS = 50;
export const HEARTBEAT_TIMEOUT_MS = 2 * 60 * 1000;

export const GAME_SESSION_STATES = [
  "idle",
  "host_check",
  "waiting_host",
  "connecting",
  "streaming",
  "paused",
  "reconnecting",
  "ended",
];

/* event → { from: [estados], to: estado }. "end" vale de qualquer estado
 * exceto ended; "heartbeat" não muda o estado, só renova o heartbeat. */
export const GAME_SESSION_TRANSITIONS = {
  start: { from: ["idle"], to: "host_check" },
  host_ready: { from: ["host_check"], to: "waiting_host" },
  host_connected: { from: ["waiting_host"], to: "connecting" },
  connected: { from: ["connecting"], to: "streaming" },
  pause: { from: ["streaming"], to: "paused" },
  resume: { from: ["paused"], to: "streaming" },
  disconnect: { from: ["streaming", "paused", "connecting"], to: "reconnecting" },
  reconnected: { from: ["reconnecting"], to: "streaming" },
  end: { from: ["idle", "host_check", "waiting_host", "connecting", "streaming", "paused", "reconnecting"], to: "ended" },
};

function emptySessionsRecord() {
  return { sessions: [], version: 0, updatedAt: null };
}

function publicSession(session) {
  return { ...session, history: session.history.map((entry) => ({ ...entry })) };
}

function validateGameId(gameId) {
  if (typeof gameId !== "string" || !GAMEVERSE_GAME_IDS.includes(gameId)) {
    return `Jogo não suportado: ${gameId}.`;
  }
  return null;
}

export async function createGameSession(storage, { gameId, hostId = null, now } = {}) {
  const gameError = validateGameId(gameId);
  if (gameError) return { error: gameError };
  if (hostId !== null && (typeof hostId !== "string" || !hostId.trim() || hostId.length > 128)) {
    return { error: "hostId inválido." };
  }
  const at = isoNow(now);
  const session = {
    id: newId(),
    gameId,
    hostId,
    state: "idle",
    createdAt: at,
    updatedAt: at,
    lastHeartbeatAt: at,
    endedAt: null,
    history: [{ state: "idle", event: "create", reason: null, at }],
  };
  return withStore(storage, async (store) => {
    const record = await readRecord(store, GAME_SESSIONS_KEY, emptySessionsRecord());
    const active = record.sessions.filter((item) => item.state !== "ended");
    if (active.length >= MAX_GAME_SESSIONS) return { error: `Limite de sessões ativas atingido (${MAX_GAME_SESSIONS}).` };
    const saved = await writeRecord(store, GAME_SESSIONS_KEY, {
      ...record,
      sessions: [...record.sessions, session],
    });
    return { session: publicSession(saved.sessions.find((item) => item.id === session.id)) };
  });
}

export async function getGameSession(storage, sessionId) {
  if (typeof sessionId !== "string" || !sessionId) return null;
  const record = await withStore(storage, async (store) => readRecord(store, GAME_SESSIONS_KEY, emptySessionsRecord()));
  const session = record.sessions.find((item) => item.id === sessionId);
  return session ? publicSession(session) : null;
}

export function isGameSessionExpired(session, now) {
  if (!session || session.state === "ended") return false;
  const last = Date.parse(session.lastHeartbeatAt);
  const nowMs = now instanceof Date ? now.getTime() : now ? Date.parse(now) : Date.now();
  return Number.isFinite(last) && Number.isFinite(nowMs) && nowMs - last > HEARTBEAT_TIMEOUT_MS;
}

/* Aplica uma transição. Evento desconhecido ou fora do estado atual é
 * rejeitado com o motivo — nunca corrigido silenciosamente. */
export async function transitionGameSession(storage, sessionId, event, { reason = null, now } = {}) {
  if (typeof sessionId !== "string" || !sessionId) return { error: "Sessão inválida." };
  const transition = GAME_SESSION_TRANSITIONS[event];
  if (!transition && event !== "heartbeat") return { error: `Evento desconhecido: ${event}.` };
  if (typeof reason !== "string" && reason !== null) return { error: "Motivo inválido." };
  const at = isoNow(now);
  return withStore(storage, async (store) => {
    const record = await readRecord(store, GAME_SESSIONS_KEY, emptySessionsRecord());
    const index = record.sessions.findIndex((item) => item.id === sessionId);
    if (index < 0) return { error: "Sessão não encontrada." };
    const current = record.sessions[index];
    if (current.state === "ended") return { error: "Sessão encerrada: nenhuma transição é permitida." };
    if (event === "heartbeat") {
      const next = {
        ...current,
        lastHeartbeatAt: at,
        updatedAt: at,
        history: [...current.history, { state: current.state, event, reason, at }],
      };
      const saved = await writeRecord(store, GAME_SESSIONS_KEY, {
        ...record,
        sessions: record.sessions.map((item, i) => (i === index ? next : item)),
      });
      return { session: publicSession(saved.sessions[index]) };
    }
    if (!transition.from.includes(current.state)) {
      return { error: `Transição inválida: ${event} não vale de ${current.state} (vale de ${transition.from.join(", ")}).` };
    }
    const next = {
      ...current,
      state: transition.to,
      updatedAt: at,
      lastHeartbeatAt: at,
      endedAt: transition.to === "ended" ? at : current.endedAt,
      history: [...current.history, { state: transition.to, event, reason, at }],
    };
    const saved = await writeRecord(store, GAME_SESSIONS_KEY, {
      ...record,
      sessions: record.sessions.map((item, i) => (i === index ? next : item)),
    });
    return { session: publicSession(saved.sessions[index]) };
  });
}

export async function endGameSession(storage, sessionId, { reason = null, now } = {}) {
  return transitionGameSession(storage, sessionId, "end", { reason, now });
}

/* Encerra com motivo `timeout` as sessões sem heartbeat há mais de
 * HEARTBEAT_TIMEOUT_MS. Devolve as sessões encerradas. */
export async function sweepExpiredGameSessions(storage, { now } = {}) {
  const at = isoNow(now);
  return withStore(storage, async (store) => {
    const record = await readRecord(store, GAME_SESSIONS_KEY, emptySessionsRecord());
    const expired = [];
    const sessions = record.sessions.map((session) => {
      if (!isGameSessionExpired(session, now)) return session;
      const next = {
        ...session,
        state: "ended",
        updatedAt: at,
        endedAt: at,
        history: [...session.history, { state: "ended", event: "timeout", reason: "timeout", at }],
      };
      expired.push(publicSession(next));
      return next;
    });
    if (expired.length > 0) await writeRecord(store, GAME_SESSIONS_KEY, { ...record, sessions });
    return { ended: expired };
  });
}
