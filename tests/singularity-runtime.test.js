import test from "node:test";
import assert from "node:assert/strict";
import { validateToolRequest, dispatchTool } from "../src/tool-runtime.js";
import { buildToolRegistry } from "../src/tool-registry.js";
import { validateAgentToolDecision } from "../src/agent-orchestrator.js";

const missionInput = {
  objective: "Finalizar a arquitetura integrada do NASH",
  tasks: [
    { id: "tests", title: "Desbloquear validação", impact: 5, unlocks: 4, riskReduction: 5, effort: 2 },
    { id: "singularity", title: "Integrar função mãe", impact: 5, unlocks: 5, riskReduction: 4, effort: 3, dependsOn: ["tests"] },
  ],
};

test("singularity.plan is registered as a connected internal planning tool", () => {
  const tool = buildToolRegistry({}).tools.find(item => item.id === "singularity.plan");
  assert.equal(tool.availability, "available");
  assert.equal(tool.dispatch, "connected");
});

test("singularity.plan validates its objective and ordered task input", () => {
  assert.equal(validateToolRequest({ toolId: "singularity.plan", input: missionInput }).valid, true);
  assert.equal(validateToolRequest({ toolId: "singularity.plan", input: { objective: "x", tasks: [] } }).valid, false);
  assert.equal(validateToolRequest({ toolId: "singularity.plan", input: { ...missionInput, unexpected: true } }).valid, false);
});

test("central dispatcher returns a prioritized plan without claiming execution", async () => {
  const result = await dispatchTool(
    { toolId: "singularity.plan", input: missionInput },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "completed");
  assert.equal(result.output.status, "prioritized_not_executed");
  assert.deepEqual(result.output.orderedTasks.map(task => task.id), ["tests", "singularity"]);
  assert.match(result.output.completionRule, /não executa/);
});

test("agent protocol can select the safe Singularity planning tool", () => {
  const result = validateAgentToolDecision({ action: "tool", toolId: "singularity.plan", input: missionInput });
  assert.equal(result.valid, true);
  assert.equal(result.toolId, "singularity.plan");
});

test("dispatcher never marks an invalid dependency graph as completed", async () => {
  const result = await dispatchTool(
    { toolId: "singularity.plan", input: {
      objective: "Detectar ciclo",
      tasks: [
        { id: "a", title: "A", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["b"] },
        { id: "b", title: "B", impact: 1, unlocks: 1, riskReduction: 1, effort: 1, dependsOn: ["a"] },
      ],
    } },
    { env: {}, buildNashPlan: () => ({}), probeComputePlan: async () => ({}) },
  );
  assert.equal(result.status, "failed");
  assert.notEqual(result.output?.status, "prioritized_not_executed");
});
