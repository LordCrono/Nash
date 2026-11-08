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

  async readBody(request, maxBytes = 16384) {
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^[0-9]+$/.test(length)) return { error: "invalid_body" };
      const declared = Number(length);
      if (!Number.isSafeInteger(declared)) return { error: "invalid_body" };
      if (declared > maxBytes) return { error: "payload_too_large" };
    }
    if (!request.body) return { text: "" };
    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let total = 0;
    let raw = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return { error: "payload_too_large" };
        }
        raw += decoder.decode(value, { stream: true });
      }
      return { text: raw + decoder.decode() };
    } catch {
      try { await reader.cancel(); } catch {}
      return { error: "invalid_body" };
    } finally {
      reader.releaseLock();
    }
  }

  async readJson(request, maxBytes = 16384) {
    const body = await this.readBody(request, maxBytes);
    if (body.error) return { _readError: body.error };
    try { return JSON.parse(body.text); } catch { return { _readError: "invalid_json" }; }
  }

  async initialize(request) {
    const body = await this.readJson(request, 2048);
    if (body?._readError) return json({ error: body._readError }, body._readError === "payload_too_large" ? 413 : 400);
    if (!isRecord(body) || Object.keys(body).sort().join(",") !== "browserToken,expiresAt,pairingCode,sessionId") ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.sessionId) ||
        typeof body.browserToken !== "string" || body.browserToken.length < 32 || body.browserToken.length > 128 ||
        typeof body.pairingCode !== "string" || body.pairingCode.length < 32 || body.pairingCode.length > 128 ||
        !Number.isSafeInteger(body.expiresAt)) return json({ error: "invalid_initialization" }, 400);

    const now = Date.now();
    if (body.expiresAt <= now || body.expiresAt > now + MAX_SESSION_MS) return json({ error: "invalid_expiry" }, 400);
    const browserTokenHash = await digest(body.browserToken);
    const pairingCodeHash = await digest(body.pairingCode);
    const initialized = await this.ctx.storage.transaction(async transaction => {
      if (await transaction.get(SESSION_KEY)) return false;
      await transaction.put(SESSION_KEY, {
        sessionId: body.sessionId,
        browserTokenHash,
        pairingCodeHash,
        companionTokenHash: null,
        pairAttempts: 0,
        pairedAt: null,
        createdAt: now,
        expiresAt: body.expiresAt,
        closedAt: null,
        lastSequence: { browser: 0, companion: 0 },
      });
      await transaction.put(QUEUE_KEY, []);
      return true;
    });
    if (initialized) await this.ctx.storage.setAlarm(body.expiresAt);
    return initialized ? json({ ok: true, expiresAt: body.expiresAt }, 201)
      : json({ error: "already_initialized" }, 409);
  }

  async authorize(request, requiredRole = null) {
    const session = await this.ctx.storage.get(SESSION_KEY);
    if (!session || session.closedAt || session.expiresAt <= Date.now()) return { error: "session_expired", status: 410 };
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "");
    if (!bearer || bearer[1].length < 32 || bearer[1].length > 128) return { error: "unauthorized", status: 401 };
    const tokenHash = await digest(bearer[1]);
    let role = null;
    if (constantTimeEqual(tokenHash, session.browserTokenHash)) role = "browser";
    else if (session.companionTokenHash && constantTimeEqual(tokenHash, session.companionTokenHash)) role = "companion";
    if (!role || (requiredRole && role !== requiredRole)) return { error: "unauthorized", status: 401 };
    return { session, role };
  }

  async pair(request) {
    const body = await this.readJson(request, 1024);
    if (body?._readError) return json({ error: body._readError }, body._readError === "payload_too_large" ? 413 : 400);
    if (!isRecord(body) || Object.keys(body).sort().join(",") !== "companionToken,pairingCode" ||
        typeof body.pairingCode !== "string" || body.pairingCode.length < 32 || body.pairingCode.length > 128 ||
        typeof body.companionToken !== "string" || body.companionToken.length < 32 || body.companionToken.length > 128) {
      return json({ error: "invalid_pairing_request" }, 400);
    }
    const codeHash = await digest(body.pairingCode);
    const companionHash = await digest(body.companionToken);
    const outcome = await this.ctx.storage.transaction(async transaction => {
      const session = await transaction.get(SESSION_KEY);
      if (!session || session.closedAt || session.expiresAt <= Date.now()) return { error: "session_expired", status: 410 };
      if (session.companionTokenHash || !session.pairingCodeHash) return { error: "already_paired", status: 409 };
      if (session.pairAttempts >= MAX_PAIR_ATTEMPTS) return { error: "pairing_locked", status: 429 };
      if (!constantTimeEqual(codeHash, session.pairingCodeHash)) {
        session.pairAttempts += 1;
        await transaction.put(SESSION_KEY, session);
        return { error: session.pairAttempts >= MAX_PAIR_ATTEMPTS ? "pairing_locked" : "invalid_pairing_code", status: 401 };
      }
      session.companionTokenHash = companionHash;
      session.pairingCodeHash = null;
      session.pairedAt = Date.now();
      await transaction.put(SESSION_KEY, session);
      return { ok: true, expiresAt: session.expiresAt };
    });
    return outcome.ok ? json({ ok: true, role: "companion", expiresAt: outcome.expiresAt }, 201)
      : json({ error: outcome.error }, outcome.status);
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
    const body = await this.readBody(request, 16384);
    if (body.error) return json({ error: body.error }, body.error === "payload_too_large" ? 413 : 400);
    const raw = body.text;
    let outcome;
    try {
      outcome = await this.ctx.storage.transaction(async transaction => {
        const session = await transaction.get(SESSION_KEY);
        if (!session || session.closedAt || session.expiresAt <= Date.now()) return { error: "session_expired", status: 410 };
        const result = validateWukongSignalMessage(raw, {
          sessionId: session.sessionId,
          expectedFrom: auth.role,
          lastSequence: session.lastSequence[auth.role],
        });
        if (!result.ok) return { error: result.error, status: 400 };
        const queue = (await transaction.get(QUEUE_KEY) || []).filter(item => item.expiresAt > Date.now());
        if (queue.length >= MAX_QUEUE) return { error: "signal_queue_full", status: 429 };
        session.lastSequence[auth.role] = result.nextSequence;
        queue.push({ to: auth.role === "browser" ? "companion" : "browser", message: result.message, expiresAt: result.message.expiresAt });
        await transaction.put(SESSION_KEY, session);
        await transaction.put(QUEUE_KEY, queue);
        return { ok: true, sequence: result.nextSequence };
      });
    } catch {
      return json({ error: "signaling_storage_unavailable" }, 503);
    }
    return outcome.ok ? json({ ok: true, sequence: outcome.sequence }, 202) : json({ error: outcome.error }, outcome.status);
  }

  async poll(request) {
    const auth = await this.authorize(request);
    if (auth.error) return json({ error: auth.error }, auth.status);
    const outcome = await this.ctx.storage.transaction(async transaction => {
      const session = await transaction.get(SESSION_KEY);
      if (!session || session.closedAt || session.expiresAt <= Date.now()) return { error: "session_expired" };
      const queue = await transaction.get(QUEUE_KEY) || [];
      const messages = [];
      const remaining = [];
      for (const item of queue) {
        if (item.expiresAt <= Date.now()) continue;
        if (item.to === auth.role && messages.length < MAX_POLL_MESSAGES) messages.push(item.message);
        else remaining.push(item);
      }
      await transaction.put(QUEUE_KEY, remaining);
      return { messages };
    });
    return outcome.error ? json({ error: outcome.error }, 410) : json({ messages: outcome.messages });
  }

  async close(request) {
    const auth = await this.authorize(request, "browser");
    if (auth.error) return json({ error: auth.error }, auth.status);
    await this.ctx.storage.transaction(async transaction => {
      const session = await transaction.get(SESSION_KEY);
      if (!session || session.closedAt) return;
      session.closedAt = Date.now();
      session.browserTokenHash = null;
      session.companionTokenHash = null;
      session.pairingCodeHash = null;
      await transaction.put(SESSION_KEY, session);
      await transaction.put(QUEUE_KEY, []);
    });
    await this.ctx.storage.deleteAlarm();
    return json({ ok: true, closed: true });
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
