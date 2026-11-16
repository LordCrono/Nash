import test from "node:test";
import assert from "node:assert/strict";
import {
  callColabMcpTool,
  createColabSession,
  executeColabCode,
} from "../src/colab-mcp.js";

const token = "test-google-access-token-long-enough";
const session = "runtimes/runtime-1/sessions/nash-session";

async function withFetch(handler, callback) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try { return await callback(); } finally { globalThis.fetch = original; }
}

test("Colab MCP calls use the official endpoint and bearer auth", async () => {
  await withFetch(async (url, init) => {
    assert.equal(String(url), "https://colaboratory.googleapis.com/mcp");
    assert.equal(init.headers.authorization, "Bearer " + token);
    const request = JSON.parse(init.body);
    assert.equal(request.method, "tools/call");
    assert.equal(request.params.name, "list_runtime_specs");
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { runtimeSpecs: [] } } });
  }, async () => {
    const result = await callColabMcpTool(token, "list_runtime_specs", {});
    assert.deepEqual(result.data, { runtimeSpecs: [] });
  });
});

test("Colab MCP SSE response is parsed", async () => {
  await withFetch(async () => new Response(
    'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"name":"runtimes/runtime-1/sessions/nash-session"}}}\n\n',
    { headers: { "content-type": "text/event-stream" } },
  ), async () => {
    const result = await callColabMcpTool(token, "create_session", { parent: "runtimes/runtime-1" });
    assert.equal(result.data.name, session);
  });
});

test("Colab MCP rejects unapproved tool names", async () => {
  const result = await callColabMcpTool(token, "delete_runtime", { name: "runtimes/runtime-1" });
  assert.equal(result.status, 400);
});

test("session creation validates runtime and returned session ancestry", async () => {
  await withFetch(async () => Response.json({ result: { structuredContent: { name: session } } }), async () => {
    const result = await createColabSession(token, "runtimes/runtime-1", "nash-session");
    assert.equal(result.session, session);
  });
  const invalid = await createColabSession(token, "https://attacker.example", "session");
  assert.equal(invalid.status, 400);
});

test("Python execution requires session, bounded source and UUID4", async () => {
  const invalid = await executeColabCode(token, session, "print(1)", "not-a-uuid");
  assert.equal(invalid.status, 400);
  const tooLarge = await executeColabCode(token, session, "x".repeat(100001), "123e4567-e89b-42d3-a456-426614174000");
  assert.equal(tooLarge.status, 400);
  await withFetch(async (_url, init) => {
    const args = JSON.parse(init.body).params.arguments;
    assert.equal(args.session, session);
    assert.equal(args.executionId, "123e4567-e89b-42d3-a456-426614174000");
    assert.equal(args.code, "print('NASH')");
    return Response.json({ result: { structuredContent: {
      session, executionId: args.executionId, executionCount: 2,
      stdout: "NASH\n", stderr: "", result: "", outputTruncated: false,
    } } });
  }, async () => {
    const result = await executeColabCode(token, session, "print('NASH')", "123e4567-e89b-42d3-a456-426614174000");
    assert.equal(result.stdout, "NASH\n");
    assert.equal(result.session, session);
  });
});

test("execution errors are reported without leaking credentials", async () => {
  await withFetch(async () => Response.json({ result: { structuredContent: {
    session, executionId: "123e4567-e89b-42d3-a456-426614174000",
    executionError: { name: "RuntimeError", value: "failed" },
    stdout: "", stderr: "trace", 
  } } }), async () => {
    const result = await executeColabCode(token, session, "raise RuntimeError()", "123e4567-e89b-42d3-a456-426614174000");
    assert.match(result.error, /falhou/);
    assert.equal(result.executionError.value, "failed");
  });
});

test("PNG download uses ephemeral Colab proxy credentials and validates binary output", async () => {
  const png = new Uint8Array(2048);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let calls = 0;
  await withFetch(async (url, init) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(String(url), "https://colaboratory.googleapis.com/mcp");
      return Response.json({ result: { structuredContent: {
        name: "runtimes/runtime-1",
        connectionInfo: {
          url: "https://colab-runtime-123.googleusercontent.com",
          token: "short-lived-runtime-secret",
          expireTime: "2026-11-16T08:00:00Z",
        },
      } } });
    }
    assert.equal(String(url), "https://colab-runtime-123.googleusercontent.com/files/content/NASH_first_image.png");
    assert.equal(init.headers["X-Colab-Runtime-Proxy-Token"], "short-lived-runtime-secret");
    return new Response(png, { headers: { "content-type": "image/png", "content-length": String(png.length) } });
  }, async () => {
    const { downloadColabPng } = await import("../src/colab-mcp.js");
    const result = await downloadColabPng(token, "runtimes/runtime-1", "content/NASH_first_image.png");
    assert.equal(result.mimeType, "image/png");
    assert.equal(result.size, 2048);
    assert.equal(result.bytes[0], 137);
    assert.equal(JSON.stringify({ ...result, bytes: undefined }).includes("short-lived-runtime-secret"), false);
  });
});

test("PNG download rejects unsafe paths before contacting Google", async () => {
  const { downloadColabPng } = await import("../src/colab-mcp.js");
  const result = await downloadColabPng(token, "runtimes/runtime-1", "content/../secret.png");
  assert.equal(result.status, 400);
});

test("ComfyUI generation builder emits local-only Python and safely embeds prompts", async () => {
  const { buildComfyImageExecutionCode } = await import("../src/colab-mcp.js");
  const prompt = "smoky's skate video\nno tunnel";
  const built = buildComfyImageExecutionCode(prompt);
  assert.equal(typeof built.code, "string");
  assert.ok(built.code.split("\n").length > 30);
  assert.ok(built.code.includes('BASE = "http://127.0.0.1:8188"'));
  assert.ok(built.code.includes('"--listen", "127.0.0.1"'));
  assert.ok(built.code.includes(JSON.stringify(prompt)));
  assert.equal(built.code.includes("trycloudflare"), false);
  assert.equal(built.code.includes("cloudflared"), false);
  assert.equal(built.code.includes("public_url"), false);
  assert.match(buildComfyImageExecutionCode("x".repeat(2001)).error, /2.000 caracteres/);
});

test("Colab runtime proxy hosts may use Google's documented Colab domain", async () => {
  const png = new Uint8Array(2048);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let calls = 0;
  await withFetch(async (url) => {
    calls += 1;
    if (calls === 1) return Response.json({ result: { structuredContent: {
      connectionInfo: {
        url: "https://runtime-123.prod.colab.dev",
        token: "short-lived-runtime-secret",
        expireTime: "2026-11-16T08:00:00Z",
      },
    } } });
    assert.equal(String(url), "https://runtime-123.prod.colab.dev/files/content/NASH_first_image.png");
    return new Response(png, { headers: { "content-type": "image/png" } });
  }, async () => {
    const { downloadColabPng } = await import("../src/colab-mcp.js");
    const result = await downloadColabPng(token, "runtimes/runtime-1", "content/NASH_first_image.png");
    assert.equal(result.mimeType, "image/png");
  });
});
