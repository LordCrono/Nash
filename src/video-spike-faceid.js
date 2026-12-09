/* VIDEO SPIKE — FaceID (Fase 6, K-35: fiação no runtime).
 *
 * O validador + workflows já existiam em video-spike/faceid/ (70/70 testes)
 * mas tinham ZERO referências em src/index.js / src/tool-runtime.js — a
 * fiação era ESPECIFICAÇÃO. Este módulo é a fiação: adapta o validador
 * para os nomes do contrato K-35 e monta a rota
 * POST /api/video-spike/faceid no Worker.
 *
 * - validateFaceIdPhoto(photo) → { valid, errors[] }: foto-checkpoint
 *   (frente + perfis, ver NASH ID) — metadados declarados; os bytes nunca
 *   passam por esta rota (a foto chega ao Colab pelo painel Files +
 *   célula auxiliar, não pelo gateway).
 * - validateFaceIdTripleLock(photos) → { valid, errors[] }: a Trava
 *   Tripla — as 3 fotos; foto sem frente → inválida.
 * - validateWorkflowJson(workflow) → { valid, errors[] }: workflow
 *   ComfyUI (objeto ou string JSON); nó desconhecido → inválido.
 * - buildFaceIdPayload({ photo, prompt, workflow }) → { payload, bytes }
 *   | { error }: valida foto + workflow, injeta o prompt nos nós
 *   CLIPTextEncode positivos e o nome da foto no LoadImage (quando há
 *   um só), e monta o payload do gateway (limite 50.000 bytes).
 *
 * Limite conhecido, preservado: FaceID instalado é SD1.5; não existe nó
 * FaceID para Wan 2.1 T2V — a identidade vem da foto-checkpoint aprovada
 * (NASH ID), não de FaceID direto no Wan.
 */

import {
  validateReferencePhoto,
  validateTripleLock,
  validateWorkflow,
  buildPromptPayload,
  GATEWAY_MAX_REQUEST_BYTES,
} from "../video-spike/faceid/faceid-validate.js";

export const FACEID_ROUTE = "/api/video-spike/faceid";
export const MAX_FACEID_PROMPT_CHARS = 500;

export function validateFaceIdPhoto(photo) {
  const result = validateReferencePhoto(photo);
  return { valid: result.ok, errors: result.errors, warnings: result.warnings, info: result.info };
}

export function validateFaceIdTripleLock(photos) {
  const result = validateTripleLock(photos);
  return { valid: result.ok, errors: result.errors, warnings: result.warnings, roles: result.roles };
}

export function validateWorkflowJson(workflow) {
  let parsed = workflow;
  if (typeof workflow === "string") {
    try {
      parsed = JSON.parse(workflow);
    } catch {
      return { valid: false, errors: ["Workflow inválido: JSON inválido."], warnings: [], stats: { nodes: 0, links: 0 } };
    }
  }
  const result = validateWorkflow(parsed);
  return { valid: result.ok, errors: result.errors, warnings: result.warnings, stats: result.stats };
}

/* Nós CLIPTextEncode positivos: aqueles cuja saída alimenta um input
 * `positive` de outro nó. Sem link positivo, cai no primeiro
 * CLIPTextEncode (o prompt não pode ficar sem destino). */
function positiveTextNodeIds(workflow) {
  const positive = new Set();
  for (const node of Object.values(workflow)) {
    if (!node || typeof node !== "object" || !node.inputs) continue;
    const link = node.inputs.positive;
    if (Array.isArray(link) && (typeof link[0] === "string" || typeof link[0] === "number")) {
      positive.add(String(link[0]));
    }
  }
  const textNodes = Object.entries(workflow)
    .filter(([, node]) => node?.class_type === "CLIPTextEncode")
    .map(([id]) => id);
  const targets = textNodes.filter((id) => positive.has(id));
  return targets.length > 0 ? targets : textNodes.slice(0, 1);
}

export function buildFaceIdPayload({ photo = null, prompt = null, workflow } = {}) {
  if (photo !== null && photo !== undefined) {
    const check = validateFaceIdPhoto(photo);
    if (!check.valid) return { error: `Foto inválida: ${check.errors[0]}` };
  }
  const workflowCheck = validateWorkflowJson(workflow);
  if (!workflowCheck.valid) return { error: `Workflow inválido: ${workflowCheck.errors[0]}` };
  const parsed = typeof workflow === "string" ? JSON.parse(workflow) : workflow;
  if (prompt !== null && prompt !== undefined) {
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_FACEID_PROMPT_CHARS) {
      return { error: `Prompt inválido: use um texto de 1 a ${MAX_FACEID_PROMPT_CHARS} caracteres.` };
    }
  }
  const overrides = { text: {}, image: {} };
  if (prompt) {
    for (const id of positiveTextNodeIds(parsed)) overrides.text[id] = prompt.trim();
  }
  if (photo && typeof photo.filename === "string") {
    const loadImageIds = Object.entries(parsed)
      .filter(([, node]) => node?.class_type === "LoadImage")
      .map(([id]) => id);
    /* Um só LoadImage = a foto-checkpoint aprovada; com 3 (Trava Tripla)
     * cada nó tem seu arquivo próprio e nada é reescrito. */
    if (loadImageIds.length === 1) overrides.image[loadImageIds[0]] = photo.filename;
  }
  try {
    const { payload, bytes } = buildPromptPayload(parsed, overrides);
    return { payload, bytes };
  } catch (error) {
    return { error: error?.message || "Não foi possível montar o payload." };
  }
}

/* Rota pura: POST /api/video-spike/faceid. Returns { status, body }. */
export function handleFaceIdRoute({ method, body = null } = {}) {
  if (method !== "POST") return { status: 405, body: { error: "Método não permitido." } };
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, body: { error: "Corpo inválido." } };
  }
  if (body.action === "validate") {
    const result = {};
    if (body.photo !== undefined) result.photo = validateFaceIdPhoto(body.photo);
    if (body.photos !== undefined) result.tripleLock = validateFaceIdTripleLock(body.photos);
    if (body.workflow !== undefined) result.workflow = validateWorkflowJson(body.workflow);
    if (Object.keys(result).length === 0) {
      return { status: 400, body: { error: "Informe photo, photos ou workflow para validar." } };
    }
    return { status: 200, body: result };
  }
  if (body.action === "payload") {
    const outcome = buildFaceIdPayload({ photo: body.photo ?? null, prompt: body.prompt ?? null, workflow: body.workflow });
    if (outcome.error) return { status: 400, body: { error: outcome.error } };
    return { status: 200, body: { payload: outcome.payload, bytes: outcome.bytes, limitBytes: GATEWAY_MAX_REQUEST_BYTES } };
  }
  return { status: 400, body: { error: "Ação desconhecida: use validate ou payload." } };
}
