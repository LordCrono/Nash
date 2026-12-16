// LoreMotion manual assistida: prompt pronto, link oficial,
// importar MP4 com registro local — sem API/scraping fingido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const lore = require(path.join(root, 'nash-loremotion.js'));

test('LoreMotion: aba Vídeo ativa com painel honesto no Studios', () => {
  assert.doesNotMatch(html, /data-studio-tab="video"[^>]*disabled/);
  assert.match(html, /id="video-studio"/);
  assert.match(html, /manual assistido/);
  assert.match(html, /não tem API nem MCP lançados/);
  assert.match(html, /modelo gratuito/);
  assert.match(html, /fora da regra R\$0/);
  // cartão da Home também abre o fluxo
  assert.match(html, /data-mission="criar-video"(?![^>]*disabled)/);
});

test('LoreMotion: link oficial externo seguro, sem automação da conta', () => {
  assert.equal(lore.SITE_URL, 'https://www.loremotion.com/');
  assert.match(html, /href="https:\/\/www\.loremotion\.com\/"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  const js = fs.readFileSync(path.join(root, 'nash-loremotion.js'), 'utf8');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|api\.loremotion/);
});

test('LoreMotion: prompts prontos e montagem com direção/formato', () => {
  assert.equal(lore.PRESETS.length, 4);
  for (const p of lore.PRESETS) {
    assert.match(html, new RegExp(`data-lore-preset="${p.id}"`), p.id);
    assert.match(p.prompt, /9:16/);
  }
  const built = lore.buildPrompt({
    idea: '  trap artist on a rooftop. ', type: 'clipe', format: 'vertical'
  });
  assert.match(built, /^trap artist on a rooftop, cinematic music video/);
  assert.match(built, /vertical 9:16$/);
  assert.equal(lore.buildPrompt({ idea: '   ' }), '');
  assert.match(
    lore.buildPrompt({ idea: 'loja de roupa', type: 'produto', format: 'paisagem' }),
    /widescreen 16:9$/);
});

test('LoreMotion: importar valida vídeo e registra só metadados', () => {
  assert.match(html, /id="lore-file"[^>]*accept="video\/\*/);
  assert.match(html, /id="lore-preview"[^>]*controls/);
  assert.equal(lore.validateVideoFile({ name: 'a.mp4', type: 'video/mp4', size: 10 }).ok, true);
  assert.equal(lore.validateVideoFile({ name: 'a.txt', type: 'text/plain', size: 10 }).ok, false);
  assert.equal(lore.validateVideoFile({ name: 'a.mp4', type: 'video/mp4', size: 0 }).ok, false);
  assert.equal(lore.validateVideoFile(null).ok, false);
  let list = [];
  for (let i = 0; i < 25; i++) {
    list = lore.recordImport(list, { name: `v${i}.mp4`, size: 1024, prompt: 'x' });
  }
  assert.equal(list.length, 20);
  assert.equal(list[0].name, 'v24.mp4');
  assert.equal(lore.formatBytes(1536), '1,5 KB');
  assert.equal(lore.formatBytes(2 * 1024 * 1024), '2,0 MB');
});

test('LoreMotion: script no shell offline e aba alterna painéis', () => {
  assert.match(html, /<script src="nash-loremotion\.js"><\/script>/);
  assert.equal((sw.match(/nash-loremotion\.js/g) || []).length, 2);
  assert.match(html, /video\.hidden = tab !== "video"/);
});
