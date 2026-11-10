import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const config = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const worker = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

test("Wukong signaling class is exported and registered as SQLite Durable Object", () => {
  assert.match(worker, /import \{ WukongSignalingRoom \} from "\.\/wukong-signaling-room\.js";/);
  assert.match(worker, /export \{ NashMemory, WukongSignalingRoom \};/);
  assert.equal(config.exports.WukongSignalingRoom.type, "durable-object");
  assert.equal(config.exports.WukongSignalingRoom.storage, "sqlite");
});

test("Wukong signaling binding exists in production and Preview config without replacing NASH_MEMORY", () => {
  const hasBinding = bindings => bindings.some(binding =>
    binding.name === "NASH_WUKONG_SIGNALING" && binding.class_name === "WukongSignalingRoom");
  assert.equal(hasBinding(config.durable_objects.bindings), true);
  assert.equal(hasBinding(config.previews.durable_objects.bindings), true);
  assert.equal(config.durable_objects.bindings.some(binding =>
    binding.name === "NASH_MEMORY" && binding.class_name === "NashMemory"), true);
  assert.equal(config.exports.NashMemory.type, "durable-object");
  assert.equal(config.exports.NashMemory.storage, "sqlite");
});

test("Worker proxy requires NASH authentication for room initialization and routes only supported actions", () => {
  assert.match(worker, /if \(action === "initialize"\)[\s\S]*?validSession\(request, env\.NASH_SESSION_SECRET\)/);
  assert.match(worker, /sameOrigin\(request, url\)/);
  assert.match(worker, /\(initialize\|pair\|status\|send\|poll\|close\)/);
  assert.match(worker, /namespace\.idFromName\(sessionId\)/);
});
