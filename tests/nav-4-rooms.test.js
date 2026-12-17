// 2.15.0: tudo visível — nav com as 6 telas em português, hub de funções
// na tela inicial e abas de Criar todas visíveis (dono não achava o Inglês).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

test('nav inferior: 6 telas reais em português, nenhuma escondida', () => {
  assert.equal((html.match(/class="bottom-nav-item/g) || []).length, 6);
  for (const [view, label] of [['home', 'Início'], ['chat', 'Chat'], ['equipe', 'Equipe'], ['missoes', 'Missões'], ['studios', 'Criar'], ['memoria', 'Memória']]) {
    assert.match(html, new RegExp(`data-view="${view}"`), view);
    assert.match(html, new RegExp(`href="#${view}"[^>]*data-nav="${view}"`), view);
    assert.ok(html.includes(label), label);
  }
  for (const sala of ['The Control Room', 'The Booth', 'The Visuals', 'The Archive'])
    assert.doesNotMatch(html, new RegExp(sala), sala);
  assert.doesNotMatch(html, /id="room-tabs"/, 'sem sub-abas escondendo telas');
});

test('hub na tela inicial: todas as funções visíveis e clicáveis', () => {
  assert.match(html, /Todas as funções/);
  for (const go of ['chat', 'equipe', 'missoes', 'memoria'])
    assert.match(html, new RegExp(`data-go="${go}"`), go);
  for (const tab of ['imagem', 'personagem', 'musica', 'video', 'ferramentas', 'ingles'])
    assert.match(html, new RegExp(`data-go-studio="${tab}"`), tab);
  assert.match(html, /Inglês — tutora por voz/);
  assert.match(html, /Ferramentas \(39\)/);
  assert.match(html, /data-open="settings"/);
  assert.match(html, /data-open="updates"/);
});

test('links diretos pras abas de Criar (#ingles abre a tutora)', () => {
  assert.match(html, /STUDIO_HASH = \{[^}]*ingles: "ingles"/);
  assert.match(html, /applyHashStudioTab/);
});

test('abas de Criar todas visíveis sem rolagem lateral', () => {
  assert.match(css, /\.studio-tabs\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);overflow:visible\}/);
  assert.match(css, /\.bottom-nav\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(css, /\.hub-grid\{display:grid;grid-template-columns:1fr 1fr/);
});

test('safe area, desktop no topo, cores', () => {
  assert.match(css, /\.bottom-nav\{[^}]*env\(safe-area-inset-bottom/);
  assert.match(css, /@media \(min-width:900px\)\{[\s\S]*?\.bottom-nav\{top:12px;bottom:auto/);
  for (const cor of ['#07040f', '#a855f7', '#38bdf8', '#f472b6'])
    assert.ok(css.includes(cor) || html.includes(cor), cor);
});
