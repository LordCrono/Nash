const MAX_PROMPT = 2048;
const MAX_EVENT_ID = /^[A-Za-z0-9_-]{8,160}$/;

export function normalizeHuggingFaceSpace(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        !/^[a-z0-9-]+\.hf\.space$/i.test(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function configured(env) {
  return Boolean(normalizeHuggingFaceSpace(env.HF_ZERO_GPU_SPACE_URL));
}

function endpoint(env, path) {
  return new URL(path.replace(/^\/+/, ""), normalizeHuggingFaceSpace(env.HF_ZERO_GPU_SPACE_URL) + "/");
}

function headers(env) {
  const token = typeof env.HF_ZERO_GPU_TOKEN === "string" ? env.HF_ZERO_GPU_TOKEN.trim() : "";
  return token ? { authorization: "Bearer " + token } : {};
}

function apiName(env) {
  const value = typeof env.HF_ZERO_GPU_API_NAME === "string" ? env.HF_ZERO_GPU_API_NAME.trim() : "generate_image";
  return /^[A-Za-z0-9_/-]{1,80}$/.test(value) ? value.replace(/^\/+/, "") : null;
}

export async function submitHuggingFaceZeroGpu(env, prompt) {
  if (!configured(env)) return { error: "Hugging Face ZeroGPU não está configurado com URL Space válida.", status: 503 };
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT) {
    return { error: "Prompt vazio ou acima de 2.048 caracteres.", status: 400 };
  }
  const name = apiName(env);
  if (!name) return { error: "Nome da API Gradio inválido.", status: 503 };
  try {
    const response = await fetch(endpoint(env, "gradio_api/call/" + encodeURIComponent(name)), {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/json", ...headers(env) },
      body: JSON.stringify({ data: [prompt.trim()] }),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 429) return { error: "Cota ou limite do Hugging Face atingido.", status: 429, reason: "quota_exhausted" };
    if (response.status >= 300 && response.status < 400) return { error: "Redirecionamento do Space bloqueado.", status: 502 };
    if (!response.ok) return { error: "Space ZeroGPU indisponível ou recusou a solicitação.", status: response.status >= 500 ? 503 : 502, reason: "provider_unavailable" };
    const data = await response.json();
    if (typeof data?.event_id !== "string" || !MAX_EVENT_ID.test(data.event_id)) {
      return { error: "Gradio não retornou um identificador de evento válido.", status: 502 };
    }
    return { eventId: data.event_id, state: "submitted", executor: "huggingface-zero-gpu" };
  } catch (error) {
    return { error: error?.name === "TimeoutError" ? "Tempo limite ao enviar para ZeroGPU." : "Não foi possível alcançar o Space ZeroGPU.", status: 502, reason: "provider_unavailable" };
  }
}

function parseSsePayload(text) {
  const lines = text.split(/\r?\n/);
  const data = lines.filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
  if (!data || data === "[DONE]") return null;
  try { return JSON.parse(data); } catch { return null; }
}

export async function getHuggingFaceZeroGpuJob(env, eventId) {
  if (!configured(env)) return { error: "Hugging Face ZeroGPU não está configurado.", status: 503 };
  if (typeof eventId !== "string" || !MAX_EVENT_ID.test(eventId)) return { error: "Identificador de evento Gradio inválido.", status: 400 };
  try {
    const name = apiName(env);
    if (!name) return { error: "Nome da API Gradio inválido.", status: 503 };
    const response = await fetch(endpoint(env, "gradio_api/call/" + encodeURIComponent(name) + "/" + encodeURIComponent(eventId)), {
      method: "GET", redirect: "manual", headers: headers(env),
      signal: AbortSignal.timeout(25000),
    });
    if (response.status === 429) return { error: "Cota ou limite do Hugging Face atingido.", status: 429, reason: "quota_exhausted" };
    if (response.status >= 300 && response.status < 400) return { error: "Redirecionamento do Space bloqueado.", status: 502 };
    if (!response.ok) return { error: "Não foi possível consultar a fila ZeroGPU.", status: response.status >= 500 ? 503 : 502, reason: "provider_unavailable" };
    const raw = await response.text();
    const events = raw.split(/\r?\n\r?\n/).map(parseSsePayload).filter(Boolean);
    let running = false;
    for (const item of events) {
      if (item.msg === "queue_full") return { eventId, state: "blocked", reason: "quota_exhausted", error: "A fila gratuita do Space está cheia." };
      if (item.msg === "heartbeat" || item.msg === "estimation") continue;
      if (item.msg === "process_starts") running = true;
      if (item.msg === "error" || item.success === false) return { eventId, state: "failed", error: "O workflow ComfyUI falhou ou a cota ZeroGPU foi recusada." };
      if (item.msg === "process_completed") {
        const imageData = Array.isArray(item.output?.data) ? item.output.data[0] : null;
        const image = Array.isArray(imageData) ? imageData[0] : imageData;
        const url = typeof image?.url === "string" ? image.url : null;
        const path = typeof image?.path === "string" ? image.path : null;
        if (!url && !path) return { eventId, state: "failed", error: "Gradio terminou sem devolver referência de imagem." };
        return { eventId, state: "completed", image: { url, path, mimeType: "image" } };
      }
    }
    return { eventId, state: running ? "running" : "pending" };
  } catch (error) {
    if (error?.name === "TimeoutError") return { eventId, state: "pending", reason: "still_processing" };
    return { error: "Falha ao consultar o evento ZeroGPU.", status: 502, reason: "provider_unavailable" };
  }
}

export async function getHuggingFaceZeroGpuOutput(env, filePath) {
  if (!configured(env)) return { error: "Hugging Face ZeroGPU não está configurado.", status: 503 };
  if (typeof filePath !== "string" || filePath.length > 500 || !filePath ||
      filePath.includes(String.fromCharCode(92)) ||
      !(filePath.startsWith("/tmp/gradio/") || filePath.startsWith("tmp/gradio/")) ||
      !filePath.split("/").filter(Boolean).every(part => /^[A-Za-z0-9._-]{1,120}$/.test(part) && part !== "." && part !== "..")) {
    return { error: "Caminho de arquivo Gradio inválido.", status: 400 };
  }
  const safePath = filePath.startsWith("/") ? filePath.slice(1) : filePath;
  try {
    const response = await fetch(endpoint(env, "gradio_api/file=" + safePath.split("/").map(encodeURIComponent).join("/")), {
      method: "GET", redirect: "manual", headers: headers(env), signal: AbortSignal.timeout(20000),
    });
    if (response.status >= 300 && response.status < 400) return { error: "Redirecionamento do Space bloqueado.", status: 502 };
    if (!response.ok) return { error: "O Space não conseguiu recuperar a imagem.", status: 502 };
    const mimeType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) return { error: "O Space retornou um formato de imagem não permitido.", status: 502 };
    const buffer = await response.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > 12000000) return { error: "Imagem vazia ou acima do limite de 12 MB.", status: 502 };
    return { buffer, mimeType };
  } catch {
    return { error: "Falha ao recuperar a imagem do Space ZeroGPU.", status: 502 };
  }
}
