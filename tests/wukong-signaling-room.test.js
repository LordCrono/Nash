import test from "node:test";
import assert from "node:assert/strict";
import { WukongSignalingRoom } from "../src/wukong-signaling-room.js";
import { WUKONG_SIGNALING_PROTOCOL } from "../src/wukong-signaling.js";

class MemoryStorage {
  constructor() { this.data = new Map(); }
  async get(key) { return this.data.get(key) ?? undefined; }
  async put(key, value) { this.data.set(key, structuredClone(value)); }
  async setAlarm() { this.alarmSet = true; }
  async deleteAlarm() { this.alarmSet = false; }
  async deleteAll() { this.data.clear(); this.alarmSet = false; }
  async transaction(callback) {
    // Tests exercise the Durable Object's transaction callback against an isolated store.
    return callback({
      get: async key => this.data.get(key) === undefined ? undefined : structuredClone(this.data.get(key)),
      put: async (key, value) => { this.data.set(key, structuredClone(value)); },
    });
  }
}
const makeRoom = () => {
  const room = new WukongSignalingRoom({ storage: new MemoryStorage() });
  return room;
};
const request = (path, { method = "GET", token, body } = {}) => new Request("https://room.internal" + path, {
  method,
  headers: {
    ...(token ? { authorization: "Bearer " + token } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
  },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});
const session = () => ({
  sessionId: crypto.randomUUID(),
  browserToken: "browser-token-" + "b".repeat(40),
  pairingCode: "pairing-code-" + "p".repeat(40),
  companionToken: "companion-token-" + "c".repeat(40),
  expiresAt: Date.now() + 10 * 60 * 1000,
});
const init = data => ({
  sessionId: data.sessionId,
  browserToken: data.browserToken,
  pairingCode: data.pairingCode,
  expiresAt: data.expiresAt,
});

test("initializes a bounded ephemeral room and refuses reinitialization", async () => {
  const room = makeRoom();
  const data = session();
  const first = await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  assert.equal(first.status, 201);
  const second = await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  assert.equal(second.status, 409);
});

test("one-time pairing code pairs exactly one companion", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  const paired = await room.fetch(request("/pair", { method: "POST", body: { pairingCode: data.pairingCode, companionToken: data.companionToken } }));
  assert.equal(paired.status, 201);
  const replay = await room.fetch(request("/pair", { method: "POST", body: { pairingCode: data.pairingCode, companionToken: "another-token-" + "x".repeat(40) } }));
  assert.equal(replay.status, 409);
  const status = await room.fetch(request("/status", { token: data.browserToken }));
  assert.equal((await status.json()).status, "paired");
});

test("locks pairing after five invalid code attempts", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  for (let i = 0; i < 5; i++) {
    const response = await room.fetch(request("/pair", { method: "POST", body: { pairingCode: "wrong-" + "w".repeat(40), companionToken: data.companionToken } }));
    assert.equal(response.status, 401);
  }
  const locked = await room.fetch(request("/pair", { method: "POST", body: { pairingCode: data.pairingCode, companionToken: data.companionToken } }));
  assert.equal(locked.status, 429);
});

test("relays validated, session-bound signaling only to the other paired peer", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  await room.fetch(request("/pair", { method: "POST", body: { pairingCode: data.pairingCode, companionToken: data.companionToken } }));
  const now = Date.now();
  const message = {
    protocol: WUKONG_SIGNALING_PROTOCOL,
    sessionId: data.sessionId,
    from: "browser",
    sequence: 1,
    sentAt: now,
    expiresAt: now + 10_000,
    type: "description",
    payload: { type: "offer", sdp: "v=0\\r\\no=- test\\r\\n" },
  };
  const sent = await room.fetch(request("/send", { method: "POST", token: data.browserToken, body: message }));
  assert.equal(sent.status, 202);
  const replay = await room.fetch(request("/send", { method: "POST", token: data.browserToken, body: message }));
  assert.equal(replay.status, 400);
  const polled = await room.fetch(request("/poll", { token: data.companionToken }));
  const result = await polled.json();
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].payload.type, "offer");
});

test("rejects unauthenticated polling and closes the room for both peers", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  await room.fetch(request("/pair", { method: "POST", body: { pairingCode: data.pairingCode, companionToken: data.companionToken } }));
  assert.equal((await room.fetch(request("/poll"))).status, 401);
  assert.equal((await room.fetch(request("/close", { method: "POST", token: data.companionToken }))).status, 401);
  assert.equal((await room.fetch(request("/close", { method: "POST", token: data.browserToken, body: {} }))).status, 200);
  assert.equal((await room.fetch(request("/status", { token: data.browserToken }))).status, 410);
});

test("schedules expiry cleanup and deletes ephemeral room state on alarm", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  assert.equal(room.ctx.storage.alarmSet, true);
  await room.alarm();
  assert.equal(await room.ctx.storage.get("wukong:session:v1"), undefined);
  assert.equal(room.ctx.storage.alarmSet, false);
});


test("rejects oversized initialization bodies before parsing", async () => {
  const room = makeRoom();
  const response = await room.fetch(new Request("https://room.internal/initialize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ padding: "x".repeat(3000) }),
  }));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error, "payload_too_large");
});

test("bounds bearer tokens and oversized signaling bodies", async () => {
  const room = makeRoom();
  const data = session();
  await room.fetch(request("/initialize", { method: "POST", body: init(data) }));
  assert.equal((await room.fetch(request("/status", { token: "x".repeat(5000) }))).status, 401);
  const oversized = await room.fetch(new Request("https://room.internal/send", {
    method: "POST",
    headers: {
      authorization: "Bearer " + data.browserToken,
      "content-type": "application/json",
    },
    body: "x".repeat(20000),
  }));
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error, "payload_too_large");
});
