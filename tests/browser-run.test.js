import test from "node:test";
import assert from "node:assert/strict";
import { inspectBrowserPage, validateBrowserTarget } from "../src/browser-run.js";

const env = {
  NASH_BROWSER_ALLOWED_HOSTS: "docs.example.com,developers.cloudflare.com",
  BROWSER: {
    quickAction: async (action, options) => {
      assert.equal(action, "markdown");
      assert.equal(options.url, "https://docs.example.com/guide");
      assert.ok(Array.isArray(options.rejectRequestPattern));
      assert.ok(options.rejectRequestPattern[0].includes("docs\\.example\\.com"));
      const serialized = options.rejectRequestPattern[0];
      const deny = new RegExp(serialized.slice(1, serialized.lastIndexOf("/")), "i");
      assert.equal(deny.test("https://docs.example.com/start"), false);
      assert.equal(deny.test("https://docs.example.com?query=1"), false);
      assert.equal(deny.test("https://docs.example.com:443/start"), false);
      assert.equal(deny.test("https://evil.example/start"), true);
      assert.equal(deny.test("http://docs.example.com/start"), true);
      assert.equal(deny.test("wss://docs.example.com/socket"), true);
      return new Response(JSON.stringify({ success: true, result: "# Documentação\nConteúdo renderizado." }), {
        status: 200,
        headers: { "content-type": "application/json", "X-Browser-Ms-Used": "825" }
      });
    }
  }
};

test("browser target requires exact allowlisted HTTPS host", () => {
  assert.equal(validateBrowserTarget("https://docs.example.com/guide", env).valid, true);
  assert.equal(validateBrowserTarget("https://evil.example/guide", env).valid, false);
  assert.equal(validateBrowserTarget("http://docs.example.com/guide", env).valid, false);
  assert.equal(validateBrowserTarget("https://user:pass@docs.example.com/guide", env).valid, false);
  assert.equal(validateBrowserTarget("https://127.0.0.1/", env).valid, false);
  assert.equal(validateBrowserTarget("https://localhost/", env).valid, false);
  assert.equal(validateBrowserTarget("https://docs.example.com:8443/", env).valid, false);
});

test("browser inspection requires explicit confirmation and returns bounded Markdown", async () => {
  const denied = await inspectBrowserPage({ url: "https://docs.example.com/guide" }, env);
  assert.equal(denied.status, 400);
  const result = await inspectBrowserPage({ url: "https://docs.example.com/guide", confirmed: true }, env);
  assert.equal(result.provider, "cloudflare-browser-run");
  assert.equal(result.readOnly, true);
  assert.equal(result.contentTrust, "untrusted_external_page");
  assert.equal(result.browserMsUsed, 825);
  assert.match(result.markdown, /Conteúdo renderizado/);
});

test("browser inspection refuses absent binding and unapproved hosts", async () => {
  const noBinding = await inspectBrowserPage(
    { url: "https://docs.example.com/guide", confirmed: true },
    { NASH_BROWSER_ALLOWED_HOSTS: "docs.example.com" }
  );
  assert.equal(noBinding.status, 503);
  const blocked = await inspectBrowserPage(
    { url: "https://evil.example/", confirmed: true },
    env
  );
  assert.equal(blocked.status, 400);
});

test("browser inspection rejects oversized and non-Markdown responses", async () => {
  const oversized = await inspectBrowserPage(
    { url: "https://docs.example.com/guide", confirmed: true },
    {
      ...env,
      BROWSER: { quickAction: async () => new Response("x".repeat(17000), {
        headers: { "content-type": "text/markdown" }
      }) }
    }
  );
  assert.equal(oversized.status, 502);
  const wrongType = await inspectBrowserPage(
    { url: "https://docs.example.com/guide", confirmed: true },
    {
      ...env,
      BROWSER: { quickAction: async () => new Response("<html></html>", {
        headers: { "content-type": "text/html" }
      }) }
    }
  );
  assert.equal(wrongType.status, 502);
});
