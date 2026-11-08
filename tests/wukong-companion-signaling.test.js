import test from "node:test";
import assert from "node:assert/strict";
import { pairWithNash } from "../companion/wukong-local/signaling-client.mjs";

const sessionId = "123e4567-e89b-42d3-a456-426614174000";
const pairingCode = "p".repeat(48);

test("pairs over HTTPS and returns a fresh companion token without sending it in the URL", async () => {
  let captured;
  const paired = await pairWithNash({
    workerOrigin: "https://nash.example",
    sessionId,
    pairingCode,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options, body: JSON.parse(options.body) };
      return Response.json({ ok: true, role: "companion", expiresAt: Date.now() + 60000 }, { status: 201 });
    },
  });
  assert.equal(captured.url, `https://nash.example/api/wukong/signaling/${sessionId}/pair`);
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.redirect, "error");
  assert.equal(captured.body.pairingCode, pairingCode);
  assert.equal(captured.body.companionToken, paired.companionToken);
  assert.equal(paired.sessionId, sessionId);
  assert.equal(paired.workerOrigin, "https://nash.example");
  assert.equal(paired.companionToken.length >= 40, true);
});

test("rejects insecure origins and malformed session or pairing values before network access", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; throw new Error("must_not_call"); };
  await assert.rejects(pairWithNash({ workerOrigin: "http://nash.example", sessionId, pairingCode, fetchImpl }), /worker_origin/);
  await assert.rejects(pairWithNash({ workerOrigin: "https://nash.example", sessionId: "bad", pairingCode, fetchImpl }), /session/);
  await assert.rejects(pairWithNash({ workerOrigin: "https://nash.example", sessionId, pairingCode: "short", fetchImpl }), /pairing/);
  assert.equal(calls, 0);
});

test("rejects worker errors and invalid JSON responses", async () => {
  const base = { workerOrigin: "https://nash.example", sessionId, pairingCode };
  await assert.rejects(pairWithNash({ ...base, fetchImpl: async () => Response.json({ error: "already_paired" }, { status: 409 }) }), /already_paired/);
  await assert.rejects(pairWithNash({ ...base, fetchImpl: async () => new Response("not-json", { status: 200 }) }), /invalid_worker_response/);
});
