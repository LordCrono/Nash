import test from "node:test";
import assert from "node:assert/strict";
import {
  createToolRuntimeExecutor, createStubExecutor,
  assertExecutionRuntime, EXECUTION_RUNTIME_CONTRACT,
} from "../../src/core/execution-runtime.js";

test("execution-runtime: real executor dispatches core.plan via dispatchTool", async () => {
  const runtime = createToolRuntimeExecutor({
    env: {},
    buildNashPlan: (command) => ({ version: 1, status: "ready", intent: "conversation", command }),
  });
  assert.equal(runtime.contract, EXECUTION_RUNTIME_CONTRACT);
  const result = await runtime.execute({ toolId: "core.plan", input: { command: "oi" } });
  assert.equal(result.contractVersion, 1);
  assert.equal(result.toolId, "core.plan");
  assert.equal(result.status, "completed");
  assert.equal(result.output.status, "ready");
  assert.ok(result.runId);
  assert.ok(result.timestamps.startedAt);
  assert.ok(result.timestamps.completedAt);
});

test("execution-runtime: invalid requests return the invalid envelope, never throw", async () => {
  const runtime = createToolRuntimeExecutor({ env: {} });
  const result = await runtime.execute({ toolId: "BAD ID", input: {} });
  assert.equal(result.status, "invalid");
  assert.equal(result.error.code, "INVALID_INPUT");
});

test("execution-runtime: unsupported tools return the unsupported envelope", async () => {
  const runtime = createToolRuntimeExecutor({ env: {} });
  const result = await runtime.execute({ toolId: "chat.reply", input: {} });
  assert.equal(result.status, "unsupported");
  assert.equal(result.error.code, "EXECUTOR_NOT_CONNECTED");
});

test("execution-runtime: stub executor normalizes partial results into the same envelope", async () => {
  const stub = createStubExecutor(async (request) => {
    assert.equal(request.toolId, "demo.echo");
    return { status: "completed", output: { echo: true } };
  });
  const result = await stub.execute({ toolId: "demo.echo", input: {} });
  assert.equal(result.contractVersion, 1);
  assert.equal(result.toolId, "demo.echo");
  assert.equal(result.status, "completed");
  assert.deepEqual(result.output, { echo: true });
  assert.equal(result.error, null);
  assert.ok(result.runId);
});

test("execution-runtime: stub executor can report failure with a classified failure", async () => {
  const stub = createStubExecutor(async () => ({
    status: "failed",
    error: { code: "EXECUTOR_FAILED", message: "falhou" },
    failure: { kind: "transient", reason: "temporary_provider_or_network_failure" },
  }));
  const result = await stub.execute({ toolId: "demo.fail", input: {} });
  assert.equal(result.status, "failed");
  assert.deepEqual(result.failure, { kind: "transient", reason: "temporary_provider_or_network_failure" });
});

test("execution-runtime: replaceability — stub and real executor share the envelope", async () => {
  const real = createToolRuntimeExecutor({
    env: {},
    buildNashPlan: () => ({ version: 1, status: "ready" }),
  });
  const stub = createStubExecutor(async () => ({ status: "completed", output: { version: 1, status: "ready" } }));
  const a = await real.execute({ toolId: "core.plan", input: { command: "x" } });
  const b = await stub.execute({ toolId: "core.plan", input: { command: "x" } });
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  assert.equal(assertExecutionRuntime(stub), true);
  assert.throws(() => createStubExecutor("not-a-function"), /handler inválido/);
  assert.throws(() => assertExecutionRuntime({}), /métodos ausentes: execute/);
});
