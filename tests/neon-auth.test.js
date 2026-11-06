import test from "node:test";
import assert from "node:assert/strict";
import { sendOwnerOtp, verifyOwnerOtp, probeNeonAuth, NEON_AUTH_BASE_URL, NASH_OWNER_EMAIL } from "../src/neon-auth.js";

test("owner OTP request uses the fixed owner identity and sign-in purpose", async () => {
  const originalFetch = globalThis.fetch;
  let received;
  globalThis.fetch = async (url, init) => {
    received = { url, init, body: JSON.parse(init.body) };
    return Response.json({ success: true });
  };
  try {
    const response = await sendOwnerOtp("https://nash-preview.example");
    assert.equal(response.ok, true);
    assert.equal(received.url, NEON_AUTH_BASE_URL + "/email-otp/send-verification-otp");
    assert.equal(received.body.email, NASH_OWNER_EMAIL);
    assert.equal(received.body.type, "sign-in");
    assert.equal(received.init.headers.origin, "https://nash-preview.example");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("owner OTP verification uses the sign-in purpose and fixed owner identity", async () => {
  const originalFetch = globalThis.fetch;
  let received;
  globalThis.fetch = async (url, init) => {
    received = { url, init, body: JSON.parse(init.body) };
    return Response.json({ success: true });
  };
  try {
    const response = await verifyOwnerOtp("https://nash-preview.example", "123456");
    assert.equal(response.ok, true);
    assert.equal(received.url, NEON_AUTH_BASE_URL + "/email-otp/check-verification-otp");
    assert.equal(received.body.email, NASH_OWNER_EMAIL);
    assert.equal(received.body.type, "sign-in");
    assert.equal(received.body.otp, "123456");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("managed auth availability probe reports upstream health", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => { assert.equal(url, NEON_AUTH_BASE_URL + "/ok"); return new Response("{}", { status: 200 }); };
  try { assert.equal(await probeNeonAuth(), true); } finally { globalThis.fetch = originalFetch; }
});
