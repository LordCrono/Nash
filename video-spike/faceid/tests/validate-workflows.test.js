'use strict';
/**
 * Testes dos workflows ComfyUI desta frente — rodam sem GPU, sem rede.
 * Validam: JSON parseável, grafo (nós conhecidos, links resolvem, sem ciclo),
 * entradas obrigatórias, payload dentro do limite do gateway (50.000 bytes)
 * e as invariantes de cada workflow (Trava Tripla, 9:16, VACE, E2E).
 * Rode: node --test tests/validate-workflows.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GATEWAY_MAX_REQUEST_BYTES,
  SAFE_NAME,
  validateWorkflow,
  buildPromptPayload,
} from '../faceid-validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DIR = path.join(__dirname, '..', 'workflows');
const FILES = [
  'faceid-photo-checkpoint.json',
  'wan2.1-faceid-video.json',
  'wan2.1-faceid-video-9x16.json',
  'wan2.1-faceid-video-vace.json',
  'wan2.1-faceid-e2e.json',
];

// Modelos que a célula 4 do notebook NASH_Colab.ipynb baixa (nomes exatos).
const NOTEBOOK_MODELS = new Set([
  'DreamShaper8_LCM.safetensors',
  'ip-adapter-faceid_sd15.bin',
  'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
  'wan2.1_t2v_1.3B_fp16.safetensors',
  'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  'wan_2.1_vae.safetensors',
  'wan2.1_vace_1.3B_fp16.safetensors',
  'clip_vision_h.safetensors',
  'RealESRGAN_x4plus.pth',
]);

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));
}
function nodesOfType(w, type) {
  return Object.entries(w).filter(([, n]) => n.class_type === type);
}
function loadImageNames(w) {
  return nodesOfType(w, 'LoadImage').map(([, n]) => n.inputs.image);
}

for (const file of FILES) {
  test(`${file}: JSON válido e workflow válido (0 erros)`, () => {
    const w = load(file);
    const r = validateWorkflow(w);
    assert.equal(r.ok, true, `${file}: ${JSON.stringify(r.errors)}`);
    assert.ok(r.stats.nodes >= 5);
    assert.ok(r.stats.links >= 5);
  });

  test(`${file}: payload do gateway dentro de 50.000 bytes`, () => {
    const w = load(file);
    const { bytes } = buildPromptPayload(w);
    assert.ok(bytes <= GATEWAY_MAX_REQUEST_BYTES, `${file}: ${bytes} bytes`);
  });

  test(`${file}: LoadImage só usa nomes seguros p/ o gateway`, () => {
    const w = load(file);
    for (const name of loadImageNames(w)) {
      assert.ok(SAFE_NAME.test(name), `${file}: nome inseguro ${name}`);
    }
  });

  test(`${file}: todos os modelos referenciados existem no notebook`, () => {
    const w = load(file);
    const modelKeys = ['ckpt_name', 'ipadapter_file', 'clip_name', 'unet_name', 'vae_name'];
    for (const [, n] of Object.entries(w)) {
      for (const k of modelKeys) {
        if (typeof n.inputs[k] === 'string') {
          assert.ok(NOTEBOOK_MODELS.has(n.inputs[k]),
            `${file}: modelo ${n.inputs[k]} não é baixado pela célula 4 do notebook`);
        }
      }
    }
  });
}

test('faceid-photo-checkpoint: Trava Tripla — 3 IPAdapterFaceID encadeados', () => {
  const w = load('faceid-photo-checkpoint.json');
  const faceid = nodesOfType(w, 'IPAdapterFaceID');
  assert.equal(faceid.length, 3, 'devem ser exatamente 3 nós IPAdapterFaceID');
  // Cadeia: 8 (frente) <- checkpoint; 9 (esq) <- 8; 10 (dir) <- 9.
  const byId = Object.fromEntries(faceid);
  assert.deepEqual(byId['8'].inputs.model, ['1', 0]);
  assert.deepEqual(byId['9'].inputs.model, ['8', 0]);
  assert.deepEqual(byId['10'].inputs.model, ['9', 0]);
  assert.deepEqual(byId['8'].inputs.image, ['5', 0]); // frente
  assert.deepEqual(byId['9'].inputs.image, ['6', 0]); // perfil esquerdo
  assert.deepEqual(byId['10'].inputs.image, ['7', 0]); // perfil direito
  // Pesos: frente mais forte, perfis complementam (não dominam).
  assert.equal(byId['8'].inputs.weight, 0.8);
  assert.equal(byId['9'].inputs.weight, 0.6);
  assert.equal(byId['10'].inputs.weight, 0.6);
  // Todos usam o mesmo loader FaceID + InsightFace + CLIP-ViT-H.
  for (const [, n] of faceid) {
    assert.deepEqual(n.inputs.ipadapter, ['2', 0]);
    assert.deepEqual(n.inputs.insightface, ['3', 0]);
    assert.deepEqual(n.inputs.clip_vision, ['4', 0]);
    assert.equal(n.inputs.weight_type, 'linear');
    assert.equal(n.inputs.combine_embeds, 'concat');
  }
  // KSampler usa o modelo com as 3 travas e o perfil LCM provado (célula 9).
  const sampler = w['14'].inputs;
  assert.deepEqual(sampler.model, ['10', 0]);
  assert.equal(sampler.steps, 4);
  assert.equal(sampler.cfg, 1.5);
  assert.equal(sampler.sampler_name, 'lcm');
  assert.equal(w['16'].inputs.filename_prefix, 'NASH_FACEID_CHECKPOINT');
  // Fotos canônicas da Trava Tripla.
  assert.deepEqual(loadImageNames(w), ['faceid_front.jpg', 'faceid_left.jpg', 'faceid_right.jpg']);
});

test('faceid-photo-checkpoint: prompt NÃO descreve o rosto (NASH ID §4)', () => {
  const w = load('faceid-photo-checkpoint.json');
  const prompt = w['11'].inputs.text.toLowerCase();
  assert.ok(!prompt.includes('curly'), 'o rosto não se descreve em texto');
  assert.ok(!prompt.includes('brown eyes'), 'o rosto não se descreve em texto');
  assert.ok(prompt.includes('reference photos'), 'o prompt remete às fotos de referência');
});

test('wan2.1-faceid-video: I2V a partir da foto aprovada, parâmetros da célula 10', () => {
  const w = load('wan2.1-faceid-video.json');
  const i2v = nodesOfType(w, 'WanImageToVideo');
  assert.equal(i2v.length, 1);
  const [, n] = i2v[0];
  assert.equal(n.inputs.width, 832);
  assert.equal(n.inputs.height, 480);
  assert.equal(n.inputs.length, 33); // 33 frames @ 16 fps ≈ 2 s (clipe Spike)
  assert.deepEqual(n.inputs.start_image, ['40', 0]);
  assert.deepEqual(n.inputs.ref_pad_image, ['40', 0]); // âncora de identidade
  assert.deepEqual(n.inputs.clip_vision_output, ['42', 0]);
  assert.equal(w['40'].inputs.image, 'NASH_FACEID_CHECKPOINT_approved.png');
  // CLIP vision do quadro aprovado usa clip_vision_h (baixado p/ VACE, célula 4).
  assert.equal(w['41'].inputs.clip_name, 'clip_vision_h.safetensors');
  assert.deepEqual(w['42'].inputs.image, ['40', 0]);
  // Amostragem idêntica à célula 10 (Wan T2V provado no Colab).
  const sampler = w['3'].inputs;
  assert.equal(sampler.steps, 30);
  assert.equal(sampler.cfg, 6);
  assert.equal(sampler.sampler_name, 'uni_pc');
  assert.equal(sampler.scheduler, 'simple');
  assert.deepEqual(sampler.positive, ['43', 0]);
  assert.deepEqual(sampler.negative, ['43', 1]);
  assert.deepEqual(sampler.latent_image, ['43', 2]);
  assert.equal(w['48'].inputs.shift, 8);
  assert.equal(w['49'].inputs.fps, 16);
  assert.equal(w['50'].inputs.filename_prefix, 'video/NASH_FACEID');
  // O prompt de vídeo NÃO pede andar (NASH ID Pilar 3 — Movimento Mínimo).
  assert.match(w['6'].inputs.text, /stands still/);
  assert.ok(!/walk|run towards/i.test(w['6'].inputs.text), 'nada de andar p/ a câmera');
});

test('wan2.1-faceid-video-9x16: variante vertical 480x832', () => {
  const w = load('wan2.1-faceid-video-9x16.json');
  const [, n] = nodesOfType(w, 'WanImageToVideo')[0];
  assert.equal(n.inputs.width, 480);
  assert.equal(n.inputs.height, 832);
  assert.equal(n.inputs.length, 33);
  assert.ok(Math.abs(n.inputs.width / n.inputs.height - 9 / 16) < 0.02, 'perfil 9:16');
  assert.equal(w['50'].inputs.filename_prefix, 'video/NASH_FACEID_9x16');
  // Mesma foto aprovada, mesmos parâmetros de amostragem da versão paisagem.
  const base = load('wan2.1-faceid-video.json');
  assert.deepEqual(w['3'].inputs.steps, base['3'].inputs.steps);
  assert.deepEqual(w['3'].inputs.cfg, base['3'].inputs.cfg);
  assert.deepEqual(w['40'].inputs, base['40'].inputs);
});

test('wan2.1-faceid-video-vace: variante VACE com TrimVideoLatent', () => {
  const w = load('wan2.1-faceid-video-vace.json');
  assert.equal(nodesOfType(w, 'WanVaceToVideo').length, 1);
  assert.equal(nodesOfType(w, 'WanImageToVideo').length, 0);
  const [, vace] = nodesOfType(w, 'WanVaceToVideo')[0];
  assert.equal(vace.inputs.strength, 1.0);
  assert.deepEqual(vace.inputs.reference_image, ['40', 0]);
  assert.equal(w['37'].inputs.unet_name, 'wan2.1_vace_1.3B_fp16.safetensors');
  // A foto de referência ocupa 1 quadro latente no início — descartado após amostrar.
  assert.equal(w['45'].inputs.trim_amount, 1);
  assert.deepEqual(w['45'].inputs.samples, ['3', 0]);
  assert.deepEqual(w['8'].inputs.samples, ['45', 0]);
  assert.equal(w['50'].inputs.filename_prefix, 'video/NASH_FACEID_VACE');
});

test('wan2.1-faceid-e2e: foto FaceID alimenta o vídeo no mesmo grafo', () => {
  const w = load('wan2.1-faceid-e2e.json');
  assert.equal(nodesOfType(w, 'IPAdapterFaceID').length, 3);
  assert.equal(nodesOfType(w, 'WanImageToVideo').length, 1);
  const [, i2v] = nodesOfType(w, 'WanImageToVideo')[0];
  // O start_image é a foto decodificada da Etapa A (nó 15), não um LoadImage.
  assert.deepEqual(i2v.inputs.start_image, ['15', 0]);
  assert.deepEqual(i2v.inputs.ref_pad_image, ['15', 0]);
  assert.deepEqual(w['42'].inputs.image, ['15', 0]);
  assert.equal(w['27'].inputs.filename_prefix, 'video/NASH_FACEID_E2E');
  // A Etapa A ainda salva a foto do checkpoint (para conferência posterior).
  assert.equal(w['16'].inputs.filename_prefix, 'NASH_FACEID_CHECKPOINT');
});

test('nenhum workflow aplica FaceID direto no modelo Wan (não existe esse nó)', () => {
  for (const file of FILES) {
    const w = load(file);
    for (const [, n] of Object.entries(w)) {
      if (n.class_type === 'IPAdapterFaceID') {
        // O modelo do FaceID é sempre o checkpoint SD1.5 (nó 1), nunca o Wan.
        assert.notEqual(n.inputs.model[0], '37', `${file}: FaceID aplicado ao Wan`);
      }
      assert.ok(!/wan/i.test(n.class_type) || n.class_type.startsWith('Wan'),
        `${file}: ${n.class_type}`);
    }
  }
});
