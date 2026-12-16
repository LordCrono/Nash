// Decisão do dono 2026-12-16: Gemini é a base das respostas do chat;
// Pollinations sem chave é só reserva.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}
function loadRouter(initialStore) {
  global.localStorage = storage(initialStore);
  global.location = { protocol: 'https:', hostname: 'lordcrono.github.io' };
  global.fetch = async () => { throw new Error('sem rede'); };
  const full = path.join(__dirname, '..', 'nash-router.js');
  delete require.cache[require.resolve(full)];
  return require(full);
}

test('com chave, Gemini é o primeiro em todo tipo e Pollinations é reserva', () => {
  const router = loadRouter({
    'nash:key:gemini': 'chave-teste',
    'nash:key:groq': 'chave-teste',
    'nash:key:mistral': 'chave-teste',
  });
  for (const kind of ['simple', 'code', 'fast', 'long', 'rag', 'large', 'heavy']) {
    const order = router.orderFor({ kind }, router.getConfig());
    assert.equal(order[0], 'gemini', kind);
    assert.ok(order.indexOf('pollinations') > order.indexOf('mistral'), kind);
  }
});

test('sem chave do Gemini, Pollinations responde de reserva', () => {
  const router = loadRouter({});
  const order = router.orderFor({ kind: 'simple' }, router.getConfig());
  assert.deepEqual(order, ['pollinations']);
});

test('UI ensina o passo da chave gratuita do Gemini', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(index, /aistudio\.google\.com\/apikey/);
  assert.match(index, /Base das respostas: <strong>Gemini<\/strong>/);
});
