'use strict';
/**
 * NASH FaceID — validação de foto de referência + workflow ComfyUI (sem GPU).
 *
 * Uso: Node (testes) e navegador (app Nash). Sem dependências externas.
 * Tudo aqui é validação estática: formato, tamanho, metadados EXIF, grafo do
 * workflow. Nada aqui prova que o rosto vai segurar no vídeo — isso só o
 * teste ao vivo prova (ver FACEID-VERIFY.md).
 *
 * Limites e regras espelham o gateway do notebook NASH_Colab.ipynb:
 *   - célula 6: MAX_REQUEST = 50_000 bytes no POST /prompt; sem rota /upload
 *     (a foto chega ao Colab pelo painel Files + célula auxiliar, não pelo
 *     gateway) e SAFE_NAME = /^[A-Za-z0-9._-]{1,240}$/ para nomes de arquivo.
 *   - célula 3/4: FaceID = ComfyUI_IPAdapter_plus + ip-adapter-faceid_sd15.bin
 *     + CLIP-ViT-H + InsightFace buffalo_l.
 */

// ---------------------------------------------------------------- limites
const GATEWAY_MAX_REQUEST_BYTES = 50000;
const MAX_PHOTO_BYTES = 10_000_000; // 10 MB por foto de referência
const MIN_PHOTO_DIMENSION = 512; // px — InsightFace precisa de rosto nítido
const MIN_ASPECT = 0.4; // largura/altura
const MAX_ASPECT = 2.5;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const EXTENSION_BY_TYPE = { jpeg: ['.jpg', '.jpeg'], png: ['.png'], webp: ['.webp'] };
const SAFE_NAME = /^[A-Za-z0-9._-]{1,240}$/;

const CANONICAL_FILES = Object.freeze({
  front: 'faceid_front.jpg',
  left: 'faceid_left.jpg',
  right: 'faceid_right.jpg',
  approved: 'NASH_FACEID_CHECKPOINT_approved.png',
});

// ------------------------------------------------- nós permitidos (origem)
const KNOWN_NODES = Object.freeze({
  // Provados no notebook NASH_Colab.ipynb (células citadas):
  CheckpointLoaderSimple: 'notebook célula 9',
  CLIPTextEncode: 'notebook célula 9',
  EmptyLatentImage: 'notebook célula 9',
  KSampler: 'notebook célula 9',
  VAEDecode: 'notebook célula 9',
  SaveImage: 'notebook célula 9',
  UNETLoader: 'notebook célula 10',
  CLIPLoader: 'notebook célula 10',
  VAELoader: 'notebook célula 10',
  EmptyHunyuanLatentVideo: 'notebook célula 10',
  ModelSamplingSD3: 'notebook célula 10',
  CreateVideo: 'notebook célula 10',
  SaveVideo: 'notebook célula 10',
  LoadImage: 'notebook célula 11',
  UpscaleModelLoader: 'notebook célula 11',
  ImageUpscaleWithModel: 'notebook célula 11',
  // ComfyUI_IPAdapter_plus — NODE_CLASS_MAPPINGS (cubiq, main), célula 3:
  IPAdapterModelLoader: 'ipadapter-plus',
  IPAdapterInsightFaceLoader: 'ipadapter-plus',
  IPAdapterFaceID: 'ipadapter-plus',
  IPAAdapterFaceIDBatch: 'ipadapter-plus',
  IPAdapterUnifiedLoaderFaceID: 'ipadapter-plus',
  PrepImageForClipVision: 'ipadapter-plus',
  // Núcleo do ComfyUI — comfy_extras/nodes_wan.py (main):
  WanImageToVideo: 'comfyui-core-wan',
  WanFirstLastFrameToVideo: 'comfyui-core-wan',
  WanVaceToVideo: 'comfyui-core-wan',
  TrimVideoLatent: 'comfyui-core-wan',
  // Núcleo do ComfyUI — nodes.py (main):
  CLIPVisionLoader: 'comfyui-core',
  CLIPVisionEncode: 'comfyui-core',
});

// Entradas obrigatórias (formato API) dos nós usados nos workflows desta frente.
// Extraído das definições INPUT_TYPES das fontes acima.
const REQUIRED_INPUTS = Object.freeze({
  CheckpointLoaderSimple: ['ckpt_name'],
  IPAdapterModelLoader: ['ipadapter_file'],
  IPAdapterInsightFaceLoader: ['provider', 'model_name'],
  CLIPVisionLoader: ['clip_name'],
  LoadImage: ['image'],
  IPAdapterFaceID: ['model', 'ipadapter', 'image', 'weight', 'weight_faceidv2',
    'weight_type', 'combine_embeds', 'start_at', 'end_at', 'embeds_scaling'],
  CLIPTextEncode: ['text', 'clip'],
  EmptyLatentImage: ['width', 'height', 'batch_size'],
  KSampler: ['seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise',
    'model', 'positive', 'negative', 'latent_image'],
  VAEDecode: ['samples', 'vae'],
  SaveImage: ['filename_prefix', 'images'],
  UNETLoader: ['unet_name', 'weight_dtype'],
  CLIPLoader: ['clip_name', 'type', 'device'],
  VAELoader: ['vae_name'],
  CLIPVisionEncode: ['clip_vision', 'image', 'crop'],
  WanImageToVideo: ['positive', 'negative', 'vae', 'width', 'height', 'length', 'batch_size'],
  ModelSamplingSD3: ['model', 'shift'],
  CreateVideo: ['images', 'fps'],
  SaveVideo: ['video', 'filename_prefix'],
  WanVaceToVideo: ['positive', 'negative', 'vae', 'width', 'height', 'length', 'batch_size', 'strength'],
  TrimVideoLatent: ['samples', 'trim_amount'],
});

// Quantidade de saídas de cada nó (para validar o índice do slot nos links).
const OUTPUT_COUNT = Object.freeze({
  CheckpointLoaderSimple: 3,
  IPAdapterModelLoader: 1,
  IPAdapterInsightFaceLoader: 1,
  CLIPVisionLoader: 1,
  LoadImage: 1,
  IPAdapterFaceID: 2, // 0 = MODEL, 1 = face_image
  CLIPTextEncode: 1,
  EmptyLatentImage: 1,
  KSampler: 1,
  VAEDecode: 1,
  SaveImage: 0,
  UNETLoader: 1,
  CLIPLoader: 1,
  VAELoader: 1,
  CLIPVisionEncode: 1,
  WanImageToVideo: 3, // 0 = positive, 1 = negative, 2 = latent
  ModelSamplingSD3: 1,
  CreateVideo: 1,
  SaveVideo: 0,
  WanVaceToVideo: 4, // 0 = positive, 1 = negative, 2 = latent, 3 = trim_latent
  TrimVideoLatent: 1,
});

// ------------------------------------------------------------ tipo por bytes
function sniffImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const b = buffer;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}

// ------------------------------------------------------- EXIF mínimo (JPEG)
function _u16(buf, off, le) { return le ? buf[off] | (buf[off + 1] << 8) : (buf[off] << 8) | buf[off + 1]; }
function _u32(buf, off, le) {
  return le
    ? buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] * 0x1000000)
    : (buf[off] * 0x1000000) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3];
}

/**
 * Lê o mínimo de EXIF de um JPEG: presença de EXIF, orientação (tag 0x0112)
 * e presença de bloco GPS (tag 0x8825). Não lê mais nada. Retorna
 * { hasExif, orientation, hasGps } — orientation é null quando ausente.
 */
function parseJpegExif(buffer) {
  const out = { hasExif: false, orientation: null, hasGps: false };
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return out;
  let off = 2;
  while (off + 4 <= buffer.length) {
    if (buffer[off] !== 0xff) break;
    const marker = buffer[off + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS: acabou o cabeçalho
    const segLen = _u16(buffer, off + 2, false);
    if (segLen < 2 || off + 2 + segLen > buffer.length) break;
    if (marker === 0xe1) { // APP1 — pode ser EXIF
      const dataOff = off + 4;
      if (buffer[dataOff] === 0x45 && buffer[dataOff + 1] === 0x78 &&
          buffer[dataOff + 2] === 0x69 && buffer[dataOff + 3] === 0x66 &&
          buffer[dataOff + 4] === 0x00 && buffer[dataOff + 5] === 0x00) {
        out.hasExif = true;
        const tiff = dataOff + 6;
        const le = buffer[tiff] === 0x49 && buffer[tiff + 1] === 0x49;
        const be = buffer[tiff] === 0x4d && buffer[tiff + 1] === 0x4d;
        if ((le || be) && _u16(buffer, tiff + 2, le) === 42) {
          const ifd0 = tiff + _u32(buffer, tiff + 4, le);
          if (ifd0 + 2 <= buffer.length) {
            const count = _u16(buffer, ifd0, le);
            for (let i = 0; i < count; i++) {
              const e = ifd0 + 2 + i * 12;
              if (e + 12 > buffer.length) break;
              const tag = _u16(buffer, e, le);
              const type = _u16(buffer, e + 2, le);
              if (tag === 0x0112 && type === 3) out.orientation = _u16(buffer, e + 8, le);
              if (tag === 0x8825) out.hasGps = true;
            }
          }
        }
        return out;
      }
    }
    off += 2 + segLen;
  }
  return out;
}

// ------------------------------------------------- foto de referência (1 foto)
function validateReferencePhoto(meta) {
  const errors = [];
  const warnings = [];
  const info = { type: null, orientation: null, hasExif: false, hasGps: false };
  if (!meta || typeof meta !== 'object') {
    return { ok: false, errors: ['metadados da foto ausentes'], warnings, info };
  }
  const { filename, sizeBytes, mimeType, width, height, buffer } = meta;

  if (!filename || typeof filename !== 'string' || !SAFE_NAME.test(filename)) {
    errors.push(`nome de arquivo inválido: ${JSON.stringify(filename)} (use só A-Z a-z 0-9 . _ -)`);
  }
  const ext = typeof filename === 'string' ? filename.slice(filename.lastIndexOf('.')).toLowerCase() : '';
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    errors.push(`extensão não aceita: ${JSON.stringify(ext)} (aceitas: .jpg .jpeg .png .webp)`);
  }
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    errors.push('tamanho do arquivo ausente ou inválido');
  } else if (sizeBytes > MAX_PHOTO_BYTES) {
    errors.push(`arquivo com ${sizeBytes} bytes excede o limite de ${MAX_PHOTO_BYTES} bytes (10 MB)`);
  }
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    errors.push(`tipo MIME não aceito: ${JSON.stringify(mimeType)}`);
  }
  if (typeof width !== 'number' || typeof height !== 'number' ||
      !Number.isFinite(width) || !Number.isFinite(height)) {
    errors.push('largura/altura da foto ausentes — decodifique a imagem antes de validar');
  } else {
    if (width < MIN_PHOTO_DIMENSION || height < MIN_PHOTO_DIMENSION) {
      errors.push(`foto ${width}x${height}: lado menor que ${MIN_PHOTO_DIMENSION}px — o InsightFace precisa de rosto nítido`);
    }
    const aspect = width / height;
    if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) {
      errors.push(`proporção ${aspect.toFixed(2)} fora do intervalo ${MIN_ASPECT}–${MAX_ASPECT} (foto extrema demais para referência de rosto)`);
    }
  }
  if (buffer) {
    const sniffed = sniffImageType(buffer);
    info.type = sniffed;
    if (!sniffed) {
      errors.push('conteúdo do arquivo não é JPEG, PNG ou WebP (assinatura inválida)');
    } else if (ext && !(EXTENSION_BY_TYPE[sniffed] || []).includes(ext)) {
      errors.push(`extensão ${ext} não bate com o conteúdo ${sniffed}`);
    }
    if (sniffed === 'jpeg') {
      const exif = parseJpegExif(buffer);
      info.orientation = exif.orientation;
      info.hasExif = exif.hasExif;
      info.hasGps = exif.hasGps;
      if (exif.hasGps) errors.push('EXIF contém localização GPS — remova os metadados antes de enviar (privacidade)');
      if (exif.orientation !== null && exif.orientation !== 1) {
        warnings.push(`EXIF orientation=${exif.orientation} — a foto precisa ser normalizada (girada) antes do upload`);
      }
    }
  } else {
    warnings.push('bytes não fornecidos — tipo real e EXIF não conferidos (só metadados declarados)');
  }
  return { ok: errors.length === 0, errors, warnings, info };
}

// ------------------------------------------------- Trava Tripla (3 fotos)
function validateTripleLock(photos) {
  const errors = [];
  const warnings = [];
  const roles = ['front', 'left', 'right'];
  const labels = { front: 'frente', left: 'perfil esquerdo', right: 'perfil direito' };
  const results = {};
  if (!photos || typeof photos !== 'object') {
    return { ok: false, errors: ['fotos da Trava Tripla ausentes'], warnings, roles: results };
  }
  for (const role of roles) {
    const meta = photos[role];
    if (!meta) {
      errors.push(`falta a foto de ${labels[role]} — a Trava Tripla exige as 3`);
      continue;
    }
    const r = validateReferencePhoto(meta);
    results[role] = r;
    for (const e of r.errors) errors.push(`[${labels[role]}] ${e}`);
    for (const w of r.warnings) warnings.push(`[${labels[role]}] ${w}`);
  }
  const present = roles.filter((r) => photos[r]);
  const names = present.map((r) => photos[r].filename);
  if (new Set(names).size !== names.length) {
    errors.push('as 3 fotos têm nomes repetidos — envie 3 arquivos diferentes');
  }
  const signatures = present.map((r) => {
    const m = photos[r];
    return `${m.sizeBytes}|${m.width}x${m.height}`;
  });
  if (new Set(signatures).size !== signatures.length) {
    errors.push('duas ou mais fotos têm o mesmo tamanho e as mesmas dimensões — parecem o mesmo arquivo repetido');
  }
  // O que nenhuma validação automática prova: se as 3 fotos são da mesma
  // pessoa. Isso é conferência humana no Passo 1 do NASH ID.
  warnings.push('validação automática não confirma que as 3 fotos são da mesma pessoa — confira visualmente (NASH ID, Passo 1)');
  return { ok: errors.length === 0, errors, warnings, roles: results };
}

// ---------------------------------------------------------- workflow (grafo)
function isLink(v) {
  return Array.isArray(v) && v.length === 2 &&
    (typeof v[0] === 'string' || typeof v[0] === 'number') &&
    Number.isInteger(v[1]);
}

function validateWorkflow(workflow) {
  const errors = [];
  const warnings = [];
  let links = 0;
  if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow)) {
    return { ok: false, errors: ['workflow deve ser um objeto {id: {class_type, inputs}}'], warnings, stats: { nodes: 0, links: 0 } };
  }
  const ids = Object.keys(workflow);
  if (ids.length === 0) {
    return { ok: false, errors: ['workflow vazio'], warnings, stats: { nodes: 0, links: 0 } };
  }
  for (const id of ids) {
    const node = workflow[id];
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      errors.push(`nó ${id}: deve ser um objeto {class_type, inputs}`);
      continue;
    }
    if (typeof node.class_type !== 'string' || !node.class_type) {
      errors.push(`nó ${id}: class_type ausente`);
      continue;
    }
    if (!(node.class_type in KNOWN_NODES)) {
      errors.push(`nó ${id}: tipo desconhecido ${JSON.stringify(node.class_type)} — não está instalado no notebook (verifique /object_info no teste ao vivo)`);
      continue;
    }
    if (!node.inputs || typeof node.inputs !== 'object' || Array.isArray(node.inputs)) {
      errors.push(`nó ${id} (${node.class_type}): inputs ausente`);
      continue;
    }
    for (const req of REQUIRED_INPUTS[node.class_type] || []) {
      if (!(req in node.inputs) || node.inputs[req] === undefined || node.inputs[req] === null) {
        errors.push(`nó ${id} (${node.class_type}): entrada obrigatória ausente: ${req}`);
      }
    }
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value)) {
        links++;
        const target = String(value[0]);
        const slot = value[1];
        if (!(target in workflow)) {
          errors.push(`nó ${id} (${node.class_type}).${key}: referência para nó inexistente ${JSON.stringify(target)}`);
        } else if (slot < 0) {
          errors.push(`nó ${id} (${node.class_type}).${key}: slot negativo ${slot}`);
        } else {
          const targetType = workflow[target] && workflow[target].class_type;
          const max = targetType && targetType in OUTPUT_COUNT ? OUTPUT_COUNT[targetType] : null;
          if (max !== null && slot >= max) {
            errors.push(`nó ${id} (${node.class_type}).${key}: slot ${slot} fora do intervalo — ${targetType} tem ${max} saída(s)`);
          }
        }
      }
    }
  }
  // Ciclos: um workflow ComfyUI é um DAG; ciclo = erro de construção.
  const adjacency = {};
  for (const id of ids) {
    const node = workflow[id];
    adjacency[id] = [];
    if (node && node.inputs && typeof node.inputs === 'object') {
      for (const value of Object.values(node.inputs)) {
        if (isLink(value) && String(value[0]) in workflow) adjacency[id].push(String(value[0]));
      }
    }
  }
  const state = {}; // 0 = não visitado, 1 = na pilha, 2 = pronto
  const visit = (id, path) => {
    state[id] = 1;
    for (const next of adjacency[id] || []) {
      if (state[next] === 1) {
        errors.push(`ciclo no grafo: ${[...path, id, next].join(' -> ')}`);
        return;
      }
      if (!state[next]) visit(next, [...path, id]);
    }
    state[id] = 2;
  };
  for (const id of ids) if (!state[id]) visit(id, []);
  return { ok: errors.length === 0, errors, warnings, stats: { nodes: ids.length, links } };
}

// ------------------------------------------- montagem do payload p/ o gateway
function _byteLength(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  return Buffer.byteLength(str, 'utf8');
}

/**
 * overrides: { text: {nodeId: texto}, seed: {nodeId: n}, image: {nodeId: nome} }
 * Retorna { payload, bytes }. Lança Error se o workflow ficar inválido ou se
 * o corpo passar de GATEWAY_MAX_REQUEST_BYTES (limite real da célula 6).
 */
function buildPromptPayload(workflow, overrides = {}) {
  const cloned = JSON.parse(JSON.stringify(workflow));
  for (const [id, text] of Object.entries(overrides.text || {})) {
    if (!cloned[id]) throw new Error(`override text: nó inexistente ${id}`);
    cloned[id].inputs.text = text;
  }
  for (const [id, seed] of Object.entries(overrides.seed || {})) {
    if (!cloned[id]) throw new Error(`override seed: nó inexistente ${id}`);
    cloned[id].inputs.seed = seed;
  }
  for (const [id, image] of Object.entries(overrides.image || {})) {
    if (!cloned[id]) throw new Error(`override image: nó inexistente ${id}`);
    cloned[id].inputs.image = image;
  }
  const check = validateWorkflow(cloned);
  if (!check.ok) throw new Error(`workflow inválido após overrides: ${check.errors.join(' | ')}`);
  const payload = JSON.stringify({ prompt: cloned });
  const bytes = _byteLength(payload);
  if (bytes > GATEWAY_MAX_REQUEST_BYTES) {
    throw new Error(`payload com ${bytes} bytes excede o limite do gateway (${GATEWAY_MAX_REQUEST_BYTES} bytes)`);
  }
  return { payload, bytes };
}

module.exports = {
  GATEWAY_MAX_REQUEST_BYTES,
  MAX_PHOTO_BYTES,
  MIN_PHOTO_DIMENSION,
  ALLOWED_MIME_TYPES,
  SAFE_NAME,
  CANONICAL_FILES,
  KNOWN_NODES,
  REQUIRED_INPUTS,
  OUTPUT_COUNT,
  sniffImageType,
  parseJpegExif,
  validateReferencePhoto,
  validateTripleLock,
  validateWorkflow,
  buildPromptPayload,
};
