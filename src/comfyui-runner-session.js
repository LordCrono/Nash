const SESSION_ID = /^[a-f0-9-]{36}$/i;
const KERNEL_SLUG = /^[a-z0-9_][a-z0-9_-]{1,49}\/[a-z0-9_][a-z0-9_-]{1,49}$/i;
const GATEWAY_TOKEN = /^[A-Za-z0-9_-]{32,256}$/;
const MAX_SESSION_MS = 6 * 60 * 60 * 1000;
const MIN_SESSION_MS = 60 * 1000;

/**
 * Validate and normalize a short-lived ComfyUI runtime registration.
 * The returned record is intended for private Durable Object storage only.
 */
export function normalizeComfyRunnerSession(value, now = Date.now()) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.sessionId !== "string" || !SESSION_ID.test(value.sessionId) ||
      typeof value.endpoint !== "string" || value.endpoint.length > 300 ||
      typeof value.gatewayToken !== "string" || !GATEWAY_TOKEN.test(value.gatewayToken) ||
      typeof value.kernelSlug !== "string" || !KERNEL_SLUG.test(value.kernelSlug) ||
      !Number.isSafeInteger(value.expiresAt) ||
      value.expiresAt < now + MIN_SESSION_MS || value.expiresAt > now + MAX_SESSION_MS) return null;

  let endpoint;
  try { endpoint = new URL(value.endpoint); } catch { return null; }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password ||
      endpoint.port || endpoint.search || endpoint.hash || endpoint.pathname !== "/" ||
      endpoint.hostname === "trycloudflare.com" ||
      !endpoint.hostname.toLowerCase().endsWith(".trycloudflare.com")) return null;

  const kernelId = typeof value.kernelId === "string" && value.kernelId.length <= 120
    ? value.kernelId : null;
  const version = Number.isSafeInteger(value.version) && value.version > 0 ? value.version : null;
  return {
    sessionId: value.sessionId.toLowerCase(),
    endpoint: endpoint.origin,
    gatewayToken: value.gatewayToken,
    kernelSlug: value.kernelSlug.toLowerCase(),
    kernelId,
    version,
    state: "ready",
    heartbeatAt: now,
    expiresAt: value.expiresAt,
    updatedAt: new Date(now).toISOString(),
  };
}

export function isComfyRunnerHeartbeatFresh(session, now = Date.now()) {
  return Boolean(session && Number.isSafeInteger(session.heartbeatAt) &&
    session.heartbeatAt <= now && now - session.heartbeatAt <= 120000);
}

export function isComfyRunnerSessionExpired(session, now = Date.now()) {
  return !session || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= now;
}

/** Safe status projection; never return the tunnel URL or gateway credential. */
export function publicComfyRunnerSession(session, now = Date.now()) {
  if (!session || isComfyRunnerSessionExpired(session, now)) {
    return { configured: false, state: "offline" };
  }
  return {
    configured: true,
    state: session.state === "ready" || session.state === "busy" ? session.state : "starting",
    sessionId: session.sessionId,
    kernelSlug: session.kernelSlug,
    heartbeatAt: session.heartbeatAt,
    expiresAt: session.expiresAt,
  };
}
