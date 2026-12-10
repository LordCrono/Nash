/* NASH90s F4 — Contract 5: Storage Provider.
 *
 * A Storage Provider persists binary assets and text documents (the NASH
 * library). Adapts the existing R2 helpers in src/assets.js
 * (putAsset, readAsset, listAssets, removeAsset, putTextAsset,
 * readAssetText, updateTextAsset, convertTextAsset) instead of duplicating
 * them; the in-memory provider implements the same surface with no I/O.
 *
 * Contract (STORAGE_PROVIDER_CONTRACT):
 *   put(bytes, { name, mimeType }) -> { id, name, mimeType, size, ... }
 *   putText(content, { name, mimeType }) -> { id, name, mimeType, size, ... }
 *   get(id) -> { id, name, mimeType, size, downloadPath? } | { error }
 *   readText(id) -> { id, content, mimeType, size, etag? } | { error }
 *   updateText(id, content, expectedEtag) -> updated record | { error }
 *   list(cursor?) -> { assets, cursor? } | { error }
 *   delete(id) -> { deleted: true } | { error }
 *   IDs are UUIDs; names/MIME types follow the existing assets.js rules.
 */

import { assertContract } from "./contracts.js";
import {
  putAsset, readAsset, listAssets, removeAsset,
  putTextAsset, readAssetText, updateTextAsset, convertTextAsset,
} from "../assets.js";

export const STORAGE_PROVIDER_CONTRACT = "nash-storage-provider";
export const STORAGE_PROVIDER_VERSION = 1;
export const STORAGE_PROVIDER_METHODS = Object.freeze(["put", "putText", "get", "readText", "updateText", "list", "delete"]);

export function assertStorageProvider(provider) {
  assertContract(provider, STORAGE_PROVIDER_METHODS, STORAGE_PROVIDER_CONTRACT);
  return true;
}

/** Adapter over the existing R2 helpers in src/assets.js. */
export function createR2StorageProvider(bucket) {
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.get !== "function") {
    throw new TypeError("Storage Provider: bucket R2 inválido — esperado binding com put/get.");
  }
  const provider = {
    contract: STORAGE_PROVIDER_CONTRACT,
    version: STORAGE_PROVIDER_VERSION,
    async put(bytes, meta) {
      return putAsset(bucket, bytes, meta);
    },
    async putText(content, meta) {
      return putTextAsset(bucket, content, meta);
    },
    async get(id) {
      const asset = await readAsset(bucket, id);
      if (asset.error) return asset;
      return { id, name: asset.name, mimeType: asset.mimeType, size: asset.size, downloadPath: "/api/assets/" + id };
    },
    async readText(id) {
      return readAssetText(bucket, id);
    },
    async updateText(id, content, expectedEtag) {
      return updateTextAsset(bucket, id, content, expectedEtag);
    },
    async convertText(id, targetMimeType) {
      return convertTextAsset(bucket, id, targetMimeType);
    },
    async list(cursor) {
      return listAssets(bucket, cursor);
    },
    async delete(id) {
      return removeAsset(bucket, id);
    },
  };
  assertStorageProvider(provider);
  return provider;
}

/** Map-backed provider with the same surface and the same id/etag shape
 *  the R2 helpers produce (UUID ids, opaque etags). No I/O. */
export function createInMemoryStorageProvider({ createId = () => crypto.randomUUID() } = {}) {
  const store = new Map();
  let etagCounter = 0;
  const nextEtag = () => `"mem-${++etagCounter}"`;
  const provider = {
    contract: STORAGE_PROVIDER_CONTRACT,
    version: STORAGE_PROVIDER_VERSION,
    async put(bytes, { name, mimeType } = {}) {
      if (!(bytes instanceof Uint8Array)) throw new TypeError("Storage Provider: bytes deve ser Uint8Array.");
      if (typeof name !== "string" || !name.trim()) throw new TypeError("Storage Provider: name inválido.");
      const id = createId();
      const record = { id, name, mimeType: mimeType || "application/octet-stream", size: bytes.byteLength, bytes: bytes.slice(), etag: nextEtag() };
      store.set(id, record);
      return { id, name: record.name, mimeType: record.mimeType, size: record.size, etag: record.etag };
    },
    async putText(content, { name, mimeType = "text/plain" } = {}) {
      if (typeof content !== "string") throw new TypeError("Storage Provider: content deve ser string.");
      return provider.put(new TextEncoder().encode(content), { name, mimeType });
    },
    async get(id) {
      const record = store.get(id);
      if (!record) return { error: "Arquivo não encontrado." };
      return { id, name: record.name, mimeType: record.mimeType, size: record.size, etag: record.etag, downloadPath: "/api/assets/" + id };
    },
    async readText(id) {
      const record = store.get(id);
      if (!record) return { error: "Arquivo não encontrado." };
      return { id, content: new TextDecoder().decode(record.bytes), mimeType: record.mimeType, size: record.size, etag: record.etag };
    },
    async updateText(id, content, expectedEtag) {
      const record = store.get(id);
      if (!record) return { error: "Arquivo não encontrado." };
      if (typeof expectedEtag !== "string" || record.etag !== expectedEtag) {
        return { error: "O arquivo mudou desde a leitura; recarregue antes de editar." };
      }
      if (typeof content !== "string") return { error: "Conteúdo inválido." };
      record.bytes = new TextEncoder().encode(content);
      record.size = record.bytes.byteLength;
      record.etag = nextEtag();
      return { id, name: record.name, mimeType: record.mimeType, size: record.size, etag: record.etag };
    },
    async convertText(id, targetMimeType) {
      const record = store.get(id);
      if (!record) return { error: "Arquivo não encontrado." };
      const allowed = ["text/plain", "text/markdown", "text/csv", "application/json"];
      if (!allowed.includes(String(targetMimeType || "").split(";")[0].trim().toLowerCase())) {
        return { error: "Formato de destino não permitido." };
      }
      return provider.put(record.bytes, { name: record.name, mimeType: targetMimeType });
    },
    async list(cursor) {
      const all = [...store.values()].map(({ id, name, mimeType, size, etag }) => ({ id, name, mimeType, size, etag }));
      if (cursor !== undefined && typeof cursor !== "string") return { error: "Cursor inválido." };
      return { assets: all, cursor: null };
    },
    async delete(id) {
      if (!store.delete(id)) return { error: "Arquivo não encontrado." };
      return { deleted: true };
    },
  };
  assertStorageProvider(provider);
  return provider;
}
