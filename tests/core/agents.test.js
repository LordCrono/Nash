import test from "node:test";
import assert from "node:assert/strict";
import { createCoreContainer } from "../../src/core/index.js";
import { createStubExecutor } from "../../src/core/execution-runtime.js";

test("agents: planner, analyst and independent reviewer execute under supervision", async () => {
  const container = createCoreContainer({ env: {} });
  const mission = await container.missions.create({
    missionId: "mission-agents",
    objective: "Planejar, inspecionar e revisar",
    permissions: { maxTier: 1 },
    plan: { steps: [
      {
        stepId: "plan", role: "planner", toolId: "core.plan",
        input: { command: "agentes" }, acceptance: "plano",
        evidenceRequired: ["plan-output"],
      },
      {
        stepId: "inspect", role: "analyst", toolId: "compute.inspect",
        dependsOn: ["plan"], acceptance: "estado",
        evidenceRequired: ["executor-state"],
      },
      {
        stepId: "review", role: "reviewer", toolId: "core.plan",
        dependsOn: ["inspect"], input: { command: "revisar evidências" },
        acceptance: "veredito independente",
        evidenceRequired: ["review-verdict"],
      },
    ] },
  }, { schedule: false });

  const run = await container.agents.run(mission.missionId);
  assert.deepEqual(run.findings, []);
  assert.equal(run.envelope.status, "completed");
  assert.equal(run.byRole.planner.completed, 1);
  assert.equal(run.byRole.analyst.completed, 1);
  assert.equal(run.byRole.reviewer.completed, 1);
});

test("agents: role/tool mismatch and non-independent reviewer never dispatch", async () => {
  let calls = 0;
  const container = createCoreContainer({
    env: {},
    overrides: {
      executionRuntime: createStubExecutor(async () => {
        calls += 1;
        return { status: "completed", output: {} };
      }),
    },
  });
  const mission = await container.missions.create({
    missionId: "mission-agent-mismatch",
    objective: "Rejeitar atribuições inválidas",
    permissions: { maxTier: 1 },
    plan: { steps: [
      {
        stepId: "wrong", role: "music", toolId: "core.plan",
        input: { command: "não é música" }, acceptance: "nunca executar",
        evidenceRequired: ["tool-output"],
      },
      {
        stepId: "review", role: "reviewer", toolId: "core.plan",
        dependsOn: ["wrong"], input: { command: "revisar" },
        acceptance: "revisão independente",
        evidenceRequired: ["tool-output"],
      },
    ] },
  }, { schedule: false });

  const run = await container.agents.run(mission.missionId);
  assert.equal(calls, 0);
  assert.ok(run.findings.some(finding => finding.code === "role_tool_mismatch"));
  assert.ok(run.findings.some(finding => finding.code === "reviewer_not_independent"));
  assert.ok(run.findings.some(finding => finding.code === "reviewer_evidence_missing"));
  assert.equal(run.envelope.status, "blocked");
});
