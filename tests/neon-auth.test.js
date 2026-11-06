import test from "node:test";
import assert from "node:assert/strict";
import { proxyNeonAuth, hasNeonSession, NEON_AUTH_BASE_URL } from "../src/neon-auth.js";

test("Neon auth proxy forwards the request to the managed endpoint", async () => {
  const originalFetch = globalThis.fetch;
  let received;
  globalThis.fetch = async request => {
    received = request;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const request = new Request("https://nash-preview.example/api/auth/email-otp/send-verification-otp?mode=test", {
      method: "POST",
      headers: { origin: "https://nash-preview.example", cookie: "session=opaque", "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", type: "sign-in" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url));
    assert.equal(response.status, 200);
    assert.equal(new URL(received.url).href, NEON_AUTH_BASE_URL + "/email-otp/send-verification-otp?mode=test");
    assert.equal(received.headers.get("cookie"), "session=opaque");
    assert.equal(received.headers.get("origin"), "https://nash-preview.example");
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon auth proxy rewrites upstream cookies to the app host", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", {
    status: 200,
    headers: { "set-cookie": "__Secure-better-auth.session_token=abc; Domain=neonauth.example; Path=/neondb/auth; HttpOnly; Secure; SameSite=None" },
  });
  try {
    const request = new Request("https://nash-preview.example/api/auth/get-session");
    const response = await proxyNeonAuth(request, new URL(request.url));
    const cookie = response.headers.get("set-cookie") || "";
    assert.match(cookie, /__Secure-better-auth\\.session_token=abc/);
    assert.doesNotMatch(cookie, /Domain=/i);
    assert.match(cookie, /Path=\\//i);
    assert.match(cookie, /SameSite=Lax/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("session check rejects missing cookies without contacting Neon", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("should not be called"); };
  try {
    const request = new Request("https://nash-preview.example/api/session");
    assert.equal(await hasNeonSession(request), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("session check accepts a valid managed session response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, NEON_AUTH_BASE_URL + "/get-session");
    assert.equal(init.headers.cookie, "session=valid");
    return Response.json({ session: { id: "session-id" }, user: { id: "owner-id" } });
  };
  try {
    const request = new Request("https://nash-preview.example/api/session", { headers: { cookie: "session=valid" } });
    assert.equal(await hasNeonSession(request), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
