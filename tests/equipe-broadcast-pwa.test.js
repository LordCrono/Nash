const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const team = fs.readFileSync(path.join(__dirname, '..', 'nash-team.js'), 'utf8');

test('Equipe broadcast: mostra quem respondeu e quem aguarda', () => {
  assert.match(team, /broadcast/);
  assert.match(team, /aguardando/);
  assert.match(team, /respondeu/);
  assert.match(team, /Mandando pra equipe toda/);
  assert.match(team, /sem resposta simulada/);
});
