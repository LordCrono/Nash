import test from "node:test";
import assert from "node:assert/strict";
import { createCoreContainer } from "../../src/core/index.js";
import { createCoreRouter, listModelCandidates } from "../../src/core/router.js";
import { createStaticToolRegistry } from "../../src/core/tool-registry.js";
import { createBackgroundPermissionManager } from "../../src/core/permission-manager.js";
import { createComputeResourceManager } from "../../src/core/resource-manager.js";
import { createInMemoryObservability } from "../../src/core/observability.js";

test("router: free OpenRouter wins and paid/quota providers stay blocked without budget consent", () => {
  const env = {
    OPENAI_API_KEY: "configured",
    GROQ_API_KEY: "configured",
    OPENROUTER_API_KEY: "configured",
  };
  const candidates = listModelCandidates(env, {
    budget: { paidInference: false, maxCostBRL: 0 },
    permissions: { paidInferenceConsent: false },
  });
  assert.equal(candidates[0].provider, "openrouter");
  assert.equal(candidates[0].allowed, true);
  assert.equal(candidates.find(item => item.provider === "groq").allowed, false);
  assert.equal(candidates.find(item => item.provider === "openai").allowed, false);

  const router = createCoreRouter({ env });
  const decision = router.decideModel({ preferredProvider: "openai" });
  assert.equal(decision.status, "ready");
  assert.equal(decision.selected.provider, "openrouter");
  assert.equal(decision.candidates[0].provider, "openai");
  assert.equal(decision.candidates[0].allowed, false);
});

test("router: no configured free model is an honest block, never a paid fallback", async () => {
  let calls = 0;
  const router = createCoreRouter({
    env: { OPENAI_API_KEY: "configured" },
    call: async () => { calls += 1; return { answer: "paid", model: "paid" }; },
  });
  const result = await router.completeModel({ messages: [{ role: "user", content: "oi" }] });
  assert.equal(result.status, 503);
  assert.equal(calls, 0);
  assert.deepEqual(result.decision.blockers, ["no_allowed_configured_model"]);
});

test("router: authorized fallback tries candidates in order and records attempts", async () => {
  const observability = createInMemoryObservability();
  const seen = [];
  const router = createCoreRouter({
    env: { OPENROUTER_API_KEY: "configured", GROQ_API_KEY: "configured" },
    observability,
    call: async provider => {
      seen.push(provider);
      if (provider === "openrouter") return { error: "quota", status: 429 };
      return { answer: "ok", model: "groq-model" };
    },
  });
  const result = await router.completeModel({
    messages: [{ role: "user", content: "oi" }],
    budget: { paidInference: true, maxCostBRL: 1 },
    permissions: { paidInferenceConsent: true },
  });
  assert.deepEqual(seen, ["openrouter", "groq"]);
  assert.equal(result.text, "ok");
  assert.equal(result.provider, "groq");
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(observability.getEvents().map(event => event.name), [
    "router.model_decision",
    "router.model_completed",
  ]);
});

test("router: step decision unifies role, tool tier, executor and blockers", () => {
  const env = {};
  const router = createCoreRouter({
    env,
    toolRegistry: createStaticToolRegistry({ env }),
    permissionManager: createBackgroundPermissionManager(),
    resourceManager: createComputeResourceManager({ env }),
  });

  const ready = router.decideStep(
    { stepId: "plan", toolId: "core.plan" },
    { permissions: { maxTier: 1 }, budget: { maxCostBRL: 0 } },
  );
  assert.equal(ready.status, "ready");
  assert.equal(ready.role, "planner");
  assert.equal(ready.tool.tier, 0);
  assert.equal(ready.executor.id, "nash-core");

  const blocked = router.decideStep(
    { stepId: "image", toolId: "comfyui.generate" },
    { permissions: { maxTier: 1 }, budget: { maxCostBRL: 0 } },
  );
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.role, "image");
  assert.ok(blocked.blockers.includes("tool_blocked"));
  assert.ok(blocked.blockers.includes("permission_tier_not_granted"));
  assert.ok(blocked.blockers.includes("confirmation_required"));
  assert.ok(blocked.blockers.includes("gpu_executor_unavailable"));
});

test("router: container exposes one router without exposing env", () => {
  const container = createCoreContainer({ env: { OPENROUTER_API_KEY: "configured" } });
  assert.equal(container.router.contract, "nash-core-router");
  assert.equal(container.router.decideModel().selected.provider, "openrouter");
  assert.equal("env" in container, false);
  assert.equal(JSON.stringify(container).includes("configured"), false);
});
