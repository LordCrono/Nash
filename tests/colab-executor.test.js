import test from "node:test";
import assert from "node:assert/strict";
import {
  createFreeColabGpuRuntime,
  getColabRuntimeOperation,
  isFreeColabGpuSpec,
  listColabRuntimes,
  listColabRuntimeSpecs,
} from "../src/colab-executor.js";

const token = "test-google-access-token-long-enough";
const gpu = { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" };

function withFetch(handler, callback) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve().then(callback).finally(() => { globalThis.fetch = original; });
}

test("Colab runtime specs return eligibility without exposing credentials", async () => {
  await withFetch(async url => {
    assert.equal(String(url), "https://colaboratory.googleapis.com/v1beta/runtimespecs");
    return Response.json({ runtimeSpecs: [{ key: gpu, eligible: true }, { key: { accelerator: "A100" }, eligible: false }] });
  }, async () => {
    const result = await listColabRuntimeSpecs(token);
    assert.deepEqual(result.runtimeSpecs, [{ key: gpu, eligible: true }, { key: { accelerator: "A100" }, eligible: false }]);
  });
});

test("Colab runtime listing strips short-lived connection credentials", async () => {
  await withFetch(async () => Response.json({
    runtimes: [{ name: "runtimes/runtime-1", runtimeSpec: gpu, connectionInfo: { url: "https://runtime.example", token: "secret-runtime-token" } }],
  }), async () => {
    const result = await listColabRuntimes(token);
    assert.deepEqual(result.runtimes, [{ name: "runtimes/runtime-1", runtimeSpec: gpu }]);
    assert.equal(JSON.stringify(result).includes("secret-runtime-token"), false);
    assert.equal(JSON.stringify(result).includes("runtime.example"), false);
  });
});

test("free runtime creation only selects eligible standard T4 and uses UUID4 idempotency", async () => {
  const calls = [];
  await withFetch(async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/v1beta/runtimespecs")) {
      return Response.json({ runtimeSpecs: [
        { key: { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_HIGHMEM" }, eligible: true },
        { key: gpu, eligible: true },
      ] });
    }
    return Response.json({ name: "operations/op-123" });
  }, async () => {
    const result = await createFreeColabGpuRuntime(token, "123e4567-e89b-42d3-a456-426614174000");
    assert.equal(result.operationName, "operations/op-123");
    assert.equal(calls[1].url, "https://colaboratory.googleapis.com/v1beta/runtimes?requestId=123e4567-e89b-42d3-a456-426614174000");
    assert.deepEqual(JSON.parse(calls[1].init.body), { runtimeSpec: gpu });
  });
});

test("free runtime creation refuses non-eligible GPU and paid-tier accelerators", async () => {
  await withFetch(async () => Response.json({ runtimeSpecs: [
    { key: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" }, eligible: false },
    { key: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" }, eligible: true },
  ] }), async () => {
    const result = await createFreeColabGpuRuntime(token, "123e4567-e89b-42d3-a456-426614174000");
    assert.equal(result.status, 409);
    assert.match(result.error, /não tentará GPU paga/);
  });
});

test("operation polling returns runtime identity but never connectionInfo", async () => {
  await withFetch(async url => {
    assert.equal(String(url), "https://colaboratory.googleapis.com/v1/operations/op-123");
    return Response.json({ done: true, response: {
      name: "runtimes/runtime-1", runtimeSpec: gpu,
      connectionInfo: { url: "https://runtime.example", token: "secret-runtime-token" },
    } });
  }, async () => {
    const result = await getColabRuntimeOperation(token, "operations/op-123");
    assert.equal(result.done, true);
    assert.equal(result.runtime.name, "runtimes/runtime-1");
    assert.equal(JSON.stringify(result).includes("secret-runtime-token"), false);
    assert.equal(JSON.stringify(result).includes("runtime.example"), false);
  });
});

test("only standard T4 is treated as the free-first GPU profile", () => {
  assert.equal(isFreeColabGpuSpec(gpu), true);
  assert.equal(isFreeColabGpuSpec({ ...gpu, accelerator: "L4" }), false);
  assert.equal(isFreeColabGpuSpec({ ...gpu, shape: "SHAPE_HIGHMEM" }), false);
});
