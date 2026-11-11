import test from "node:test";
import assert from "node:assert/strict";
import { ownsBackgroundLease } from "../src/background-lease.js";

const job = overrides => ({
  id: "job-1",
  status: "running",
  executionId: "execution-new",
  leaseUntil: Date.now() + 120000,
  checkpoint: { stage: "tool_finished", result: "resultado novo" },
  ...overrides,
});

test("current execution owns its running lease", () => {
  assert.equal(ownsBackgroundLease(job(), "execution-new"), true);
});

test("expired worker cannot write a checkpoint after lease replacement", () => {
  const current = job({ executionId: "execution-new", checkpoint: { stage: "new_checkpoint" } });
  assert.equal(ownsBackgroundLease(current, "execution-old"), false);
  assert.equal(current.checkpoint.stage, "new_checkpoint");
});

test("expired worker cannot save result_ready after lease replacement", () => {
  const current = job({ executionId: "execution-new", checkpoint: { stage: "new_checkpoint" } });
  assert.equal(ownsBackgroundLease(current, "execution-old"), false);
  assert.notEqual(current.checkpoint.stage, "result_ready");
});

test("expired worker catch path cannot mutate a newer execution", () => {
  const current = job({ executionId: "execution-new", attempts: 2, error: null });
  const before = structuredClone(current);
  if (ownsBackgroundLease(current, "execution-old")) {
    current.status = "retrying";
    current.attempts += 1;
    current.error = "erro antigo";
  }
  assert.deepEqual(current, before);
});

test("new execution can complete while old execution is fenced out", () => {
  const current = job({ executionId: "execution-new" });
  assert.equal(ownsBackgroundLease(current, "execution-old"), false);
  assert.equal(ownsBackgroundLease(current, "execution-new"), true);
  current.status = "completed";
  current.result = "resultado novo";
  assert.equal(ownsBackgroundLease(current, "execution-new"), false);
  assert.equal(current.result, "resultado novo");
});


test("expired lease cannot write even before another execution takes ownership", () => {
  const expired = job({ leaseUntil: Date.now() - 1 });
  assert.equal(ownsBackgroundLease(expired, "execution-new"), false);
});
