import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeComfyRunnerSession,
  isComfyRunnerSessionExpired,
  publicComfyRunnerSession,
} from "../src/comfyui-runner-session.js";

const now = 1_800_000_000_000;
const valid = {
  sessionId: "7f2d3f3e-9b1a-4e3d-8a5a-123456789abc",
  endpoint: "https://nash-runtime.trycloudflare.com/",
  gatewayToken: "a".repeat(48),
  kernelSlug: "smoky/nash-comfyui-runner",
  kernelId: "kernel-123",
  version: 3,
  expiresAt: now + 60 * 60 * 1000,
};

test("normalizes a valid short-lived private runner registration", () => {
  const session = normalizeComfyRunnerSession(valid, now);
  assert.equal(session.state, "ready");
  assert.equal(session.endpoint, "https://nash-runtime.trycloudflare.com");
  assert.equal(session.kernelSlug, "smoky/nash-comfyui-runner");
  assert.equal(session.gatewayToken, valid.gatewayToken);
  assert.equal(session.heartbeatAt, now);
});

test("rejects non-HTTPS, non-Quick-Tunnel, and credential-bearing endpoints", () => {
  for (const endpoint of [
    "http://nash-runtime.trycloudflare.com/",
    "https://example.com/",
    "https://trycloudflare.com/",
    "https://user:pass@nash-runtime.trycloudflare.com/",
    "https://nash-runtime.trycloudflare.com:8443/",
    "https://nash-runtime.trycloudflare.com/path",
    "https://nash-runtime.trycloudflare.com/?token=secret",
  ]) {
    assert.equal(normalizeComfyRunnerSession({ ...valid, endpoint }, now), null, endpoint);
  }
});

test("rejects malformed IDs, kernel slugs, and weak gateway credentials", () => {
  assert.equal(normalizeComfyRunnerSession({ ...valid, sessionId: "bad" }, now), null);
  assert.equal(normalizeComfyRunnerSession({ ...valid, kernelSlug: "../public" }, now), null);
  assert.equal(normalizeComfyRunnerSession({ ...valid, gatewayToken: "short" }, now), null);
});

test("rejects sessions outside the bounded lifetime", () => {
  assert.equal(normalizeComfyRunnerSession({ ...valid, expiresAt: now + 30_000 }, now), null);
  assert.equal(normalizeComfyRunnerSession({ ...valid, expiresAt: now + 7 * 60 * 60 * 1000 }, now), null);
  assert.equal(normalizeComfyRunnerSession({ ...valid, expiresAt: now }, now), null);
});

test("expired session detection fails closed", () => {
  assert.equal(isComfyRunnerSessionExpired(null, now), true);
  assert.equal(isComfyRunnerSessionExpired({ expiresAt: now }, now), true);
  assert.equal(isComfyRunnerSessionExpired({ expiresAt: now + 1 }, now), false);
});

test("public session projection never exposes tunnel endpoint or gateway token", () => {
  const session = normalizeComfyRunnerSession(valid, now);
  const view = publicComfyRunnerSession(session, now);
  assert.deepEqual(view, {
    configured: true,
    state: "ready",
    sessionId: valid.sessionId,
    kernelSlug: valid.kernelSlug,
    heartbeatAt: now,
    expiresAt: valid.expiresAt,
  });
  assert.equal(JSON.stringify(view).includes(valid.gatewayToken), false);
  assert.equal(JSON.stringify(view).includes("trycloudflare.com"), false);
});

test("public projection reports expired sessions offline", () => {
  assert.deepEqual(publicComfyRunnerSession({ ...valid, expiresAt: now }, now), {
    configured: false,
    state: "offline",
  });
});
