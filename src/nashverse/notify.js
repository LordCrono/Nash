/* NASHVERSE — Notification Engine, extended inbox (Fase 4).
 *
 * Extends the existing persistent inbox WITHOUT touching it: src/memory.js
 * and the existing GET/PATCH /api/notifications handler are NOT modified,
 * and the v1 key (nash:notifications:v1, max 100) is never read or written
 * here. This module stores extended notifications under a NEW key in the
 * same single NashMemory DO — nash:notifications:v2 — and exposes NEW
 * routes under /api/notify/* (see the mount snippet in the delivery report;
 * the routes are pure functions here so they can be tested without the
 * Worker entrypoint).
 *
 * What the v1 inbox lacked (auditoria Nashverse §1.4) and this adds:
 *   - author + category on every record (author: "nash" | "fashionbat" |
 *     "duo"; category: discoveries | projects | missions | conversations |
 *     updates | alerts). Old v1 records without author/category default to
 *     author "nash" / category "updates" when read through
 *     normalizeLegacyNotifications().
 *   - per-user preferences (nash:notification-prefs:v1): which categories
 *     are wanted. A disabled category is refused AT WRITE TIME — a
 *     notification recorded and hidden afterwards would be a lying record.
 *   - anti-spam: identical notifications (same author + category + title +
 *     message) inside DEDUPE_WINDOW_MS are coalesced into one record
 *     (duplicates counter bumped, no second record); plus a per-category
 *     hourly rate limit (MAX_PER_CATEGORY_PER_HOUR).
 *
 * No Web Push here: push needs a VAPID secret decision and must not be
 * improvised (task scope). The inbox + in-app delivery is the Fase 4 scope.
 */

import { withStore, readRecord, writeRecord, isoNow, newId } from "./store.js";

export const NOTIFY_KEY = "nash:notifications:v2";
export const NOTIFY_PREFS_KEY = "nash:notification-prefs:v1";
export const MAX_NOTIFICATIONS = 100;
export const DEDUPE_WINDOW_MS = 60 * 60 * 1000; /* 1 h */
export const MAX_PER_CATEGORY_PER_HOUR = 20;

export const NOTIFY_AUTHORS = ["nash", "fashionbat", "duo"];
export const NOTIFY_CATEGORIES = ["discoveries", "projects", "missions", "conversations", "updates", "alerts"];

const DEFAULT_PREFS = Object.fromEntries(NOTIFY_CATEGORIES.map((category) => [category, true]));

function emptyNotifyRecord() {
  return { items: [], version: 0, updatedAt: null };
}

export function defaultPreferences() {
  return { ...DEFAULT_PREFS };
}

export async function getPreferences(storage) {
  const record = await readRecord(storage, NOTIFY_PREFS_KEY, { categories: defaultPreferences(), version: 0, updatedAt: null });
  const categories = { ...defaultPreferences(), ...(record.categories || {}) };
  for (const key of Object.keys(categories)) if (!NOTIFY_CATEGORIES.includes(key)) delete categories[key];
  return categories;
}

export async function setPreferences(storage, categories) {
  if (!categories || typeof categories !== "object" || Array.isArray(categories)) return { error: "Preferências inválidas." };
  for (const [key, value] of Object.entries(categories)) {
    if (!NOTIFY_CATEGORIES.includes(key)) return { error: `Categoria desconhecida: ${key}.` };
    if (typeof value !== "boolean") return { error: `Preferência inválida para ${key}: use true/false.` };
  }
  const next = { ...defaultPreferences(), ...categories };
  await withStore(storage, async (store) => {
    await writeRecord(store, NOTIFY_PREFS_KEY, { categories: next });
  });
  return { categories: next };
}

function dedupeKey(item) {
  return [item.author, item.category, item.title, item.message].join("\u0000");
}

/* Create an extended notification. Returns { delivered: true, notification }
 * or { delivered: false, reason, ... }. A disabled category and a duplicate
 * inside the window are NOT delivered — and NOT stored as a second record. */
export async function createNotification(storage, { author, category, title, message, jobId = null, originEventId = null, now } = {}) {
  if (!NOTIFY_AUTHORS.includes(author)) return { delivered: false, reason: `Autor inválido: ${author}.` };
  if (!NOTIFY_CATEGORIES.includes(category)) return { delivered: false, reason: `Categoria inválida: ${category}.` };
  if (typeof title !== "string" || !title.trim()) return { delivered: false, reason: "Título vazio." };
  if (typeof message !== "string" || !message.trim()) return { delivered: false, reason: "Mensagem vazia." };
  const createdAt = isoNow(now);
  const notification = {
    id: newId(),
    author,
    category,
    title: title.trim().slice(0, 200),
    message: message.trim().slice(0, 500),
    jobId: typeof jobId === "string" ? jobId : null,
    originEventId: typeof originEventId === "string" ? originEventId : null,
    read: false,
    duplicates: 0,
    createdAt,
  };
  return withStore(storage, async (store) => {
    const prefs = await getPreferences(store);
    if (prefs[category] === false) {
      return { delivered: false, reason: "category_disabled", category };
    }
    const record = await readRecord(store, NOTIFY_KEY, emptyNotifyRecord());
    const createdMs = Date.parse(createdAt);
    const duplicate = record.items.find((item) =>
      dedupeKey(item) === dedupeKey(notification) &&
      createdMs - Date.parse(item.createdAt) < DEDUPE_WINDOW_MS);
    if (duplicate) {
      const items = record.items.map((item) => item.id === duplicate.id
        ? { ...item, duplicates: (item.duplicates || 0) + 1, lastDuplicateAt: createdAt }
        : item);
      await writeRecord(store, NOTIFY_KEY, { ...record, items });
      return { delivered: false, reason: "duplicate", existingId: duplicate.id, duplicates: (duplicate.duplicates || 0) + 1 };
    }
    const hourAgo = createdMs - DEDUPE_WINDOW_MS;
    const recentInCategory = record.items.filter((item) =>
      item.category === category && Date.parse(item.createdAt) >= hourAgo).length;
    if (recentInCategory >= MAX_PER_CATEGORY_PER_HOUR) {
      return { delivered: false, reason: "rate_limited", category };
    }
    const items = [notification, ...record.items].slice(0, MAX_NOTIFICATIONS);
    await writeRecord(store, NOTIFY_KEY, { ...record, items });
    return { delivered: true, notification };
  });
}

export async function listNotifications(storage, { category = null, unreadOnly = false } = {}) {
  const record = await readRecord(storage, NOTIFY_KEY, emptyNotifyRecord());
  let items = [...record.items];
  if (category) items = items.filter((item) => item.category === category);
  if (unreadOnly) items = items.filter((item) => !item.read);
  return { items, version: record.version, updatedAt: record.updatedAt };
}

export async function markNotificationRead(storage, id) {
  return withStore(storage, async (store) => {
    const record = await readRecord(store, NOTIFY_KEY, emptyNotifyRecord());
    if (!record.items.some((item) => item.id === id)) return { error: "Notificação não encontrada." };
    const updatedAt = new Date().toISOString();
    const items = record.items.map((item) => item.id === id
      ? { ...item, read: true, readAt: item.readAt || updatedAt } : item);
    const saved = await writeRecord(store, NOTIFY_KEY, { ...record, items });
    return { items: saved.items, version: saved.version, updatedAt: saved.updatedAt };
  });
}

/* Read-through of the LEGACY v1 inbox shape (nash:notifications:v1) with
 * retrocompatible defaults — used only to PRESENT old records alongside the
 * new ones; this module never writes v1. `v1Record` is the raw value read
 * from the v1 key by the caller (the mount), or null. */
export function normalizeLegacyNotifications(v1Record) {
  const items = Array.isArray(v1Record?.items) ? v1Record.items : [];
  return items.map((item) => ({
    ...item,
    author: NOTIFY_AUTHORS.includes(item.author) ? item.author : "nash",
    category: NOTIFY_CATEGORIES.includes(item.category) ? item.category : "updates",
    origin: "legacy-v1",
  }));
}

/* Pure route handler for the NEW /api/notify/* routes. The Worker mount
 * (src/index.js, follow-up snippet) only translates Request/Response; all
 * logic and all tests run through this function. `storage` is the DO storage
 * adapter (ctx.storage). Returns { status, body }. */
export async function handleNotifyRoute(storage, { method, path, body = null, now } = {}) {
  const normalized = typeof path === "string" ? path.replace(/\/+$/, "") || "/" : "/";
  if (normalized === "/api/notify/prefs") {
    if (method === "GET") return { status: 200, body: { categories: await getPreferences(storage) } };
    if (method === "PUT" || method === "PATCH") {
      const outcome = await setPreferences(storage, body?.categories);
      if (outcome.error) return { status: 400, body: { error: outcome.error } };
      return { status: 200, body: { categories: outcome.categories } };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  if (normalized === "/api/notify") {
    if (method === "GET") {
      const list = await listNotifications(storage, {
        category: typeof body?.category === "string" ? body.category : null,
        unreadOnly: body?.unreadOnly === true,
      });
      return { status: 200, body: list };
    }
    if (method === "POST") {
      const outcome = await createNotification(storage, { ...(body || {}), now });
      if (outcome.delivered) return { status: 201, body: { notification: outcome.notification } };
      if (outcome.reason === "category_disabled") return { status: 200, body: { delivered: false, reason: outcome.reason, category: outcome.category } };
      if (outcome.reason === "duplicate") return { status: 200, body: { delivered: false, reason: outcome.reason, existingId: outcome.existingId, duplicates: outcome.duplicates } };
      if (outcome.reason === "rate_limited") return { status: 429, body: { delivered: false, reason: outcome.reason, category: outcome.category } };
      return { status: 400, body: { error: outcome.reason } };
    }
    return { status: 405, body: { error: "Método não permitido." } };
  }
  if (normalized === "/api/notify/read") {
    if (method !== "PATCH" && method !== "POST") return { status: 405, body: { error: "Método não permitido." } };
    if (typeof body?.id !== "string") return { status: 400, body: { error: "Informe o id da notificação." } };
    const outcome = await markNotificationRead(storage, body.id);
    if (outcome.error) return { status: 404, body: { error: outcome.error } };
    return { status: 200, body: outcome };
  }
  return { status: 404, body: { error: "Rota não encontrada." } };
}
