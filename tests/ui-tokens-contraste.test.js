// Tokens CSS de alto contraste (missão Gemini 2026-12-16): hierarquia
// roxo principal / azul secundário / rosa micro sobre fundo #07040f,
// com contraste WCAG medido, safe area e movimento reduzido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function luminance(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function token(name) {
  const m = css.match(new RegExp(name + ':\\s*(#[0-9a-fA-F]{6})'));
  assert.ok(m, 'token ausente: ' + name);
  return m[1].toLowerCase();
}

test('tokens semânticos com a paleta exata da missão', () => {
  assert.equal(token('--nash-bg'), '#07040f');
  assert.equal(token('--nash-primary'), '#a855f7');
  assert.equal(token('--nash-secondary'), '#38bdf8');
  assert.equal(token('--nash-micro'), '#f472b6');
  // Aliases legados apontam para os tokens (componentes herdam).
  assert.match(css, /--accent:\s*var\(--nash-primary\)/);
  assert.match(css, /--accent-2:\s*var\(--nash-secondary\)/);
  assert.match(css, /--accent-3:\s*var\(--nash-micro\)/);
  assert.match(css, /color-scheme:\s*dark/);
});

test('contraste WCAG AA do texto e dos destaques sobre o fundo', () => {
  const bg = token('--nash-bg');
  for (const name of ['--nash-text', '--nash-text-muted', '--nash-primary',
    '--nash-primary-text', '--nash-secondary', '--nash-micro']) {
    assert.ok(contrast(token(name), bg) >= 4.5,
      name + ' abaixo de 4.5:1 sobre o fundo');
  }
  // Texto sobre a ação primária também passa AA (branco não passaria).
  assert.ok(contrast(token('--nash-on-primary'), token('--nash-primary')) >= 4.5);
  assert.ok(contrast('#ffffff', token('--nash-primary')) < 4.5);
});

test('hierarquia: foco roxo, azul secundário, rosa só micro', () => {
  assert.match(css, /--nash-focus:\s*var\(--nash-primary\)/);
  assert.match(css, /:focus-visible\s*\{[^}]*var\(--nash-focus\)/);
  assert.match(css, /\.status-dot \{ background: var\(--nash-secondary\)/);
  assert.match(css, /\.batch-item-best \{[^}]*var\(--accent-3\)/);
  assert.match(css, /\.core-badge \{ color: var\(--accent-3\)/);
  // Sem verde residual fora da hierarquia.
  assert.doesNotMatch(css, /#0a7a45|#03240f|#010a05/);
});

test('safe area, movimento reduzido e mais contraste do sistema', () => {
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /prefers-contrast: more/);
});

test('estados honestos preservados: vídeo manual/export/cards disabled', () => {
  // vídeo virou manual assistido (LoreMotion): aba ativa sem fingir API
  assert.doesNotMatch(html, /data-studio-tab="video"[^>]*disabled/);
  assert.match(html, /manual assistido/);
  assert.equal((html.match(/Exportar (WAV|MP3|FLAC) · em breve/g) || []).length, 3);
  assert.equal((html.match(/class="mission-card mission-locked"[^>]*disabled/g) || []).length, 4);
});
