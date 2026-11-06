import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/nash-evolve.yml", import.meta.url), "utf8");

test("NASH evolution workflow has a branch-bound dispatch and minimum job permissions", () => {
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s+write\s*\n\s+pull-requests:\s+write\s*\n\s+id-token:\s+write/);
  assert.match(workflow, /BASE_REF must match the branch selected for workflow_dispatch/);
});

test("NASH evolution prefers the dedicated repository token and explains the exact PR permission blocker", () => {
  assert.match(workflow, /token: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN \|\| github\.token \}\}/);
  assert.match(workflow, /GH_TOKEN: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN \|\| github\.token \}\}/);
  assert.match(workflow, /NASH_HAS_EVOLUTION_TOKEN: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN != '' \}\}/);
  assert.match(workflow, /Allow GitHub Actions to create and approve pull requests/);
  assert.match(workflow, /Pull requests: Read and write/);
});
