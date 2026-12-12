import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../../src/memory.js";
import { createCoreContainer } from "../../src/core/index.js";
import { createStubExecutor } from "../../src/core/execution-runtime.js";

function durableStorageHarness() {
  const records = new Map();
  let tail = Promise.resolve();
  return {
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([k, v]) => [k, structuredClone(v)])); },
    async setAlarm() {},
    async deleteAlarm() {},
    async transaction(callback) {
      const run = tail.then(async () => callback({
        get: async key => structuredClone(records.get(key)),
        put: async (key, value) => records.set(key, structuredClone(value)),
        delete: async key => records.delete(key),
        list: async () => new Map([...records].map(([k, v]) => [k, structuredClone(v)])),
      }));
      tail = run.catch(() => {});
      return run;
    },
  };
}

function durableBinding(storage) {
  let instance = new NashMemory({ storage }, {});
  return {
    binding: {
      idFromName: () => "nash-owner-memory",
      get: () => ({ fetch: (input, init) => instance.fetch(new Request(input, init)) }),
    },
    recreate() { instance = new NashMemory({ storage }, {}); },
  };
}

test("autonomy: real CORE tools execute in dependency order with durable checkpoints", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const container = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  const mission = await container.missions.create({
    missionId: "mission-autonomy-real",
    projectId: "project-core",
    objective: "Planejar e inspecionar executores",
    permissions: { background: [], maxTier: 1 },
    budget: { maxCostBRL: 0 },
    plan: { steps: [
      {
        stepId: "plan",
        role: "planner",
        toolId: "core.plan",
        input: { command: "integrar o CORE" },
        acceptance: "plano registrado",
        evidenceRequired: ["plan-output"],
      },
      {
        stepId: "inspect",
        role: "analyst",
        toolId: "compute.inspect",
        dependsOn: ["plan"],
        acceptance: "executores inspecionados",
        evidenceRequired: ["executor-state"],
      },
    ] },
  });

  const run = await container.autonomy.run(mission.missionId);
  assert.equal(run.executed, 2);
  assert.equal(run.envelope.status, "completed");
  assert.deepEqual(run.envelope.checkpoint.completedStepIds, ["plan", "inspect"]);
  assert.ok(run.envelope.evidence.some(item => item.check === "plan-output"));
  assert.ok(run.envelope.evidence.some(item => item.check === "executor-state"));

  durable.recreate();
  const restarted = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  assert.equal((await restarted.missions.get(mission.missionId)).status, "completed");
  assert.deepEqual(
    (await restarted.observability.getEvents()).map(event => event.name),
    ["mission.created", "autonomy.run_started", "mission.step_recorded", "mission.step_recorded", "autonomy.run_finished"],
  );
});

test("autonomy: transient failure retries within the declared bound", async () => {
  let calls = 0;
  const container = createCoreContainer({
    env: {},
    overrides: {
      executionRuntime: createStubExecutor(async () => {
        calls += 1;
        return calls === 1
          ? { status: "failed", error: "temporary upstream failure", output: {} }
          : { status: "completed", output: { ok: true } };
      }),
    },
  });
  const mission = await container.missions.create({
    missionId: "mission-retry",
    objective: "Repetir falha transitória",
    permissions: { maxTier: 1 },
    plan: { steps: [{
      stepId: "plan",
      role: "planner",
      toolId: "core.plan",
      input: { command: "retry" },
      retry: { max: 1 },
      acceptance: "concluir após retry",
      evidenceRequired: ["tool-output"],
    }] },
  }, { schedule: false });

  const run = await container.autonomy.run(mission.missionId);
  assert.equal(calls, 2);
  assert.equal(run.executed, 2);
  assert.equal(run.envelope.status, "completed");
  assert.equal(run.envelope.plan.steps[0].attempts, 2);
});

test("autonomy: missing non-automatic evidence is incomplete, not completed", async () => {
  const container = createCoreContainer({
    env: {},
    overrides: {
      executionRuntime: createStubExecutor(async () => ({
        status: "completed",
        output: { text: "sem arquivo" },
      })),
    },
  });
  const mission = await container.missions.create({
    missionId: "mission-evidence",
    objective: "Exigir PNG real",
    permissions: { maxTier: 1 },
    plan: { steps: [{
      stepId: "plan",
      role: "planner",
      toolId: "core.plan",
      input: { command: "png" },
      acceptance: "PNG com hash",
      evidenceRequired: ["png"],
    }] },
  }, { schedule: false });

  const run = await container.autonomy.run(mission.missionId);
  assert.equal(run.envelope.status, "checkpointed");
  assert.equal(run.envelope.plan.steps[0].status, "incomplete");
  assert.equal(run.envelope.plan.steps[0].result.failure.category, "evidence_missing");
  assert.deepEqual(run.envelope.checkpoint.completedStepIds, []);
});

test("autonomy: blocked paid/generation step is never dispatched", async () => {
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
    missionId: "mission-blocked-autonomy",
    objective: "Não gerar sem autorização",
    permissions: { maxTier: 1 },
    budget: { maxCostBRL: 0 },
    plan: { steps: [{
      stepId: "generate",
      role: "image",
      toolId: "image.generate",
      input: { prompt: "teste" },
      acceptance: "imagem real",
      evidenceRequired: ["png"],
    }] },
  }, { schedule: false });

  const run = await container.autonomy.run(mission.missionId);
  assert.equal(calls, 0);
  assert.equal(run.executed, 0);
  assert.equal(run.envelope.status, "blocked");
});
