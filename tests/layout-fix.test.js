const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const css = fs.readFileSync(__dirname + '/../style.css', 'utf8');
const router = fs.readFileSync(__dirname + '/../nash-router.js', 'utf8');
test('sub-abas no topo, nunca sobre input/nav', () => {
  assert.match(css, /\.room-tabs\{top:calc\(10px \+ env\(safe-area-inset-top[^}]*bottom:auto/);
  assert.match(css, /body:has\(\.room-tabs:not\(\[hidden\]\)\) \.app\{padding-top/);
});
test('conteúdo e form acima da nav fixa', () => {
  assert.match(css, /\.app\{padding-bottom:calc\(118px \+ env\(safe-area-inset-bottom/);
  assert.match(css, /scroll-padding-bottom:calc\(118px/);
  assert.match(css, /#chat-form,#team-form\{bottom:calc\(98px \+ env\(safe-area-inset-bottom/);
});
test('pollinations 402 espera Retry-After curto e tenta 1x', () => {
  assert.match(router, /retriedLimit/);
  assert.match(router, /waitS <= 65/);
});
