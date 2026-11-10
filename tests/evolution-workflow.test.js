import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/nash-evolve.yml", import.meta.url), "utf8");

test("NASH evolution workflow dispatch and OIDC permissions match the verifier", () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.match(workflow, /id-token:\s*write/);
});

test("NASH evolution checkout persists the dedicated token when configured", () => {
  assert.match(workflow, /token:\s*\$\{\{\s*secrets\.GITHUB_EVOLUTION_TOKEN\s*\|\|\s*github\.token\s*\}\}/);
  assert.match(workflow, /persist-credentials:\s*true/);
});
