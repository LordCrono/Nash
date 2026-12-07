import test from "node:test";
import assert from "node:assert/strict";
import {
  createInMemoryStorageProvider, createR2StorageProvider,
  assertStorageProvider, STORAGE_PROVIDER_CONTRACT,
} from "../../src/core/storage-provider.js";

const bytes = (text) => new TextEncoder().encode(text);

test("storage-provider: in-memory text round trip with etag guard", async () => {
  const provider = createInMemoryStorageProvider();
  assert.equal(provider.contract, STORAGE_PROVIDER_CONTRACT);
  const created = await provider.putText("olá mundo", { name: "nota.txt", mimeType: "text/plain" });
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(created.size, bytes("olá mundo").byteLength);
  assert.ok(created.etag);
  const read = await provider.readText(created.id);
  assert.equal(read.content, "olá mundo");
  assert.equal(read.etag, created.etag);
  const wrong = await provider.updateText(created.id, "novo", '"stale"');
  assert.match(wrong.error, /mudou desde a leitura/);
  const updated = await provider.updateText(created.id, "novo texto", created.etag);
  assert.equal(updated.size, bytes("novo texto").byteLength);
  assert.notEqual(updated.etag, created.etag);
  assert.equal((await provider.readText(created.id)).content, "novo texto");
});

test("storage-provider: binary put/get/list/delete", async () => {
  const provider = createInMemoryStorageProvider();
  const put = await provider.put(bytes("bin"), { name: "a.bin", mimeType: "application/octet-stream" });
  const meta = await provider.get(put.id);
  assert.equal(meta.name, "a.bin");
  assert.equal(meta.size, 3);
  assert.equal(meta.downloadPath, "/api/assets/" + put.id);
  const listed = await provider.list();
  assert.equal(listed.assets.length, 1);
  assert.deepEqual(await provider.delete(put.id), { deleted: true });
  assert.equal((await provider.get(put.id)).error, "Arquivo não encontrado.");
  assert.deepEqual(await provider.delete(put.id), { error: "Arquivo não encontrado." });
});

test("storage-provider: convertText validates the target mime", async () => {
  const provider = createInMemoryStorageProvider();
  const created = await provider.putText("# t", { name: "doc.md", mimeType: "text/markdown" });
  const converted = await provider.convertText(created.id, "text/plain");
  assert.equal(converted.mimeType, "text/plain");
  assert.equal((await provider.readText(converted.id)).content, "# t");
  assert.equal((await provider.convertText(created.id, "image/png")).error, "Formato de destino não permitido.");
});

test("storage-provider: R2 adapter delegates to the existing assets.js helpers", async () => {
  // Faithful fake R2 bucket: put/get/list/delete with the metadata shape
  // src/assets.js reads back (httpMetadata.contentType, customMetadata.name).
  const objects = new Map();
  const bucket = {
    put: async (key, value, options = {}) => {
      const body = value instanceof Uint8Array ? value : new TextEncoder().encode(String(value));
      objects.set(key, {
        body,
        size: body.byteLength,
        etag: `"fake-${key}"`,
        httpMetadata: options.httpMetadata || {},
        customMetadata: options.customMetadata || {},
        uploaded: new Date(),
      });
      return { key, etag: `"fake-${key}"` };
    },
    get: async (key) => objects.get(key) || null,
    list: async ({ prefix } = {}) => ({
      objects: [...objects.entries()]
        .filter(([key]) => !prefix || key.startsWith(prefix))
        .map(([key, object]) => ({ key, ...object })),
      truncated: false,
      cursor: undefined,
    }),
    delete: async (key) => { objects.delete(key); },
  };
  const provider = createR2StorageProvider(bucket);
  const created = await provider.putText("texto r2", { name: "r2.txt", mimeType: "text/plain" });
  assert.ok(created.id, "R2 putText returns an id");
  assert.equal(created.error, undefined);
  assert.equal(created.name, "r2.txt");
  const read = await provider.readText(created.id);
  assert.equal(read.content, "texto r2");
  assert.equal(read.mimeType, "text/plain");
  const meta = await provider.get(created.id);
  assert.equal(meta.name, "r2.txt");
  assert.equal(meta.downloadPath, "/api/assets/" + created.id);
  const listed = await provider.list();
  assert.equal(listed.assets.length, 1);
  assert.equal(listed.assets[0].id, created.id);
  const removed = await provider.delete(created.id);
  assert.equal(removed.deleted, true);
  assert.equal(removed.id, created.id);
  assert.equal((await provider.get(created.id)).error, "Arquivo não encontrado.");
});

test("storage-provider: R2 adapter rejects a bucket without put/get", () => {
  assert.throws(() => createR2StorageProvider({}), /bucket R2 inválido/);
  assert.throws(() => createR2StorageProvider(null), /bucket R2 inválido/);
});

test("storage-provider: replaceability — a stub satisfies the contract", () => {
  const stub = {
    put: async () => ({ id: "1" }), putText: async () => ({ id: "1" }),
    get: async () => ({ id: "1" }), readText: async () => ({ id: "1", content: "" }),
    updateText: async () => ({ id: "1" }), list: async () => ({ assets: [] }),
    delete: async () => ({ deleted: true }),
  };
  assert.equal(assertStorageProvider(stub), true);
  assert.throws(() => assertStorageProvider({ put() {}, get() {} }), /métodos ausentes/);
});
