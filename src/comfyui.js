const PROMPT_ID = /^[a-f0-9-]{16,80}$/i;
function unsafeHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") || host.includes(":") ||
      ["localhost", "local", "internal", "test", "invalid"].some(suffix => host === suffix || host.endsWith("." + suffix))) return true;
  const octets = host.split(".");
  if (octets.length === 4 && octets.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)) {
    const [a, b] = octets.map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b));
  }
  return false;
}
const MAX_WORKFLOW_BYTES = 48000;

const MAX_REFERENCE_FILE_BYTES = 12_000_000;
const MAX_REFERENCE_MULTIPART_BYTES = 12_100_000;

export async function validateComfyReferenceMultipart(body, contentType) {
  const boundaryPattern = /^multipart\/form-data;\s*boundary=[A-Za-z0-9'()+_,.\/:=?-]{1,200}$/i;
  if (!(body instanceof Uint8Array) || body.byteLength < 1 || body.byteLength > MAX_REFERENCE_MULTIPART_BYTES ||
      typeof contentType !== "string" || !boundaryPattern.test(contentType)) {
    return { valid: false, error: "Upload multipart inválido ou acima do limite do envelope.", status: 400 };
  }
  let form;
  try {
    const request = new Request("https://nash.internal/reference-upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body,
    });
    form = await request.formData();
  } catch {
    return { valid: false, error: "Não foi possível interpretar o multipart da imagem.", status: 400 };
  }
  const entries = [...form.entries()];
  if (entries.length !== 1 || entries[0][0] !== "image") {
    return { valid: false, error: "Envie exatamente um arquivo no campo image.", status: 400 };
  }
  const file = entries[0][1];
  const mime = typeof file?.type === "string" ? file.type.toLowerCase() : "";
  if (!file || typeof file.arrayBuffer !== "function" || typeof file.slice !== "function" ||
      typeof file.size !== "number" || file.size < 1 || file.size > MAX_REFERENCE_FILE_BYTES ||
      typeof file.name !== "string" || !file.name.trim() || file.name.length > 240 ||
      /[\\/\u0000-\u001f\u007f]/.test(file.name) ||
      !["image/png", "image/jpeg", "image/webp"].includes(mime)) {
    return { valid: false, error: "Arquivo inválido. Use PNG, JPG ou WEBP de até 12 MB.", status: 400 };
  }
  let signature;
  try { signature = new Uint8Array(await file.slice(0, 12).arrayBuffer()); }
  catch { return { valid: false, error: "Não foi possível validar o conteúdo da imagem.", status: 400 }; }
  const png = signature.length >= 8 &&
    signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4e && signature[3] === 0x47 &&
    signature[4] === 0x0d && signature[5] === 0x0a && signature[6] === 0x1a && signature[7] === 0x0a;
  const jpeg = signature.length >= 3 && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const webp = signature.length >= 12 &&
    String.fromCharCode(...signature.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...signature.slice(8, 12)) === "WEBP";
  if (!((mime === "image/png" && png) || (mime === "image/jpeg" && jpeg) || (mime === "image/webp" && webp))) {
    return { valid: false, error: "O conteúdo do arquivo não corresponde ao MIME da imagem.", status: 415 };
  }
  return { valid: true, fileBytes: file.size, mime };
}

export function normalizeComfyBase(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        unsafeHost(url.hostname)) return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function configured(env) {
  return normalizeComfyBase(env.COMFYUI_BASE_URL) && typeof env.COMFYUI_API_TOKEN === "string" &&
    env.COMFYUI_API_TOKEN.length >= 16;
}

function apiUrl(base, path) {
  return new URL(path.replace(/^\/+/, ""), base.endsWith("/") ? base : base + "/");
}

async function comfyRequest(env, path, options = {}) {
  if (!configured(env)) return { error: "ComfyUI não está configurado com endpoint HTTPS e token válidos.", status: 503 };
  const base = normalizeComfyBase(env.COMFYUI_BASE_URL);
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 30000;
  const requestOptions = { ...options };
  delete requestOptions.timeoutMs;
  try {
    const response = await fetch(apiUrl(base, path), {
      ...requestOptions,
      redirect: "manual",
      headers: {
        authorization: "Bearer " + env.COMFYUI_API_TOKEN,
        ...(options.body ? { "content-type": "application/json" } : {}),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      return { error: "ComfyUI tentou redirecionar a solicitação; redirecionamentos foram bloqueados.", status: 0, retryable: false };
    }
    if (!response.ok) {
      return { error: "ComfyUI recusou a solicitação ou está indisponível.", status: response.status, retryable: response.status >= 500 };
    }
    return { response };
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { error: "Não foi possível alcançar o endpoint ComfyUI configurado.", status: timedOut ? 504 : 502, retryable: true };
  }
}

export async function submitComfyWorkflow(env, workflow) {
  if (!configured(env)) return { error: "ComfyUI não está configurado com endpoint HTTPS e token válidos.", status: 503 };
  if (!workflow || typeof workflow !== "object" || Array.isArray(workflow)) {
    return { error: "Workflow ComfyUI inválido.", status: 400 };
  }
  let serialized;
  try { serialized = JSON.stringify(workflow); } catch {
    return { error: "Workflow ComfyUI inválido.", status: 400 };
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_WORKFLOW_BYTES ||
      Object.keys(workflow).length === 0 || Object.keys(workflow).length > 500) {
    return { error: "Workflow vazio ou acima do limite de 48 KB.", status: 400 };
  }
  const result = await comfyRequest(env, "prompt", { method: "POST", body: JSON.stringify({ prompt: workflow }) });
  if (result.error) return result;
  let data;
  try { data = await result.response.json(); } catch {
    return { error: "ComfyUI retornou uma resposta inválida.", status: 502 };
  }
  if (typeof data.prompt_id !== "string" || !PROMPT_ID.test(data.prompt_id)) {
    return { error: "ComfyUI não retornou um identificador de tarefa válido.", status: 502 };
  }
  return { promptId: data.prompt_id, number: Number.isSafeInteger(data.number) ? data.number : null, state: "submitted" };
}

export async function getComfyHiggsfieldStatus(env) {
  if (!configured(env)) return { installed: false, seedance20: false, seedance25: false, genjutsu: false };
  const [textResult, editResult] = await Promise.all([
    comfyRequest(env, "object_info/PRYXComfyUIHiggsfieldTextToVideo", { method: "GET", timeoutMs: 5000 }),
    comfyRequest(env, "object_info/PRYXComfyUIHiggsfieldVideoEdit", { method: "GET", timeoutMs: 5000 }),
  ]);
  if (textResult.error || editResult.error) return { installed: false, seedance20: false, seedance25: false, genjutsu: false };
  try {
    const textInfo = await textResult.response.json();
    const editInfo = await editResult.response.json();
    const textSchema = JSON.stringify(textInfo);
    const editSchema = JSON.stringify(editInfo);
    return {
      installed: Boolean(textInfo?.PRYXComfyUIHiggsfieldTextToVideo && editInfo?.PRYXComfyUIHiggsfieldVideoEdit),
      seedance20: textSchema.includes("seedance-2-text-to-video"),
      seedance25: textSchema.includes("seedance-2-5-text-to-video"),
      genjutsu: editSchema.includes("higgsfield-genjutsu-motion-transfer-v1-0"),
    };
  } catch {
    return { installed: false, seedance20: false, seedance25: false, genjutsu: false };
  }
}

export async function getComfyHistory(env, promptId) {
  if (typeof promptId !== "string" || !PROMPT_ID.test(promptId)) {
    return { error: "Identificador de tarefa ComfyUI inválido.", status: 400 };
  }
  const result = await comfyRequest(env, "history/" + encodeURIComponent(promptId), { method: "GET" });
  if (result.error) return result;
  let data;
  try { data = await result.response.json(); } catch {
    return { error: "ComfyUI retornou um histórico inválido.", status: 502 };
  }
  const item = data?.[promptId];
  if (!item || typeof item !== "object") return { promptId, state: "pending", outputs: [] };
  const statusString = typeof item.status?.status_str === "string" ? item.status.status_str.toLowerCase() : "";
  if (statusString === "error") return { promptId, state: "failed", outputs: [], error: "ComfyUI workflow failed." };
  const outputs = Object.values(item.outputs || {}).flatMap(output =>
    [...(output.images || []), ...(output.gifs || []), ...(output.videos || []), ...(output.audio || [])]
      .filter(file => file && typeof file.filename === "string" &&
        file.filename.length <= 240 && !file.filename.includes("/") && !file.filename.includes("\\") &&
        typeof file.type === "string" && ["output", "temp"].includes(file.type))
      .map(file => ({ filename: file.filename, subfolder: typeof file.subfolder === "string" ? file.subfolder.slice(0, 240) : "", type: file.type, mediaKind: /\.(mp4|webm|mov)$/i.test(file.filename) ? "video" : /\.(mp3|wav|ogg|m4a)$/i.test(file.filename) ? "audio" : "image" }))
  ).slice(0, 30);
  const state = outputs.length > 0 || item.status?.completed === true ? "completed" : "pending";
  return { promptId, state, outputs };
}

function pngCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isValidPngPayload(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 57) return false;
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((value, index) => bytes[index] === value)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let chunkCount = 0;
  let hasHeader = false;
  let hasImageData = false;
  let hasEnd = false;

  while (offset + 12 <= bytes.byteLength && chunkCount++ < 10000) {
    const length = view.getUint32(offset, false);
    if (length > bytes.byteLength - offset - 12) return false;
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    const dataStart = offset + 8;
    const crcOffset = dataStart + length;
    const expectedCrc = view.getUint32(crcOffset, false);

    if (!hasHeader) {
      if (type !== "IHDR" || length !== 13) return false;
      const width = view.getUint32(dataStart, false);
      const height = view.getUint32(dataStart + 4, false);
      if (width < 1 || height < 1 || width > 8192 || height > 8192 ||
          pngCrc32(bytes.subarray(offset + 4, crcOffset)) !== expectedCrc) return false;
      hasHeader = true;
    } else if (type === "IHDR") {
      return false;
    }

    if (type === "IDAT") hasImageData = true;
    offset = crcOffset + 4;
    if (type === "IEND") {
      if (length !== 0 || offset !== bytes.byteLength ||
          pngCrc32(bytes.subarray(offset - 8, offset - 4)) !== expectedCrc) return false;
      hasEnd = true;
      break;
    }
  }

  return hasHeader && hasImageData && hasEnd;
}

export async function getComfyOutput(env, file) {
  if (!file || typeof file !== "object" || Array.isArray(file) ||
      typeof file.filename !== "string" || file.filename.length > 240 ||
      !/^[A-Za-z0-9._-]+$/.test(file.filename) || file.filename === "." || file.filename === ".." ||
      typeof file.type !== "string" || !["output", "temp"].includes(file.type)) {
    return { error: "Arquivo de saída ComfyUI inválido.", status: 400 };
  }
  const subfolder = typeof file.subfolder === "string" ? file.subfolder : "";
  if (subfolder.length > 240 || (subfolder && !subfolder.split("/").every(part =>
    /^[A-Za-z0-9._-]{1,80}$/.test(part) && part !== "." && part !== ".."))) {
    return { error: "Subpasta de saída ComfyUI inválida.", status: 400 };
  }
  if (!configured(env)) return { error: "ComfyUI não está configurado com endpoint HTTPS e token válidos.", status: 503 };
  const base = normalizeComfyBase(env.COMFYUI_BASE_URL);
  const url = apiUrl(base, "view");
  url.search = new URLSearchParams({ filename: file.filename, subfolder, type: file.type }).toString();
  try {
    const response = await fetch(url, {
      method: "GET", redirect: "manual",
      headers: { authorization: "Bearer " + env.COMFYUI_API_TOKEN },
      signal: AbortSignal.timeout(30000),
    });
    if (response.status >= 300 && response.status < 400) return { error: "Redirecionamento ComfyUI bloqueado.", status: 502 };
    if (!response.ok) return { error: "ComfyUI não conseguiu recuperar o arquivo solicitado.", status: 502 };
    const mimeType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime", "audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4"].includes(mimeType)) {
      return { error: "ComfyUI retornou um formato de mídia não permitido.", status: 502 };
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > 60000000) {
      return { error: "Mídia acima do limite de 60 MB.", status: 502 };
    }
    const reader = response.body?.getReader();
    if (!reader) return { error: "ComfyUI não retornou um fluxo de mídia válido.", status: 502 };
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 60000000) {
        await reader.cancel();
        return { error: "Mídia acima do limite de 60 MB.", status: 502 };
      }
      chunks.push(value);
    }
    if (!total) return { error: "ComfyUI retornou uma mídia vazia.", status: 502 };
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (mimeType === "image/png" && !isValidPngPayload(bytes)) {
      return { error: "ComfyUI retornou uma PNG inválida ou com dimensões fora do limite.", status: 502 };
    }
    return { buffer: bytes.buffer, mimeType };
  } catch {
    return { error: "Não foi possível recuperar a mídia do ComfyUI.", status: 502 };
  }
}


export function buildComfyTxt2ImgWorkflow(prompt, checkpoint, profile = "standard") {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2048 ||
      typeof checkpoint !== "string" || !checkpoint.trim() || checkpoint.length > 200 ||
      !["standard", "sd15-lcm"].includes(profile)) return null;
  const settings = profile === "sd15-lcm"
    ? { width: 512, height: 512, steps: 4, cfg: 1.5, sampler: "lcm", scheduler: "normal" }
    : { width: 1024, height: 1024, steps: 20, cfg: 7, sampler: "euler", scheduler: "normal" };
  return {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint.trim() } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: prompt.trim(), clip: ["1", 1] } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: "low quality, blurry, malformed, watermark", clip: ["1", 1] } },
    "4": { class_type: "EmptyLatentImage", inputs: { width: settings.width, height: settings.height, batch_size: 1 } },
    "5": { class_type: "KSampler", inputs: {
      seed: Date.now() % 4294967295, steps: settings.steps, cfg: settings.cfg, sampler_name: settings.sampler,
      scheduler: settings.scheduler, denoise: 1, model: ["1", 0], positive: ["2", 0],
      negative: ["3", 0], latent_image: ["4", 0]
    } },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { filename_prefix: "NASH", images: ["6", 0] } }
  };
}



/**
 * Low-latency SD 1.5 LCM image-to-image workflow for the free Kaggle T4 runner.
 * Uses the same checkpoint and sampler profile as the runner's text-to-image path.
 */
export function buildComfyLcmImg2ImgWorkflow(prompt, checkpoint, filename, subfolder = "") {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2048 ||
      typeof checkpoint !== "string" || !checkpoint.trim() || checkpoint.length > 200 ||
      typeof filename !== "string" || !/^[A-Za-z0-9._-]{1,240}$/.test(filename) || filename === "." || filename === ".." ||
      typeof subfolder !== "string" || subfolder.length > 240 ||
      (subfolder && !subfolder.split("/").every(part => /^[A-Za-z0-9._-]{1,80}$/.test(part) && part !== "." && part !== ".."))) return null;
  const image = subfolder ? subfolder + "/" + filename : filename;
  return {
    "1": { class_type: "LoadImage", inputs: { image } },
    "2": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint.trim() } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: prompt.trim(), clip: ["2", 1] } },
    "4": { class_type: "CLIPTextEncode", inputs: { text: "low quality, blurry, malformed, watermark", clip: ["2", 1] } },
    "5": { class_type: "VAEEncode", inputs: { pixels: ["1", 0], vae: ["2", 2] } },
    "6": { class_type: "KSampler", inputs: {
      seed: Date.now() % 4294967295, steps: 4, cfg: 1.5, sampler_name: "lcm",
      scheduler: "normal", denoise: 0.45, model: ["2", 0], positive: ["3", 0],
      negative: ["4", 0], latent_image: ["5", 0]
    } },
    "7": { class_type: "VAEDecode", inputs: { samples: ["6", 0], vae: ["2", 2] } },
    "8": { class_type: "SaveImage", inputs: { filename_prefix: "NASH/first-png-img2img", images: ["7", 0] } }
  };
}

export async function uploadComfyImage(env, body, contentType) {
  if (!configured(env)) return { error: "ComfyUI não está configurado com endpoint HTTPS e token válidos.", status: 503 };
  const validation = await validateComfyReferenceMultipart(body, contentType);
  if (!validation.valid) return { error: validation.error, status: validation.status || 400 };
  const base = normalizeComfyBase(env.COMFYUI_BASE_URL);
  try {
    const response = await fetch(apiUrl(base, "upload/image"), {
      method: "POST", redirect: "manual",
      headers: { authorization: "Bearer " + env.COMFYUI_API_TOKEN, "content-type": contentType },
      body, signal: AbortSignal.timeout(60000),
    });
    if (response.status >= 300 && response.status < 400) return { error: "Redirecionamento ComfyUI bloqueado.", status: 502 };
    if (!response.ok) return { error: "ComfyUI recusou o upload da imagem.", status: response.status };
    let data;
    try { data = await response.json(); } catch { return { error: "Resposta inválida do ComfyUI no upload.", status: 502 }; }
    if (typeof data?.name !== "string" || !/^[A-Za-z0-9._-]{1,240}$/.test(data.name) || data.name === "." || data.name === "..") {
      return { error: "ComfyUI não retornou um nome de arquivo seguro.", status: 502 };
    }
    return { uploaded: true, name: data.name, subfolder: typeof data.subfolder === "string" ? data.subfolder : "", type: typeof data.type === "string" ? data.type : "input" };
  } catch (error) {
    return { error: "Não foi possível alcançar ComfyUI para enviar a imagem.", status: error?.name === "TimeoutError" ? 504 : 502 };
  }
}
