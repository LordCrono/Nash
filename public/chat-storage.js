(function attachNashChatStorage(root) {
  "use strict";

  const STORAGE_KEY = "nash:chat-sessions:v1";
  const MAX_CHATS = 60;
  const MAX_MESSAGES = 200;
  const MAX_MESSAGE_CHARS = 4000;
  // localStorage commonly has a 5 MB quota. Keep this archive below 3 MB.
  const MAX_SERIALIZED_CHARS = 1400000;

  function redactSecrets(value) {
    return value
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
      .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED GITHUB TOKEN]")
      .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED GITHUB TOKEN]")
      .replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED API KEY]")
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED API KEY]")
      .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED AWS KEY]")
      .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED SLACK TOKEN]")
      .replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, "[REDACTED STRIPE KEY]")
      .replace(/\bglpat-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED GITLAB TOKEN]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/gi, "Bearer [REDACTED TOKEN]")
      .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED JWT]")
      .replace(/(["']?(?:api[_-]?key|api[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|secret|token)["']?\s*[:=]\s*["'])([^"'\s]{8,})(["'])/gi, "$1[REDACTED SECRET]$3")
      .replace(/((?:api[_-]?key|api[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|secret|token)\s*[:=]\s*)([^\s"'#,;]{8,})/gi, "$1[REDACTED SECRET]");
  }

  function getStorage(storage) {
    if (storage) return storage;
    try { return root.localStorage || null; } catch { return null; }
  }

  function normalizeChat(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        typeof input.id !== "string" || !/^[a-f0-9-]{16,64}$/i.test(input.id)) return null;

    const sourceMessages = Array.isArray(input.messages) ? input.messages : [];
    const messages = [];
    let skippedMessages = Math.max(0, sourceMessages.length - MAX_MESSAGES);

    for (const item of sourceMessages.slice(-MAX_MESSAGES)) {
      if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
        skippedMessages += 1;
        continue;
      }
      const content = redactSecrets(item.content);
      if (!content.trim() || content.length > MAX_MESSAGE_CHARS) {
        skippedMessages += 1;
        continue;
      }
      messages.push({ role: item.role, content });
    }

    const firstUser = messages.find(item => item.role === "user")?.content || "Nova conversa";
    const rawTitle = typeof input.title === "string" && input.title.trim() ? input.title : firstUser;
    const title = redactSecrets(rawTitle).trim().slice(0, 48) || "Nova conversa";
    const parsedDate = typeof input.updatedAt === "string" ? Date.parse(input.updatedAt) : NaN;
    const updatedAt = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : new Date().toISOString();

    return {
      chat: { id: input.id, title, updatedAt, messages },
      skippedMessages,
    };
  }

  function normalizeSessions(sessions) {
    let skippedMessages = 0;
    let invalidChats = 0;
    const chats = [];

    for (const item of Array.isArray(sessions) ? sessions : []) {
      const normalized = normalizeChat(item);
      if (!normalized) {
        invalidChats += 1;
        continue;
      }
      skippedMessages += normalized.skippedMessages;
      chats.push(normalized.chat);
    }

    chats.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const trimmedChats = Math.max(0, chats.length - MAX_CHATS);
    return {
      chats: chats.slice(0, MAX_CHATS),
      skippedMessages,
      invalidChats,
      trimmedChats,
    };
  }

  function read(storage) {
    const target = getStorage(storage);
    if (!target || typeof target.getItem !== "function") return [];
    try {
      const raw = target.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const normalized = normalizeSessions(parsed);
      const sanitized = JSON.stringify(normalized.chats);
      if (typeof target.setItem === "function" && sanitized !== raw) {
        try { target.setItem(STORAGE_KEY, sanitized); } catch {}
      }
      return normalized.chats;
    } catch {
      return [];
    }
  }

  function write(sessions, storage) {
    const target = getStorage(storage);
    const normalized = normalizeSessions(sessions);
    let chats = normalized.chats;
    let trimmedChats = normalized.trimmedChats;
    let trimmedMessages = normalized.skippedMessages;
    let serialized = JSON.stringify(chats);

    while (serialized.length > MAX_SERIALIZED_CHARS && chats.length > 1) {
      chats = chats.slice(0, -1);
      trimmedChats += 1;
      serialized = JSON.stringify(chats);
    }

    if (serialized.length > MAX_SERIALIZED_CHARS && chats.length === 1) {
      const onlyChat = { ...chats[0], messages: [...chats[0].messages] };
      while (JSON.stringify([onlyChat]).length > MAX_SERIALIZED_CHARS && onlyChat.messages.length > 1) {
        onlyChat.messages.shift();
        trimmedMessages += 1;
      }
      chats = [onlyChat];
      serialized = JSON.stringify(chats);
    }

    if (serialized.length > MAX_SERIALIZED_CHARS) {
      return { ok: false, reason: "too_large", chats, trimmedChats, trimmedMessages };
    }
    if (!target || typeof target.setItem !== "function") {
      return { ok: false, reason: "unavailable", chats, trimmedChats, trimmedMessages };
    }

    try {
      target.setItem(STORAGE_KEY, serialized);
      return {
        ok: true,
        chats,
        trimmedChats,
        trimmedMessages,
        invalidChats: normalized.invalidChats,
      };
    } catch {
      return { ok: false, reason: "quota_or_denied", chats, trimmedChats, trimmedMessages };
    }
  }

  function createSnapshot(id, messages, updatedAt = new Date().toISOString()) {
    if (!Array.isArray(messages)) return null;
    const firstUser = messages.find(item =>
      item && item.role === "user" && typeof item.content === "string" && item.content.trim()
    );
    if (!firstUser) return null;
    const normalized = normalizeChat({
      id,
      title: firstUser.content,
      updatedAt,
      messages,
    });
    if (!normalized || !normalized.chat.messages.some(item => item.role === "user")) return null;
    return normalized.chat;
  }

  function appendMessage(input, message, updatedAt = new Date().toISOString()) {
    if (!input || typeof input !== "object" || Array.isArray(input) || !Array.isArray(input.messages) ||
        !message || typeof message !== "object" || Array.isArray(message) ||
        !["user", "assistant"].includes(message.role) || typeof message.content !== "string" ||
        !message.content.trim() || message.content.length > MAX_MESSAGE_CHARS) return null;
    return createSnapshot(input.id, [...input.messages, message], updatedAt);
  }

  function createSyncQueue() {
    const queues = new Map();
    return function enqueue(key, operation) {
      if (typeof key !== "string" || !key || typeof operation !== "function") return Promise.resolve(false);
      const previous = queues.get(key) || Promise.resolve();
      const pending = previous.catch(() => false).then(operation);
      queues.set(key, pending);
      const cleanup = () => { if (queues.get(key) === pending) queues.delete(key); };
      void pending.then(cleanup, cleanup);
      return pending;
    };
  }

  root.NashChatStorage = Object.freeze({
    key: STORAGE_KEY,
    maxChats: MAX_CHATS,
    maxMessages: MAX_MESSAGES,
    normalize: input => normalizeChat(input)?.chat || null,
    read,
    write,
    createSnapshot,
    appendMessage,
    createSyncQueue,
    redactSecrets,
  });
})(globalThis);
