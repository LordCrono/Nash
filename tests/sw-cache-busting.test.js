const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const app = fs.readFileSync(__dirname + '/../App.js', 'utf8');
test('registro do SW ignora cache HTTP do sw.js', () => {
  assert.match(app, /register\("sw\.js", \{ updateViaCache: "none" \}\)/);
});
test('checa update ao abrir, voltar pro app e periodicamente', () => {
  assert.match(app, /registration\.update\(\)/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /setInterval\(checkUpdate, 5 \* 60 \* 1000\)/);
});
test('controllerchange recarrega uma vez só', () => {
  assert.match(app, /controllerchange/);
  assert.match(app, /swReloaded/);
});
