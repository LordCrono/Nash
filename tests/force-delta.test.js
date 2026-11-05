import test from "node:test";
import assert from "node:assert/strict";
import {
  FORCE_DELTA_VERSION,
  FORCE_DELTA_STAGES,
  FORCE_DELTA_CORE_INSTRUCTION,
  FORCE_DELTA_REVIEW_ROLES,
  forceDeltaReviewerRole,
  buildForceDeltaMission,
} from "../src/force-delta.js";

test("Force Delta is a versioned method with direct, reverse and inverse engineering", () => {
  assert.equal(FORCE_DELTA_VERSION, "1.0.0");
  assert.ok(FORCE_DELTA_STAGES.some(stage => stage.includes("ENGENHARIA DIRETA")));
  assert.ok(FORCE_DELTA_STAGES.some(stage => stage.includes("ENGENHARIA REVERSA")));
  assert.ok(FORCE_DELTA_STAGES.some(stage => stage.includes("ENGENHARIA INVERSA")));
  assert.match(FORCE_DELTA_CORE_INSTRUCTION, /Não contorne autenticação/);
  assert.match(FORCE_DELTA_CORE_INSTRUCTION, /Não faça merge/);
});

test("Force Delta assigns distinct review perspectives to independent models", () => {
  assert.equal(forceDeltaReviewerRole(0).id, "reverse");
  assert.equal(forceDeltaReviewerRole(1).id, "inverse");
  assert.equal(forceDeltaReviewerRole(2).id, "adversarial");
  assert.equal(forceDeltaReviewerRole(3).id, "verification");
  assert.equal(forceDeltaReviewerRole(100).id, "verification");
  assert.equal(FORCE_DELTA_REVIEW_ROLES.length, 4);
});

test("Force Delta mission is bounded and includes an evidence-based delivery", () => {
  assert.equal(buildForceDeltaMission(""), null);
  assert.equal(buildForceDeltaMission("x".repeat(501)), null);
  const mission = buildForceDeltaMission("Concluir a integração do ComfyUI");
  assert.match(mission, /MISSÃO FORÇA DELTA/);
  assert.match(mission, /Concluir a integração do ComfyUI/);
  assert.match(mission, /critérios de aceitação/);
  assert.match(mission, /não simule a execução/);
});
