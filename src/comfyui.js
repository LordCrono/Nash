const PRIVATE_HOST = /^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|\[::1\])$/i;

export function normalizeComfyBase(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        PRIVATE_HOST.test(url.hostname) || !url.hostname.includes(".")) return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function buildComfyWorkflow(prompt, checkpoint) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2048) throw new Error("Prompt inválido.");
  if (typeof checkpoint !== "string" || !checkpoint.trim() || checkpoint.length > 200) throw new Error("Checkpoint ComfyUI não configurado.");
  return {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: prompt.trim(), clip: ["1", 1] } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: "low quality, blurry, distorted, watermark, text", clip: ["1", 1] } },
    "4": { class_type: "EmptyLatentImage", inputs: { width: 1024, height: 1024, batch_size: 1 } },
    "5": { class_type: "KSampler", inputs: {
      seed: Math.floor(Math.random() * 2147483647), steps: 24, cfg: 7,
      sampler_name: "euler", scheduler: "normal", denoise: 1,
      model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0],
    } },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { filename_prefix: "NASH", images: ["6", 0] } },
  };
}

export function findComfyImage(history, promptId) {
  const record = history?.[promptId] || Object.values(history || {})[0];
  const outputs = record?.outputs;
  if (!outputs || typeof outputs !== "object") return null;
  for (const output of Object.values(outputs)) {
    if (Array.isArray(output?.images) && output.images.length) return output.images[0];
  }
  return null;
}

export function encodeBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
