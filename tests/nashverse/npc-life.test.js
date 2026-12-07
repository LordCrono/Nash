import test from "node:test";
import assert from "node:assert/strict";
import {
  applySystemEvent,
  buildMissionEvent,
  buildMissionFailureEvent,
  getLifeRoomState,
  deriveNpcReaction,
  validateSystemEvent,
  MAX_LIFE_EVENTS_PER_DAY,
} from "../../src/nashverse/npc-life.js";
import { getNextMissionStep, isRecordedMissionStepCompleted, canAdvanceMission } from "../../src/mission-sequencer.js";

/* In-memory DO storage fake (same shape as tests/tool-run-storage.test.js). */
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
  };
}

const NOW = "2026-12-07T08:00:00.000Z";

/* A step record as the REAL mission module records it after the executor
 * returns success with evidence. */
function completedStep() {
  return { status: "completed", stage: "step_finished", result: { output: "etapa feita", artifact: "relatorio.md" } };
}

test("NPC Life: completing a real mission step via the mission module changes NPC state", async () => {
  const storage = createStorage();
  const steps = [completedStep(), { status: "not_started" }];

  /* The real sequencer confirms the step is recorded as completed and the
   * mission may advance — this is the real system event, not a mock. */
  assert.equal(isRecordedMissionStepCompleted(steps[0]), true);
  assert.equal(canAdvanceMission(steps, 0, true), true);
  assert.equal(getNextMissionStep(steps).nextIndex, 1);

  const built = buildMissionEvent(steps, { missionId: "mission-test-1", completedIndex: 0, author: "nash", now: NOW });
  assert.equal(built.error, undefined);
  assert.equal(built.event.type, "mission.step_completed");

  const applied = await applySystemEvent(storage, built.event, { now: NOW });
  assert.equal(applied.accepted, true);
  assert.match(applied.reaction, /NASH: etapa 1 da missão mission-test-1 concluída/);

  const room = await getLifeRoomState(storage);
  assert.equal(room.npcs.nash.mood, "working");
  assert.equal(room.npcs.nash.status, "executing");
  assert.equal(room.npcs.nash.completed, 1);
  assert.equal(room.npcs.nash.lastEventId, built.event.id);
  assert.equal(room.recentEvents[0].author, "nash");
  assert.equal(room.counts.totalEvents, 1);
});

test("NPC Life: finishing the last step emits mission.completed and the NPC celebrates", async () => {
  const storage = createStorage();
  const steps = [completedStep(), completedStep()];
  const built = buildMissionEvent(steps, { missionId: "mission-test-2", completedIndex: 1, author: "fashionbat", now: NOW });
  assert.equal(built.event.type, "mission.completed");
  const applied = await applySystemEvent(storage, built.event, { now: NOW });
  assert.equal(applied.accepted, true);
  const room = await getLifeRoomState(storage);
  assert.equal(room.npcs.fashionbat.mood, "celebrating");
  assert.equal(room.npcs.fashionbat.completed, 1); /* one mission.completed event */
  assert.equal(room.counts.missionsCompleted, 1);
});

test("NPC Life: no completion event is emitted for a step the mission module has not recorded as completed", () => {
  const steps = [{ status: "in_progress" }, { status: "not_started" }];
  assert.equal(isRecordedMissionStepCompleted(steps[0]), false);
  const built = buildMissionEvent(steps, { missionId: "mission-test-3", completedIndex: 0, now: NOW });
  assert.match(built.error, /não está registrada como concluída/);
});

test("NPC Life: a blocked step emits mission.failed and the NPC switches to diagnosing", async () => {
  const storage = createStorage();
  const steps = [completedStep(), { status: "blocked" }];
  assert.equal(getNextMissionStep(steps).status, "blocked");
  const built = buildMissionFailureEvent(steps, { missionId: "mission-test-4", author: "nash", reason: "dependência externa", now: NOW });
  assert.equal(built.event.type, "mission.failed");
  await applySystemEvent(storage, built.event, { now: NOW });
  const room = await getLifeRoomState(storage);
  assert.equal(room.npcs.nash.mood, "recovering");
  assert.equal(room.npcs.nash.status, "diagnosing");
  assert.equal(room.npcs.nash.failed, 1);
  assert.equal(room.counts.missionsFailed, 1);
});

test("NPC Life: no failure event without a blocked/failed step in the real sequencer", () => {
  const steps = [completedStep(), { status: "not_started" }];
  const built = buildMissionFailureEvent(steps, { missionId: "mission-test-5", now: NOW });
  assert.match(built.error, /Nenhuma etapa bloqueada/);
});

test("NPC Life: improvement events change state and the reaction names the real PR", async () => {
  const storage = createStorage();
  const applied = await applySystemEvent(storage, {
    type: "improvement.merged",
    author: "fashionbat",
    sourceId: "pr:243",
    payload: { prNumber: 243, title: "Nash pode fundir os próprios PRs" },
  }, { now: NOW });
  assert.equal(applied.accepted, true);
  assert.match(applied.reaction, /PR #243 fundido/);
  const room = await getLifeRoomState(storage);
  assert.equal(room.npcs.fashionbat.mood, "celebrating");
  assert.equal(room.npcs.fashionbat.improvements, 1);
  assert.equal(room.counts.improvements, 1);
});

test("NPC Life: unknown event types, invalid authors and events without origin are refused", async () => {
  const storage = createStorage();
  for (const bad of [
    { type: "random.chat", author: "nash", sourceId: "x", payload: {} },
    { type: "mission.completed", author: "someone-else", sourceId: "x", payload: {} },
    { type: "mission.completed", author: "nash", sourceId: "", payload: {} },
    { type: "mission.completed", author: "nash", sourceId: "x", payload: null },
  ]) {
    assert.equal(validateSystemEvent(bad) !== null, true);
    const applied = await applySystemEvent(storage, bad, { now: NOW });
    assert.equal(applied.accepted, false);
  }
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, 0);
});

test("NPC Life: daily event cap refuses excess events instead of faking reactions", async () => {
  const storage = createStorage();
  for (let i = 0; i < MAX_LIFE_EVENTS_PER_DAY; i++) {
    const applied = await applySystemEvent(storage, {
      type: "notification.created",
      author: "nash",
      sourceId: `notif:${i}`,
      payload: { title: `aviso ${i}` },
    }, { now: NOW });
    assert.equal(applied.accepted, true);
  }
  const refused = await applySystemEvent(storage, {
    type: "notification.created",
    author: "nash",
    sourceId: "notif:overflow",
    payload: { title: "aviso extra" },
  }, { now: NOW });
  assert.equal(refused.accepted, false);
  assert.match(refused.reason, /Teto diário/);
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, MAX_LIFE_EVENTS_PER_DAY);
});

test("NPC Life: reaction text is deterministic for the same event", () => {
  const event = { type: "mission.completed", author: "nash", sourceId: "mission:x", payload: { missionId: "x", stepsCompleted: 3 } };
  assert.equal(deriveNpcReaction(event), deriveNpcReaction(event));
});

test("NPC Life: only new keys are written — the v1 notifications key is untouched", async () => {
  const storage = createStorage();
  await applySystemEvent(storage, {
    type: "social.post_created",
    author: "fashionbat",
    sourceId: "post:1",
    payload: { title: "nova publicação" },
  }, { now: NOW });
  assert.deepEqual(storage.keys(), ["nash:life-events:v1"]);
});
