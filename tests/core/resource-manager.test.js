import test from "node:test";
import assert from "node:assert/strict";
import {
  createComputeResourceManager, assertResourceManager,
  RESOURCE_MANAGER_CONTRACT,
} from "../../src/core/resource-manager.js";

test("resource-manager: plan is pure and lists the four known executors", () => {
  const manager = createComputeResourceManager({ env: {} });
  assert.equal(manager.contract, RESOURCE_MANAGER_CONTRACT);
  const plan = manager.plan();
  assert.equal(plan.version, 1);
  assert.deepEqual(plan.executors.map(item => item.id), [
    "cloudflare-workers-ai", "comfyui", "comfyui-secondary", "google-colab",
  ]);
  assert.equal(plan.selectedExecutor, null);
  assert.equal(plan.failoverReady, false);
  assert.equal(manager.failoverReady(plan), false);
  assert.equal(manager.selectExecutor("image-generation", plan), null);
});

test("resource-manager: Workers AI binding makes it the selected executor", () => {
  const manager = createComputeResourceManager({ env: { AI: { run: async () => ({}) } } });
  const plan = manager.plan();
  assert.equal(plan.selectedExecutor, "cloudflare-workers-ai");
  const selected = manager.selectExecutor("managed-inference", plan);
  assert.equal(selected.id, "cloudflare-workers-ai");
  assert.equal(selected.canExecuteNow, true);
  assert.equal(manager.selectExecutor("image-generation", plan), null);
  assert.equal(manager.selectExecutor(undefined, plan).id, "cloudflare-workers-ai");
});

test("resource-manager: probe with no endpoints stays planning-only (no network to real hosts)", async () => {
  const manager = createComputeResourceManager({ env: {} });
  const plan = await manager.probe();
  assert.equal(plan.mode, "planning_only");
  assert.equal(plan.selectedExecutor, null);
});

test("resource-manager: replaceability — a stub satisfies the contract", async () => {
  const stub = {
    plan: () => ({ executors: [] }),
    probe: async () => ({ executors: [] }),
    selectExecutor: () => null,
    failoverReady: () => false,
  };
  assert.equal(assertResourceManager(stub), true);
  assert.equal(await stub.probe().then(plan => plan.executors.length), 0);
  assert.throws(() => assertResourceManager({ plan() {} }), /métodos ausentes/);
});
