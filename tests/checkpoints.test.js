import test from "node:test";
import assert from "node:assert/strict";
import {
  compactCheckpointValue,
  containsNashCheckpointTruncation,
  isNashCheckpointTruncatedMarker,
} from "../src/checkpoints.js";

test("checkpoint compaction preserves small, non-sensitive values", () => {
  const value = { runId: "run-1", status: "completed", output: { id: "asset-1" } };
  assert.deepEqual(compactCheckpointValue(value), value);
  assert.equal(isNashCheckpointTruncatedMarker(compactCheckpointValue("x".repeat(100))), false);
});

test("checkpoint compaction marks oversized strings, arrays, objects and deep values", () => {
  for (const value of [
    "x".repeat(101),
    [1, 2, 3],
    { a: 1, b: 2, c: 3, d: 4, e: 5 },
    { nested: { deeper: { value: "too deep" } } },
  ]) {
    assert.equal(isNashCheckpointTruncatedMarker(compactCheckpointValue(value)), true);
  }
});

test("checkpoint compaction never stores credential-bearing fields", () => {
  for (const key of ["apiKey", "access_token", "refreshToken", "authorization", "password", "secret"]) {
    assert.equal(
      isNashCheckpointTruncatedMarker(compactCheckpointValue({ [key]: "must-not-be-stored" })),
      true,
      key,
    );
  }
});

test("nested truncation propagates to the complete checkpoint", () => {
  const compacted = compactCheckpointValue({ status: "completed", output: { payload: "x".repeat(101) } });
  assert.equal(isNashCheckpointTruncatedMarker(compacted), true);
  assert.equal(containsNashCheckpointTruncation({ checkpoint: compacted, note: "apparently useful" }), true);
  assert.equal(containsNashCheckpointTruncation({ status: "completed", output: { id: "asset-1" } }), false);
});

test("truncation detection and compaction fail safely on cyclic objects", () => {
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(containsNashCheckpointTruncation(cyclic), false);
  assert.equal(isNashCheckpointTruncatedMarker(compactCheckpointValue(cyclic)), true);
});
