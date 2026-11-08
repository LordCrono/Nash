import test from "node:test";
import assert from "node:assert/strict";
import {
  COLAB_MCP_ENDPOINT,
  COLAB_MAX_OUTPUT_BYTES,
  parseColabMcpResponse,
  callColabMcpTool,
  selectEligibleGpuSpec,
  validateColabExecutionAuthorization,
  authorizeColabExecution,
  buildColabExecutionRequest,
  executeColabCode,
  createColabRuntime,
  createColabSession,
  deleteColabSession,
  listColabSessions,
  deleteColabRuntime,
  isColabConnectionExpiring,
  fetchColabRuntimeFile,
} from "../src/colab-mcp.js";

const token = "a".repeat(40);
const auth = await authorizeColabExecution(token, {
  positiveComputeUnitsConfirmed: true,
  userConfirmed: true,
}, {
  fetchImpl: async () => ({
    ok: true,
    text: async () => JSON.stringify({ result: { structuredContent: { subscription: { name: "subscription", tier: "SUBSCRIPTION_TIER_PRO" } } } }),
  }),
});
const executionId = "123e4567-e89b-42d3-a456-426614174000";

test("Colab MCP parser reads JSON structured content and text", () => {
  const parsed = parseColabMcpResponse(JSON.stringify({
    jsonrpc: "2.0",
    id: "request-1",
    result: {
      structuredContent: { tier: "PRO" },
      content: [{ type: "text", text: "subscription ok" }],
    },
  }));
  assert.deepEqual(parsed.structured, { tier: "PRO" });
  assert.equal(parsed.text, "subscription ok");
});

test("Colab MCP parser selects the terminal result from streamed SSE", () => {
  const raw = [
    'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
    'event: message\ndata: {"jsonrpc":"2.0","id":"request-2","result":{"structuredContent":{"stdout":"NASH_OK"},"content":[{"type":"text","text":"NASH_OK"}]}}',
  ].join("\n\n");
  const parsed = parseColabMcpResponse(raw);
  assert.equal(parsed.structured.stdout, "NASH_OK");
  assert.equal(parsed.text, "NASH_OK");
});

test("Colab MCP parser rejects API and tool errors without exposing credentials", () => {
  assert.throws(() => parseColabMcpResponse(JSON.stringify({ error: { message: "permission denied" } })), /permission denied/);
  assert.throws(() => parseColabMcpResponse(JSON.stringify({ result: { isError: true, content: [{ type: "text", text: "kernel failed" }] } })), /kernel failed/);
});

test("Colab MCP calls only the official endpoint with bearer authorization", async () => {
  let captured;
  const result = await callColabMcpTool(token, "get_subscription", {}, {
    requestId: "request-3",
    fetchImpl: async (url, init) => {
      captured = { url, init, payload: JSON.parse(init.body) };
      return Response.json({ result: { structuredContent: { tier: "PRO" } } });
    },
  });
  assert.equal(captured.url, COLAB_MCP_ENDPOINT);
  assert.equal(captured.init.headers.authorization, "Bearer " + token);
  assert.equal(captured.init.headers.accept, "application/json, text/event-stream");
  assert.equal(captured.payload.method, "tools/call");
  assert.equal(captured.payload.params.name, "get_subscription");
  assert.equal(result.structured.tier, "PRO");
});

test("Colab MCP rejects missing tokens and tools outside the allowlist", async () => {
  await assert.rejects(callColabMcpTool("", "get_subscription"), /autorização Colab/);
  await assert.rejects(callColabMcpTool(token, "shutdown_runtime"), /não permitida/);
});

test("GPU selector chooses only eligible GPU specs and prefers T4", () => {
  const spec = selectEligibleGpuSpec([
    { eligible: false, key: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" } },
    { eligible: true, key: { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_HIGHMEM" } },
    { eligible: true, key: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" } },
    { eligible: true, key: { variant: "VARIANT_CPU", accelerator: "NONE", shape: "SHAPE_STANDARD" } },
  ]);
  assert.deepEqual(spec, { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" });
  assert.equal(selectEligibleGpuSpec([]), null);
});

test("Colab policy blocks Free and requires positive-unit and per-job confirmations", () => {
  assert.deepEqual(validateColabExecutionAuthorization({
    tier: "FREE", positiveComputeUnitsConfirmed: true, userConfirmed: true,
  }), { allowed: false, reason: "free_tier_not_allowed_for_external_web_ui" });
  assert.equal(validateColabExecutionAuthorization({
    tier: "PRO", positiveComputeUnitsConfirmed: false, userConfirmed: true,
  }).allowed, false);
  assert.equal(validateColabExecutionAuthorization({
    tier: "PRO", positiveComputeUnitsConfirmed: true, userConfirmed: false,
  }).allowed, false);
  const paid = validateColabExecutionAuthorization({
    tier: "PRO_PLUS", positiveComputeUnitsConfirmed: true, userConfirmed: true,
  });
  assert.equal(paid.allowed, true);
  assert.equal(paid.positiveComputeUnitsConfirmed, true);
  assert.equal(paid.userConfirmed, true);
});

test("Colab execution builder requires authorization, a session and stable UUID", () => {
  assert.equal(buildColabExecutionRequest({
    code: "print('ok')", session: "runtimes/abc/sessions/nash-job", executionId,
    authorization: { allowed: false, reason: "free_tier_not_allowed_for_external_web_ui" },
  }).reason, "free_tier_not_allowed_for_external_web_ui");
  const built = buildColabExecutionRequest({
    code: "print('ok')", session: "runtimes/abc/sessions/nash-job", executionId, authorization: auth,
  });
  assert.equal(built.authorization.allowed, true);
  assert.equal(built.request.executionId, executionId);
  assert.match(buildColabExecutionRequest({
    code: "print('ok')", session: "runtimes/abc/sessions/nash-job", executionId: "bad", authorization: auth,
  }).error, /UUID/);
});

test("Colab execute_code requires authorization and reuses the same execution ID", async () => {
  const built = buildColabExecutionRequest({
    code: "print('NASH_OK')", session: "runtimes/abc/sessions/nash-job", executionId, authorization: auth,
  });
  let payload;
  const result = await executeColabCode(token, built, {
    requestId: "request-4",
    fetchImpl: async (_url, init) => {
      payload = JSON.parse(init.body);
      return Response.json({ result: { structuredContent: { stdout: "NASH_OK" } } });
    },
  });
  assert.equal(payload.params.name, "execute_code");
  assert.equal(payload.params.arguments.executionId, executionId);
  assert.equal(payload.params.arguments.session, "runtimes/abc/sessions/nash-job");
  assert.equal(result.structured.stdout, "NASH_OK");
  await assert.rejects(executeColabCode(token, built.request), /plano Pro/);
});

test("runtime creation and sessions require the confirmed paid-tier authorization", async () => {
  let calls = [];
  const fetchImpl = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ result: { structuredContent: { name: "runtimes/abc" } } });
  };
  await assert.rejects(createColabRuntime(token, {
    variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD",
  }, { allowed: false, tier: "FREE" }, { fetchImpl }), /plano Pro/);
  await createColabRuntime(token, {
    variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD",
  }, auth, { requestId: executionId, fetchImpl });
  await createColabSession(token, "runtimes/abc", "nash-job", auth, { fetchImpl });
  await deleteColabSession(token, "runtimes/abc/sessions/nash-job", { ...auth, ownedSession: true }, { fetchImpl });
  assert.deepEqual(calls.map(call => call.params.name), ["create_runtime", "create_session", "delete_session"]);
});

test("Colab adapter refuses forged paid authorization even when confirmation flags are copied", async () => {
  await assert.rejects(createColabRuntime(token, {
    variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD",
  }, { allowed: true, tier: "PRO", positiveComputeUnitsConfirmed: true, userConfirmed: true, subscriptionVerified: true }, { fetchImpl: async () => { throw new Error("must not call"); } }), /assinatura verificada pelo MCP/);
});

test("Colab execution authorization fetches the official subscription tier", async () => {
  let payload;
  const checked = await authorizeColabExecution(token, {
    positiveComputeUnitsConfirmed: true,
    userConfirmed: true,
  }, {
    requestId: "request-auth",
    fetchImpl: async (_url, init) => {
      payload = JSON.parse(init.body);
      return { ok: true, text: async () => JSON.stringify({ result: { structuredContent: { subscription: { name: "subscription", tier: "SUBSCRIPTION_TIER_PRO_PLUS" } } } }) };
    },
  });
  assert.equal(payload.params.name, "get_subscription");
  assert.equal(checked.tier, "SUBSCRIPTION_TIER_PRO_PLUS");
  assert.equal(checked.subscriptionVerified, true);
});

test("Colab execution authorization rejects Free based on the official subscription response", async () => {
  const checked = await authorizeColabExecution(token, {
    positiveComputeUnitsConfirmed: true,
    userConfirmed: true,
  }, {
    requestId: "request-free",
    fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify({ result: { structuredContent: { subscription: { name: "subscription", tier: "SUBSCRIPTION_TIER_FREE" } } } }) }),
  });
  assert.equal(checked.allowed, false);
});

test("Colab session listing reuses existing sessions through the official MCP tool", async () => {
  let payload;
  const result = await listColabSessions(token, "runtimes/abc", {
    fetchImpl: async (_url, init) => {
      payload = JSON.parse(init.body);
      return Response.json({ result: { structuredContent: { sessions: [{ name: "runtimes/abc/sessions/nash-job" }] } } });
    },
  });
  assert.equal(payload.params.name, "list_sessions");
  assert.deepEqual(payload.params.arguments, { parent: "runtimes/abc" });
  assert.equal(result.sessions[0].name, "runtimes/abc/sessions/nash-job");
});

test("Colab runtime deletion requires explicit user request or the official active-runtime limit error", async () => {
  let calls = [];
  const fetchImpl = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ result: { structuredContent: { deleted: true } } });
  };
  await assert.rejects(deleteColabRuntime(token, "runtimes/abc", auth, { fetchImpl }), /solicitação explícita/);
  assert.equal(calls.length, 0);
  await deleteColabRuntime(token, "runtimes/abc", { userConfirmedRuntimeDeletion: true }, { fetchImpl });
  assert.equal(calls[0].params.name, "delete_runtime");
  assert.deepEqual(calls[0].params.arguments, { name: "runtimes/abc" });
  await deleteColabRuntime(token, "runtimes/abc", { runtimeLimitReached: true }, { fetchImpl });
  assert.equal(calls[1].params.name, "delete_runtime");
});

test("Colab session cleanup requires an owned session or explicit deletion approval", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: true, text: async () => JSON.stringify({ result: { structuredContent: { closed: true } } }) }; };
  await assert.rejects(deleteColabSession(token, "runtimes/abc/sessions/nash-job", auth, { requestId: "request-8", fetchImpl }), /sessão criada pelo NASH/);
  assert.equal(calls, 0);
  await deleteColabSession(token, "runtimes/abc/sessions/nash-job", { userConfirmedSessionDeletion: true }, { requestId: "request-9", fetchImpl });
  assert.equal(calls, 1);
});

test("runtime proxy credentials are refreshed before expiry", () => {
  assert.equal(isColabConnectionExpiring({ connectionInfo: { expireTime: "2026-11-06T11:00:00Z" } }, Date.parse("2026-11-06T10:00:00Z")), false);
  assert.equal(isColabConnectionExpiring({ connectionInfo: { expireTime: "2026-11-06T10:00:30Z" } }, Date.parse("2026-11-06T10:00:00Z")), true);
  assert.equal(isColabConnectionExpiring({ connectionInfo: {} }), true);
});

test("runtime file download is restricted to the NASH output folder and authenticated proxy", async () => {
  let captured;
  const file = await fetchColabRuntimeFile({
    connectionInfo: {
      url: "https://colab.research.google.com/tun/m/test-runtime/",
      token: "runtime-proxy-token-123456",
    },
  }, "content/nash-output/generated.png", {
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": "3" },
      });
    },
  });
  assert.equal(captured.init.headers["X-Colab-Runtime-Proxy-Token"], "runtime-proxy-token-123456");
  assert.equal(captured.url, "https://colab.research.google.com/tun/m/test-runtime/files/content/nash-output/generated.png");
  assert.equal(file.contentType, "image/png");
  assert.equal(file.size, 3);
  assert.deepEqual([...file.bytes], [1, 2, 3]);
  await assert.rejects(fetchColabRuntimeFile({
    connectionInfo: { url: "https://colab.research.google.com/tun/m/test/", token: "runtime-proxy-token-123456" },
  }, "content/secret.txt"), /nash-output/);
  await assert.rejects(fetchColabRuntimeFile({
    connectionInfo: { url: "https://example.com/runtime/", token: "runtime-proxy-token-123456" },
  }, "content/nash-output/generated.png"), /Host/);
});

test("runtime file downloader enforces the 12 MB artifact limit", async () => {
  await assert.rejects(fetchColabRuntimeFile({
    connectionInfo: { url: "https://colab.research.google.com/tun/m/test/", token: "runtime-proxy-token-123456" },
  }, "content/nash-output/large.png", {
    fetchImpl: async () => new Response("", {
      status: 200,
      headers: { "content-length": String(COLAB_MAX_OUTPUT_BYTES + 1) },
    }),
  }), /12 MB/);
});
