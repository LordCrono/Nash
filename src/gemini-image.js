const MODEL_ID = "gemini-3.1-flash-image";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1/models/" + MODEL_ID + ":generateContent";
const MAX_IMAGE_BASE64_CHARS = 12_000_000;
const IMAGE_PRICES_USD = Object.freeze({ "1K": 0.067, "2K": 0.101, "4K": 0.151 });
const ASPECT_RATIOS = new Set(["1:1", "1:4", "4:1", "1:8", "8:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"]);

function detectImageMimeType(base64) {
  if (typeof base64 !== "string" || !base64 || base64.length > MAX_IMAGE_BASE64_CHARS ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  try {
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    if (bytes.length < 12) return null;
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
        bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9) return "image/jpeg";
    if (bytes.length >= 24 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a &&
        bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52 &&
        (bytes[16] + bytes[17] + bytes[18] + bytes[19] > 0) &&
        (bytes[20] + bytes[21] + bytes[22] + bytes[23] > 0)) return "image/png";
    if (bytes.length >= 20 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
    return null;
  } catch {
    return null;
  }
}

export function validateGeminiImageInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !["prompt", "confirmed", "aspectRatio", "imageSize"].includes(key)) ||
      typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 2048 ||
      input.confirmed !== true) {
    return { valid: false, error: "Nano Banana exige prompt e confirmação explícita de uma geração paga." };
  }
  const aspectRatio = input.aspectRatio === undefined ? "1:1" : input.aspectRatio;
  const imageSize = input.imageSize === undefined ? "1K" : input.imageSize;
  if (!ASPECT_RATIOS.has(aspectRatio) || !Object.prototype.hasOwnProperty.call(IMAGE_PRICES_USD, imageSize)) {
    return { valid: false, error: "Proporção ou resolução Nano Banana não reconhecida." };
  }
  return { valid: true, prompt: input.prompt.trim(), aspectRatio, imageSize };
}

export async function generateGeminiImage(input, env = {}, fetchImpl = globalThis.fetch) {
  const validation = validateGeminiImageInput(input);
  if (!validation.valid) return { error: validation.error };
  if (typeof env.GEMINI_API_KEY !== "string" || env.GEMINI_API_KEY.length < 20) {
    return { error: "Nano Banana não está conectado. Configure GEMINI_API_KEY como secret no Cloudflare Preview." };
  }
  if (typeof fetchImpl !== "function") return { error: "A conexão HTTPS com Google Gemini não está disponível." };

  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: validation.prompt }] }],
        generationConfig: {
          responseModalities: ["IMAGE"],
          responseFormat: {
            image: {
              aspectRatio: validation.aspectRatio,
              imageSize: validation.imageSize,
            },
          },
        },
      }),
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    return { error: "A chamada ao Google Gemini falhou ou excedeu 60 segundos. Nenhuma repetição automática foi feita." };
  }

  if (!response || !response.ok) {
    const status = Number(response?.status) || 502;
    return { error: "Google Gemini recusou a geração (HTTP " + status + "). Confira acesso, faturamento e cota; não houve nova tentativa automática." };
  }

  let payload;
  try { payload = await response.json(); }
  catch { return { error: "Google Gemini retornou uma resposta inválida." }; }

  const parts = payload?.candidates?.[0]?.content?.parts;
  const imageParts = Array.isArray(parts)
    ? parts.filter(part => part && part.thought !== true && part.inlineData && typeof part.inlineData.data === "string")
    : [];
  const imagePart = imageParts.at(-1);
  const base64 = imagePart?.inlineData?.data;
  const mimeType = detectImageMimeType(base64);
  if (!mimeType) return { error: "Google Gemini não retornou um arquivo de imagem PNG, JPEG ou WebP válido." };

  const reportedMime = typeof imagePart.inlineData.mimeType === "string"
    ? imagePart.inlineData.mimeType.toLowerCase()
    : mimeType;
  if (reportedMime !== mimeType) return { error: "O tipo MIME informado pelo provedor não corresponde ao arquivo recebido." };

  return {
    executor: "google-gemini-api",
    provider: "google_gemini",
    model: MODEL_ID,
    modelName: "Nano Banana 2",
    mimeType,
    dataUri: "data:" + mimeType + ";base64," + base64,
    aspectRatio: validation.aspectRatio,
    imageSize: validation.imageSize,
    estimatedCostUsd: IMAGE_PRICES_USD[validation.imageSize],
    costCurrency: "USD",
    costEstimateScope: "saída da imagem; tokens de entrada e tributos podem variar",
    paidOperation: true,
  };
}
