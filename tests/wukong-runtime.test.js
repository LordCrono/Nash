import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("Wukong runtime status endpoint is authenticated and fails closed without a runtime", async () => {
  const worker = await read("../src/index.js");
  const app = await read("../public/App.js");
  assert.match(worker, /url\.pathname === "\/api\/wukong\/status"/);
  assert.match(worker, /validSession\(request, env\.NASH_SESSION_SECRET\)/);
  assert.match(worker, /NASH_WUKONG_RUNTIME/);
  assert.match(worker, /controlProtocol === "nash-wukong-v1"/);
  assert.match(worker, /controlsEnabled: false/);
  assert.match(app, /fetch\("\/api\/wukong\/status"/);
  assert.match(app, /Verificando o runtime de Black Myth: Wukong/);
});
