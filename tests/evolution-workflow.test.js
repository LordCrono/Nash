import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/nash-evolve.yml", import.meta.url), "utf8");

test("NASH evolution accepts only the supervised main mission push and manual dispatch", () => {
  assert.match(workflow, /^  push:\n    branches: \[main\]/m);
  assert.match(workflow, /paths:\s*\n\s+- "\.nash\/evolution-mission\.txt"/);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /Only the authorized development branch may receive NASH evolution proposals/);
  assert.match(workflow, /DISPATCH_REF.*github\.ref_name/);
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /contents: write/);
  assert.match(workflow, /pull-requests: write/);
});

test("NASH evolution checks out the fixed development base and uses the OIDC Worker endpoint", () => {
  assert.match(workflow, /BASE_REF: \$\{\{ inputs\.base_ref \|\| 'feat\/nash-multi-model-council' \}\}/);
  assert.match(workflow, /ref: \$\{\{ inputs\.base_ref \|\| 'feat\/nash-multi-model-council' \}\}/);
  assert.match(workflow, /tokenUrl\.searchParams\.set\("audience", "nash-evolution"\)/);
  assert.match(workflow, /baseUrl \+ "\/api\/internal\/evolution\/propose"/);
  assert.match(workflow, /NASH_EVOLUTION_WORKER_URL/);
});

test("NASH evolution uses the least-privilege dedicated token when present and documents the GITHUB_TOKEN PR gate", () => {
  assert.match(workflow, /token: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN \|\| github\.token \}\}/);
  assert.match(workflow, /GH_TOKEN: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN \|\| github\.token \}\}/);
  assert.match(workflow, /NASH_HAS_EVOLUTION_TOKEN: \$\{\{ secrets\.GITHUB_EVOLUTION_TOKEN != '' \}\}/);
  assert.match(workflow, /Allow GitHub Actions to create and approve pull requests/);
  assert.match(workflow, /Pull requests: Read and write/);
});
