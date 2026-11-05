import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkFingerprint, validateWorkEvidence, getWorkDisposition,
  createVerifiedWorkRecord, summarizeWorkLedger,
} from "../src/work-ledger.js";

const evidence = {
  verified: true,
  references: [
    { type: "test", reference: "run:unit-123", verified: true },
    { type: "commit", reference: "abc1234", verified: true },
  ],
};

test("work fingerprint is stable regardless of object key order", () => {
  assert.equal(
    buildWorkFingerprint("delta.audit", { focus: "fila", options: { b: 2, a: 1 } }),
    buildWorkFingerprint("delta.audit", { options: { a: 1, b: 2 }, focus: "fila" }),
  );
});

test("only evidence-backed verified records can mark work as complete", () => {
  assert.equal(validateWorkEvidence(evidence).valid, true);
  assert.equal(validateWorkEvidence({ verified: true, references: [] }).valid, false);
  assert.equal(validateWorkEvidence({ verified: false, references: evidence.references }).valid, false);
  assert.match(createVerifiedWorkRecord({ toolId: "delta.audit", input: { focus: "fila" }, evidence: {} }).error, /evidência/i);
});

test("skips identical work only when verified evidence matches the same revision", () => {
  const record = createVerifiedWorkRecord({
    toolId: "delta.audit",
    input: { focus: "fila" },
    revision: "commit-abc",
    evidence,
    completedAt: "2026-11-05T20:00:00.000Z",
  });
  assert.equal(getWorkDisposition({ toolId: "delta.audit", input: { focus: "fila" }, ledger: [record], revision: "commit-abc" }).action, "skip");
  assert.equal(getWorkDisposition({ toolId: "delta.audit", input: { focus: "fila" }, ledger: [record], revision: "commit-def" }).action, "execute");
  assert.equal(getWorkDisposition({ toolId: "delta.audit", input: { focus: "outra coisa" }, ledger: [record], revision: "commit-abc" }).action, "execute");
});

test("does not skip pending, failed, or unverifiable work", () => {
  const record = createVerifiedWorkRecord({ toolId: "delta.audit", input: { focus: "fila" }, revision: null, evidence });
  assert.equal(getWorkDisposition({ toolId: "delta.audit", input: { focus: "fila" }, ledger: [{ ...record, status: "pending" }] }).action, "execute");
  assert.equal(getWorkDisposition({ toolId: "delta.audit", input: { focus: "fila" }, ledger: [{ ...record, evidence: {} }] }).action, "execute");
});

test("ledger summary keeps the latest record for each fingerprint", () => {
  const first = createVerifiedWorkRecord({ toolId: "delta.audit", input: { focus: "fila" }, evidence });
  const second = { ...first, status: "pending", evidence: null };
  const summary = summarizeWorkLedger([first, second]);
  assert.equal(summary.total, 1);
  assert.equal(summary.verified, 0);
  assert.equal(summary.pending, 1);
});
