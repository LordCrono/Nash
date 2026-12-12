import test from "node:test";
import assert from "node:assert/strict";
import { NashMemory } from "../../src/memory.js";
import { createCoreContainer } from "../../src/core/index.js";
import {
  createMissionEnvelope,
  describeTool,
} from "../../src/core/mission-envelope.js";

function durableStorageHarness() {
  const records = new Map();
  let transactionTail = Promise.resolve();
  return {
    records,
    alarmAt: null,
    async get(key) { return structuredClone(records.get(key)); },
    async put(key, value) { records.set(key, structuredClone(value)); },
    async delete(key) { return records.delete(key); },
    async list() { return new Map([...records].map(([key, value]) => [key, structuredClone(value)])); },
    async setAlarm(timestamp) { this.alarmAt = timestamp; },
    async deleteAlarm() { this.alarmAt = null; },
    async transaction(callback) {
      const run = transactionTail.then(async () => {
        const transaction = {
          get: async key => structuredClone(records.get(key)),
          put: async (key, value) => records.set(key, structuredClone(value)),
          delete: async key => records.delete(key),
          list: async () => new Map([...records].map(([key, value]) => [key, structuredClone(value)])),
        };
        return callback(transaction);
      });
      transactionTail = run.catch(() => {});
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

const sha = "a".repeat(64);

function missionInput(overrides = {}) {
  return {
    missionId: "mission-core-3",
    projectId: "project-nash-infinity",
    objective: "Integrar objetivo, contexto, agentes, ferramentas, assets e evidências",
    origin: "system",
    persona: "nash",
    permissions: { background: ["repository.read"], maxTier: 1 },
    budget: { paidInference: false, maxCostBRL: 0 },
    context: {
      goal: "Provar o envelope compartilhado sem criar outra fila ou memória",
      constraints: ["R$ 0", "sem merge", "sem deploy"],
      memory: [{
        recordId: "decision-core-durable",
        kind: "decision",
        excerpt: "CORE usa scheduler e memória duráveis existentes",
        provenance: "CORE-1/CORE-2",
      }],
      openQuestions: ["Qual música o dono escolherá para a prova final?"],
    },
    assets: [{
      assetId: "asset-reference-1",
      kind: "document",
      sha256: sha,
      bytes: 1234,
      mime: "text/markdown",
      storage: "local",
      provenance: { source: "workspace" },
      rights: "owner",
      retention: "project",
    }],
    plan: {
      steps: [
        {
          stepId: "plan",
          role: "planner",
          toolId: "core.plan",
          input: { command: "integrar CORE" },
          acceptance: "plano determinístico registrado",
          evidenceRequired: ["plan-output"],
        },
        {
          stepId: "review",
          role: "reviewer",
          toolId: "compute.inspect",
          dependsOn: ["plan"],
          acceptance: "executor inspecionado sem custo",
          evidenceRequired: ["executor-state"],
        },
      ],
    },
    ...overrides,
  };
}

test("mission envelope: durable scheduler + memory survive DO recreation and share context", async () => {
  const storage = durableStorageHarness();
  const durable = durableBinding(storage);
  const container = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });

  const created = await container.missions.create(missionInput());
  assert.equal(created.status, "queued");
  assert.equal(created.plan.steps.length, 2);
  assert.equal(created.plan.steps[0].tool.tier, 0);
  assert.equal(created.assets[0].sha256, sha);
  assert.ok(created.scheduler.jobId);
  assert.equal((await container.taskScheduler.list()).length, 1);
  assert.deepEqual(await container.memoryProvider.list("mission:"), ["mission:mission-core-3"]);

  const beforePlan = await container.missions.contextForStep(created.missionId, "review");
  assert.equal(beforePlan.ready, false);
  assert.deepEqual(beforePlan.unmetDependencies, ["plan"]);
  assert.equal(beforePlan.assets[0].assetId, "asset-reference-1");
  assert.equal(beforePlan.memory[0].recordId, "decision-core-durable");

  await assert.rejects(
    () => container.missions.recordStepResult(created.missionId, {
      stepId: "plan",
      status: "completed",
      output: { steps: ["ok"] },
      evidence: [],
    }),
    /sem evidência obrigatória/,
  );

  const checkpointed = await container.missions.recordStepResult(created.missionId, {
    stepId: "plan",
    status: "completed",
    output: { steps: ["integrar"] },
    evidence: [{ check: "plan-output", value: { steps: 1 } }],
    usage: { modelCalls: 0, gpuSeconds: 0, costBRL: 0 },
  }, { expectedRevision: created.revision });
  assert.equal(checkpointed.status, "checkpointed");
  assert.deepEqual(checkpointed.checkpoint.completedStepIds, ["plan"]);
  assert.equal(checkpointed.context.priorResults[0].stepId, "plan");

  durable.recreate();
  const restarted = createCoreContainer({ env: { NASH_MEMORY: durable.binding } });
  const recovered = await restarted.missions.get(created.missionId);
  assert.equal(recovered.scheduler.jobId, created.scheduler.jobId);
  assert.equal(recovered.scheduler.status, "queued");
  assert.deepEqual(recovered.checkpoint.completedStepIds, ["plan"]);
  assert.equal((await restarted.missions.list()).length, 1);

  assert.deepEqual(
    (await restarted.observability.getEvents()).map(event => event.name),
    ["mission.created", "mission.step_recorded"],
  );
  const ready = await restarted.missions.contextForStep(created.missionId, "review");
  assert.equal(ready.ready, true);
  assert.deepEqual(ready.unmetDependencies, []);

  const completed = await restarted.missions.recordStepResult(created.missionId, {
    stepId: "review",
    status: "completed",
    output: { executors: [] },
    evidence: [{ check: "executor-state", value: "inspected" }],
  });
  assert.equal(completed.status, "completed");
  assert.deepEqual(completed.checkpoint.completedStepIds, ["plan", "review"]);
  assert.equal(completed.evidence.length, 2);
});

test("mission envelope: DAG, unknown tools, assets and secrets fail closed", () => {
  const container = createCoreContainer({ env: {} });
  const options = {
    toolRegistry: container.toolRegistry,
    permissionManager: container.permissionManager,
  };

  assert.throws(() => createMissionEnvelope(missionInput({
    plan: { steps: [
      { stepId: "a", role: "planner", dependsOn: ["b"], acceptance: "a" },
      { stepId: "b", role: "planner", dependsOn: ["a"], acceptance: "b" },
    ] },
  }), options), /ciclo/);

  assert.throws(() => createMissionEnvelope(missionInput({
    plan: { steps: [{ stepId: "x", role: "planner", toolId: "unknown.tool", acceptance: "x" }] },
  }), options), /não existe no registry/);

  assert.throws(() => createMissionEnvelope(missionInput({
    assets: [{ assetId: "bad", kind: "image", sha256: "not-a-hash", storage: "local" }],
  }), options), /sha256 inválido/);

  assert.throws(() => createMissionEnvelope(missionInput({
    objective: "usar password: hunter2hunter2",
  }), options), /parece conter uma credencial/);
});

test("mission envelope: permission tiers and paid/quota tools become explicit blockers", async () => {
  const container = createCoreContainer({ env: {} });
  const envelope = createMissionEnvelope(missionInput({
    permissions: { background: [], maxTier: 1 },
    budget: { paidInference: false, maxCostBRL: 0 },
    plan: { steps: [{
      stepId: "generate",
      role: "image",
      toolId: "image.generate",
      input: { prompt: "teste" },
      acceptance: "imagem real com evidência",
      evidenceRequired: ["png"],
    }] },
  }), {
    toolRegistry: container.toolRegistry,
    permissionManager: container.permissionManager,
  });

  assert.equal(envelope.status, "blocked");
  assert.equal(envelope.plan.steps[0].permissionTier, 2);
  assert.ok(envelope.plan.steps[0].blockers.includes("permission_tier_not_granted"));
  assert.ok(envelope.plan.steps[0].blockers.includes("confirmation_required"));
  assert.ok(envelope.plan.steps[0].blockers.includes("paid_or_quota_consent_required"));

  const created = await container.missions.create(missionInput({
    missionId: "mission-blocked",
    permissions: { background: [], maxTier: 1 },
    plan: { steps: [{
      stepId: "generate",
      role: "image",
      toolId: "image.generate",
      acceptance: "imagem real",
      evidenceRequired: ["png"],
    }] },
  }), { schedule: false });
  await assert.rejects(
    () => container.missions.recordStepResult(created.missionId, {
      stepId: "generate",
      status: "completed",
      evidence: [{ check: "png", value: "fake" }],
    }),
    /etapa bloqueada/,
  );
});

test("tool descriptor: availability is copied honestly and critical tools stay tier 4", () => {
  const container = createCoreContainer({ env: {} });
  const plan = describeTool(container.toolRegistry.get("core.plan"), container.permissionManager);
  assert.equal(plan.availability, "available");
  assert.equal(plan.dispatch, "connected");
  assert.equal(plan.tier, 0);
  assert.equal(plan.costClass, "free-or-local");

  const deletion = describeTool(container.toolRegistry.get("library.delete"), container.permissionManager);
  assert.equal(deletion.tier, 4);
  assert.equal(deletion.availability, "blocked");
});
