import test from "node:test";
import assert from "node:assert/strict";
import { runBackgroundAgentJob } from "../src/background-agent.js";
import { buildStableFingerprint, buildToolFingerprint } from "../src/durable-task-policy.js";
import { buildForceDeltaPlan } from "../src/force-delta.js";
import {
  createDurableWorkLedgerRecord,
  findReusableDurableWorkLedgerRecord,
  isDurableWorkLedgerRecordShape,
} from "../src/durable-work-ledger.js";

test("durable Work Ledger fingerprints only reusable deterministic tools and binds evidence to a revision", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Create a deterministic plan" };
  const fingerprint = await buildToolFingerprint(toolId, input);
  const result = { plan: "A deterministic, verified plan." };
  const resultHash = await buildStableFingerprint(result);
  const record = createDurableWorkLedgerRecord({
    fingerprint, toolId, input, revision: "revision-a", missionId: "mission-001",
    stepId: "step-1", result, resultHash,
  });

  assert.ok(record);
  assert.equal(isDurableWorkLedgerRecordShape(record), true);
  assert.equal((await findReusableDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", records: [record],
  }))?.resultHash, resultHash);
  assert.equal(await findReusableDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-b", records: [record],
  }), null);
  assert.equal(createDurableWorkLedgerRecord({
    fingerprint, toolId: "network.fetch", revision: "revision-a",
    missionId: "mission-001", stepId: "step-1", result, resultHash,
  }), null);
});

test("Work Ledger rejects missing revision, truncated evidence, oversized results and corrupted hashes", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Create a deterministic plan" };
  const fingerprint = await buildToolFingerprint(toolId, input);
  const resultHash = await buildStableFingerprint({ plan: "ok" });

  assert.equal(createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: null, missionId: "mission-001",
    stepId: "step-1", result: { plan: "ok" }, resultHash,
  }), null);
  assert.equal(createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-001",
    stepId: "step-1", result: { __nashCheckpointTruncated: true }, resultHash,
  }), null);
  assert.equal(createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-001",
    stepId: "step-1", result: { plan: "x".repeat(4300) }, resultHash,
  }), null);

  const valid = createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-001",
    stepId: "step-1", result: { plan: "ok" }, resultHash,
  });
  const corrupted = { ...valid, result: { plan: "tampered" } };
  assert.equal(await findReusableDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", records: [corrupted],
  }), null);
});

test("background agent reuses a verified Work Ledger result only for the exact deployed revision", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Create a deterministic plan" };
  const fingerprint = await buildToolFingerprint(toolId, input);
  const result = { plan: "Cached deterministic plan." };
  const resultHash = await buildStableFingerprint(result);
  const record = createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-source",
    stepId: "step-1", result, resultHash,
  });
  let modelCalls = 0;
  const ai = {
    async run() {
      modelCalls += 1;
      return {
        response: modelCalls === 1
          ? JSON.stringify({ action: "tool", toolId, input })
          : JSON.stringify({ action: "final", answer: "Plano reutilizado e verificado." }),
      };
    },
  };
  const events = [];
  const execution = await runBackgroundAgentJob({
    input: "Continue this deterministic planning task.",
    env: { AI: ai },
    paidInferenceConsent: true,
    workLedgerRecords: [record],
    revision: "revision-a",
    onStep: async event => events.push(event),
  });

  assert.equal(execution.stopped, "final");
  assert.equal(modelCalls, 2);
  assert.equal(events.length, 1);
  assert.equal(events[0].stage, "tool_reused");
  assert.equal(events[0].ledgerReused, true);
  assert.equal(events[0].sourceMissionId, "mission-source");
  assert.equal(events[0].sourceStepId, "step-1");
  assert.equal(execution.steps[0].result.reused, true);
  assert.equal(execution.steps[0].result.sourceMissionId, "mission-source");
  assert.deepEqual(execution.steps[0].result.output, result);
});


test("Work Ledger accepts the complete deterministic Força Delta plan but not environment-dependent core.plan", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Build a durable task executor" };
  const result = buildForceDeltaPlan(input);
  const fingerprint = await buildToolFingerprint(toolId, input);
  const resultHash = await buildStableFingerprint(result);
  const record = createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-delta",
    stepId: "step-1", result, resultHash,
  });

  assert.ok(JSON.stringify(result).length > 1200);
  assert.ok(JSON.stringify(result).length <= 4096);
  assert.equal(record?.verificationScope, "deterministic_plan_integrity");
  assert.equal(isDurableWorkLedgerRecordShape(record), true);
  assert.equal(createDurableWorkLedgerRecord({
    fingerprint: await buildToolFingerprint("delta.plan", input),
    toolId: "core.plan",
    revision: "revision-a",
    missionId: "mission-core",
    stepId: "step-1",
    result,
    resultHash,
  }), null);
});

test("Work Ledger skips invalid newest entries and reuses an older verified match", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Recover a verified deterministic plan" };
  const fingerprint = await buildToolFingerprint(toolId, input);
  const result = { plan: "An older verified deterministic plan." };
  const resultHash = await buildStableFingerprint(result);
  const valid = createDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", missionId: "mission-valid",
    stepId: "step-1", result, resultHash,
  });
  assert.ok(valid);

  const invalidShape = { ...valid, status: "failed" };
  const tamperedResult = { ...valid, result: { plan: "Tampered but still evidence-bearing." } };
  const reused = await findReusableDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a",
    records: [valid, invalidShape, tamperedResult],
  });

  assert.deepEqual(reused, valid);
});

/* FASE 5 — Lote E: owner opcional no ledger (decisão b). O campo existe
 * para a autoria futura do registro; sem fonte confiável no call site
 * de fundo ele fica ausente — nunca inventado. */
test("Work Ledger owner: válido entra no registro, inválido é omitido, ausente segue válido", async () => {
  const toolId = "delta.plan";
  const input = { mode: "direct", objective: "Plan with an owner" };
  const fingerprint = await buildToolFingerprint(toolId, input);
  const result = { plan: "A deterministic, verified plan with an owner." };
  const resultHash = await buildStableFingerprint(result);
  const base = { fingerprint, toolId, revision: "revision-a", missionId: "mission-001", stepId: "step-1", result, resultHash };

  const owned = createDurableWorkLedgerRecord({ ...base, owner: "nash" });
  assert.ok(owned);
  assert.equal(owned.owner, "nash");
  assert.equal(isDurableWorkLedgerRecordShape(owned), true);

  const ownedFb = createDurableWorkLedgerRecord({ ...base, owner: "fashionbat" });
  assert.ok(ownedFb);
  assert.equal(ownedFb.owner, "fashionbat");
  assert.equal(isDurableWorkLedgerRecordShape(ownedFb), true);

  /* Valor inválido não vira registro corrompido: é omitido. */
  const bogus = createDurableWorkLedgerRecord({ ...base, owner: "gpt" });
  assert.ok(bogus);
  assert.equal(bogus.owner, undefined);
  assert.equal(isDurableWorkLedgerRecordShape(bogus), true);

  /* Sem owner (registros antigos / call site sem fonte): válido. */
  const legacy = createDurableWorkLedgerRecord(base);
  assert.ok(legacy);
  assert.equal(legacy.owner, undefined);
  assert.equal(isDurableWorkLedgerRecordShape(legacy), true);

  /* Forma montada à mão com owner inválido é rejeitada. */
  assert.equal(isDurableWorkLedgerRecordShape({ ...owned, owner: "gpt" }), false);

  /* O owner não interfere no reuso: o registro com owner é reutilizável. */
  assert.equal((await findReusableDurableWorkLedgerRecord({
    fingerprint, toolId, revision: "revision-a", records: [owned],
  }))?.resultHash, resultHash);
});
