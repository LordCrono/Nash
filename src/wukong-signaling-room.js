import { validateWukongSignalMessage } from "./wukong-signaling.js";

const SESSION_KEY = "wukong:session:v1";
const QUEUE_KEY = "wukong:signal-queue:v1";
const MAX_QUEUE = 40;
const MAX_PAIR_ATTEMPTS = 5;
const MAX_SESSION_MS = 30 * 60 * 1000;
const MAX_POLL_MESSAGES = 20;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const digest = async value => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
};
const constantTimeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
};

export class WukongSignalingRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/initialize") return this.initialize(request);
    if (request.method === "POST" && url.pathname === "/pair") return this.pair(request);
    if (request.method === "GET" && url.pathname === "/status") return this.status(request);
    if (request.method === "POST" && url.pathname === "/send") return this.send(request);
    if (request.method === "GET" && url.pathname === "/poll") return this.poll(request);
    if (request.method === "POST" && url.pathname === "/close") return this.close(request);
    return json({ error: "not_found" }, 404);
  }

  async readJson(request, maxBytes = 16384) {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) return { error: "payload_too_large" };
    try { return JSON.parse(raw); } catch { return { error: "invalid_json" }; }
  }

  async initialize(request) {
    const body = await this.readJson(request, 2048);
    if (!isRecord(body) || Object.keys(body).sort().join(",") !== "browserToken,expiresAt,pairingCode,sessionId") ||
        !/^[a-f0-9-]{36}$/i.test(body.sessionId) ||
        typeof body.browserToken !== "string" || body.browserToken.length < 32 || body.browserToken.length > 128 ||
        typeof body.pairingCode !== "string" || body.pairingCode.length < 32 || body.pairingCode.length > 128 ||
        !Number.isSafeInteger(body.expiresAt)) return json({ error: "invalid_initialization" }, 400);

    const now = Date.now();
    if (body.expiresAt <= now || body.expiresAt > now + MAX_SESSION_MS) return json({ error: "invalid_expiry" }, 400);
    const existing = await this.ctx.storage.get(SESSION_KEY);
    if (existing) return json({ error: "already_initialized" }, 409);

    await this.ctx.storage.put(SESSION_KEY, {
      sessionId: body.sessionId,
      browserTokenHash: await digest(body.browserToken),
      pairingCodeHash: await digest(body.pairingCode),
      companionTokenHash: null,
      pairAttempts: 0,
      pairedAt: null,
      createdAt: now,
      expiresAt: body.expiresAt,
      closedAt: null,
      lastSequence: { browser: 0, companion: 0 },
    });
    await this.ctx.storage.put(QUEUE_KEY, []);
    return json({ ok: true, expiresAt: body.expiresAt }, 201);
  }

  async authorize(request, requiredRole = null) {
    const session = await this.ctx.storage.get(SESSION_KEY);
    if (!session || session.closedAt || session.expiresAt <= Date.now()) return { error: "session_expired", status: 410 };
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "");
    if (!bearer) return { error: "unauthorized", status: 401 };
    const tokenHash = await digest(bearer[1]);
    let role = null;
    if (constantTimeEqual(tokenHash, session.browserTokenHash)) role = "browser";
    else if (session.companionTokenHash && constantTimeEqual(tokenHash, session.companionTokenHash)) role = "companion";
    if (!role || (requiredRole && role !== requiredRole)) return { error: "unauthorized", status: 401 };
    return { session, role };
  }

  async pair(request) {
    const body = await this.readJson(request, 1024);
    if (!isRecord(body) || Object.keys(body).sort().join(",") !== "companionToken,pairingCode" ||
        typeof body.pairingCode !== "string" || body.pairingCode.length < 32 ||
        typeof body.companionToken !== "string" || body.companionToken.length < 32 || body.companionToken.length > 128) {
      return json({ error: "invalid_pairing_request" }, 400);
    }
    const session = await this.ctx.storage.get(SESSION_KEY);
    if (!session || session.closedAt || session.expiresAt <= Date.now()) return json({ error: "session_expired" }, 410);
    if (session.companionTokenHash || !session.pairingCodeHash) return json({ error: "already_paired" }, 409);
    if (session.pairAttempts >= MAX_PAIR_ATTEMPTS) return json({ error: "pairing_locked" }, 429);
    const matches = constantTimeEqual(await digest(body.pairingCode), session.pairingCodeHash);
    if (!matches) {
      session.pairAttempts += 1;
      await this.ctx.storage.put(SESSION_KEY, session);
      return json({ error: session.pairAttempts >= MAX_PAIR_ATTEMPTS ? "pairing_locked" : "invalid_pairing_code" }, 401);
    }
    session.companionTokenHash = await digest(body.companionToken);
    session.pairingCodeHash = null;
    session.pairedAt = Date.now();
    await this.ctx.storage.put(SESSION_KEY, session);
    return json({ ok: true, role: "companion", expiresAt: session.expiresAt }, 201);
  }

  async status(request) {
    const auth = await this.authorize(request, "browser");
    if (auth.error) return json({ error: auth.error }, auth.status);
    return json({
      status: auth.session.companionTokenHash ? "paired" : "waiting_for_companion",
      expiresAt: auth.session.expiresAt,
      pairedAt: auth.session.pairedAt,
    });
  }

  async send(request) {
    const auth = await this.authorize(request);
    if (auth.error) return json({ error: auth.error }, auth.status);
    const raw = await request.text();
    const result = validateWukongSignalMessage(raw, {
      sessionId: auth.session.sessionId,
      expectedFrom: auth.role,
      lastSequence: auth.session.lastSequence[auth.role],
    });
    if (!result.ok) return json({ error: result.error }, 400);
    auth.session.lastSequence[auth.role] = result.nextSequence;
    const queue = (await this.ctx.storage.get(QUEUE_KEY) || []).filter(item => item.expiresAt > Date.now());
    if (queue.length >= MAX_QUEUE) return json({ error: "signal_queue_full" }, 429);
    queue.push({ to: auth.role === "browser" ? "companion" : "browser", message: result.message, expiresAt: result.message.expiresAt });
    await this.ctx.storage.put(SESSION_KEY, auth.session);
    await this.ctx.storage.put(QUEUE_KEY, queue);
    return json({ ok: true, sequence: result.nextSequence }, 202);
  }

  async poll(request) {
    const auth = await this.authorize(request);
    if (auth.error) return json({ error: auth.error }, auth.status);
    const queue = await this.ctx.storage.get(QUEUE_KEY) || [];
    const messages = [];
    const remaining = [];
    for (const item of queue) {
      if (item.expiresAt <= Date.now()) continue;
      if (item.to === auth.role && messages.length < MAX_POLL_MESSAGES) messages.push(item.message);
      else remaining.push(item);
    }
    await this.ctx.storage.put(QUEUE_KEY, remaining);
    return json({ messages });
  }

  async close(request) {
    const auth = await this.authorize(request, "browser");
    if (auth.error) return json({ error: auth.error }, auth.status);
    auth.session.closedAt = Date.now();
    auth.session.browserTokenHash = null;
    auth.session.companionTokenHash = null;
    auth.session.pairingCodeHash = null;
    await this.ctx.storage.put(SESSION_KEY, auth.session);
    await this.ctx.storage.put(QUEUE_KEY, []);
    return json({ ok: true, closed: true });
  }
}
