// Tutora de inglês por voz grátis: lição do dia, nota de pronúncia,
// formato da conversa, sequência de dias e fiação na UI/offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const tutora = require(path.join(root, 'nash-tutora.js'));

test('Tutora: nota de pronúncia mede semelhança real', () => {
  assert.equal(tutora.pronunciationScore('I make music every day', 'i make music every day'), 100);
  assert.equal(tutora.pronunciationScore('I make music every day', 'i make music'), 60);
  assert.equal(tutora.pronunciationScore('I make music', ''), 0);
  assert.equal(tutora.pronunciationScore('Turn the beat up!', 'turn the beat up'), 100);
});

test('Tutora: lição do dia é determinística e gira', () => {
  const a = tutora.lessonForDate(new Date(2026, 11, 17));
  const b = tutora.lessonForDate(new Date(2026, 11, 17));
  const c = tutora.lessonForDate(new Date(2026, 11, 18));
  assert.equal(a.tema, b.tema);
  assert.notEqual(a.tema, c.tema);
  for (const lesson of tutora.LESSONS) {
    assert.ok(lesson.frases.length >= 4);
    for (const [en, pt] of lesson.frases) { assert.ok(en && pt); }
  }
});

test('Tutora: instrução pede um erro por vez e formato parseável', () => {
  const msgs = tutora.buildTutorMessages([], 'I maked a song yesterday');
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /UM erro/);
  assert.match(msgs[0].content, /REPITA:/);
  assert.match(msgs[0].content, /Nunca peça pagamento/);
  assert.equal(msgs[msgs.length - 1].content, 'I maked a song yesterday');
});

test('Tutora: parse da resposta separa EN, correção e repita', () => {
  const r = tutora.parseTutorReply(
    'EN: Nice! What kind of song?\nCORRECAO: O certo é "made", não "maked".\nREPITA: I made a song yesterday.');
  assert.equal(r.en, 'Nice! What kind of song?');
  assert.match(r.correcao, /made/);
  assert.equal(r.repita, 'I made a song yesterday.');
  const livre = tutora.parseTutorReply('Hello there');
  assert.equal(livre.en, 'Hello there');
});

test('Tutora: sequência de dias soma, mantém e zera certo', () => {
  let s = tutora.updateStreak({}, '2026-12-17');
  assert.equal(s.sequencia, 1);
  s = tutora.updateStreak(s, '2026-12-17');
  assert.equal(s.sequencia, 1);
  assert.equal(s.diasPraticados, 1);
  s = tutora.updateStreak(s, '2026-12-18');
  assert.equal(s.sequencia, 2);
  s = tutora.updateStreak(s, '2026-12-25');
  assert.equal(s.sequencia, 1);
});

test('Tutora: UI ligada — aba Inglês, painel, script e shell offline', () => {
  assert.match(html, /data-studio-tab="ingles"/);
  assert.match(html, /id="tutora-studio"/);
  assert.match(html, /id="tutora-falar"/);
  assert.match(html, /nash-tutora\.js/);
  assert.match(html, /sem assinatura/);
  assert.equal((sw.match(/nash-tutora\.js/g) || []).length, 2);
});
