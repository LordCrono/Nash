import test from "node:test";
import assert from "node:assert/strict";
import {
  createGameSession,
  getGameSession,
  transitionGameSession,
  endGameSession,
  sweepExpiredGameSessions,
  isGameSessionExpired,
  HEARTBEAT_TIMEOUT_MS,
  GAME_SESSIONS_KEY,
} from "../src/gameverse-session.js";

function createStorage() {
  const values = new Map();
  const store = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
  };
  return {
    get: store.get,
    put: store.put,
    transaction: async (callback) => callback(store),
    keys: () => [...values.keys()],
    raw: (key) => values.get(key),
  };
}

const T0 = "2026-12-09T07:00:00.000Z";
const GAME = "black-myth-wukong";

async function toStreaming(storage, now = T0) {
  const { session } = await createGameSession(storage, { gameId: GAME, hostId: "host-1", now });
  for (const event of ["start", "host_ready", "host_connected", "connected"]) {
    const outcome = await transitionGameSession(storage, session.id, event, { now });
    assert.ok(!outcome.error, outcome.error);
  }
  return (await getGameSession(storage, session.id));
}

test("Session: criação começa em idle com histórico registrado", async () => {
  const storage = createStorage();
  const { session, error } = await createGameSession(storage, { gameId: GAME, hostId: "host-1", now: T0 });
  assert.equal(error, undefined);
  assert.equal(session.state, "idle");
  assert.equal(session.gameId, GAME);
  assert.equal(session.hostId, "host-1");
  assert.equal(session.history.length, 1);
  assert.equal(session.history[0].event, "create");
  assert.equal(session.endedAt, null);
  assert.ok(storage.raw(GAME_SESSIONS_KEY).sessions.some((item) => item.id === session.id));
});

test("Session: caminho feliz idle → streaming, com motivo e timestamp por transição", async () => {
  const storage = createStorage();
  const session = await toStreaming(storage);
  assert.equal(session.state, "streaming");
  assert.deepEqual(session.history.map((entry) => entry.state), ["idle", "host_check", "waiting_host", "connecting", "streaming"]);
  assert.ok(session.history.every((entry) => typeof entry.at === "string"));
  const paused = await transitionGameSession(storage, session.id, "pause", { reason: "usuário pausou", now: T0 });
  assert.equal(paused.session.state, "paused");
  assert.equal(paused.session.history.at(-1).reason, "usuário pausou");
  const resumed = await transitionGameSession(storage, session.id, "resume", { now: T0 });
  assert.equal(resumed.session.state, "streaming");
});

test("Session: streaming → idle direto é rejeitado (sem correção silenciosa)", async () => {
  const storage = createStorage();
  const session = await toStreaming(storage);
  const outcome = await transitionGameSession(storage, session.id, "start", { now: T0 });
  assert.match(outcome.error, /Transição inválida: start não vale de streaming/);
  assert.equal((await getGameSession(storage, session.id)).state, "streaming");
  const unknown = await transitionGameSession(storage, session.id, "voar", { now: T0 });
  assert.match(unknown.error, /Evento desconhecido: voar/);
});

test("Session: disconnect → reconnecting → streaming; end encerra e trava", async () => {
  const storage = createStorage();
  const session = await toStreaming(storage);
  const lost = await transitionGameSession(storage, session.id, "disconnect", { reason: "rede caiu", now: T0 });
  assert.equal(lost.session.state, "reconnecting");
  const back = await transitionGameSession(storage, session.id, "reconnected", { now: T0 });
  assert.equal(back.session.state, "streaming");
  const ended = await endGameSession(storage, session.id, { reason: "usuário saiu", now: T0 });
  assert.equal(ended.session.state, "ended");
  assert.ok(ended.session.endedAt);
  assert.equal(ended.session.history.at(-1).reason, "usuário saiu");
  const after = await transitionGameSession(storage, session.id, "start", { now: T0 });
  assert.match(after.error, /Sessão encerrada/);
});

test("Session: sem heartbeat por mais de X → ended com motivo timeout", async () => {
  const storage = createStorage();
  const session = await toStreaming(storage);
  const old = new Date(new Date(T0).getTime() + HEARTBEAT_TIMEOUT_MS + 1000).toISOString();
  assert.equal(isGameSessionExpired(await getGameSession(storage, session.id), old), true);
  assert.equal(isGameSessionExpired(await getGameSession(storage, session.id), T0), false);
  const swept = await sweepExpiredGameSessions(storage, { now: old });
  assert.equal(swept.ended.length, 1);
  assert.equal(swept.ended[0].id, session.id);
  assert.equal(swept.ended[0].history.at(-1).reason, "timeout");
  assert.equal((await getGameSession(storage, session.id)).state, "ended");
});

test("Session: heartbeat renova e evita o timeout; isolamento por sessionId", async () => {
  const storage = createStorage();
  const a = await toStreaming(storage);
  const { session: b } = await createGameSession(storage, { gameId: GAME, hostId: "host-2", now: T0 });
  const later = new Date(new Date(T0).getTime() + HEARTBEAT_TIMEOUT_MS - 1000).toISOString();
  await transitionGameSession(storage, a.id, "heartbeat", { now: later });
  const sweepAt = new Date(new Date(T0).getTime() + HEARTBEAT_TIMEOUT_MS + 1000).toISOString();
  const swept = await sweepExpiredGameSessions(storage, { now: sweepAt });
  assert.deepEqual(swept.ended.map((item) => item.id), [b.id]);
  assert.equal((await getGameSession(storage, a.id)).state, "streaming");
  assert.equal((await getGameSession(storage, b.id)).state, "ended");
  assert.equal(await getGameSession(storage, "inexistente"), null);
});

test("Session: jogo não suportado é rejeitado", async () => {
  const storage = createStorage();
  const outcome = await createGameSession(storage, { gameId: "minecraft", now: T0 });
  assert.match(outcome.error, /Jogo não suportado: minecraft/);
});
