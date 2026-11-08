import test from "node:test";
import assert from "node:assert/strict";
import {
  WUKONG_ACTIONS,
  WUKONG_CONTROL_PROTOCOL,
  validateWukongControlMessage,
} from "../src/wukong-protocol.js";

const now = 1_800_000_000_000;
const context = { sessionId: "session-test", lastSequence: 4, now };
const message = overrides => ({
  protocol: WUKONG_CONTROL_PROTOCOL,
  sessionId: "session-test",
  sequence: 5,
  action: "move_forward",
  phase: "down",
  durationMs: 300,
  sentAt: now,
  expiresAt: now + 1000,
  ...overrides,
});

test("accepts a bounded, fresh, allowlisted manual-control command", () => {
  const result = validateWukongControlMessage(JSON.stringify(message()), context);
  assert.equal(result.ok, true);
  assert.equal(result.nextSequence, 5);
  assert.equal(result.command.action, "move_forward");
  const special = validateWukongControlMessage(message({ action: "special", durationMs: 180 }), context);
  assert.equal(special.ok, true);
});

test("rejects stale sequence, wrong session, and unsupported protocol", () => {
  assert.equal(validateWukongControlMessage(message({ sequence: 4 }), context).error, "stale_sequence");
  assert.equal(validateWukongControlMessage(message({ sessionId: "other" }), context).error, "invalid_session");
  assert.equal(validateWukongControlMessage(message({ protocol: "other" }), context).error, "unsupported_protocol");
});

test("rejects unknown actions and arbitrary extra fields", () => {
  assert.equal(validateWukongControlMessage(message({ action: "launch_process" }), context).error, "unsupported_action");
  assert.equal(validateWukongControlMessage({ ...message(), command: "powershell" }, context).error, "unexpected_fields");
});

test("rejects expired, future, or excessively long-lived commands", () => {
  assert.equal(validateWukongControlMessage(message({ expiresAt: now - 1 }), context).error, "expired_or_invalid_time");
  assert.equal(validateWukongControlMessage(message({ sentAt: now + 501 }), context).error, "expired_or_invalid_time");
  assert.equal(validateWukongControlMessage(message({ expiresAt: now + 2001 }), context).error, "expired_or_invalid_time");
});

test("enforces per-action duration and explicit release semantics", () => {
  assert.equal(validateWukongControlMessage(message({ durationMs: 501 }), context).error, "invalid_duration");
  assert.equal(validateWukongControlMessage(message({ action: "attack", durationMs: 181 }), context).error, "invalid_duration");
  assert.equal(validateWukongControlMessage(message({ phase: "up", durationMs: 1 }), context).error, "invalid_release_duration");
  assert.equal(validateWukongControlMessage(message({ action: "attack", phase: "up", durationMs: 0 }), context).error, "invalid_phase");
  assert.equal(WUKONG_ACTIONS.move_forward.kind, "hold");
});

test("rejects malformed, oversized, and non-object payloads", () => {
  assert.equal(validateWukongControlMessage("{", context).error, "invalid_json");
  assert.equal(validateWukongControlMessage("x".repeat(1025), context).error, "payload_too_large");
  assert.equal(validateWukongControlMessage([], context).error, "invalid_message");
});
