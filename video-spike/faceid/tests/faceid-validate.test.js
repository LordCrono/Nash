'use strict';
/**
 * Testes do módulo faceid-validate.js — rodam sem GPU, sem rede, sem Colab.
 * Rode: node --test tests/faceid-validate.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GATEWAY_MAX_REQUEST_BYTES,
  MAX_PHOTO_BYTES,
  CANONICAL_FILES,
  KNOWN_NODES,
  sniffImageType,
  parseJpegExif,
  validateReferencePhoto,
  validateTripleLock,
  validateWorkflow,
  buildPromptPayload,
} = require('../faceid-validate.js');

// ---------------------------------------------------------- JPEG sintético
// Monta um JPEG mínimo: SOI + APP1/EXIF (TIFF little-endian) + EOI.
// orientation: valor da tag 0x0112 (null = sem tag). gps: inclui tag 0x8825.
function craftJpeg({ orientation = null, gps = false } = {}) {
  const entries = [];
  if (orientation !== null) {
    const e = Buffer.alloc(12);
    e.writeUInt16LE(0x0112, 0); // tag Orientation
    e.writeUInt16LE(3, 2); // type SHORT
    e.writeUInt32LE(1, 4); // count
    e.writeUInt16LE(orientation, 8);
    entries.push(e);
  }
  if (gps) {
    const e = Buffer.alloc(12);
    e.writeUInt16LE(0x8825, 0); // tag GPSInfo
    e.writeUInt16LE(4, 2); // type LONG
    e.writeUInt32LE(1, 4);
    e.writeUInt32LE(38, 8); // offset qualquer p/ o IFD GPS
    entries.push(e);
  }
  const ifd = Buffer.alloc(2 + entries.length * 12 + 4);
  ifd.writeUInt16LE(entries.length, 0);
  entries.forEach((e, i) => e.copy(ifd, 2 + i * 12));
  const tiff = Buffer.concat([
    Buffer.from('II*\x00', 'latin1'),
    Buffer.from([8, 0, 0, 0]),
    ifd,
  ]);
  const app1Data = Buffer.concat([Buffer.from('Exif\x00\x00', 'latin1'), tiff]);
  const app1 = Buffer.alloc(4 + app1Data.length);
  app1[0] = 0xff; app1[1] = 0xe1;
  app1.writeUInt16BE(app1Data.length + 2, 2);
  app1Data.copy(app1, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xd9])]);
}

function pngBuffer() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
}
function webpBuffer() {
  const b = Buffer.alloc(12);
  b.write('RIFF', 0); b.writeUInt32LE(4, 4); b.write('WEBP', 8);
  return b;
}
function validMeta(overrides = {}) {
  return {
    filename: 'faceid_front.jpg',
    sizeBytes: 500_000,
    mimeType: 'image/jpeg',
    width: 1024,
    height: 1280,
    buffer: craftJpeg(),
    ...overrides,
  };
}

// ------------------------------------------------------------- sniff + EXIF
test('sniffImageType identifica JPEG, PNG e WebP pela assinatura', () => {
  assert.equal(sniffImageType(craftJpeg()), 'jpeg');
  assert.equal(sniffImageType(pngBuffer()), 'png');
  assert.equal(sniffImageType(webpBuffer()), 'webp');
  assert.equal(sniffImageType(Buffer.from('não é imagem........')), null);
  assert.equal(sniffImageType(Buffer.alloc(0)), null);
  assert.equal(sniffImageType(null), null);
});

test('parseJpegExif: sem EXIF retorna tudo vazio', () => {
  const r = parseJpegExif(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.deepEqual(r, { hasExif: false, orientation: null, hasGps: false });
});

test('parseJpegExif: lê orientation e detecta GPS', () => {
  assert.deepEqual(parseJpegExif(craftJpeg({ orientation: 6 })), {
    hasExif: true, orientation: 6, hasGps: false,
  });
  assert.deepEqual(parseJpegExif(craftJpeg({ orientation: 1, gps: true })), {
    hasExif: true, orientation: 1, hasGps: true,
  });
  assert.deepEqual(parseJpegExif(craftJpeg({ gps: true })), {
    hasExif: true, orientation: null, hasGps: true,
  });
});

// ------------------------------------------------------- foto de referência
test('validateReferencePhoto: foto válida passa (com aviso de bytes? não)', () => {
  const r = validateReferencePhoto(validMeta());
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.errors, []);
});

test('validateReferencePhoto: GPS no EXIF é erro (privacidade)', () => {
  const r = validateReferencePhoto(validMeta({ buffer: craftJpeg({ gps: true }) }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /GPS/);
});

test('validateReferencePhoto: orientation diferente de 1 é aviso, não erro', () => {
  const r = validateReferencePhoto(validMeta({ buffer: craftJpeg({ orientation: 6 }) }));
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /orientation=6/);
});

test('validateReferencePhoto: arquivo acima de 10 MB é erro', () => {
  const r = validateReferencePhoto(validMeta({ sizeBytes: MAX_PHOTO_BYTES + 1 }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /10 MB/);
});

test('validateReferencePhoto: lado menor que 512px é erro', () => {
  const r = validateReferencePhoto(validMeta({ width: 400, height: 600 }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /512px/);
});

test('validateReferencePhoto: proporção extrema é erro', () => {
  const r = validateReferencePhoto(validMeta({ width: 3000, height: 512 }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /proporção/);
});

test('validateReferencePhoto: extensão que não bate com o conteúdo é erro', () => {
  const r = validateReferencePhoto(validMeta({ filename: 'foto.png' }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /não bate com o conteúdo/);
});

test('validateReferencePhoto: nome com barra é inválido (path traversal)', () => {
  const r = validateReferencePhoto(validMeta({ filename: '../etc/passwd.jpg' }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /nome de arquivo inválido/);
});

test('validateReferencePhoto: PNG e WebP válidos passam', () => {
  const png = validateReferencePhoto({
    filename: 'foto.png', sizeBytes: 800_000, mimeType: 'image/png',
    width: 900, height: 900, buffer: pngBuffer(),
  });
  assert.equal(png.ok, true, JSON.stringify(png.errors));
  const webp = validateReferencePhoto({
    filename: 'foto.webp', sizeBytes: 700_000, mimeType: 'image/webp',
    width: 900, height: 1200, buffer: webpBuffer(),
  });
  assert.equal(webp.ok, true, JSON.stringify(webp.errors));
});

test('validateReferencePhoto: sem bytes, avisa que EXIF não foi conferido', () => {
  const { buffer, ...noBuffer } = validMeta();
  const r = validateReferencePhoto(noBuffer);
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /EXIF não conferidos/);
});

// ------------------------------------------------------------- Trava Tripla
test('validateTripleLock: 3 fotos distintas passam (com aviso de mesma pessoa)', () => {
  const r = validateTripleLock({
    front: validMeta(),
    left: validMeta({ filename: 'faceid_left.jpg', sizeBytes: 480_000, width: 1000, height: 1250 }),
    right: validMeta({ filename: 'faceid_right.jpg', sizeBytes: 520_000, width: 1100, height: 1300 }),
  });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.match(r.warnings.join(' '), /mesma pessoa/);
});

test('validateTripleLock: falta uma foto é erro', () => {
  const r = validateTripleLock({ front: validMeta(), left: validMeta({ filename: 'faceid_left.jpg' }) });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /perfil direito/);
});

test('validateTripleLock: mesmo arquivo repetido é erro', () => {
  const r = validateTripleLock({
    front: validMeta(),
    left: validMeta(),
    right: validMeta({ filename: 'faceid_right.jpg' }),
  });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /mesmo arquivo repetido|nomes repetidos/);
});

// ------------------------------------------------------------------ workflow
function miniWorkflow() {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'DreamShaper8_LCM.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'oi', clip: ['1', 1] } },
    3: { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
    4: { class_type: 'KSampler', inputs: { seed: 1, steps: 4, cfg: 1.5, sampler_name: 'lcm', scheduler: 'normal', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['2', 0], latent_image: ['3', 0] } },
    5: { class_type: 'VAEDecode', inputs: { samples: ['4', 0], vae: ['1', 2] } },
    6: { class_type: 'SaveImage', inputs: { filename_prefix: 'TEST', images: ['5', 0] } },
  };
}

test('validateWorkflow: workflow mínimo válido passa', () => {
  const r = validateWorkflow(miniWorkflow());
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.stats.nodes, 6);
  assert.equal(r.stats.links, 8);
});

test('validateWorkflow: nó desconhecido é erro', () => {
  const w = miniWorkflow();
  w[7] = { class_type: 'IPAdapterFaceIDOnWan', inputs: {} };
  const r = validateWorkflow(w);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /desconhecido/);
});

test('validateWorkflow: referência para nó inexistente é erro', () => {
  const w = miniWorkflow();
  w[2].inputs.clip = ['99', 1];
  const r = validateWorkflow(w);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /inexistente/);
});

test('validateWorkflow: slot fora do intervalo é erro', () => {
  const w = miniWorkflow();
  w[5].inputs.vae = ['1', 5]; // CheckpointLoaderSimple tem 3 saídas (0,1,2)
  const r = validateWorkflow(w);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /slot 5 fora do intervalo/);
});

test('validateWorkflow: entrada obrigatória ausente é erro', () => {
  const w = miniWorkflow();
  delete w[4].inputs.sampler_name;
  const r = validateWorkflow(w);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /sampler_name/);
});

test('validateWorkflow: ciclo no grafo é erro', () => {
  const w = {
    1: { class_type: 'WanImageToVideo', inputs: { positive: ['2', 0], negative: ['2', 1], vae: 'x', width: 832, height: 480, length: 33, batch_size: 1 } },
    2: { class_type: 'WanImageToVideo', inputs: { positive: ['1', 0], negative: ['1', 1], vae: 'x', width: 832, height: 480, length: 33, batch_size: 1 } },
  };
  const r = validateWorkflow(w);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /ciclo/);
});

test('validateWorkflow: workflow vazio e tipo errado são erros', () => {
  assert.equal(validateWorkflow({}).ok, false);
  assert.equal(validateWorkflow(null).ok, false);
  assert.equal(validateWorkflow([]).ok, false);
});

// -------------------------------------------------------------------- payload
test('buildPromptPayload: monta payload dentro do limite do gateway', () => {
  const { payload, bytes } = buildPromptPayload(miniWorkflow());
  assert.ok(bytes <= GATEWAY_MAX_REQUEST_BYTES, `${bytes} > ${GATEWAY_MAX_REQUEST_BYTES}`);
  assert.equal(JSON.parse(payload).prompt['2'].inputs.text, 'oi');
});

test('buildPromptPayload: overrides de texto, seed e imagem funcionam', () => {
  const w = miniWorkflow();
  w[7] = { class_type: 'LoadImage', inputs: { image: 'a.jpg' } };
  const { payload } = buildPromptPayload(w, {
    text: { 2: 'novo prompt' },
    seed: { 4: 42 },
    image: { 7: 'b.jpg' },
  });
  const prompt = JSON.parse(payload).prompt;
  assert.equal(prompt['2'].inputs.text, 'novo prompt');
  assert.equal(prompt['4'].inputs.seed, 42);
  assert.equal(prompt['7'].inputs.image, 'b.jpg');
});

test('buildPromptPayload: prompt gigante acima de 50.000 bytes é rejeitado', () => {
  assert.throws(
    () => buildPromptPayload(miniWorkflow(), { text: { 2: 'x'.repeat(60_000) } }),
    /excede o limite do gateway/,
  );
});

test('buildPromptPayload: override em nó inexistente é erro', () => {
  assert.throws(() => buildPromptPayload(miniWorkflow(), { seed: { 99: 1 } }), /inexistente/);
});

// ------------------------------------------------------------- allowlist real
test('KNOWN_NODES contém todos os nós que os workflows desta frente usam', () => {
  const used = [
    'CheckpointLoaderSimple', 'IPAdapterModelLoader', 'IPAdapterInsightFaceLoader',
    'CLIPVisionLoader', 'LoadImage', 'IPAdapterFaceID', 'CLIPTextEncode',
    'EmptyLatentImage', 'KSampler', 'VAEDecode', 'SaveImage', 'UNETLoader',
    'CLIPLoader', 'VAELoader', 'CLIPVisionEncode', 'WanImageToVideo',
    'ModelSamplingSD3', 'CreateVideo', 'SaveVideo', 'WanVaceToVideo', 'TrimVideoLatent',
  ];
  for (const n of used) assert.ok(n in KNOWN_NODES, `falta ${n} no allowlist`);
  // E NÃO contém o nó que seria a tentação: FaceID direto no Wan não existe.
  assert.ok(!('IPAdapterFaceIDOnWan' in KNOWN_NODES));
  assert.ok(!('IPAdapterFaceIDWan' in KNOWN_NODES));
});

test('CANONICAL_FILES: nomes canônicos passam no SAFE_NAME do gateway', () => {
  const { SAFE_NAME } = require('../faceid-validate.js');
  for (const name of Object.values(CANONICAL_FILES)) {
    assert.ok(SAFE_NAME.test(name), name);
  }
});
