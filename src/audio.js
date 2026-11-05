import { readAsset } from "./assets.js";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const AUDIO_TYPES = new Set(["audio/mpeg", "audio/mp4", "audio/wav", "audio/webm"]);

function encodeBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

async function openAiRequest(env, path, options) {
  if (typeof env.OPENAI_API_KEY !== "string" || !env.OPENAI_API_KEY.trim()) {
    return { error: "Configure OPENAI_API_KEY para usar este executor de áudio.", status: 503 };
  }
  try {
    const response = await fetch("https://api.openai.com/v1/audio/" + path, {
      ...options,
      headers: { authorization: "Bearer " + env.OPENAI_API_KEY, ...(options.headers || {}) },
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) return { error: "O provedor de áudio recusou a solicitação ou está indisponível.", status: response.status === 429 ? 429 : 502 };
    return { response };
  } catch {
    return { error: "Não foi possível alcançar o provedor de áudio.", status: 502 };
  }
}

export async function transcribeAsset(env, assetId) {
  if (!env.NASH_R2) return { error: "A biblioteca R2 não está conectada.", status: 503 };
  const asset = await readAsset(env.NASH_R2, assetId);
  if (asset.error) return asset;
  if (!AUDIO_TYPES.has(asset.mimeType) || asset.size > MAX_AUDIO_BYTES) {
    return { error: "O arquivo precisa ser áudio MP3, MP4, WAV ou WebM com até 25 MB.", status: 400 };
  }
  const bytes = new Uint8Array(await new Response(asset.body).arrayBuffer());
  if (!bytes.length || bytes.length > MAX_AUDIO_BYTES) return { error: "Arquivo de áudio vazio ou acima de 25 MB.", status: 413 };
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: asset.mimeType }), asset.name || "audio");
  form.append("model", "whisper-1");
  form.append("response_format", "json");
  const result = await openAiRequest(env, "transcriptions", { method: "POST", body: form });
  if (result.error) return result;
  try {
    const data = await result.response.json();
    if (typeof data.text !== "string") return { error: "O provedor não retornou transcrição válida.", status: 502 };
    return { executor: "openai-whisper", model: "whisper-1", text: data.text.slice(0, 20000) };
  } catch {
    return { error: "Resposta de transcrição inválida.", status: 502 };
  }
}

export async function synthesizeSpeech(env, text, voice = "alloy") {
  if (typeof text !== "string" || !text.trim() || text.length > 4000) return { error: "O texto para síntese deve ter entre 1 e 4.000 caracteres.", status: 400 };
  if (!["alloy", "echo", "fable", "onyx", "nova", "shimmer"].includes(voice)) return { error: "Voz de síntese não reconhecida.", status: 400 };
  const result = await openAiRequest(env, "speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "tts-1", input: text.trim(), voice, response_format: "mp3" }),
  });
  if (result.error) return result;
  const type = (result.response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "audio/mpeg") return { error: "O provedor retornou um formato de áudio inesperado.", status: 502 };
  const bytes = new Uint8Array(await result.response.arrayBuffer());
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) return { error: "Áudio gerado vazio ou acima de 10 MB.", status: 502 };
  return { executor: "openai-tts", model: "tts-1", mimeType: type, dataUri: "data:" + type + ";base64," + encodeBase64(bytes), size: bytes.length };
}

export async function createRealtimeVoiceSession(env) {
  if (typeof env.OPENAI_API_KEY !== "string" || !env.OPENAI_API_KEY.trim()) return { error: "Configure OPENAI_API_KEY para usar voz em tempo real.", status: 503 };
  try {
    const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: { authorization: "Bearer " + env.OPENAI_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: 60 },
        session: {
          type: "realtime", model: "gpt-realtime",
          instructions: "Você é NASH, assistente pessoal do usuário. Fale em português brasileiro, seja claro, objetivo e honesto sobre o que consegue executar. Não afirme que realizou ações externas sem confirmação.",
          audio: { input: { turn_detection: { type: "server_vad" } }, output: { voice: "alloy" } },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return { error: "A API Realtime não autorizou a sessão de voz.", status: response.status === 429 ? 429 : 502 };
    const data = await response.json();
    if (typeof data?.value !== "string" || !data.value.startsWith("ek_") || !Number.isFinite(data.expires_at)) return { error: "A API Realtime retornou credencial temporária inválida.", status: 502 };
    return { executor: "openai-realtime", clientSecret: data.value, expiresAt: data.expires_at, model: "gpt-realtime" };
  } catch {
    return { error: "Não foi possível iniciar a sessão de voz em tempo real.", status: 502 };
  }
}
