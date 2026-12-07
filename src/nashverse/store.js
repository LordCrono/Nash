/* NASHVERSE — shared Durable Object storage helper (Fases 2–4).
 *
 * One storage adapter for the three Nashverse modules. The adapter is the
 * Durable Object `ctx.storage` surface (get/put/transaction) — in production
 * it is reached through the NashMemory stub; in tests it is an in-memory
 * fake with the same shape. No module here opens a second store, a second
 * model connection or a second tool runtime: every record lives under a NEW
 * versioned key in the single NashMemory DO, next to the existing keys.
 *
 * Records follow the existing memory.js conventions: { items|..., version,
 * updatedAt } with optimistic version increments. Nothing here writes to
 * nash:notifications:v1 or any other pre-existing key.
 */

export function emptyRecord() {
  return { version: 0, updatedAt: null };
}

/* Read a record through the adapter. Uses storage.transaction when the
 * adapter offers it (the real DO serializes transactions); otherwise falls
 * back to plain get/put (in-memory fakes in tests). */
export async function withStore(storage, fn) {
  if (storage && typeof storage.transaction === "function") {
    return storage.transaction(async (tx) => fn(tx));
  }
  return fn(storage);
}

export async function readRecord(store, key, empty) {
  const record = (await store.get(key)) || null;
  if (!record || typeof record !== "object" || Array.isArray(record)) return empty;
  return record;
}

export async function writeRecord(store, key, record) {
  const next = {
    ...record,
    version: Number.isSafeInteger(record.version) ? record.version + 1 : 1,
    updatedAt: new Date().toISOString(),
  };
  await store.put(key, next);
  return next;
}

export function isoNow(now) {
  const date = now instanceof Date ? now : now ? new Date(now) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function newId() {
  return crypto.randomUUID();
}
