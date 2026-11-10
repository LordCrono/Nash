export const WUKONG_CONTROL_PROTOCOL = "nash-wukong-control-v1";

export const WUKONG_ACTIONS = Object.freeze({
  move_forward: Object.freeze({ kind: "hold", maxDurationMs: 500 }),
  move_back: Object.freeze({ kind: "hold", maxDurationMs: 500 }),
  move_left: Object.freeze({ kind: "hold", maxDurationMs: 500 }),
  move_right: Object.freeze({ kind: "hold", maxDurationMs: 500 }),
  attack: Object.freeze({ kind: "press", maxDurationMs: 180 }),
  special: Object.freeze({ kind: "press", maxDurationMs: 180 }),
  dodge: Object.freeze({ kind: "press", maxDurationMs: 180 }),
  jump: Object.freeze({ kind: "press", maxDurationMs: 180 }),
  interact: Object.freeze({ kind: "press", maxDurationMs: 180 }),
});

export const WUKONG_CONTROL_LIMITS = Object.freeze({
  maxPayloadBytes: 1024,
  maxClockSkewMs: 1500,
  maxCommandAgeMs: 2000,
  maxFutureMs: 500,
  minSequence: 1,
});

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function validateWukongControlMessage(input, context = {}) {
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).byteLength > WUKONG_CONTROL_LIMITS.maxPayloadBytes) {
      return { ok: false, error: "payload_too_large" };
    }
    try { input = JSON.parse(input); } catch { return { ok: false, error: "invalid_json" }; }
  } else if (input instanceof Uint8Array) {
    if (input.byteLength > WUKONG_CONTROL_LIMITS.maxPayloadBytes) return { ok: false, error: "payload_too_large" };
    try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input)); }
    catch { return { ok: false, error: "invalid_json" }; }
  } else if (isRecord(input)) {
    if (new TextEncoder().encode(JSON.stringify(input)).byteLength > WUKONG_CONTROL_LIMITS.maxPayloadBytes) {
      return { ok: false, error: "payload_too_large" };
    }
  } else {
    return { ok: false, error: "invalid_message" };
  }

  if (!isRecord(input)) return { ok: false, error: "invalid_message" };
  const keys = Object.keys(input).sort();
  const allowedKeys = ["action", "durationMs", "expiresAt", "phase", "protocol", "sequence", "sessionId", "sentAt"].sort();
  if (keys.length !== allowedKeys.length || keys.some((key, index) => key !== allowedKeys[index])) {
    return { ok: false, error: "unexpected_fields" };
  }
  if (input.protocol !== WUKONG_CONTROL_PROTOCOL) return { ok: false, error: "unsupported_protocol" };
  if (typeof context.sessionId !== "string" || !context.sessionId ||
      input.sessionId !== context.sessionId) return { ok: false, error: "invalid_session" };
  if (!Number.isSafeInteger(input.sequence) || input.sequence < WUKONG_CONTROL_LIMITS.minSequence ||
      !Number.isSafeInteger(context.lastSequence) || input.sequence <= context.lastSequence) {
    return { ok: false, error: "stale_sequence" };
  }
  if (!Number.isSafeInteger(input.sentAt) || !Number.isSafeInteger(input.expiresAt)) {
    return { ok: false, error: "invalid_timestamp" };
  }
  const now = Number.isSafeInteger(context.now) ? context.now : Date.now();
  if (input.sentAt > now + WUKONG_CONTROL_LIMITS.maxFutureMs ||
      now - input.sentAt > WUKONG_CONTROL_LIMITS.maxCommandAgeMs ||
      input.expiresAt < now || input.expiresAt > now + WUKONG_CONTROL_LIMITS.maxCommandAgeMs ||
      input.expiresAt < input.sentAt ||
      input.expiresAt - input.sentAt > WUKONG_CONTROL_LIMITS.maxCommandAgeMs) {
    return { ok: false, error: "expired_or_invalid_time" };
  }
  const definition = WUKONG_ACTIONS[input.action];
  if (!definition) return { ok: false, error: "unsupported_action" };
  if (!["down", "up"].includes(input.phase)) return { ok: false, error: "invalid_phase" };
  if (!Number.isSafeInteger(input.durationMs) || input.durationMs < 0 ||
      input.durationMs > definition.maxDurationMs) return { ok: false, error: "invalid_duration" };
  if (definition.kind === "press" && input.phase === "up") return { ok: false, error: "invalid_phase" };
  if (input.phase === "up" && input.durationMs !== 0) return { ok: false, error: "invalid_release_duration" };

  return {
    ok: true,
    command: Object.freeze({
      protocol: WUKONG_CONTROL_PROTOCOL,
      sessionId: input.sessionId,
      sequence: input.sequence,
      action: input.action,
      phase: input.phase,
      durationMs: input.durationMs,
      sentAt: input.sentAt,
      expiresAt: input.expiresAt,
    }),
    nextSequence: input.sequence,
  };
}
