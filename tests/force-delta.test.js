import test from "node:test";
import assert from "node:assert/strict";
import { buildForceDeltaPlan, evaluateForceDeltaEvidence } from "../src/force-delta.js";
import { dispatchTool, validateToolRequest } from "../src/tool-runtime.js";
import { buildNashPlan } from "../src/core.js";
import { probeComputePlan } from "../src/compute.js";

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

test("Force Delta tool contracts reject unrecognized parameters", () => {
  assert.equal(validateToolRequest({ toolId: "delta.plan", input: { mode: "direct", objective: "Auditar", override: true } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "delta.audit", input: { focus: "Auditar", branch: "main" } }).valid, false);
});

test("Force Delta reverse audit dispatches a read-only repository inspection", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    type: "file",
    encoding: "base64",
    content: Buffer.from("safe source content").toString("base64"),
  }));
  const env = {
    GITHUB_READ_TOKEN: "test-read-token",
    NASH_EVOLVER_REF: "feat/nash-agent-tool-loop",
    AI: { async run(model, input) {
      assert.equal(model, "@cf/meta/llama-3.2-3b-instruct");
      assert.match(input.messages[1].content, /===== src\/force-delta.js =====/);
      return { response: "RESUMO DO ESTUDO: auditoria de leitura concluída.\nMAPA DO SISTEMA: módulos identificados." };
    } },
  };
  const result = await dispatchTool(
    { toolId: "delta.audit", input: { focus: "Auditar o orquestrador e a Força Delta" } },
    { env, buildNashPlan, probeComputePlan }
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.engine, "NASH Force Delta");
  assert.equal(result.output.mode, "reverse");
  assert.equal(result.output.executionClaim, "read_only_audit");
  assert.equal(result.output.filesAnalyzed, 24);
  assert.equal(result.output.evaluation.status, "incomplete");
});
