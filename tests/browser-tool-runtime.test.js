import test from "node:test";
import assert from "node:assert/strict";
import { dispatchTool, validateToolRequest } from "../src/tool-runtime.js";
import { buildToolRegistry } from "../src/tool-registry.js";
import { AUTONOMOUS_TOOL_ALLOWLIST } from "../src/agent-orchestrator.js";

const env = {
  NASH_BROWSER_ALLOWED_HOSTS: "docs.example.com",
  BROWSER: {
    quickAction: async (action, options) => {
      assert.equal(action, "markdown");
      assert.equal(options.url, "https://docs.example.com/start");
      return new Response(JSON.stringify({
        success: true,
        result: "# Página autorizada\nConteúdo de teste."
      }), {
        status: 200,
        headers: { "content-type": "application/json", "X-Browser-Ms-Used": "450" }
      });
    }
  }
};

test("browser.inspect is registered only as configured-unverified until runtime validation", () => {
  const blocked = buildToolRegistry({});
  assert.equal(blocked.tools.find(tool => tool.id === "browser.inspect").availability, "blocked");
  const configured = buildToolRegistry(env);
  const tool = configured.tools.find(item => item.id === "browser.inspect");
  assert.equal(tool.availability, "configured_unverified");
  assert.equal(tool.dispatch, "connected");
});

test("browser.inspect is excluded from autonomous execution", () => {
  assert.equal(AUTONOMOUS_TOOL_ALLOWLIST.has("browser.inspect"), false);
});

test("browser.inspect requires explicit confirmation and an exact allowlisted host", () => {
  assert.equal(validateToolRequest({
    toolId: "browser.inspect",
    input: { url: "https://docs.example.com/start" }
  }, env).valid, false);
  assert.equal(validateToolRequest({
    toolId: "browser.inspect",
    input: { url: "https://outside.example/start", confirmed: true }
  }, env).valid, false);
  assert.equal(validateToolRequest({
    toolId: "browser.inspect",
    input: { url: "https://docs.example.com/start", confirmed: true }
  }, env).valid, true);
});

test("central dispatcher runs the confirmed read-only Browser Run action", async () => {
  const result = await dispatchTool({
    toolId: "browser.inspect",
    input: { url: "https://docs.example.com/start", confirmed: true }
  }, {
    env,
    buildNashPlan: () => ({}),
    probeComputePlan: async () => ({}),
    createId: () => "browser-test-run"
  });
  assert.equal(result.status, "completed");
  assert.equal(result.output.provider, "cloudflare-browser-run");
  assert.equal(result.output.readOnly, true);
  assert.match(result.output.markdown, /Conteúdo de teste/);
});
