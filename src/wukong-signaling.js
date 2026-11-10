export const WUKONG_SIGNALING_PROTOCOL = "nash-wukong-signal-v1";
export const WUKONG_SIGNALING_LIMITS = Object.freeze({
  maxMessageBytes: 16384,
  maxSdpBytes: 12000,
  maxCandidateBytes: 2048,
  maxClockSkewMs: 1500,
  maxMessageAgeMs: 30000,
  maxFutureMs: 1000,
  minSequence: 1,
});

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const byteLength = value => new TextEncoder().encode(value).byteLength;

export function validateWukongSignalMessage(input, context = {}) {
  if (typeof input === "string") {
    if (byteLength(input) > WUKONG_SIGNALING_LIMITS.maxMessageBytes) return { ok: false, error: "payload_too_large" };
    try { input = JSON.parse(input); } catch { return { ok: false, error: "invalid_json" }; }
  } else if (input instanceof Uint8Array) {
    if (input.byteLength > WUKONG_SIGNALING_LIMITS.maxMessageBytes) return { ok: false, error: "payload_too_large" };
    try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input)); }
    catch { return { ok: false, error: "invalid_json" }; }
  } else if (isRecord(input)) {
    let serialized;
    try { serialized = JSON.stringify(input); } catch { return { ok: false, error: "invalid_message" }; }
    if (byteLength(serialized) > WUKONG_SIGNALING_LIMITS.maxMessageBytes) return { ok: false, error: "payload_too_large" };
  } else {
    return { ok: false, error: "invalid_message" };
  }

  if (!isRecord(input)) return { ok: false, error: "invalid_message" };
  const keys = Object.keys(input).sort();
  const allowed = ["protocol", "sessionId", "from", "sequence", "sentAt", "expiresAt", "type", "payload"].sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index])) return { ok: false, error: "unexpected_fields" };
  if (input.protocol !== WUKONG_SIGNALING_PROTOCOL) return { ok: false, error: "unsupported_protocol" };
  if (typeof context.sessionId !== "string" || !context.sessionId || input.sessionId !== context.sessionId) return { ok: false, error: "invalid_session" };
  if (!["browser", "companion"].includes(input.from) || input.from !== context.expectedFrom) return { ok: false, error: "invalid_peer" };
  if (!Number.isSafeInteger(input.sequence) || input.sequence < WUKONG_SIGNALING_LIMITS.minSequence ||
      !Number.isSafeInteger(context.lastSequence) || input.sequence <= context.lastSequence) return { ok: false, error: "stale_sequence" };

  const now = Number.isSafeInteger(context.now) ? context.now : Date.now();
  if (!Number.isSafeInteger(input.sentAt) || !Number.isSafeInteger(input.expiresAt) ||
      input.sentAt > now + WUKONG_SIGNALING_LIMITS.maxFutureMs ||
      now - input.sentAt > WUKONG_SIGNALING_LIMITS.maxMessageAgeMs ||
      input.expiresAt < now || input.expiresAt > now + WUKONG_SIGNALING_LIMITS.maxMessageAgeMs ||
      input.expiresAt < input.sentAt || input.expiresAt - input.sentAt > WUKONG_SIGNALING_LIMITS.maxMessageAgeMs) {
    return { ok: false, error: "expired_or_invalid_time" };
  }

  if (!isRecord(input.payload)) return { ok: false, error: "invalid_payload" };
  if (input.type === "description") {
    const payloadKeys = Object.keys(input.payload).sort();
    if (payloadKeys.length !== 2 || payloadKeys[0] !== "sdp" || payloadKeys[1] !== "type" ||
        !["offer", "answer"].includes(input.payload.type) || typeof input.payload.sdp !== "string" ||
        !input.payload.sdp.trim() || byteLength(input.payload.sdp) > WUKONG_SIGNALING_LIMITS.maxSdpBytes) {
      return { ok: false, error: "invalid_description" };
    }
  } else if (input.type === "candidate") {
    const payloadKeys = Object.keys(input.payload).sort();
    if (payloadKeys.some(key => !["candidate", "sdpMid", "sdpMLineIndex", "usernameFragment"].includes(key)) ||
        !payloadKeys.includes("candidate") || typeof input.payload.candidate !== "string" ||
        !input.payload.candidate.trim() || byteLength(input.payload.candidate) > WUKONG_SIGNALING_LIMITS.maxCandidateBytes ||
        (input.payload.sdpMid !== undefined && typeof input.payload.sdpMid !== "string") ||
        (input.payload.sdpMLineIndex !== undefined && (!Number.isInteger(input.payload.sdpMLineIndex) || input.payload.sdpMLineIndex < 0)) ||
        (input.payload.usernameFragment !== undefined && typeof input.payload.usernameFragment !== "string")) {
      return { ok: false, error: "invalid_candidate" };
    }
  } else {
    return { ok: false, error: "unsupported_signal_type" };
  }

  return {
    ok: true,
    nextSequence: input.sequence,
    message: Object.freeze({
      protocol: WUKONG_SIGNALING_PROTOCOL,
      sessionId: input.sessionId,
      from: input.from,
      sequence: input.sequence,
      sentAt: input.sentAt,
      expiresAt: input.expiresAt,
      type: input.type,
      payload: Object.freeze({ ...input.payload }),
    }),
  };
}
