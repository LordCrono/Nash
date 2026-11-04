import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const benchmark = JSON.parse(
  readFileSync(new URL("../research/benchmark-cases.json", import.meta.url), "utf8"),
);

test("research benchmark has a versioned, human-scored dataset", () => {
  assert.equal(benchmark.schemaVersion, 1);
  assert.equal(benchmark.language, "pt-BR");
  assert.equal(benchmark.evaluationMode, "human");
  assert.ok(Array.isArray(benchmark.cases));
  assert.ok(benchmark.cases.length >= 5);
  assert.equal(benchmark.scoringScale.min, 1);
  assert.equal(benchmark.scoringScale.max, 5);
});

test("research benchmark cases have unique IDs and complete rubrics", () => {
  const ids = new Set();

  for (const item of benchmark.cases) {
    assert.match(item.id, /^[a-z0-9-]+$/);
    assert.ok(!ids.has(item.id), `duplicate benchmark case: ${item.id}`);
    ids.add(item.id);

    assert.equal(typeof item.category, "string");
    assert.equal(typeof item.title, "string");
    assert.ok(item.title.trim().length > 0);
    assert.equal(typeof item.prompt, "string");
    assert.ok(item.prompt.trim().length > 0);
    assert.ok(Array.isArray(item.rubric));
    assert.ok(item.rubric.length > 0);
    assert.ok(Array.isArray(item.criticalFailures));

    const criterionIds = new Set();
    let totalWeight = 0;
    for (const criterion of item.rubric) {
      assert.match(criterion.id, /^[a-z0-9-]+$/);
      assert.ok(!criterionIds.has(criterion.id), `duplicate criterion in ${item.id}`);
      criterionIds.add(criterion.id);
      assert.ok(Number.isInteger(criterion.weight));
      assert.ok(criterion.weight > 0 && criterion.weight <= 5);
      assert.equal(typeof criterion.whatToLookFor, "string");
      assert.ok(criterion.whatToLookFor.trim().length > 0);
      totalWeight += criterion.weight;
    }
    assert.equal(totalWeight, 10, `rubric weights must total 10 for ${item.id}`);
  }
});

test("research benchmark contains no recognizable live credential patterns", () => {
  const serialized = JSON.stringify(benchmark);
  assert.doesNotMatch(serialized, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/);
  assert.doesNotMatch(serialized, /\bgh[pousr]_[A-Za-z0-9]{20,}\b/);
  assert.doesNotMatch(serialized, /\bsk-[A-Za-z0-9_-]{20,}\b/);
  assert.doesNotMatch(serialized, /\bAIza[0-9A-Za-z_-]{20,}\b/);
  assert.doesNotMatch(serialized, /\bAKIA[0-9A-Z]{16}\b/);
});
