import test from "node:test";
import assert from "node:assert/strict";
import { validSession } from "../../src/index.js";

test("public preview bypass remains available only to non-owner session checks", async () => {
  const request = new Request("https://nash.test/api/session");
  const env = { NASH_PUBLIC_PREVIEW: "true" };

  assert.equal(await validSession(request, "", env), true);
  assert.equal(await validSession(request, "", env, { ownerCookieOnly: true }), false);
});

test("owner-only session check does not accept a bearer token or public preview flag", async () => {
  const request = new Request("https://nash.test/api/core/missions", {
    headers: { Authorization: "Bearer unverified-preview-token" },
  });
  const env = { NASH_PUBLIC_PREVIEW: "true" };

  assert.equal(await validSession(request, "x".repeat(32), env, { ownerCookieOnly: true }), false);
});
