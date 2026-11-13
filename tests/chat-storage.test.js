import test from "node:test";
import assert from "node:assert/strict";
import "../public/chat-storage.js";

const chatStorage = globalThis.NashChatStorage;

function createStorage(initial = null, failWrites = false) {
  const values = new Map();
  if (initial !== null) values.set(chatStorage.key, initial);
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (failWrites) throw new Error("QuotaExceededError");
      values.set(key, String(value));
    },
  };
}

function makeChat(id, updatedAt, messages = [{ role: "user", content: "Olá, NASH" }]) {
  return { id, title: "Conversa " + id.slice(0, 8), updatedAt, messages };
}

test("new chat snapshots stay out of the archive until a valid user message exists", () => {
  const id = "88888888-8888-4888-8888-888888888888";
  assert.equal(chatStorage.createSnapshot(id, []), null);
  assert.equal(chatStorage.createSnapshot(id, [{ role: "assistant", content: "Olá!" }]), null);
  assert.equal(chatStorage.createSnapshot(id, [{ role: "user", content: "   " }]), null);
  assert.equal(chatStorage.createSnapshot(id, [{ role: "user", content: "x".repeat(4001) }]), null);

  const snapshot = chatStorage.createSnapshot(id, [
    { role: "user", content: "Minha primeira missão" },
    { role: "assistant", content: "Vamos começar." },
  ], "2026-11-13T07:00:00.000Z");
  assert.equal(snapshot.id, id);
  assert.equal(snapshot.title, "Minha primeira missão");
  assert.equal(snapshot.messages.length, 2);
  assert.equal(snapshot.updatedAt, "2026-11-13T07:00:00.000Z");

  const storage = createStorage();
  const saved = chatStorage.write([snapshot], storage);
  assert.equal(saved.ok, true);
  assert.equal(chatStorage.read(storage).length, 1);
});

test("delayed replies can be appended to a specific chat without mutating its prior snapshot", () => {
  const id = "99999999-9999-4999-8999-999999999999";
  const original = chatStorage.createSnapshot(id, [
    { role: "user", content: "Pergunta original" },
  ], "2026-11-13T07:00:00.000Z");
  const updated = chatStorage.appendMessage(original, {
    role: "assistant", content: "Resposta da conversa original",
  }, "2026-11-13T07:01:00.000Z");

  assert.equal(original.messages.length, 1);
  assert.equal(updated.id, id);
  assert.equal(updated.messages.length, 2);
  assert.equal(updated.messages[1].content, "Resposta da conversa original");
  assert.equal(updated.updatedAt, "2026-11-13T07:01:00.000Z");
  assert.equal(chatStorage.appendMessage(original, { role: "system", content: "não permitido" }), null);
  assert.equal(chatStorage.appendMessage(original, { role: "assistant", content: "  " }), null);
  assert.equal(chatStorage.appendMessage(original, { role: "assistant", content: "x".repeat(4001) }), null);
});

test("local chat archive persists and restores independent conversations", () => {
  const storage = createStorage();
  const chats = [
    makeChat("11111111-1111-4111-8111-111111111111", "2026-11-10T10:00:00.000Z"),
    makeChat("22222222-2222-4222-8222-222222222222", "2026-11-10T11:00:00.000Z", [
      { role: "user", content: "Missão dois" },
      { role: "assistant", content: "Missão dois concluída" },
    ]),
  ];

  const saved = chatStorage.write(chats, storage);
  assert.equal(saved.ok, true);
  assert.equal(saved.chats.length, 2);

  const restored = chatStorage.read(storage);
  assert.equal(restored.length, 2);
  assert.equal(restored[0].id, chats[1].id);
  assert.equal(restored[0].messages[1].content, "Missão dois concluída");
  assert.equal(restored[1].messages[0].content, "Olá, NASH");
});

test("local chat archive redacts common credentials before writing to the device", () => {
  const storage = createStorage();
  const token = "ghp_" + "A".repeat(32);
  const chat = makeChat(
    "33333333-3333-4333-8333-333333333333",
    "2026-11-10T12:00:00.000Z",
    [{ role: "user", content: "Meu token é " + token + " e Bearer " + "B".repeat(28) }],
  );
  chat.title = "token=" + "C".repeat(24);

  const saved = chatStorage.write([chat], storage);
  assert.equal(saved.ok, true);
  const raw = storage.getItem(chatStorage.key);
  assert.equal(raw.includes(token), false);
  assert.equal(raw.includes("B".repeat(28)), false);
  assert.equal(raw.includes("C".repeat(24)), false);
  assert.match(raw, /REDACTED GITHUB TOKEN/);
  assert.match(raw, /REDACTED TOKEN/);
});

test("local chat archive rejects malformed records and enforces chat/message limits", () => {
  const storage = createStorage();
  const chats = [];
  for (let index = 0; index < 65; index += 1) {
    const id = String(index).padStart(16, "0");
    const messages = Array.from({ length: 205 }, (_, messageIndex) => ({
      role: messageIndex % 2 ? "assistant" : "user",
      content: "Mensagem " + messageIndex,
    }));
    chats.push(makeChat(id, new Date(Date.UTC(2026, 0, index + 1)).toISOString(), messages));
  }
  chats.push({ id: "invalid-id", title: "Inválido", updatedAt: "2026-11-10", messages: [] });

  const saved = chatStorage.write(chats, storage);
  assert.equal(saved.ok, true);
  assert.equal(saved.chats.length, 60);
  assert.equal(saved.trimmedChats, 5);
  assert.equal(saved.trimmedMessages, 325);
  assert.equal(saved.invalidChats, 1);
  assert.ok(saved.chats.every(chat => chat.messages.length === 200));
  assert.equal(chatStorage.read(storage).length, 60);
});

test("local chat archive prunes oldest conversations before exceeding browser storage budget", () => {
  const storage = createStorage();
  const largeMessages = Array.from({ length: 200 }, () => ({
    role: "assistant",
    content: "x".repeat(4000),
  }));
  const chats = [
    makeChat("44444444-4444-4444-8444-444444444444", "2026-11-10T10:00:00.000Z", largeMessages),
    makeChat("55555555-5555-4555-8555-555555555555", "2026-11-10T11:00:00.000Z", largeMessages),
  ];

  const saved = chatStorage.write(chats, storage);
  assert.equal(saved.ok, true);
  assert.equal(saved.chats.length, 1);
  assert.equal(saved.trimmedChats, 1);
  assert.equal(chatStorage.read(storage)[0].id, chats[1].id);
  assert.ok(storage.getItem(chatStorage.key).length <= 1400000);
});

test("local chat archive fails safely when browser storage is unavailable or full", () => {
  const chat = makeChat("66666666-6666-4666-8666-666666666666", "2026-11-10T12:00:00.000Z");
  assert.equal(chatStorage.write([chat], null).ok, false);
  const blockedStorage = createStorage(null, true);
  const failed = chatStorage.write([chat], blockedStorage);
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, "quota_or_denied");
});

test("local chat archive treats malformed stored JSON as an empty archive", () => {
  const storage = createStorage("{broken json");
  assert.deepEqual(chatStorage.read(storage), []);
});


test("per-conversation sync queue serializes updates for one chat while allowing other chats concurrently", async () => {
  const queue = chatStorage.createSyncQueue();
  const events = [];
  let releaseFirst;
  const gate = new Promise(resolve => { releaseFirst = resolve; });
  const first = queue("chat-a", async () => {
    events.push("a:first-start");
    await gate;
    events.push("a:first-end");
  });
  const second = queue("chat-a", async () => { events.push("a:second"); });
  const independent = queue("chat-b", async () => { events.push("b:independent"); });

  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(events.includes("a:first-start"));
  assert.ok(events.includes("b:independent"));
  assert.equal(events.includes("a:second"), false);

  releaseFirst();
  await Promise.all([first, second, independent]);
  assert.ok(events.indexOf("a:first-end") < events.indexOf("a:second"));
});

test("per-conversation sync queue continues after a rejected operation", async () => {
  const queue = chatStorage.createSyncQueue();
  await assert.rejects(queue("chat-a", async () => { throw new Error("temporary network failure"); }), /temporary network failure/);
  assert.equal(await queue("chat-a", async () => "synced"), "synced");
});


test("reading a legacy local archive redacts secrets in-place before returning it", () => {
  const token = "ghp_" + "D".repeat(32);
  const legacy = makeChat(
    "77777777-7777-4777-8777-777777777777",
    "2026-11-10T13:00:00.000Z",
    [{ role: "user", content: "Legacy token " + token }],
  );
  const storage = createStorage(JSON.stringify([legacy]));
  const restored = chatStorage.read(storage);
  assert.equal(restored[0].messages[0].content.includes(token), false);
  assert.equal(storage.getItem(chatStorage.key).includes(token), false);
  assert.match(storage.getItem(chatStorage.key), /REDACTED GITHUB TOKEN/);
});
