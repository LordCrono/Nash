import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/App.js", import.meta.url), "utf8");

test("NASH90s engineering integration catalog is visible in the advanced interface", () => {
  assert.match(html, /id="engineering-integrations-title"/);
  assert.match(html, /id="engineering-integrations-refresh"/);
  assert.match(html, /id="engineering-integrations-status"/);
  assert.match(html, /id="engineering-integrations-grid"/);
});

test("NASH90s UI reads audited catalog metadata and does not infer runtime readiness from connector presence", () => {
  assert.match(app, /fetch\("\/api\/catalog"/);
  assert.match(app, /groupId === "engineering-integrations"/);
  assert.match(app, /runtimeStatus === "integrated_verified"/);
  assert.match(app, /runtimeStatusLabel/);
  assert.match(app, /evidence\?\.note/);
  assert.match(app, /loadEngineeringIntegrations\(\)/);
  assert.match(app, /refreshEngineeringIntegrations\.addEventListener\("click", loadEngineeringIntegrations\)/);
  assert.match(app, /status\.textContent = integrations\.length/);
});
