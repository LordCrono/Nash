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
  assert.deepEqual(targets, ["messages", "image-studio-title", "task-title", "notifications-title", "asset-library-title", "advanced-tools"]);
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
  assert.ok(serviceWorker.includes("nash-shell-v34"));
  assert.ok(serviceWorker.includes("/style.css?v=nash-notifications-1"));
  assert.ok(serviceWorker.includes("/App.js?v=nash-notifications-1"));
});


test("ComfyUI status polling backs off to reduce network requests during long jobs", () => {
  assert.ok(app.includes("attempt < 36"));
  assert.ok(app.includes("Math.min(2000 + attempt * 200, 6000)"));
  assert.ok(app.includes("attempt < 90"));
  assert.ok(app.includes("Math.min(2000 + attempt * 120, 8000)"));
  assert.ok(!app.includes("attempt < 300"));
});
