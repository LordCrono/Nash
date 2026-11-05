import test from "node:test";
import assert from "node:assert/strict";
import { buildForceDeltaPlan } from "../src/force-delta.js";

test("Force Delta infers direct engineering for new implementation", () => {
  const plan = buildForceDeltaPlan({ goal: "Crie um módulo de notificações para o NASH" });
  assert.equal(plan.mode, "direct");
  assert.equal(plan.status, "planned_not_executed");
  assert.ok(plan.steps.length >= 5);
});

test("Force Delta infers reverse engineering for authorized system analysis", () => {
  const plan = buildForceDeltaPlan({ goal: "Audite e investigue como funciona o executor atual" });
  assert.equal(plan.mode, "reverse");
  assert.match(plan.steps[0].action, /autorização/);
});

test("Force Delta infers inverse engineering from a desired outcome", () => {
  const plan = buildForceDeltaPlan({ goal: "Quero o resultado final pronto: um assistente que execute missões" });
  assert.equal(plan.mode, "inverse");
});

test("Force Delta validates inputs and never claims execution", () => {
  assert.equal(buildForceDeltaPlan({ goal: "" }).status, "invalid");
  assert.equal(buildForceDeltaPlan({ goal: "valid", mode: "exploit" }).status, "invalid");
  assert.match(buildForceDeltaPlan({ goal: "implementar", mode: "direct" }).completionRule, /não executa a missão/);
});
