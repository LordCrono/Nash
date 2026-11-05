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
  if (cursor !== undefined && (typeof cursor !== "string" || !cursor.trim() || cursor.length > 2048)) {
    return { error: "Cursor de paginação inválido.", status: 400 };
  }
  const result = await bucket.list({ prefix: "nash-assets/", limit: 100, ...(cursor !== undefined ? { cursor } : {}) });
  if (!result || !Array.isArray(result.objects) || typeof result.truncated !== "boolean") {
    return { error: "O armazenamento retornou uma listagem inválida.", status: 502 };
  }
  if (result.truncated === true &&
      (typeof result.cursor !== "string" || !result.cursor.trim() || result.cursor.length > 2048)) {
    return { error: "O armazenamento indicou mais arquivos, mas não forneceu um cursor válido.", status: 502 };
  }
  const assets = result.objects.filter(item =>
    item && typeof item.key === "string" && item.key.startsWith("nash-assets/") &&
    UUID.test(item.key.slice("nash-assets/".length))).map(item => ({
      id: item.key.slice("nash-assets/".length),
      name: normalizeAssetName(item.customMetadata?.name) || "Arquivo sem nome",
      mimeType: normalizeAssetMime(item.httpMetadata?.contentType) || "application/octet-stream",
      size: Number.isSafeInteger(item.size) && item.size >= 0 ? item.size : 0,
      uploaded: item.uploaded?.toISOString?.() || item.customMetadata?.createdAt || null,
    }));
  return {
    assets,
    truncated: result.truncated === true,
    cursor: result.truncated === true ? result.cursor : null,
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
    etag: typeof object.etag === "string" ? object.etag : null,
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
    return { name: asset.name, mimeType: asset.mimeType, size: asset.size, etag: asset.etag, content };
  } catch {
    return { error: "O documento não contém texto UTF-8 válido.", status: 415 };
  }
}

function parseCsvRows(source) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") {
      row.push(field); field = "";
      if (row.some(value => value.length)) rows.push(row);
      row = [];
    } else if (char !== "\r") field += char;
  }
  if (quoted) throw new Error("CSV contém aspas sem fechamento.");
  if (field.length || row.length) { row.push(field); if (row.some(value => value.length)) rows.push(row); }
  return rows;
}

function csvToJson(source) {
  const rows = parseCsvRows(source);
  if (!rows.length) throw new Error("CSV vazio.");
  const headers = rows[0].map((value, index) => value.trim() || "column_" + (index + 1));
  const unique = headers.map((header, index) => {
    let name = header, suffix = 2;
    while (headers.slice(0, index).includes(name)) name = header + "_" + suffix++;
    return name;
  });
  const records = rows.slice(1).map(row => Object.fromEntries(unique.map((header, index) => [header, row[index] ?? ""])));
  return JSON.stringify(records, null, 2);
}

function jsonToCsv(source) {
  const data = JSON.parse(source);
  if (!Array.isArray(data) || !data.length || data.length > 200 || data.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
    throw new Error("JSON para CSV exige uma lista de até 200 objetos.");
  }
  const headers = [...new Set(data.flatMap(item => Object.keys(item)))];
  if (!headers.length) throw new Error("Os objetos JSON não possuem colunas.");
  const cell = value => {
    const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  return [headers.map(cell).join(","), ...data.map(item => headers.map(key => cell(item[key])).join(","))].join("\n");
}

function markdownToPlain(source) {
  return source
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/^\s*\d+\.\s+/gm, "• ")
    .replace(/\x60{3}[\s\S]*?\x60{3}/g, match => match.replace(/^\x60{3}[^\n]*\n?|\x60{3}$/g, ""))
    .replace(/\*\*|__|~~|\*|_|\x60/g, "")
    .trim();
}

export async function convertTextAsset(bucket, id, targetMimeType) {
  const source = await readAssetText(bucket, id);
  if (source.error) return source;
  const target = typeof targetMimeType === "string" ? targetMimeType.split(";")[0].trim().toLowerCase() : "";
  if (!TEXT_ASSET_TYPES.has(target)) return { error: "Formato de destino não permitido.", status: 400 };
  let converted;
  try {
    if (source.mimeType === target) converted = source.content;
    else if (source.mimeType === "text/csv" && target === "application/json") converted = csvToJson(source.content);
    else if (source.mimeType === "application/json" && target === "text/csv") converted = jsonToCsv(source.content);
    else if (source.mimeType === "text/markdown" && target === "text/plain") converted = markdownToPlain(source.content);
    else if (source.mimeType === "text/plain" && target === "text/markdown") converted = source.content;
    else return { error: "Conversão entre esses formatos ainda não é suportada.", status: 415 };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível converter o documento.", status: 400 };
  }
  const extension = { "text/plain": ".txt", "text/markdown": ".md", "text/csv": ".csv", "application/json": ".json" }[target];
  const baseName = source.name.replace(/\.[^.]+$/, "");
  const saved = await putTextAsset(bucket, converted, { name: baseName + extension, mimeType: target });
  if (saved.error) return saved;
  return { sourceId: id, ...saved, conversion: source.mimeType + " -> " + target };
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

export async function updateTextAsset(bucket, id, content, expectedEtag) {
  const key = objectKey(id);
  if (!key) return { error: "Identificador de arquivo inválido.", status: 400 };
  if (!bucket || typeof bucket.get !== "function" || typeof bucket.put !== "function") {
    return { error: "O armazenamento R2 não está conectado.", status: 503 };
  }
  if (typeof expectedEtag !== "string" || !expectedEtag.trim() || expectedEtag.length > 200) {
    return { error: "A versão esperada do documento é obrigatória.", status: 400 };
  }
  if (typeof content !== "string" || !content.trim()) return { error: "O documento está vazio.", status: 400 };
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_TEXT_ASSET_BYTES) return { error: "Documento acima do limite de 4 KB nesta versão.", status: 413 };
  const current = await bucket.get(key);
  if (!current) return { error: "Arquivo não encontrado.", status: 404 };
  const mimeType = normalizeAssetMime(current.httpMetadata?.contentType);
  if (!TEXT_ASSET_TYPES.has(mimeType)) return { error: "Este arquivo não é um documento de texto compatível.", status: 415 };
  if (typeof current.etag !== "string" || current.etag !== expectedEtag) {
    return { error: "O documento foi alterado desde a última leitura. Leia novamente antes de editar.", status: 409 };
  }
  const name = normalizeAssetName(current.customMetadata?.name) || "documento";
  const createdAt = current.customMetadata?.createdAt || new Date().toISOString();
  const updatedAt = new Date().toISOString();
  const result = await bucket.put(key, bytes, {
    httpMetadata: { contentType: mimeType, cacheControl: "private, no-store" },
    customMetadata: { name, createdAt, updatedAt },
    onlyIf: { etagMatches: expectedEtag },
  });
  if (result === null) return { error: "Conflito de edição: o documento mudou durante a gravação. Leia novamente e tente outra vez.", status: 409 };
  return { id, name, mimeType, size: bytes.byteLength, etag: result?.etag || null, updatedAt };
}
