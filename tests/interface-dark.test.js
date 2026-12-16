// NASH DARK 2.1: regressões da nova interface e do ícone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

test('paleta UI Ω: fundo roxo profundo + roxo/azul/rosa, sem verde dominante', () => {
  assert.match(css, /--nash-bg:\s*#07040f/);
  assert.match(css, /--background:\s*var\(--nash-bg\)/);
  assert.match(css, /--nash-secondary:\s*#38bdf8/);
  assert.match(css, /--nash-micro:\s*#f472b6/);
  assert.doesNotMatch(css, /#22e584|#7dffb8/);
  assert.match(css, /--nash-primary:\s*#a855f7/);
  assert.doesNotMatch(css, /#a78bfa|#7256b5|#27203e|#342752/);
  assert.match(html, /theme-color" content="#07040f"/);
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(m.theme_color, '#07040f');
  assert.equal(m.background_color, '#07040f');
});

test('navegação inferior: 5 telas reais com deep-link por hash', () => {
  assert.match(html, /class="bottom-nav"/);
  for (const tela of ['home', 'chat', 'missoes', 'studios', 'memoria']) {
    assert.match(html, new RegExp(`href="#${tela}"`), tela);
    assert.match(html, new RegExp(`data-(nav|room-tab)="${tela}"`), tela);
    assert.match(html, new RegExp(`data-view="${tela}"`), tela);
  }
  // Configurar abre o painel real existente, não é botão decorativo
  assert.match(html, /data-quick="configurar"/);
  assert.match(html, /getElementById\("settings-open"\)/);
});

test('chips de ação apontam para funções reais', () => {
  for (const a of ['imagem', 'chat', 'missoes', 'configurar']) {
    assert.match(html, new RegExp(`data-quick="${a}"`));
  }
  assert.match(html, /data-mission="gerar-imagem"/);
});

test('safe-area e barra do lote acima da navegação', () => {
  assert.match(css, /\.bottom-nav \{[^}]*safe-area-inset-bottom/);
  assert.match(css, /\.batch-sticky-status \{[^}]*bottom: calc\(88px/);
  assert.match(css, /overflow-x: hidden/);
});

test('ícone novo em todos os tamanhos do manifest + apple-touch', () => {
  const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
  assert.match(svg, /#a855f7/);
  assert.match(svg, /#38bdf8/);
  assert.match(svg, /#f472b6/);
  assert.doesNotMatch(svg, /#7256b5|#a78bfa|#22e584|#8cff5a|#0a5a30/);
  const gen = fs.readFileSync(path.join(root, 'tools/gerar-icones.py'), 'utf8');
  assert.doesNotMatch(gen, /#22e584|#8cff5a|#0a5a30/);
  const dims = { 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180 };
  for (const [f, size] of Object.entries(dims)) {
    const buf = fs.readFileSync(path.join(root, f));
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', f);
    assert.equal(buf.readUInt32BE(16), size, f + ' largura');
    assert.equal(buf.readUInt32BE(20), size, f + ' altura');
  }
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.ok(m.icons.some(i => i.sizes === '192x192'));
  assert.ok(m.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
});

test('funcionalidade preservada: ids críticos intactos', () => {
  for (const id of ['chat-form', 'user-input', 'messages', 'mission-grid',
    'batch-panel', 'batch-sticky-status', 'settings-overlay',
    'update-banner', 'mission-quantity', 'batch-gallery']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});
