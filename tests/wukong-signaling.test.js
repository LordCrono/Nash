import test from "node:test";
import assert from "node:assert/strict";
import { WUKONG_SIGNALING_PROTOCOL, validateWukongSignalMessage } from "../src/wukong-signaling.js";

const now = 1_800_000_000_000;
const valid = overrides => ({
  protocol: WUKONG_SIGNALING_PROTOCOL,
  sessionId: "session-test-123",
  from: "companion",
  sequence: 1,
  sentAt: now,
  expiresAt: now + 10_000,
  type: "description",
  payload: { type: "offer", sdp: "v=0\\r\\no=- 1 1 IN IP4 127.0.0.1\\r\\n" },
  ...overrides,
});
const context = overrides => ({ sessionId: "session-test-123", expectedFrom: "companion", lastSequence: 0, now, ...overrides });

test("accepts a session-bound WebRTC offer", () => {
  const result = validateWukongSignalMessage(valid(), context());
  assert.equal(result.ok, true);
  assert.equal(result.nextSequence, 1);
  assert.equal(result.message.payload.type, "offer");
});

test("rejects a message from the wrong peer or session", () => {
  assert.equal(validateWukongSignalMessage(valid({ from: "browser" }), context()).error, "invalid_peer");
  assert.equal(validateWukongSignalMessage(valid({ sessionId: "other" }), context()).error, "invalid_session");
});

test("rejects replayed and non-monotonic sequence numbers", () => {
  assert.equal(validateWukongSignalMessage(valid({ sequence: 4 }), context({ lastSequence: 4 })).error, "stale_sequence");
});

test("rejects expired signaling messages", () => {
  assert.equal(validateWukongSignalMessage(valid({ sentAt: now - 31_000 }), context()).error, "expired_or_invalid_time");
});

test("accepts a bounded ICE candidate and rejects arbitrary candidate fields", () => {
  const candidate = valid({ type: "candidate", payload: { candidate: "candidate:1 1 UDP 1 192.0.2.1 5000 typ host", sdpMid: "0", sdpMLineIndex: 0 } });
  assert.equal(validateWukongSignalMessage(candidate, context()).ok, true);
  candidate.payload.command = "run";
  assert.equal(validateWukongSignalMessage(candidate, context()).error, "invalid_candidate");
});

test("rejects oversized SDP and unsupported signal types", () => {
  assert.equal(validateWukongSignalMessage(valid({ payload: { type: "offer", sdp: "x".repeat(12_001) } }), context()).error, "invalid_description");
  assert.equal(validateWukongSignalMessage(valid({ type: "control", payload: { action: "attack" } }), context()).error, "unsupported_signal_type");
});

test("rejects extra envelope fields and malformed JSON", () => {
  assert.equal(validateWukongSignalMessage(valid({ arbitrary: true }), context()).error, "unexpected_fields");
  assert.equal(validateWukongSignalMessage("{", context()).error, "invalid_json");
});
