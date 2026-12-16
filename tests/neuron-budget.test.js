import test from "node:test";
import assert from "node:assert/strict";
import { emptyNeuronBudget, normalizeNeuronBudget, decideNeuronBudget, recordNeuronUsage, markQuotaExhausted, estimateTextNeurons } from "../src/neuron-budget.js";
import { isQuotaExhaustedError, isTransientAiError } from "../src/ai-retry.js";

const now = new Date("2026-12-16T12:00:00Z");

test("conselho bloqueia na reserva, chat e confirmação passam", () => {
  let r = recordNeuronUsage(emptyNeuronBudget(now), "conselho", 6900, now);
  assert.equal(decideNeuronBudget(r, "conselho", 200).allowed, false);
  assert.equal(decideNeuronBudget(r, "chat", 200).allowed, true);
  assert.equal(decideNeuronBudget(r, "confirmacao", 200).allowed, true);
});

test("chat bloqueia na reserva de confirmação", () => {
  let r = recordNeuronUsage(emptyNeuronBudget(now), "chat", 8400, now);
  assert.equal(decideNeuronBudget(r, "chat", 200).allowed, false);
  assert.equal(decideNeuronBudget(r, "confirmacao", 200).allowed, true);
});

test("4006 marcado bloqueia tudo sem retry; 503 é transitório", () => {
  const r = markQuotaExhausted(emptyNeuronBudget(now), now);
  assert.equal(decideNeuronBudget(r, "confirmacao", 1).reason, "cota_esgotada_4006");
  assert.equal(isQuotaExhaustedError(new Error("4006 daily free allocation")), true);
  assert.equal(isTransientAiError(new Error("4006 daily free allocation")), false);
  assert.equal(isTransientAiError(Object.assign(new Error("busy"), { status: 503 })), true);
});

test("virada de dia zera uso e cota", () => {
  const r = markQuotaExhausted(recordNeuronUsage(emptyNeuronBudget(now), "chat", 9000, now), now);
  const next = normalizeNeuronBudget(r, new Date("2026-12-17T00:00:01Z"));
  assert.equal(next.used, 0);
  assert.equal(next.quotaExhaustedAt, null);
});

test("estimativa positiva e prioridade desconhecida recusada", () => {
  assert.ok(estimateTextNeurons(4000, 1200) > 0);
  assert.equal(decideNeuronBudget(emptyNeuronBudget(now), "outra", 1).allowed, false);
});
