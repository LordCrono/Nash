import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/nash-evolve-smoke.yml", import.meta.url), "utf8");

test("OIDC smoke workflow is restricted to its exact branch and minimum repository permissions", () => {
  assert.match(workflow, /branches:\s*\n\s*- test\/nash-evolver-oidc-smoke/);
  assert.match(workflow, /contents:\s*read/);
  assert.match(workflow, /id-token:\s*write/);
  assert.doesNotMatch(workflow, /contents:\s*write|pull-requests:\s*write/);
  assert.match(workflow, /tokenUrl\.searchParams\.set\("audience", "nash-evolution"\)/);
  assert.match(workflow, /\/api\/internal\/evolution\/propose/);
});

test("OIDC smoke deploys an isolated Preview and never mutates Cloudflare secrets or starts a tunnel", () => {
  assert.match(workflow, /wrangler preview --config wrangler\.jsonc --name nash-evolve-smoke/);
  assert.doesNotMatch(workflow, /wrangler preview secret put|wrangler secret put|NASH_LOGIN_PASSWORD|NASH_SESSION_SECRET/);
  assert.doesNotMatch(workflow, /cloudflared|ngrok|localtunnel|localhost\.run|ssh -R|serve_forever/i);
});

test("Preview URL extraction matches a workers.dev hostname with a literal dot", () => {
  const line = workflow.split("\n").find(item => item.includes("PREVIEW_URL="));
  assert.ok(line, "Preview URL extraction must exist");
  const pattern = line.match(/grep -Eo '([^']+)'/)?.[1];
  assert.ok(pattern, "Preview URL regex must be present");
  const matcher = new RegExp("^" + pattern + "$");
  assert.equal("https://test-preview-nash.craftg131.workers.dev".match(matcher)?.[0],
    "https://test-preview-nash.craftg131.workers.dev");
  assert.equal("https://test-preview-nash.craftg131.workers.dev.evil.example".match(matcher)?.[0],
    undefined);
});

test("Smoke test requires a non-empty bounded proposal and human review", () => {
  assert.match(workflow, /result\.requiresHumanReview !== true/);
  assert.match(workflow, /result\.productionTouched !== false/);
  assert.match(workflow, /result\.proposal\.files\.length < 1/);
  assert.match(workflow, /file\.path !== "public\/style\.css"/);
});
