// Bateria RC operação única: nenhum botão morto, disabled honesto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'sw.js')
  .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n') + html;

test('RC: todo botão ativo tem id/classe/data referenciado no JS', () => {
  const buttons = html.match(/<button[^>]*>/g) || [];
  assert.ok(buttons.length > 40);
  for (const b of buttons) {
    if (/\bdisabled\b/.test(b)) continue;
    if (/type="submit"/.test(b)) continue;
    const id = (b.match(/id="([^"]+)"/) || [])[1];
    const cls = ((b.match(/class="([^"]+)"/) || [])[1] || '').split(' ')[0];
    const data = (b.match(/(data-[\w-]+)/) || [])[1];
    const key = data || id || cls;
    assert.ok(key, b);
    assert.ok(js.split(key).length > 2, `botão sem handler: ${key}`);
  }
});

test('RC: botão disabled explica o motivo (title ou em breve)', () => {
  for (const b of html.match(/<button[^>]*disabled[^>]*>[\s\S]{0,300}/g) || []) {
    assert.match(b, /title=|em breve/i, b);
  }
});

test('RC: inputs de senha nunca autocomplete ligado', () => {
  for (const i of html.match(/<input[^>]*type="password"[^>]*>/g) || []) {
    assert.match(i, /autocomplete="off"/, i);
  }
});
