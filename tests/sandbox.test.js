import test from "node:test";
import assert from "node:assert/strict";
import { runIsolatedJavaScript, validateSandboxCode } from "../src/sandbox.js";

test("sandbox accepts only non-empty JavaScript within the source limit", () => {
  assert.equal(validateSandboxCode("return 2 + 2;").valid, true);
  assert.equal(validateSandboxCode("").valid, false);
  assert.equal(validateSandboxCode("x".repeat(5001)).valid, false);
  assert.equal(validateSandboxCode(42).valid, false);
});

test("sandbox refuses to execute when the isolated Worker Loader is missing", async () => {
  await assert.rejects(
    runIsolatedJavaScript({ OPENAI_API_KEY: "must-not-leak" }, "return 1;"),
    /Sandbox isolada indisponível/,
  );
});

test("sandbox creates a separate Dynamic Worker with outbound network disabled and CPU limits", async () => {
  let received;
  const env = {
    OPENAI_API_KEY: "must-not-leak",
    NASH_SESSION_SECRET: "must-also-not-leak",
    LOADER: {
      load(options) {
        received = options;
        return { getEntrypoint(name) {
          assert.equal(name, "Code");
          return { async run() { return { result: 42, logs: ["isolated"] }; } };
        } };
      },
    },
  };

  const result = await runIsolatedJavaScript(env, 'console.log("isolated"); return 42;');

  assert.equal(result.executor, "cloudflare-dynamic-worker");
  assert.equal(result.isolation, "separate-worker");
  assert.equal(result.network, "disabled");
  assert.deepEqual(result.result, 42);
  assert.deepEqual(result.logs, ["isolated"]);
  assert.equal(received.globalOutbound, null);
  assert.deepEqual(received.limits, { cpuMs: 50 });
  assert.equal(Object.hasOwn(received, "env"), false);
  assert.equal(Object.hasOwn(received, "bindings"), false);
  assert.equal(received.modules["code.js"].includes("must-not-leak"), false);
  assert.match(received.modules["code.js"], /return 42/);
});

test("sandbox rejects malformed loader responses and oversized outputs", async () => {
  const malformed = { LOADER: { load() { return {}; } } };
  await assert.rejects(runIsolatedJavaScript(malformed, "return true;"), /ponto de entrada esperado/);

  const oversized = {
    LOADER: {
      load() {
        return { getEntrypoint() {
          return { async run() { return { result: "x".repeat(13000), logs: [] }; } };
        } };
      },
    },
  };
  await assert.rejects(runIsolatedJavaScript(oversized, "return true;"), /saída da sandbox excedeu/);
});
