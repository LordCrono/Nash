// COMMAND CENTER 2.2: 5 telas reais, dado real, logo rede neural NASH IA.
// Regressão do veredito do dono na 2.1.1: "só mudou a cor, não vi
// nada de novo" — a página longa única virou navegação por telas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');

test('5 telas (views) com bottom nav de 5 itens e estado ativo', () => {
  for (const tela of ['home', 'chat', 'missoes', 'studios', 'memoria']) {
    assert.match(html, new RegExp(`data-view="${tela}"`), tela);
    assert.match(html, new RegExp(`data-(nav|room-tab)="${tela}"`), tela);
    assert.match(html, new RegExp(`href="#${tela}"`), tela);
  }
  assert.match(css, /\.bottom-nav\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css, /\.bottom-nav-active \{/);
  assert.match(css, /html\.js-views \.view \{ display: none; \}/);
  assert.match(css, /html\.js-views \.view\.view-active \{ display: block;/);
  // sem JS nada some: a regra de esconder só vale com js-views
  assert.doesNotMatch(css, /^\.view \{ display: none/m);
});

test('roteador: hash, hashchange, aliases antigos e NashViews', () => {
  assert.match(html, /window\.addEventListener\("hashchange"/);
  assert.match(html, /inicio: "home"/);
  assert.match(html, /missions: "missoes"/);
  assert.match(html, /window\.NashViews = \{/);
  assert.match(html, /document\.documentElement\.classList\.add\("js-views"\)/);
});

function fakeEl(attrs) {
  const classes = new Set();
  return {
    attrs: attrs || {},
    textContent: '',
    hidden: false,
    classList: {
      toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    },
    getAttribute(k) { return this.attrs[k] || null; },
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild() {},
    click() { this.clicked = true; }
  };
}

test('roteador funciona: deep-link, troca de tela e alias', () => {
  const telas = ['home', 'chat', 'missoes', 'studios', 'memoria'];
  const views = telas.map(t => fakeEl({ 'data-view': t }));
  const navs = telas.map(t => fakeEl({ 'data-nav': t }));
  const handlers = {};
  const sandbox = {
    console,
    setInterval: () => 0,
    setTimeout: () => 0,
    document: {
      body: fakeEl({}),
      querySelectorAll(sel) {
        if (sel === '[data-view]') return views;
        if (sel === '[data-nav]') return navs;
        return [];
      },
      getElementById: () => null,
      addEventListener: (ev, fn) => { handlers['doc:' + ev] = fn; },
      createElement: () => fakeEl({}),
      visibilityState: 'visible'
    },
    window: null
  };
  sandbox.window = {
    location: { hash: '#studios' },
    localStorage: { getItem: () => null },
    addEventListener: (ev, fn) => { handlers[ev] = fn; },
    scrollTo: () => {}
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  vm.runInContext(scripts[scripts.length - 1], sandbox);
  const ativa = () => views.find(v => v.classList.contains('view-active')).attrs['data-view'];
  const navAtiva = () => navs.find(n => n.classList.contains('bottom-nav-active')).attrs['data-nav'];
  assert.equal(ativa(), 'studios', 'deep-link #studios abre no Studios');
  assert.equal(navAtiva(), 'studios');
  sandbox.window.NashViews.show('chat', true);
  assert.equal(ativa(), 'chat');
  assert.equal(sandbox.window.location.hash, '#chat');
  assert.equal(navAtiva(), 'chat');
  sandbox.window.location.hash = '#inicio';
  handlers.hashchange();
  assert.equal(ativa(), 'home', 'alias antigo #inicio continua funcionando');
  sandbox.window.location.hash = '#missions';
  handlers.hashchange();
  assert.equal(ativa(), 'missoes', 'alias antigo #missions continua funcionando');
  sandbox.window.location.hash = '#qualquer-coisa';
  handlers.hashchange();
  assert.equal(ativa(), 'home', 'hash desconhecido cai na Home');
});

test('Home só com dado real: sem métrica inventada, sem dado é —', () => {
  assert.doesNotMatch(html, /98[.,]7|99[.,]9|uptime|Agentes Ativos|Taxa de Sucesso/i);
  for (const stat of ['versao', 'imagens', 'mensagens', 'missoes', 'chat-chave', 'imagem-chave']) {
    assert.match(html, new RegExp(`data-stat="${stat}"`), stat);
  }
  // contadores nascem "—" e só viram número lendo o aparelho
  assert.match(html, /data-stat="imagens">—</);
  assert.match(html, /data-stat="mensagens">—</);
  assert.match(html, /nash:chat-history:v1/);
  assert.match(html, /nash:batch-queue:v1/);
  assert.match(html, /nash:missions/);
  // chave: só presença (sim/não), valor nunca vai pra tela
  assert.match(html, /function hasKey\(provider\)/);
  assert.doesNotMatch(html, /textContent = .*nash:key/);
  assert.match(html, /id="home-activity"/);
  assert.match(html, /Nada por aqui ainda/);
});

test('Studios na frente: seletores visíveis, painel aberto, abas reais', () => {
  // painel principal não nasce escondido dentro do Studios
  assert.match(html, /id="mission-panel">/);
  assert.doesNotMatch(html, /id="mission-panel" hidden/);
  const studiosAt = html.indexOf('data-view="studios"');
  const styleAt = html.indexOf('id="mission-style"');
  const batchAt = html.indexOf('id="batch-panel"');
  assert.ok(studiosAt < styleAt && styleAt < batchAt, 'estilo/formato antes do lote');
  for (const id of ['mission-style', 'mission-format', 'mission-quantity',
    'batch-style', 'batch-format', 'batch-gallery', 'batch-sticky-status']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  for (const tab of ['imagem', 'personagem', 'musica', 'video']) {
    assert.match(html, new RegExp(`data-studio-tab="${tab}"`), tab);
  }
  // vídeo: aba ativa, mas manual assistido honesto (sem API fingida);
  // exportação de música segue desabilitada com o motivo
  assert.doesNotMatch(html, /data-studio-tab="video"[^>]*disabled/);
  assert.match(html, /id="video-studio"/);
  assert.match(html, /não tem API nem MCP lançados/);
  assert.match(html, /ainda <strong>não roda dentro deste app<\/strong>/);
  assert.match(html, /Exportar WAV · em breve/);
});

test('Mission Control e Memória com ações reais', () => {
  assert.match(html, /MISSION CONTROL/);
  assert.match(html, /id="mission-queue-status"/);
  assert.match(html, /id="mission-queue-pause"/);
  assert.match(html, /id="mission-queue-cancel"/);
  assert.match(html, /id="memory-clear-chat"/);
  assert.match(html, /id="memory-open-settings"/);
  assert.match(html, /id="memory-open-updates"/);
  for (const mem of ['mensagens', 'imagens', 'missoes', 'chaves']) {
    assert.match(html, new RegExp(`data-memory="${mem}"`), mem);
  }
  // cartão de missão troca pra tela Studios antes de abrir o painel
  assert.match(app, /NashViews\.show\("studios", true\)/);
});

test('logo rede neural NASH IA em código: HTML, SVG e gerador', () => {
  // escolha G do dono (2026-12-14), cores UI Ω 2.4: N roxo claro em anel roxo/azul + 6 nós
  assert.match(html, /<symbol id="nash-logo"/);
  assert.match(html, /M43\.7 61\.5 L43\.7 38\.6 L56\.4 61\.5 L56\.4 38\.6/);
  assert.match(html, /stroke="#c084fc"/);
  assert.match(html, /stroke="#38bdf8"/);
  assert.equal((html.match(/<line /g) || []).length, 6, '6 conexões entre nós');
  assert.match(html, /presence-ring/);
  assert.match(html, /<h1>NASH <span>IA<\/span><\/h1>/);
  assert.doesNotMatch(html, /M50 5 L95 91/, 'triângulo antigo fora');
  const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
  assert.match(svg, /rede neural/);
  assert.match(svg, /#a855f7/);
  assert.match(svg, /#c084fc/);
  assert.match(svg, /#38bdf8/);
  assert.equal((svg.match(/<line /g) || []).length, 6, '6 conexões no SVG');
  assert.doesNotMatch(svg, /M50 5 L95 91/, 'triângulo antigo fora do SVG');
  const gen = fs.readFileSync(path.join(root, 'tools/gerar-icones.py'), 'utf8');
  assert.match(gen, /NODES = \[\(-90, 330\), \(-25, 300\), \(45, 335\)/);
  assert.match(gen, /RING_R = 215/);
  assert.doesNotMatch(gen, /def sphere/);
});

test('ids críticos preservados na reorganização', () => {
  for (const id of ['chat-form', 'user-input', 'messages', 'chat-clear',
    'mission-grid', 'mission-panel', 'mission-prompt', 'mission-start',
    'batch-panel', 'batch-prompts', 'batch-start', 'batch-pause',
    'batch-cancel', 'batch-gallery', 'batch-sticky-status',
    'settings-overlay', 'settings-open', 'update-banner',
    'update-open-topbar', 'mission-history', 'reality-check',
    'inicio', 'missions', 'chat', 'studios', 'memoria']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  // nenhum id duplicado depois de mover os painéis de tela
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'ids duplicados: ' +
    ids.filter((v, i) => ids.indexOf(v) !== i).join(','));
});
