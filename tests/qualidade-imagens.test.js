// Regressões 2.0.6: qualidade de imagem dentro do gratuito.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function storage() {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
function loadBatch() {
  global.localStorage = storage();
  const full = path.join(root, 'nash-batch.js');
  delete require.cache[require.resolve(full)];
  return require(full);
}
const okRes = () => ({ ok: true, status: 200, headers: { get: () => null },
  blob: async () => ({ size: 999, type: 'image/jpeg' }) });

test('qualidade: padrão retrato 4:5 + foto, seletores válidos e fallback', () => {
  const b = loadBatch();
  assert.deepEqual(
    (({ style, format, width, height }) => ({ style, format, width, height }))(b.normalizeQuality()),
    { style: 'foto', format: 'retrato', width: 832, height: 1040 });
  assert.equal(b.normalizeQuality({ format: 'story' }).height, 1280);
  assert.equal(b.normalizeQuality({ style: 'x', format: 'y' }).style, 'foto');
  assert.equal(b.normalizeQuality({ style: 'cru' }).artDirection, false);
});

test('direção de arte transparente, sem duplicar e desligável', () => {
  const b = loadBatch();
  const out = b.applyArtDirection('gothic girl portrait', { style: 'cinema' });
  assert.match(out, /gothic girl portrait, cinematic film still/);
  assert.equal(b.applyArtDirection(out, { style: 'cinema' }), out);
  assert.equal(b.applyArtDirection('gothic girl', { style: 'cru' }), 'gothic girl');
  assert.equal(b.applyArtDirection('gothic girl', { artDirection: false }), 'gothic girl');
});

test('buildUrl anônimo e com chave: formato, enhance, negative, private', () => {
  const b = loadBatch();
  const item = { prompt: 'farol', seed: 3, style: 'arte', format: 'paisagem' };
  const anon = b.buildUrl(item, false);
  assert.match(anon, /width=1280&height=720/);
  assert.match(anon, /enhance=true/);
  assert.match(anon, /private=true/);
  assert.match(anon, /negative_prompt=blurry/);
  const key = b.buildUrl(item, true);
  assert.match(key, /gen\.pollinations\.ai\/image\/farol\?model=black-forest-labs\/flux\.1-schnell/);
  assert.match(key, /negative_prompt=/);
  assert.match(key, /nologo=true/);
});

test('expandPrompts carrega qualidade e fila grava metadados + prompt final', async () => {
  const b = loadBatch();
  let clock = 0; const urls = [];
  const q = b.createQueue({ now: () => clock, sleep: async (ms) => { clock += ms; },
    getKey: () => null, fetchImpl: async (u) => { urls.push(u); return okRes(); } });
  q.startNewBatch(b.expandPrompts('garota gótica x2', 1, 10,
    { style: 'cinema', format: 'retrato' }));
  await q.run();
  const [a] = q.items();
  assert.equal(a.status, 'done');
  assert.match(a.finalPrompt, /cinematic film still/);
  assert.equal(a.modelUsed, 'flux/sana (anônimo)');
  assert.equal(a.width, 832);
  assert.ok(urls.every((u) => u.includes('enhance=true')));
  // melhor-de-N: marcar e persistir
  assert.equal(q.toggleFavorite(a.id), true);
  const saved = JSON.parse(global.localStorage.getItem(b.STORAGE_KEY));
  assert.equal(saved.items[0].favorite, true);
  assert.equal(saved.items[0].style, 'cinema');
});

test('identidade não recebe sufixo de estilo', async () => {
  const b = loadBatch();
  let clock = 0;
  const q = b.createQueue({ now: () => clock, sleep: async (ms) => { clock += ms; },
    getKey: () => null, fetchImpl: async () => okRes() });
  q.enqueue([{ prompt: 'Nash sorrindo', seed: 1, style: 'cinema',
    effectivePrompt: 'Nash smiling, black curly mullet',
    translationNote: 'mapa de identidade (NASH ID) no prompt' }]);
  await q.run();
  assert.equal(q.items()[0].finalPrompt, 'Nash smiling, black curly mullet');
});

test('UI 2.5.0: seletores nos dois painéis, galeria com metadados e estrela', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  for (const id of ['mission-style', 'mission-format', 'batch-style', 'batch-format']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /2\.11\.0/);
  assert.match(app, /toggleFavorite/);
  assert.match(app, /modelUsed/);
  assert.match(app, /nash:image-quality:v1/);
  assert.equal(fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(), '2.11.0');
});
