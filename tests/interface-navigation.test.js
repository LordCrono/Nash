import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, serviceWorker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

test("primary navigation points to real NASH destinations", () => {
  const allIds = [...html.matchAll(/id=["']([^"']+)["']/g)].map(match => match[1]);
  const ids = new Set(allIds);
  const targets = [...html.matchAll(/data-nash-target=["']([^"']+)["']/g)].map(match => match[1]);
  assert.deepEqual(targets, ["messages", "image-studio-title", "video-studio-title", "task-title", "asset-library-title", "advanced-tools"]);
  for (const target of targets) assert.ok(ids.has(target), `missing navigation target: ${target}`);
  assert.equal(ids.size, allIds.length, "HTML ids must be unique");
});

test("navigation expands advanced tools before focusing a nested destination", () => {
  assert.ok(app.includes('target.closest("details")'));
  assert.ok(app.includes('a[data-nash-destination]'));
  assert.ok(html.includes('class="home-hub"'));
  assert.ok(html.includes('NASH OS · CENTRAL DE COMANDO'));
  assert.ok(app.includes("containingDetails.open = true"));
  assert.ok(app.includes("aria-current"));
  assert.ok(app.includes("scrollIntoView"));
});

test("PWA shell cache is versioned with the refreshed UI assets", () => {
  assert.ok(serviceWorker.includes("nash-shell-v45"));
  assert.ok(serviceWorker.includes("/style.css?v=nash-task-consent-1"));
  assert.ok(serviceWorker.includes("/App.js?v=nash-comfyui-poll-backoff-v45"));
});


test("ComfyUI image job polling backs off and remains bounded", () => {
  const submit = app.indexOf("const initialSubmission = await submitComfyOrCompute(payload);");
  const pollStart = app.indexOf("for (let attempt = 0; attempt < 225; attempt += 1)", submit);
  const pollEnd = app.indexOf("if (!output)", pollStart);
  assert.ok(submit >= 0 && pollStart > submit && pollEnd > pollStart);
  const pollBlock = app.slice(pollStart, pollEnd);
  assert.match(pollBlock, /Math.min\(2000 \+ attempt \* 120, 8000\)/);
  assert.match(pollBlock, /setTimeout\(resolve, pollDelay\)/);
  assert.ok(!pollBlock.includes("attempt < 300"));
});
