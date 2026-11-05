import test from "node:test";
import assert from "node:assert/strict";
import { buildForceDeltaPlan, evaluateForceDeltaEvidence } from "../src/force-delta.js";

test("Force Delta builds distinct direct, reverse and inverse engineering workflows", () => {
  for (const mode of ["direct", "reverse", "inverse"]) {
    const plan = buildForceDeltaPlan({ mode, objective: "Transformar o NASH em um agente de missões" });
    assert.equal(plan.engine, "NASH Force Delta");
    assert.equal(plan.mode, mode);
    assert.equal(plan.status, "planned");
    assert.equal(plan.executionStarted, false);
    assert.ok(plan.stages.length >= 5);
    assert.ok(plan.guardrails.some(item => item.includes("permissões")));
    assert.match(plan.completionRule, /evidência verificável/);
  }
});

test("Force Delta rejects invalid modes and oversized objectives", () => {
  assert.ok(buildForceDeltaPlan({ mode: "magic", objective: "Teste" }).error);
  assert.ok(buildForceDeltaPlan({ mode: "direct", objective: "x".repeat(501) }).error);
});

test("Force Delta never marks work complete based only on submitted evidence references", () => {
  const empty = evaluateForceDeltaEvidence({});
  assert.equal(empty.status, "incomplete");
  assert.deepEqual(empty.missing, ["implementation", "tests", "integration", "failureHandling", "runtime"]);
  const verified = Object.fromEntries(empty.missing.map(key => [key, { verified: true, reference: "test:" + key }]));
  const complete = evaluateForceDeltaEvidence(verified);
  assert.equal(complete.status, "review_required");
  assert.equal(complete.submitted, 5);
});

test("Force Delta rejects unverifiable evidence claims", () => {
  const result = evaluateForceDeltaEvidence({
    implementation: { verified: true, reference: "commit:abc123" },
    tests: { verified: true, reference: "" },
    integration: { verified: true, reference: "  " },
    failureHandling: { verified: false, reference: "log:failure" },
    runtime: { verified: true, reference: "runtime:preview" },
  });
  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.missing, ["tests", "integration", "failureHandling"]);
});
