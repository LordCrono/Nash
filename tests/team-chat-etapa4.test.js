const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('Team Chat: tela Equipe, nav e view registradas', () => {
  const html = read('index.html');
  assert.match(html, /data-view="equipe"/);
  assert.match(html, /data-room-tab="equipe"/); // Equipe em The Booth
  assert.match(html, /"equipe"/);
  assert.match(html, /nash-team\.js/);
});

test('Team Chat: cliente CORE expõe inbox com destinatário', () => {
  const core = read('nash-core.js');
  assert.match(core, /teamMessages/);
  assert.match(core, /teamSend/);
  assert.match(core, /destinatario/);
  assert.match(core, /\/api\/inbox\/messages/);
});

test('Team Chat: autoria real e aguardando honesto, sem simulação', () => {
  const team = read('nash-team.js');
  assert.match(team, /aguardando/);
  assert.match(team, /sem resposta simulada/);
  assert.match(team, /origem/);
});

test('Team Chat: service worker inclui nash-team.js', () => {
  assert.match(read('sw.js'), /nash-team\.js/);
});
