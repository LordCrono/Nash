import test from "node:test";
import assert from "node:assert/strict";
import { createCompanionServer } from "../companion/wukong-local/server.mjs";

test("health-only companion binds on loopback and reports all gameplay capabilities disabled", async () => {
  const server = createCompanionServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const address = server.address();
    assert.equal(address.address, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.protocol, "nash-wukong-local-v1");
    assert.equal(body.ready, false);
    assert.equal(body.game, null);
    assert.deepEqual(body.capabilities, { capture: false, input: false, autonomous: false });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("companion exposes no capture or control endpoints", async () => {
  const server = createCompanionServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/control/action`, { method: "POST" });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
