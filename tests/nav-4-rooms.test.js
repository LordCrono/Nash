// UNDERGROUND CYBER: 4 salas sobre as 6 telas reais, safe area, desktop.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

test('4 salas com nomes e mapeamento sem perder rota', () => {
  for (const sala of ['The Control Room', 'The Booth', 'The Visuals', 'The Archive'])
    assert.match(html, new RegExp(sala), sala);
  assert.match(html, /data-room-views="home missoes"/);
  assert.match(html, /data-room-views="chat equipe"/);
  assert.match(html, /data-room-views="studios"/);
  assert.match(html, /data-room-views="memoria"/);
  for (const tela of ['home', 'chat', 'equipe', 'missoes', 'studios', 'memoria']) {
    assert.match(html, new RegExp(`data-view="${tela}"`), tela);
    assert.match(html, new RegExp(`href="#${tela}"`), tela);
  }
  assert.equal((html.match(/class="bottom-nav-item/g) || []).length, 4);
});

test('safe area, desktop no topo, reduced-motion, cores', () => {
  assert.match(css, /\.bottom-nav\{[^}]*env\(safe-area-inset-bottom/);
  assert.match(css, /\.app\{padding-bottom:calc\(152px \+ env\(safe-area-inset-bottom/);
  assert.match(css, /#chat-form,#team-form\{[^}]*env\(safe-area-inset-bottom/);
  assert.match(css, /@media \(min-width:900px\)\{[\s\S]*?\.bottom-nav\{top:12px;bottom:auto/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{[\s\S]*?\.room-tab\{transition:none/);
  for (const cor of ['#07040f', '#a855f7', '#38bdf8', '#f472b6'])
    assert.ok(css.includes(cor) || html.includes(cor), cor);
});
