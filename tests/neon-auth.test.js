import test from "node:test";
import assert from "node:assert/strict";
import {
  NASH_OWNER_EMAIL,
  NASH_OWNER_AUTH_USER_ID,
  isNeonAuthEndpointConfigured,
  isMemoryBindingConfigured,
  isLoginRateLimiterConfigured,
  isNeonAuthConfigured,
  proxyNeonAuth,
  verifyNeonAccessToken,
  resetNeonJwksCacheForTests,
} from "../src/neon-auth.js";

const origin = "https://nash-preview.example";
const testMemoryBinding = {
  idFromName(name) { return name; },
  get(id) { return { id }; },
};
const testEnv = { NASH_MEMORY: testMemoryBinding, LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) } };

test("Neon Auth readiness requires its fixed HTTPS endpoint and rate limiter, independently of memory", () => {
  assert.equal(isNeonAuthEndpointConfigured(), true);
  assert.equal(isMemoryBindingConfigured({ NASH_MEMORY: testMemoryBinding }), true);
  assert.equal(isMemoryBindingConfigured({ NASH_MEMORY: {} }), false);
  assert.equal(isLoginRateLimiterConfigured({ LOGIN_RATE_LIMITER: { limit() {} } }), true);
  assert.equal(isLoginRateLimiterConfigured({ LOGIN_RATE_LIMITER: {} }), false);
  assert.equal(isNeonAuthConfigured({ NASH_MEMORY: {} }), false);
  assert.equal(isNeonAuthConfigured({ LOGIN_RATE_LIMITER: {} }), false);
  assert.equal(isNeonAuthConfigured({ LOGIN_RATE_LIMITER: { limit() {} } }), true);
  assert.equal(isNeonAuthConfigured(testEnv), true);
});

test("Neon Auth token route does not depend on the memory Durable Object", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async url => {
    called = true;
    assert.equal(String(url), "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth/token");
    return new Response(JSON.stringify({ error: "no active session" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const request = new Request(origin + "/api/auth/token");
    const response = await proxyNeonAuth(request, new URL(request.url), {
      LOGIN_RATE_LIMITER: { limit: async () => ({ success: true }) },
    });
    assert.equal(response.status, 401);
    assert.equal(called, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

async function createSignedToken(keyPair, payload, kid = "nash-test-key") {
  const header = base64url(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid }));
  const body = base64url(JSON.stringify(payload));
  const signingInput = header + "." + body;
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    keyPair.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return signingInput + "." + Buffer.from(signature).toString("base64url");
}

test("Neon OTP proxy fails closed when the rate limiter is missing", async () => {
  const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
  });
  const response = await proxyNeonAuth(request, new URL(request.url), { NASH_MEMORY: testMemoryBinding });
  assert.equal(response.status, 503);
});

test("Neon OTP proxy fails closed on malformed or thrown rate limiter results", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error("must not be called"); };
  const limiters = [
    { async limit() { return { success: "true" }; } },
    { async limit() { return {}; } },
    { async limit() { return null; } },
    { async limit() { throw new Error("rate limiter unavailable"); } },
    { async limit() { return new Proxy({ success: true }, { get() { throw new Error("success getter trap"); } }); } },
  ];
  try {
    for (const limiter of limiters) {
      const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
      });
      const response = await proxyNeonAuth(request, new URL(request.url), { ...testEnv, LOGIN_RATE_LIMITER: limiter });
      assert.equal(response.status, 503);
      assert.equal(upstreamCalled, false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon OTP proxy keeps a boolean denial as HTTP 429", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error("must not be called"); };
  try {
    const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url), {
      ...testEnv,
      LOGIN_RATE_LIMITER: { async limit() { return { success: false }; } },
    });
    assert.equal(response.status, 429);
    assert.equal(upstreamCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon OTP proxy only sends sign-in codes to the registered NASH owner", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async (url, init) => {
    called = true;
    assert.equal(String(url), "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth/email-otp/send-verification-otp");
    assert.equal(init.method, "POST");
    assert.equal(JSON.parse(init.body).email, NASH_OWNER_EMAIL);
    assert.equal(JSON.parse(init.body).type, "sign-in");
    assert.equal(init.headers.get("origin"), origin);
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url), testEnv);
    assert.equal(response.status, 200);
    assert.equal(called, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon OTP proxy rejects other email addresses before contacting the provider", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("must not be called"); };
  try {
    const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: "attacker@example.com", type: "sign-in" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url), testEnv);
    assert.equal(response.status, 403);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon Auth session cookies are rewritten to the NASH same-origin host", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth/sign-in/email-otp");
    assert.equal(JSON.parse(init.body).otp, "123456");
    return new Response(JSON.stringify({ token: "session-created" }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "set-cookie": "better-auth.session_token=opaque; Domain=ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech; Path=/; HttpOnly; Secure; SameSite=Lax",
      },
    });
  };
  try {
    const request = new Request(origin + "/api/auth/sign-in/email-otp", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: NASH_OWNER_EMAIL, otp: "123456" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url), testEnv);
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie") || "";
    assert.match(cookie, /better-auth\.session_token=opaque/);
    assert.doesNotMatch(cookie, /Domain=/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Neon JWT verifier accepts only a correctly signed, unexpired owner token", async () => {
  const originalFetch = globalThis.fetch;
  const keyPair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  jwk.alg = "EdDSA";
  jwk.kid = "nash-test-key";
  const issuer = "https://ep-old-tooth-beb599px.neonauth.c-9.us-east-2.aws.neon.tech";
  globalThis.fetch = async url => {
    assert.equal(String(url), issuer + "/.well-known/jwks.json");
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  resetNeonJwksCacheForTests();
  try {
    const now = Math.floor(Date.now() / 1000);
    const valid = await createSignedToken(keyPair, {
      sub: NASH_OWNER_AUTH_USER_ID,
      iss: issuer,
      aud: issuer,
      iat: now,
      exp: now + 900,
    });
    assert.equal(await verifyNeonAccessToken(valid), true);

    const wrongOwner = await createSignedToken(keyPair, {
      sub: "00000000-0000-0000-0000-000000000000",
      iss: issuer,
      aud: issuer,
      iat: now,
      exp: now + 900,
    });
    assert.equal(await verifyNeonAccessToken(wrongOwner), false);
    assert.equal(await verifyNeonAccessToken(valid + "tampered"), false);
  } finally {
    resetNeonJwksCacheForTests();
    globalThis.fetch = originalFetch;
  }
});


test("Neon Auth readiness fails closed on limiter binding getter traps", async () => {
  const env = {};
  Object.defineProperty(env, "LOGIN_RATE_LIMITER", {
    get() { throw new Error("binding getter trap"); },
  });
  assert.equal(isLoginRateLimiterConfigured(env), false);
  assert.equal(isNeonAuthConfigured(env), false);

  const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
  });
  const response = await proxyNeonAuth(request, new URL(request.url), env);
  assert.equal(response.status, 503);
});

test("Neon OTP proxy catches limiter method getter traps after readiness", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error("must not be called"); };
  let accesses = 0;
  const limiter = {};
  Object.defineProperty(limiter, "limit", {
    get() {
      accesses++;
      if (accesses === 1) return async () => ({ success: true });
      throw new Error("limit method getter trap");
    },
  });
  try {
    const request = new Request(origin + "/api/auth/email-otp/send-verification-otp", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email: NASH_OWNER_EMAIL, type: "sign-in" }),
    });
    const response = await proxyNeonAuth(request, new URL(request.url), { ...testEnv, LOGIN_RATE_LIMITER: limiter });
    assert.equal(response.status, 503);
    assert.equal(accesses, 2);
    assert.equal(upstreamCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
