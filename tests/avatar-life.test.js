/* NASH — Avatar Life Engine, Fase 2: testes estáticos.
 *
 * Estes testes NÃO rodam o app nem o navegador: leem os arquivos do repo
 * como texto e provam presença, estrutura e coerência (SVGs, CSS,
 * dispatcher, token de cache v48, links aditivos no index.html).
 * A suíte completa (node --test) só roda com o repo em disco; a validação
 * ao vivo no iPhone (SVG renderizado, respiração/piscar, toggle) fica
 * pendente para o teste de fumaça no Pages após o push.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const AVATAR_GROUPS = [
  'avatar-body',
  'avatar-head',
  'avatar-hair',
  'avatar-eyes',
  'avatar-brows',
  'avatar-mouth',
  'avatar-hands',
  'avatar-emblem',
];

for (const persona of ['nash', 'fashionbat']) {
  test(`avatar ${persona}: SVG existe, é válido e tem os 8 grupos (§3.3)`, () => {
    const rel = `public/avatars/${persona}.svg`;
    assert.ok(existsSync(path.join(root, rel)), `${rel} ausente`);
    const svg = read(rel);
    assert.match(svg, /<svg[^>]*viewBox="0 0 400 520"/);
    for (const group of AVATAR_GROUPS) {
      assert.ok(svg.includes(`id="${group}"`), `${persona}: grupo ${group} ausente`);
    }
    // Nada de URL externa nem script: o SVG é texto autocontido.
    const noXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    assert.ok(!noXmlns.includes('http://') && !noXmlns.includes('https://'), `${persona}: URL externa no SVG`);
    assert.ok(!svg.includes('<script'), `${persona}: <script> no SVG`);
  });
}

test('nash-avatar.css: respiração, piscar, estados, toggle e reduced-motion', () => {
  const css = read('public/nash-avatar.css');
  assert.ok(css.includes('@keyframes avatar-breathe'), 'falta @keyframes avatar-breathe');
  assert.ok(css.includes('.is-blinking'), 'falta regra de piscar (.is-blinking)');
  assert.ok(css.includes('[data-avatar-state="sleeping"]'), 'falta regra do estado sleeping');
  assert.ok(css.includes('[data-avatar-state="talking"]'), 'falta regra do estado talking');
  assert.ok(css.includes('prefers-reduced-motion'), 'falta respeito a prefers-reduced-motion');
  assert.ok(css.includes('avatar-quality-static'), 'falta nível estático de qualidade');
  assert.ok(css.includes('avatar-quality-reduced'), 'falta nível reduzido de qualidade');
  // Só transform/opacity animam: nenhum @keyframes com width/height/margin.
  assert.ok(!/@keyframes[\s\S]*?\{\s*[^}]*\b(width|height|margin|padding|top|left)\s*:/.test(css), 'keyframes com propriedade de layout');
});

test('nash-avatar.js: dispatcher único, tabela de transições e eventos reais', () => {
  const js = read('public/nash-avatar.js');
  assert.ok(js.includes('function setAvatarState'), 'falta o dispatcher setAvatarState');
  assert.ok(js.includes('window.NashAvatar'), 'falta exposição window.NashAvatar');
  assert.ok(js.includes('sleeping'), 'falta o estado sleeping');
  assert.ok(js.includes('visibilitychange'), 'falta ligação a visibilitychange');
  assert.ok(js.includes('IntersectionObserver'), 'falta ligação a IntersectionObserver');
  assert.ok(js.includes("addEventListener('input'"), 'falta ligação à digitação (listening)');
  assert.ok(js.includes("addEventListener('submit'"), 'falta ligação ao envio (thinking)');
  assert.ok(js.includes('MutationObserver'), 'falta ligação à renderização (talking)');
  assert.ok(js.includes('nash:avatar-animations'), 'falta persistência do toggle em localStorage');
  // Honestidade do lip sync (§2.4): a boca nunca é guiada por aleatório.
  // (Math.random só existe no temporizador do piscar — fisiológico do IDLE.)
  assert.ok(!/mouth[\s\S]{0,300}Math\.random|Math\.random[\s\S]{0,300}mouth/i.test(js), 'boca guiada por aleatório');
  assert.ok(js.includes('viseme-lite'), 'falta documentar que o viseme-lite é Fase 5');
});

test('sw.js: token de cache v48 e novos arquivos no APP_SHELL', () => {
  const sw = read('public/sw.js');
  assert.ok(sw.includes('const CACHE_NAME = "nash-shell-v48"'), 'CACHE_NAME não é nash-shell-v48');
  assert.ok(!sw.includes('nash-shell-v47'), 'token antigo v47 ainda presente no sw.js');
  for (const entry of ['/avatars/nash.svg', '/avatars/fashionbat.svg', '/nash-avatar.css', '/nash-avatar.js']) {
    assert.ok(sw.includes(entry), `APP_SHELL sem ${entry}`);
  }
});

test('index.html: links do Avatar Life aditivos, Duo intacto', () => {
  const html = read('public/index.html');
  assert.ok(html.includes('<link rel="stylesheet" href="./nash-avatar.css?v=nash-avatar-v48">'), 'falta o <link> do nash-avatar.css');
  assert.ok(html.includes('<script src="./nash-avatar.js?v=nash-avatar-v48" defer></script>'), 'falta o <script> do nash-avatar.js');
  // Duo intacto: nada removido.
  assert.ok(html.includes('./style.css?v=nash-duo-v47'), 'link do Duo (style.css) removido');
  assert.ok(html.includes('./nash-duo.js?v=nash-duo-v47'), 'script do Duo removido');
  assert.ok(html.includes('./App.js?v=nash-duo-v47'), 'script App.js removido');
  // Hosts dos avatares com fallback <img> estático.
  assert.ok(html.includes('data-avatar="nash"'), 'falta host do avatar NASH');
  assert.ok(html.includes('data-avatar="fashionbat"'), 'falta host do avatar FashionBat');
  assert.ok(html.includes('src="./avatars/nash.svg"'), 'falta <img> fallback do NASH');
  assert.ok(html.includes('src="./avatars/fashionbat.svg"'), 'falta <img> fallback da FashionBat');
  assert.ok(html.includes('id="avatar-animations-toggle"'), 'falta botão do toggle de animações');
});
