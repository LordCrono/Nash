import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, serviceWorker] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/App.js", import.meta.url), "utf8"),
  readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
]);

test("primary navigation points to real NASH destinations", () => {
  const ids = new Set([...html.matchAll(/\\bid="([^"]+)"/g)].map(match => match[1]));
  const targets = [...html.matchAll(/data-nash-target="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(targets, ["messages", "image-studio-title", "task-title", "asset-library-title", "advanced-tools"]);
  for (const target of targets) assert.ok(ids.has(target), `missing navigation target: ${target}`);
  assert.equal(new Set([...html.matchAll(/\\bid="([^"]+)"/g)].map(match => match[1])).size, ids.size, "HTML ids must be unique");
});

test("navigation expands advanced tools before focusing a nested destination", () => {
  assert.match(app, /target\.closest\("details"\)/);
  assert.match(app, /containingDetails\.open = true/);
  assert.match(app, /aria-current/);
  assert.match(app, /scrollIntoView/);
});

test("PWA shell cache is versioned with the refreshed UI assets", () => {
  assert.match(serviceWorker, /nash-shell-v15/);
  assert.match(serviceWorker, /style\\.css\\?v=ui-20261105/);
  assert.match(serviceWorker, /App\\.js\\?v=ui-20261105/);
});
