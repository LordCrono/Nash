import test from "node:test";
import assert from "node:assert/strict";
import { createNashNetwork } from "../nash-network.js";

function makeNavigator(online = true) {
  const listeners = new Map();
  return {
    onLine: online,
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); }
  };
}

test("reports offline without making a network request", async () => {
  const nav = makeNavigator(false);
  let requests = 0;
  const network = createNashNetwork({
    navigatorRef: nav,
    fetchImpl: async () => { requests++; return { ok: true }; }
  });
  network.start();
  const result = await network.diagnose();
  assert.equal(result.state, "offline");
  assert.equal(requests, 0);
  network.stop();
});

test("reports ready when the app endpoint responds successfully", async () => {
  const network = createNashNetwork({
    navigatorRef: makeNavigator(true),
    fetchImpl: async (_url, options) => {
      assert.equal(options.method, "HEAD");
      assert.equal(options.cache, "no-store");
      return { ok: true, status: 200 };
    }
  });
  network.start();
  const result = await network.diagnose();
  assert.equal(result.state, "ready");
  network.stop();
});

test("reports degraded when the endpoint is unavailable", async () => {
  const network = createNashNetwork({
    navigatorRef: makeNavigator(true),
    fetchImpl: async () => ({ ok: false, status: 503 })
  });
  network.start();
  const result = await network.diagnose();
  assert.equal(result.state, "degraded");
  assert.match(result.reason, /503/);
  network.stop();
});

test("reports degraded on fetch failure", async () => {
  const network = createNashNetwork({
    navigatorRef: makeNavigator(true),
    fetchImpl: async () => { throw new TypeError("network error"); }
  });
  network.start();
  const result = await network.diagnose();
  assert.equal(result.state, "degraded");
  network.stop();
});

test("stop disables the monitor", () => {
  const network = createNashNetwork({
    navigatorRef: makeNavigator(true),
    fetchImpl: async () => ({ ok: true, status: 200 })
  });
  network.start();
  const result = network.stop();
  assert.equal(result.enabled, false);
  assert.equal(result.state, "off");
});
