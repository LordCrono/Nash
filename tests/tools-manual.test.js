// Ferramentas manuais assistidas no Studios: links oficiais,
// prompt pronto, importar resultado — sem API/scraping fingido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const tools = require(path.join(root, 'nash-tools-manual.js'));

const EXPECTED = {
  snapgen: 'https://snapgen.ai/',
  wan: 'https://wan.video/',
  'meta-ai': 'https://www.meta.ai/',
  vibes: 'https://www.meta.ai/vibes',
  'music-fx': 'https://aitestkitchen.withgoogle.com/tools/music-fx',
  speechma: 'https://speechma.com/',
  edits: 'https://edits.instagram.com/',
  'ms-designer': 'https://designer.microsoft.com/',
  viralux: 'https://apps.apple.com/app/id6759961492',
  wispr: 'https://wisprflow.ai/',
  'nano-banana': 'https://gemini.google.com/',
  syntx: 'https://syntx.ai/pt-BR/tools',
  midjourney: 'https://www.midjourney.com/',
  comfyart: 'https://github.com/jtydhr88/ComfyArt',
  creativefield: 'https://creativefield.app/',
  ponytail: 'https://github.com/DietrichGebert/ponytail',
  gstack: 'https://github.com/garrytan/gstack',
  'claude-code-setup': 'https://github.com/anthropics/claude-plugins-official',
  superpowers: 'https://github.com/anthropics/claude-plugins-official',
  'arena-multi-modelo': 'https://github.com/elder-plinius/G0DM0D3'
};

test('Ferramentas: aba ativa com painel honesto no Studios', () => {
  assert.doesNotMatch(html, /data-studio-tab="ferramentas"[^>]*disabled/);
  assert.match(html, /id="tools-studio"/);
  assert.match(html, /não são agentes do Nash/);
  assert.match(html, /sem scraping/);
  assert.match(html, /R\$0/);
  assert.match(html, /tools\.hidden = tab !== "ferramentas"/);
  for (const name of ['SnapGen', 'Wan AI', 'Meta AI', 'Music FX',
    'Vibes', 'Speechma', 'Edits', 'MS Designer', 'Viralux', 'Wispr Flow',
    'Nano Banana', 'Syntx AI', 'Midjourney']) {
    assert.match(html, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), name);
  }
});

test('Ferramentas: 20 ferramentas com link oficial https e aviso honesto', () => {
  assert.equal(tools.TOOLS.length, 20);
  for (const tool of tools.TOOLS) {
    assert.equal(tool.url, EXPECTED[tool.id], tool.id);
    assert.match(tool.url, /^https:\/\//, tool.id);
    assert.ok(tool.name && tool.category && tool.note && tool.preset, tool.id);
    assert.ok(tool.kinds.length >= 1, tool.id);
  }
  // pagas avisam R$0; Edits protege a sessão da conta invadida
  for (const id of ['snapgen', 'viralux', 'midjourney', 'nano-banana', 'syntx']) {
    assert.match(tools.toolById(id).note, /R\$0|paga|paywall/, id);
  }
  assert.match(tools.toolById('edits').note, /riot_havoc_smoky/);
  // plugins de código: grátis, mas exigem Claude Code pago + computador
  for (const id of ['ponytail', 'gstack', 'claude-code-setup', 'superpowers']) {
    assert.match(tools.toolById(id).note, /Claude Code/, id);
    assert.match(tools.toolById(id).note, /R\$0/, id);
    assert.match(tools.toolById(id).note, /não assine/, id);
  }
  assert.match(tools.toolById('gstack').note, /NÃO rode setup sem auditoria/);
  assert.match(tools.toolById('superpowers').note, /MAIS tokens/);
  // arena: princípio legítimo do G0DM0D3, jailbreak recusado no cartão
  assert.match(tools.toolById('arena-multi-modelo').note, /jailbreak/);
  assert.match(tools.toolById('arena-multi-modelo').note, /NÃO instala/);
  assert.match(tools.toolById('arena-multi-modelo').note, /R\$0/);
  assert.match(tools.toolById('arena-multi-modelo').preset, /broadcast/);
  const js = fs.readFileSync(path.join(root, 'nash-tools-manual.js'), 'utf8');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest/);
  assert.match(js, /rel = "noopener noreferrer"/);
  assert.match(html, /id="tools-open"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
});

test('Ferramentas: prompt pronto e montagem por tipo', () => {
  for (const tool of tools.TOOLS) {
    assert.ok(tool.preset.length > 20, tool.id);
  }
  assert.match(tools.buildPrompt('wan', '  gothic girl in neon street. '),
    /gothic girl in neon street, cinematic lighting.*vertical 9:16$/);
  assert.match(tools.buildPrompt('music-fx', 'dark trap loop'),
    /clean mix, strong low end, loopable$/);
  assert.equal(tools.buildPrompt('wispr', 'ditar ideia'), 'ditar ideia');
  assert.equal(tools.buildPrompt('wan', '   '), '');
  assert.equal(tools.buildPrompt('inexistente', 'x'), '');
});

test('Ferramentas: importar valida tipo por ferramenta e registra metadados', () => {
  const wan = tools.toolById('wan');
  const speechma = tools.toolById('speechma');
  const wispr = tools.toolById('wispr');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp4', type: 'video/mp4', size: 10 }).kind, 'video');
  assert.equal(tools.validateImport(wan,
    { name: 'a.png', type: 'image/png', size: 10 }).kind, 'image');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp3', type: 'audio/mpeg', size: 10 }).ok, false);
  assert.equal(tools.validateImport(speechma,
    { name: 'voz.mp3', type: 'audio/mpeg', size: 10 }).kind, 'audio');
  assert.equal(tools.validateImport(wispr,
    { name: 'letra.txt', type: 'text/plain', size: 10 }).kind, 'text');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp4', type: 'video/mp4', size: 0 }).ok, false);
  assert.equal(tools.validateImport(wan, null).ok, false);
  assert.match(tools.acceptFor(wan), /video\/\*/);
  assert.match(html, /id="tools-file"/);
  let list = [];
  for (let i = 0; i < 35; i++) {
    list = tools.recordImport(list,
      { tool: 'wan', kind: 'video', name: `v${i}.mp4`, size: 1024, prompt: 'x' });
  }
  assert.equal(list.length, 30);
  assert.equal(list[0].name, 'v34.mp4');
  assert.equal(list[0].tool, 'wan');
});

test('Ferramentas: script no shell offline', () => {
  assert.match(html, /<script src="nash-tools-manual\.js"><\/script>/);
  assert.equal((sw.match(/nash-tools-manual\.js/g) || []).length, 2);
});
