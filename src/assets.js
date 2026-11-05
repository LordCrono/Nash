const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/webm",
  "audio/mpeg", "audio/mp4", "audio/wav", "audio/webm",
  "application/pdf",
  "text/plain", "text/markdown", "text/csv", "application/json",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeAssetName(value) {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFKC").split(/[\\/]/).pop()
    .replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim();
  if (!name || name.length > 120 || name === "." || name === "..") return null;
  return name;
}

export function normalizeAssetMime(value) {
  if (typeof value !== "string") return null;
  const mime = value.split(";")[0].trim().toLowerCase();
  return ALLOWED_TYPES.has(mime) ? mime : null;
}

function objectKey(id) {
  return UUID.test(id || "") ? "nash-assets/" + id : null;
}

export async function readAssetBytes(request) {
  if (!request.body) return { error: "Arquivo vazio.", status: 413 };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_ASSET_BYTES) {
        await reader.cancel();
        return { error: "Arquivo acima do limite de 25 MB.", status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) return { error: "Arquivo vazio.", status: 413 };
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { bytes };
}

export async function putAsset(bucket, bytes, { name, mimeType }) {
  if (!bucket || typeof bucket.put !== "function") return { error: "O armazenamento R2 não está conectado.", status: 503 };
  const safeName = normalizeAssetName(name);
  const safeMime = normalizeAssetMime(mimeType);
  if (!safeName || !safeMime) return { error: "Nome ou tipo de arquivo não permitido.", status: 400 };
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > MAX_ASSET_BYTES) {
    return { error: "Arquivo vazio ou acima do limite de 25 MB.", status: 413 };
  }
  const id = crypto.randomUUID();
  const key = objectKey(id);
  const createdAt = new Date().toISOString();
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: safeMime, cacheControl: "private, no-store" },
    customMetadata: { name: safeName, createdAt },
  });
  return { id, name: safeName, mimeType: safeMime, size: bytes.byteLength, createdAt };
}

export async function listAssets(bucket, cursor = undefined) {
  if (!bucket || typeof bucket.list !== "function") return { error: "O armazenamento R2 não está conectado.", status: 503 };
  const result = await bucket.list({ prefix: "nash-assets/", limit: 100, ...(cursor ? { cursor } : {}) });
  return {
    assets: (result.objects || []).map(item => ({
      id: item.key.slice("nash-assets/".length),
      name: item.customMetadata?.name || "Arquivo sem nome",
      mimeType: item.httpMetadata?.contentType || "application/octet-stream",
      size: item.size,
      uploaded: item.uploaded?.toISOString?.() || item.customMetadata?.createdAt || null,
    })),
    truncated: Boolean(result.truncated),
    cursor: result.truncated ? result.cursor : null,
  };
}

export async function readAsset(bucket, id) {
  const key = objectKey(id);
  if (!key) return { error: "Identificador de arquivo inválido.", status: 400 };
  if (!bucket || typeof bucket.get !== "function") return { error: "O armazenamento R2 não está conectado.", status: 503 };
  const object = await bucket.get(key);
  if (!object) return { error: "Arquivo não encontrado.", status: 404 };
  const mimeType = normalizeAssetMime(object.httpMetadata?.contentType) || "application/octet-stream";
  return {
    body: object.body,
    name: normalizeAssetName(object.customMetadata?.name) || "arquivo",
    mimeType,
    size: object.size,
  };
}

const TEXT_ASSET_TYPES = new Set(["text/plain", "text/markdown", "text/csv", "application/json"]);
const MAX_TEXT_ASSET_BYTES = 4000;

export async function putTextAsset(bucket, content, { name, mimeType }) {
  const safeMime = typeof mimeType === "string" ? mimeType.split(";")[0].trim().toLowerCase() : "";
  if (!TEXT_ASSET_TYPES.has(safeMime)) return { error: "Formato de texto não permitido.", status: 400 };
  if (typeof content !== "string" || !content.trim()) return { error: "O documento está vazio.", status: 400 };
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_TEXT_ASSET_BYTES) return { error: "Documento acima do limite de 4 KB nesta versão.", status: 413 };
  return putAsset(bucket, bytes, { name, mimeType: safeMime });
}

export async function readAssetText(bucket, id) {
  const asset = await readAsset(bucket, id);
  if (asset.error) return asset;
  if (!TEXT_ASSET_TYPES.has(asset.mimeType)) return { error: "Este arquivo não é um documento de texto compatível.", status: 415 };
  const response = new Response(asset.body);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_TEXT_ASSET_BYTES) return { error: "Documento acima do limite de leitura de 4 KB.", status: 413 };
  try {
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { name: asset.name, mimeType: asset.mimeType, size: asset.size, content };
  } catch {
    return { error: "O documento não contém texto UTF-8 válido.", status: 415 };
  }
}

export async function removeAsset(bucket, id) {
  const key = objectKey(id);
  if (!key) return { error: "Identificador de arquivo inválido.", status: 400 };
  if (!bucket || typeof bucket.delete !== "function") return { error: "O armazenamento R2 não está conectado.", status: 503 };
  const existing = typeof bucket.head === "function" ? await bucket.head(key) : true;
  if (!existing) return { error: "Arquivo não encontrado.", status: 404 };
  await bucket.delete(key);
  return { deleted: true, id };
}

export const ASSET_LIMIT_BYTES = MAX_ASSET_BYTES;
