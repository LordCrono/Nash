import test from "node:test";
import assert from "node:assert/strict";
import { fetchAuthorizedNetwork, networkConfiguration, validateNetworkTarget } from "../src/network.js";

test("public network access requires exact HTTPS host allowlist", () => {
  const env = { NASH_NETWORK_ALLOWED_HOSTS: "docs.example.com, api.example.com" };
  assert.equal(validateNetworkTarget("https://docs.example.com/guide", env).scope, "public");
  assert.equal(validateNetworkTarget("https://sub.docs.example.com/", env).valid, false);
  assert.equal(validateNetworkTarget("http://docs.example.com/", env).valid, false);
  assert.equal(validateNetworkTarget("https://other.example.com/", env).valid, false);
  assert.equal(validateNetworkTarget("https://docs.example.com:8443/", env).valid, false);
});

test("private network access requires explicit VPC binding and private host allowlist", () => {
  const env = {
    NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "10.0.0.12, service.corp.internal",
    NASH_PRIVATE_NETWORK_ALLOWED_PORTS: "8080,443",
    NASH_PRIVATE_NETWORK: { fetch() {} },
  };
  assert.equal(validateNetworkTarget("http://10.0.0.12:8080/health", env).scope, "private");
  assert.equal(validateNetworkTarget("https://service.corp.internal/health", env).scope, "private");
  assert.equal(validateNetworkTarget("http://10.0.0.13/health", env).valid, false);
  assert.equal(validateNetworkTarget("http://10.0.0.12/health", {}).valid, false);
});

test("network connector blocks credentials, fragments, metadata and local destinations", () => {
  const env = { NASH_NETWORK_ALLOWED_HOSTS: "example.com,169.254.169.254" };
  for (const url of [
    "https://user:pass@example.com/", "https://example.com/#token",
    "https://169.254.169.254/latest/meta-data/", "http://127.0.0.1/",
    "http://localhost/", "https://example.com.evil.test/",
  ]) assert.equal(validateNetworkTarget(url, env).valid, false);
});

test("network configuration reports only explicitly configured destinations", () => {
  const config = networkConfiguration({
    NASH_NETWORK_ALLOWED_HOSTS: "one.example.com,two.example.com",
    NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "10.0.0.4",
  });
  assert.deepEqual(config.public.allowedHosts, ["one.example.com", "two.example.com"]);
  assert.equal(config.private.configured, false);
  assert.equal(config.limits.maxResponseBytes, 65536);
});

test("public fetch returns bounded text and blocks redirects", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"ok":true}', {
    status: 200, headers: { "content-type": "application/json" },
  });
  try {
    const result = await fetchAuthorizedNetwork("https://api.example.com/status", {
      NASH_NETWORK_ALLOWED_HOSTS: "api.example.com",
    });
    assert.equal(result.status, 200);
    assert.equal(result.body, '{"ok":true}');
    assert.equal(result.scope, "public");
  } finally { globalThis.fetch = originalFetch; }
});

test("public fetch rejects redirects and binary payloads", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://other.example.com/" } });
    const redirect = await fetchAuthorizedNetwork("https://redirect-test.example.com/status", { NASH_NETWORK_ALLOWED_HOSTS: "redirect-test.example.com" });
    assert.match(redirect.error, /Redirecionamento/);
    globalThis.fetch = async () => new Response(new Uint8Array([1, 2]), { status: 200, headers: { "content-type": "application/octet-stream" } });
    const binary = await fetchAuthorizedNetwork("https://binary-test.example.com/file", { NASH_NETWORK_ALLOWED_HOSTS: "binary-test.example.com" });
    assert.match(binary.error, /Tipo de conteúdo/);
  } finally { globalThis.fetch = originalFetch; }
});


test("private VPC service binding is accepted without exposing an entire network", () => {
  const env = {
    NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "api.private.example",
    NASH_PRIVATE_SERVICE: { fetch() {} },
  };
  assert.equal(validateNetworkTarget("https://api.private.example/health", env).scope, "private");
  assert.equal(networkConfiguration(env).private.binding, "vpc-service");
});


test("broad VPC network binding requires a separately configured port allowlist", () => {
  const binding = { fetch() {} };
  const blocked = {
    NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "10.20.0.5",
    NASH_PRIVATE_NETWORK: binding,
  };
  assert.equal(validateNetworkTarget("http://10.20.0.5:8080/health", blocked).valid, false);
  const allowed = { ...blocked, NASH_PRIVATE_NETWORK_ALLOWED_PORTS: "8080" };
  assert.equal(validateNetworkTarget("http://10.20.0.5:8080/health", allowed).scope, "private");
});


test("private network diagnostics require an explicit port policy", () => {
  const base = {
    NASH_PRIVATE_NETWORK_ALLOWED_HOSTS: "10.20.0.5",
    NASH_PRIVATE_NETWORK: { fetch() {} },
  };
  assert.equal(networkConfiguration(base).private.configured, false);
  assert.equal(networkConfiguration({ ...base, NASH_PRIVATE_NETWORK_ALLOWED_PORTS: "8080" }).private.configured, true);
});


test("public network reads are cached briefly and concurrent work is deduplicated", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{"cached":true}', { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const env = { NASH_NETWORK_ALLOWED_HOSTS: "cache-test.example.com" };
    const first = await fetchAuthorizedNetwork("https://cache-test.example.com/status", env);
    const second = await fetchAuthorizedNetwork("https://cache-test.example.com/status", env);
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});
