import test from "node:test";
import assert from "node:assert/strict";
import { patchViceCityServiceWorkerScope } from "../scripts/vice-city-patches.mjs";

const upstreamSetup = [
  '    console.log("[setup] registering SW...");',
  '    await navigator.serviceWorker.register(`${BASE}sw.js`, { updateViaCache: "none" });',
  '    await navigator.serviceWorker.ready;',
  '    console.log("[setup] SW ready");',
  '',
  '    if (!navigator.serviceWorker.controller) {',
  '      console.log("[setup] SW not yet controlling page — reloading...");',
  '      window.location.reload();',
  '      return;',
  '    }',
].join("\n");

test("patches the generic service-worker check to require the nested game controller", () => {
  const patched = patchViceCityServiceWorkerScope(`before\n${upstreamSetup}\nafter`);
  assert.ok(patched.includes('new URL(`${BASE}sw.js`, window.location.href).pathname'));
  assert.ok(patched.includes("controllerPath !== expectedControllerPath"));
  assert.ok(patched.includes("navigator.serviceWorker.controller.scriptURL"));
});

test("limits the reload fallback to one attempt and fails closed after mismatch", () => {
  const patched = patchViceCityServiceWorkerScope(upstreamSetup);
  assert.ok(patched.includes('sessionStorage.getItem(reloadKey) === "1"'));
  assert.ok(patched.includes('sessionStorage.setItem(reloadKey, "1")'));
  assert.ok(patched.includes("window.location.reload()"));
  assert.ok(patched.includes('Expected ${expectedControllerPath} to control the game page; got ${controllerPath || "none"}.'));
});

test("fails closed when the pinned upstream setup block changes or is duplicated", () => {
  assert.throws(() => patchViceCityServiceWorkerScope("different upstream code"), /found 0/);
  assert.throws(() => patchViceCityServiceWorkerScope(`${upstreamSetup}\n${upstreamSetup}`), /found 2/);
});
