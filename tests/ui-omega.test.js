// NASH UI Ω 2.4: experiência iOS roxo/azul/rosa — regressões.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

test('UI Ω: hierarquia de cor e rosa só pontual', () => {
  assert.match(css, /--nash-primary:\s*#a855f7/);
  assert.match(css, /--accent:\s*var\(--nash-primary\)/);
  assert.match(css, /\.batch-item-best \{[^}]*var\(--accent-3\)/);
  assert.match(css, /\.core-badge \{ color: var\(--accent-3\)/);
});
test('UI Ω: toque grande, safe area e movimento reduzido', () => {
  assert.match(css, /\.bottom-nav-item \{ min-height: 56px/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});
test('UI Ω: direções futuras arquivadas no doc de design', () => {
  const doc = fs.readFileSync(path.join(root, 'DESIGN-NASH-UI.md'), 'utf8');
  assert.match(doc, /NASH OS/); assert.match(doc, /Universo Digital/);
});
