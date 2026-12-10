/* NASHVERSE — Trigger Evaluator tests (Fase 5, Lote F).
 *
 * Validado no clone (branch fix/comfyui-first-png-lcm-fast-path-v1):
 * `node --test tests/nashverse/evaluator.test.js` → 7/7, suíte completa
 * 1011/1011 (baseline 1004 + 7 novos). Importa os módulos do repo por
 * caminhos relativos (../../src/nashverse/...), que só resolvem dentro do
 * repo — não rodar a partir do diretório de rascunho externo.
 *
 * Provas:
 *   (a) missão concluída de verdade → evento emitido (applySystemEvent +
 *       notificação com originEventId);
 *   (b) nada é emitido sem evento (fontes vazias; mesma missão reavaliada);
 *   (c) teto de 50/dia respeitado (log com 50 eventos → tudo recusado com
 *       daily_cap; log com 49 → só 1 dos 2 candidatos passa).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTriggers, buildImprovementEvent, buildSocialPostEvent } from "../../src/nashverse/evaluator.js";
import {
  applySystemEvent,
  getLifeRoomState,
  LIFE_EVENTS_KEY,
  MAX_LIFE_EVENTS_PER_DAY,
} from "../../src/nashverse/npc-life.js";
import { listNotifications } from "../../src/nashverse/notify.js";

/* Fake de storage com a mesma forma do ctx.storage do DO (get/put/
 * transaction), igual ao usado pelos testes dos outros módulos Nashverse. */
function createMemoryStorage() {
  const data = new Map();
  const storage = {
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async put(key, value) {
      data.set(key, value);
    },
    async transaction(fn) {
      return fn(storage);
    },
  };
  return storage;
}

function completedMission(missionId = "mission-1") {
  return {
    missionId,
    author: "nash",
    steps: [{ status: "completed", result: "evidência: png gerado" }],
    completedIndex: 0,
  };
}

/* Preenche o log da LIFE ROOM com `count` eventos reais de hoje, via o
 * caminho real (applySystemEvent) — nunca escrevendo o registro à mão. */
async function seedTodayEvents(storage, count) {
  for (let i = 0; i < count; i += 1) {
    const applied = await applySystemEvent(storage, {
      type: "mission.step_completed",
      author: "nash",
      sourceId: `mission:seed-${i}`,
      payload: { missionId: `seed-${i}`, stepIndex: 0, stepsCompleted: 1, stepsTotal: 1, nextIndex: null, reason: null },
    });
    assert.equal(applied.accepted, true, `seed ${i} deveria ser aceito`);
  }
}

test("(a) missão concluída de verdade → evento emitido + notificação", async () => {
  const storage = createMemoryStorage();
  const result = await evaluateTriggers(storage, { missions: [completedMission()] });

  assert.equal(result.evaluated, 1);
  assert.equal(result.emitted.length, 1);
  assert.equal(result.skipped.length, 0);
  const [{ event, reaction, notification }] = result.emitted;
  assert.equal(event.type, "mission.completed");
  assert.equal(event.payload.missionId, "mission-1");
  assert.match(reaction, /mission-1/);
  assert.equal(notification.delivered, true);
  assert.equal(notification.notification.originEventId, event.id);

  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.missionsCompleted, 1);
  assert.equal(room.counts.totalEvents, 1);

  const inbox = await listNotifications(storage);
  assert.equal(inbox.items.length, 1);
  assert.equal(inbox.items[0].category, "missions");
  assert.equal(inbox.items[0].originEventId, event.id);
});

test("(a2) melhoria real e post real também emitem (um avaliador, três fontes)", async () => {
  const storage = createMemoryStorage();
  assert.equal(buildImprovementEvent({ prNumber: 250, title: "F5 evaluator", merged: true }).event.type, "improvement.merged");
  assert.equal(buildSocialPostEvent({ id: "post-1", author: "fashionbat", content: "Missão concluída!" }).event.type, "social.post_created");

  const result = await evaluateTriggers(storage, {
    improvements: [{ prNumber: 250, title: "F5 evaluator", merged: true, author: "nash" }],
    posts: [{ id: "post-1", author: "fashionbat", content: "Missão concluída!", category: "missions" }],
  });
  assert.equal(result.emitted.length, 2);
  assert.deepEqual(
    result.emitted.map((item) => item.event.type).sort(),
    ["improvement.merged", "social.post_created"],
  );
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, 2);
});

test("(b) nada é emitido sem evento: fontes vazias", async () => {
  const storage = createMemoryStorage();
  const result = await evaluateTriggers(storage, {});
  assert.equal(result.evaluated, 0);
  assert.equal(result.emitted.length, 0);
  assert.equal(result.skipped.length, 0);
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, 0);
  const inbox = await listNotifications(storage);
  assert.equal(inbox.items.length, 0);
});

test("(b2) nada é emitido sem evento: missão sem etapa concluída nem bloqueada", async () => {
  const storage = createMemoryStorage();
  const result = await evaluateTriggers(storage, {
    missions: [{ missionId: "mission-open", author: "nash", steps: [{ status: "pending" }] }],
  });
  assert.equal(result.emitted.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].reason, /Nenhuma etapa/);
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, 0);
});

test("(b3) reavaliar a mesma missão não emite de novo (dedupe por sourceId)", async () => {
  const storage = createMemoryStorage();
  const first = await evaluateTriggers(storage, { missions: [completedMission()] });
  assert.equal(first.emitted.length, 1);
  const second = await evaluateTriggers(storage, { missions: [completedMission()] });
  assert.equal(second.emitted.length, 0);
  assert.equal(second.skipped.length, 1);
  assert.equal(second.skipped[0].reason, "already_emitted");
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, 1);
});

test("(c) teto de 50/dia: log cheio → candidato recusado com daily_cap", async () => {
  const storage = createMemoryStorage();
  await seedTodayEvents(storage, MAX_LIFE_EVENTS_PER_DAY);

  const result = await evaluateTriggers(storage, { missions: [completedMission("mission-cap")] });
  assert.equal(result.emitted.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].reason, "daily_cap");
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, MAX_LIFE_EVENTS_PER_DAY);
});

test("(c2) teto de 50/dia: 49 no log → só 1 dos 2 candidatos passa", async () => {
  const storage = createMemoryStorage();
  await seedTodayEvents(storage, MAX_LIFE_EVENTS_PER_DAY - 1);

  const result = await evaluateTriggers(storage, {
    missions: [completedMission("mission-a"), completedMission("mission-b")],
  });
  assert.equal(result.emitted.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].reason, "daily_cap");
  const room = await getLifeRoomState(storage);
  assert.equal(room.counts.totalEvents, MAX_LIFE_EVENTS_PER_DAY);
});
