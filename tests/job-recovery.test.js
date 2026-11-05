import test from "node:test";
import assert from "node:assert/strict";
import { getJobFailureDisposition, BLOCKED_RETRY_INTERVAL_MS } from "../src/job-recovery.js";

test("quota failures stay blocked with a future retry", () => {
  const now = 1800000000000;
  const result = getJobFailureDisposition("429 rate limit", 9, now);
  assert.equal(result.status, "blocked");
  assert.equal(Date.parse(result.nextAttemptAt), now + BLOCKED_RETRY_INTERVAL_MS);
});

test("ordinary failures use bounded retries", () => {
  assert.equal(getJobFailureDisposition("temporary timeout", 1).status, "retrying");
  assert.equal(getJobFailureDisposition("bad input", 3).status, "failed");
});
