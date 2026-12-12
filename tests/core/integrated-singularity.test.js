import test from "node:test";
import assert from "node:assert/strict";
import { createCoreContainer } from "../../src/core/index.js";

test("continuity: decisions, temporary records, forget and continue-project", async () => {
  const container = createCoreContainer({ env: {} });
  await container.continuity.remember({
    projectId: "nash", recordId: "free-first", kind: "decision",
    text: "Nash permanece free-first.", provenance: "owner",
  });
  await container.continuity.remember({
    projectId: "nash", recordId: "temp", kind: "fact",
    text: "Contexto temporário.", scope: "temporary", ttlMs: 60_000,
  });
  await container.continuity.remember({
    projectId: "nash", recordId: "song", kind: "open-question",
    text: "Qual música o dono escolherá para a prova final?",
  });
  const mission = await container.multiverse.createMission("research", {
    missionId: "mission-continuity",
    projectId: "nash",
    objective: "Pesquisar estado do CORE",
    schedule: false,
  });
  const continued = await container.singularity.continueProject("nash");
  assert.equal(continued.records.length, 3);
  assert.equal(continued.latestMission.missionId, mission.missionId);
  assert.match(continued.nextAction, /plan-research/);
  assert.equal(continued.openQuestions.length, 1);
  assert.equal(await container.continuity.forget("nash", "temp"), true);
  assert.equal((await container.continuity.recall("nash")).length, 2);
});

test("multiverse + singularity: research mission executes end to end", async () => {
  const container = createCoreContainer({ env: {} });
  const mission = await container.multiverse.createMission("research", {
    missionId: "mission-research-e2e",
    projectId: "nash",
    objective: "Validar fluxo integrado",
    schedule: false,
  });
  const coordinated = await container.singularity.coordinate(mission.missionId);
  assert.equal(coordinated.run.envelope.status, "completed");
  assert.deepEqual(
    coordinated.run.envelope.checkpoint.completedStepIds,
    ["plan-research", "inspect-resources", "review-research"],
  );
  assert.equal(coordinated.status.missions.byStatus.completed, 1);
  assert.match(coordinated.status.guardrail, /não é consciência/);
});

test("multiverse: music-video without song/executor blocks honestly", async () => {
  const container = createCoreContainer({ env: {} });
  const mission = await container.multiverse.createMission("music-video", {
    missionId: "mission-music-video-blocked",
    projectId: "nash",
    schedule: false,
    permissions: { maxTier: 1 },
    budget: { maxCostBRL: 0 },
  });
  assert.equal(mission.status, "blocked");
  assert.ok(mission.plan.steps.some(step => step.blockers.length));
  const coordinated = await container.singularity.coordinate(mission.missionId);
  assert.notEqual(coordinated.run.envelope.status, "completed");
  assert.deepEqual(coordinated.run.envelope.checkpoint.completedStepIds, []);
});

test("evolution: isolated branch, test evidence required, no main promotion", async () => {
  const container = createCoreContainer({ env: {} });
  await assert.rejects(
    () => container.evolution.propose({
      proposalId: "bad", title: "x", hypothesis: "y", branch: "main", rollback: "z",
    }),
    /branch isolada/,
  );
  await container.evolution.propose({
    proposalId: "router-v2", title: "Router v2", hypothesis: "menos bloqueios",
    branch: "feat/router-v2", rollback: "reverter commit da branch",
  });
  await assert.rejects(
    () => container.evolution.evaluate("router-v2", { verdict: "validated" }),
    /evidência de testes/,
  );
  await container.evolution.recordEvidence("router-v2", {
    check: "test suite", value: "1151/1151",
  });
  const validated = await container.evolution.evaluate("router-v2", { verdict: "validated" });
  assert.equal(validated.status, "validated");
  assert.equal((await container.singularity.status()).evolution.validated, 1);
});

test("independence: dependencies are explicit and secrets never appear", () => {
  const container = createCoreContainer({
    env: { OPENROUTER_API_KEY: "sk-test-secret-value-1234567890" },
  });
  const report = container.independence.report();
  assert.equal(report.absoluteIndependence, false);
  assert.ok(report.dependencies.some(item => item.id === "cloudflare-worker"));
  assert.ok(report.dependencies.some(item => item.id === "model:openrouter" && item.configured));
  assert.ok(!JSON.stringify(report).includes("sk-test-secret-value"));
  assert.ok(!JSON.stringify(container).includes("sk-test-secret-value"));
});
