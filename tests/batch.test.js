const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function loadBatch(store) {
  global.localStorage = store || storage();
  const full = path.join(__dirname, '..', 'nash-batch.js');
  delete require.cache[require.resolve(full)];
  return require(full);
}

const okRes = () => ({
  ok: true, status: 200, headers: { get: () => null },
  blob: async () => ({ size: 1234, type: 'image/jpeg' }),
});
const errRes = (status, retryAfter) => ({
  ok: false, status,
  headers: { get: (n) => (n === 'Retry-After' ? retryAfter : null) },
  blob: async () => ({ size: 0 }),
});

test('expandPrompts: linhas, xN e variações com seeds distintas', () => {
  const batch = loadBatch();
  const items = batch.expandPrompts('farol\nretrato neon x3', 2, 100);
  assert.equal(items.length, 5); // 1 linha x2 variações + x3
  assert.deepEqual(items.map((i) => i.seed), [100, 101, 102, 103, 104]);
  assert.equal(items[2].prompt, 'retrato neon');
});

test('fila sequencial respeita pacing anônimo de 46s entre chamadas', async () => {
  const batch = loadBatch();
  let clock = 0;
  const callTimes = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => { callTimes.push(clock); return okRes(); },
  });
  q.enqueue(batch.expandPrompts('a\nb\nc', 1, 1));
  await q.run();
  assert.deepEqual(callTimes, [0, 46000, 92000]);
  assert.ok(q.items().every((i) => i.status === 'done'));
});

test('retry 402/503 com backoff sem perder os já gerados', async () => {
  const batch = loadBatch();
  let clock = 0;
  let calls = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => {
      calls++;
      if (calls === 2) return errRes(402, '10');
      if (calls === 3) return errRes(503, null);
      return okRes();
    },
  });
  q.enqueue(batch.expandPrompts('a\nb', 1, 1));
  await q.run();
  const items = q.items();
  assert.equal(items[0].status, 'done');
  assert.equal(items[0].attempts, 1);
  assert.equal(items[1].status, 'done');
  assert.equal(items[1].attempts, 3);
});

test('limite persistente vira failed com erro claro e fila continua', async () => {
  const batch = loadBatch();
  let clock = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    maxRetries: 1,
    fetchImpl: async (url) => (url.includes('/a?') || url.includes('%61')
      ? errRes(402, '5') : okRes()),
  });
  q.enqueue([{ prompt: 'a', seed: 1 }, { prompt: 'b', seed: 2 }]);
  await q.run();
  assert.equal(q.items()[0].status, 'failed');
  assert.match(q.items()[0].error, /Limite gratuito/);
  assert.equal(q.items()[1].status, 'done');
});

test('cancelamento marca pendentes e preserva prontas', async () => {
  const batch = loadBatch();
  let clock = 0;
  let q;
  q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => { q.cancel(); return okRes(); },
  });
  q.enqueue(batch.expandPrompts('a\nb\nc', 1, 1));
  await q.run();
  assert.equal(q.items()[0].status, 'done');
  assert.equal(q.items()[1].status, 'cancelled');
  assert.equal(q.items()[2].status, 'cancelled');
});

test('pausa segura a fila e retomada conclui', async () => {
  const batch = loadBatch();
  let clock = 0;
  let calls = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; if (clock > 500) q.resume(); },
    getKey: () => 'sk-teste',
    fetchImpl: async () => { calls++; if (calls === 1) q.pause(); return okRes(); },
  });
  q.enqueue(batch.expandPrompts('a\nb', 1, 1));
  await q.run();
  assert.ok(q.items().every((i) => i.status === 'done'));
});

test('fila persiste e item interrompido volta para queued', async () => {
  const store = storage();
  const batch = loadBatch(store);
  let clock = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => okRes(),
  });
  q.enqueue(batch.expandPrompts('a\nb', 1, 7));
  const saved = JSON.parse(store.map.get(batch.STORAGE_KEY));
  assert.equal(saved.length, 2);
  // simula fechamento no meio: running salvo -> queued ao carregar
  saved[0].status = 'running';
  store.map.set(batch.STORAGE_KEY, JSON.stringify(saved));
  const batch2 = loadBatch(store);
  const q2 = batch2.createQueue({ getKey: () => null });
  const loaded = q2.load();
  assert.equal(loaded[0].status, 'queued');
});

test('com chave usa rota gen + Bearer e ritmo curto; sem chave, classic anônima', async () => {
  const batch = loadBatch();
  assert.match(batch.buildUrl({ prompt: 'a b', seed: 1 }, false),
    /^https:\/\/image\.pollinations\.ai\/prompt\/a%20b\?/);
  assert.match(batch.buildUrl({ prompt: 'a b', seed: 1 }, true),
    /^https:\/\/gen\.pollinations\.ai\/image\/a%20b\?model=black-forest-labs\/flux\.1-schnell/);
  let seenHeaders;
  let clock = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => 'sk-teste',
    fetchImpl: async (url, opts) => { seenHeaders = opts.headers; return okRes(); },
  });
  assert.equal(q.intervalMs(), batch.KEY_INTERVAL_MS);
  q.enqueue([{ prompt: 'a', seed: 1 }]);
  await q.run();
  assert.equal(seenHeaders.Authorization, 'Bearer sk-teste');
});

test('UI do lote presente e script no shell do SW', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  assert.match(html, /id="batch-prompts"/);
  assert.match(html, /id="batch-download-all"/);
  assert.match(html, /nash-batch\.js/);
  assert.match(sw, /nash-batch\.js/);
  assert.match(app, /NashBatch\.expandPrompts/);
});
