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
    fetchImpl: async (url) => (url.includes('/a%2C') || url.includes('/a?')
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
  assert.equal(saved.items.length, 2);
  // simula fechamento no meio: running salvo -> queued ao carregar
  saved.items[0].status = 'running';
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
  assert.match(html, /id="batch-translate"[^>]*checked/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /pageshow/);
  assert.match(app, /addEventListener\("online"/);
  assert.match(app, /autoResume\(\)/);
  assert.match(app, /startNewBatch/);
  assert.match(app, /Tentar de novo/);
  assert.match(app, /próxima em /);
  assert.match(app, /mantenha o app aberto/);
});

// ---- Regressões 2.0.4: retomada, pacing persistido, timeout,
// ---- fila antiga isolada, tradução com fallback, retry manual.

test('x3 mockado completa na ordem dos prompts', async () => {
  const batch = loadBatch();
  let clock = 0;
  const urls = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.enqueue(batch.expandPrompts('farol x3', 1, 10));
  await q.run();
  assert.equal(urls.length, 3);
  assert.deepEqual(urls.map((u) => /seed=(\d+)/.exec(u)[1]), ['10', '11', '12']);
  assert.ok(q.items().every((i) => i.status === 'done'));
});

test('lastCallAt/nextRunAt persistem e reload com nextRunAt vencido retoma via autoResume', async () => {
  const store = storage();
  const batch = loadBatch(store);
  let clock = 100000;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => okRes(),
  });
  q.enqueue(batch.expandPrompts('a\nb', 1, 1));
  // gera só a primeira e "fecha o app" no meio da espera:
  // simula persistindo após a 1ª chamada via run parcial manual.
  const saved0 = JSON.parse(store.map.get(batch.STORAGE_KEY));
  saved0.items[0].status = 'done';
  saved0.lastCallAt = clock - 60000; // chamada há 60s
  saved0.nextRunAt = clock - 14000;  // pacing já vencido
  store.map.set(batch.STORAGE_KEY, JSON.stringify(saved0));

  const batch2 = loadBatch(store);
  const callTimes = [];
  const q2 = batch2.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => { callTimes.push(clock); return okRes(); },
  });
  q2.load();
  assert.equal(q2.snapshot().nextRunAt, 100000 - 14000);
  assert.equal(q2.autoResume(), true); // abertura/visibilitychange/pageshow
  await new Promise((r) => setImmediate(r));
  // espera o run terminar (sleep mockado avança o relógio)
  for (let i = 0; i < 50 && q2.isRunning(); i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(callTimes, [100000]); // sem espera extra: já vencido
  assert.ok(q2.items().every((i) => i.status === 'done'));
  const saved = JSON.parse(store.map.get(batch.STORAGE_KEY));
  assert.equal(saved.lastCallAt, 100000);
  assert.equal(saved.nextRunAt, 100000 + batch.ANON_INTERVAL_MS);
});

test('reload com nextRunAt NÃO vencido espera o restante (countdown)', async () => {
  const store = storage();
  let clock = 0;
  const batch = loadBatch(store);
  store.map.set(batch.STORAGE_KEY, JSON.stringify({
    version: 2, lastCallAt: 0, nextRunAt: 46000, notice: null,
    items: [{ id: 'x1', prompt: 'a', seed: 1, status: 'queued', attempts: 0, sessionId: 'old' }],
  }));
  const callTimes = [];
  const ticks = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    onTick: (snap) => ticks.push(snap.secondsUntilNext),
    fetchImpl: async () => { callTimes.push(clock); return okRes(); },
  });
  q.load();
  assert.equal(q.snapshot().secondsUntilNext, 46);
  assert.equal(q.autoResume(), true);
  for (let i = 0; i < 100 && q.isRunning(); i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(callTimes, [46000]); // respeitou o pacing persistido
  assert.ok(ticks.includes(46) && ticks.includes(1)); // countdown por segundo
  assert.equal(q.items()[0].status, 'done');
});

test('autoResume não roda sem pendente nem com run ativo/pausado', async () => {
  const batch = loadBatch();
  let clock = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async () => okRes(),
  });
  assert.equal(q.autoResume(), false); // fila vazia
  q.enqueue([{ prompt: 'a', seed: 1 }]);
  q.pause();
  assert.equal(q.autoResume(), false); // pausado pelo usuário
  q.resume();
  for (let i = 0; i < 50 && q.isRunning(); i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(q.items()[0].status, 'done');
  assert.equal(q.autoResume(), false); // nada pendente
});

test('erro na 2ª: retry automático e, esgotado, retry manual conclui', async () => {
  const batch = loadBatch();
  let clock = 0;
  let bCalls = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => 'sk-teste',
    maxRetries: 1,
    fetchImpl: async (url) => {
      if (url.includes('/b%2C') || url.includes('/b?')) {
        bCalls++;
        if (bCalls <= 2) return errRes(503, null); // automático esgota
      }
      return okRes();
    },
  });
  q.enqueue([{ prompt: 'a', seed: 1 }, { prompt: 'b', seed: 2 }]);
  await q.run();
  assert.equal(q.items()[0].status, 'done');
  assert.equal(q.items()[1].status, 'failed');
  assert.equal(bCalls, 2); // 1ª + 1 retry automático
  assert.equal(q.retryItem(q.items()[1].id), true);
  for (let i = 0; i < 100 && q.isRunning(); i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(q.items()[1].status, 'done');
  assert.equal(q.retryItem(q.items()[1].id), false); // pronta não re-roda
});

test('timeout de fetch: erro visível, retry automático e falha clara', async () => {
  const batch = loadBatch();
  let calls = 0;
  let clock = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => 'sk-teste',
    maxRetries: 1,
    fetchTimeoutMs: 30,
    fetchImpl: (url, opts) => {
      calls++;
      // fetch que nunca responde (mas respeita o AbortSignal)
      return new Promise((_, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => {
            const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
          });
        }
      });
    },
  });
  q.enqueue([{ prompt: 'a', seed: 1 }]);
  await q.run();
  assert.equal(calls, 2); // tentativa + retry automático
  assert.equal(q.items()[0].status, 'failed');
  assert.match(q.items()[0].error, /Tempo esgotado/);
  assert.match(q.items()[0].error, /Tentar de novo/);
});

test('fila antiga isolada: lote novo descarta pendentes velhos com aviso', async () => {
  const store = storage();
  const batch = loadBatch(store);
  store.map.set(batch.STORAGE_KEY, JSON.stringify({
    version: 2, lastCallAt: null, nextRunAt: null, notice: null,
    items: [
      { id: 'old1', prompt: 'prompt velho', seed: 1, status: 'queued', attempts: 0, sessionId: 'sessao-antiga' },
      { id: 'old2', prompt: 'pronta velha', seed: 2, status: 'done', attempts: 1, url: 'https://x/y', sessionId: 'sessao-antiga' },
      { id: 'old3', prompt: 'falha velha', seed: 3, status: 'failed', attempts: 6, error: 'x', sessionId: 'sessao-antiga' },
    ],
  }));
  let clock = 0;
  const urls = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.load();
  const res = q.startNewBatch([{ prompt: 'prompt novo', seed: 9 }]);
  assert.equal(res.discarded, 1);
  assert.equal(res.archived, 2);
  assert.match(res.notice, /descartadas/);
  assert.deepEqual(q.items().map((i) => i.prompt), ['prompt novo']);
  await q.run();
  assert.equal(urls.length, 1);
  assert.match(urls[0], /prompt%20novo/); // velho nunca rodou antes
  // aviso persiste para a UI mostrar após reload
  const saved = JSON.parse(store.map.get(batch.STORAGE_KEY));
  assert.match(saved.notice, /descartadas/);
});

test('formato antigo (array puro) ainda carrega', () => {
  const store = storage();
  const batch = loadBatch(store);
  store.map.set(batch.STORAGE_KEY, JSON.stringify([
    { id: 'a1', prompt: 'farol', seed: 1, status: 'running', attempts: 1 },
  ]));
  const q = batch.createQueue({ getKey: () => null });
  const loaded = q.load();
  assert.equal(loaded[0].status, 'queued');
});

test('tradução PT→EN: prompt efetivo vai ao gerador e fica visível', async () => {
  const batch = loadBatch();
  let clock = 0;
  const urls = [];
  let translateCalls = 0;
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    translateEnabled: true,
    translateImpl: async (p) => { translateCalls++; return 'a lighthouse at sunset'; },
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.enqueue(batch.expandPrompts('um farol ao pôr do sol x2', 1, 5));
  await q.run();
  assert.equal(translateCalls, 1); // cache: variações reusam a tradução
  assert.ok(urls.every((u) => u.includes('a%20lighthouse%20at%20sunset')));
  assert.equal(q.items()[0].prompt, 'um farol ao pôr do sol'); // original preservado
  assert.equal(q.items()[0].effectivePrompt, 'a lighthouse at sunset');
  assert.match(q.items()[0].translationNote, /traduzido/);
});

test('tradução falhando/limitada: fallback pro original, fila não bloqueia', async () => {
  const batch = loadBatch();
  let clock = 0;
  const urls = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    translateEnabled: true,
    translateImpl: async () => { const e = new Error('HTTP 402'); e.status = 402; throw e; },
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.enqueue([{ prompt: 'um farol', seed: 1 }]);
  await q.run();
  assert.equal(q.items()[0].status, 'done');
  assert.match(urls[0], /um%20farol/);
  assert.match(q.items()[0].translationNote, /tradução falhou \(HTTP 402\)/);
  assert.match(q.items()[0].translationNote, /prompt original/);
});

test('tradução desligada: prompt vai como digitado, sem chamada de texto', async () => {
  const batch = loadBatch();
  let clock = 0;
  const urls = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    translateEnabled: false,
    translateImpl: async () => { throw new Error('não devia chamar'); },
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.enqueue([{ prompt: 'um farol', seed: 1 }]);
  await q.run();
  assert.equal(q.items()[0].status, 'done');
  assert.match(urls[0], /um%20farol/);
  assert.equal(q.items()[0].effectivePrompt, null);
});

// ---- Regressões 2.0.5: dois fluxos confusos unificados ----
// Cenário exato relatado no iPhone (2.0.4): dono digitou x3 no
// painel principal "Gerar imagem", saiu 1 imagem e nenhum
// countdown — o x3 era ignorado em silêncio pelo fluxo individual.

test('parsePromptCount: xN reconhecido em qualquer fluxo, nunca ignorado', () => {
  const batch = loadBatch();
  assert.equal(batch.parsePromptCount('garota gótica x3', 1), 3);
  assert.equal(batch.parsePromptCount('garota gótica', 3), 3);
  assert.equal(batch.parsePromptCount('garota gótica', 1), 1);
  assert.equal(batch.parsePromptCount('a x2\nb', 2), 4);
  assert.equal(batch.parsePromptCount('retrato x3', 5), 3); // xN manda
});

test('x3 do painel principal gera 3 na fila, com countdown nos ticks', async () => {
  const batch = loadBatch();
  let clock = 0;
  const ticks = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    onTick: (snap) => ticks.push(snap),
    fetchImpl: async () => okRes(),
  });
  // Mesmo caminho do botão principal: expandPrompts(prompt, quantidade)
  q.startNewBatch(batch.expandPrompts('garota gótica de véu preto x3', 1, 10));
  await q.run();
  assert.equal(q.items().length, 3);
  assert.ok(q.items().every((i) => i.status === 'done'));
  assert.ok(q.items().every((i) => i.prompt === 'garota gótica de véu preto'));
  // Countdown existiu durante a espera entre imagens
  assert.ok(ticks.some((t) => t.pending > 0 && t.secondsUntilNext > 0));
});

test('prompt efetivo pré-montado (identidade) é preservado e pula tradução', async () => {
  const batch = loadBatch();
  let clock = 0;
  const urls = [];
  const q = batch.createQueue({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    getKey: () => null,
    translateEnabled: true,
    translateImpl: async () => { throw new Error('não devia traduzir'); },
    fetchImpl: async (url) => { urls.push(url); return okRes(); },
  });
  q.startNewBatch([{
    prompt: 'Nash sorrindo', seed: 7,
    effectivePrompt: 'Nash smiling, gothic black outfit',
    translationNote: 'mapa de identidade (NASH ID) no prompt',
  }]);
  await q.run();
  assert.equal(q.items()[0].status, 'done');
  assert.match(urls[0], /Nash%20smiling/);
  assert.match(q.items()[0].translationNote, /mapa de identidade/);
});

test('UI unificada: quantidade no painel principal, barra fixa e espera robusta', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  // Seletor de quantidade dentro do painel principal
  const panel = html.slice(html.indexOf('id="mission-panel"'),
    html.indexOf('id="batch-panel"'));
  assert.match(panel, /id="mission-quantity"/);
  assert.match(panel, /prompt x3/);
  // Barra fixa de progresso fora dos painéis (visível sem rolar)
  assert.match(html, /id="batch-sticky-status"/);
  assert.match(css, /\.batch-sticky-status \{[^}]*position: fixed/);
  // Botão principal roteia total > 1 para a mesma fila do lote
  assert.match(app, /missionTotalCount\(prompt\)/);
  assert.match(app, /q\.startNewBatch\(expanded\)/);
  assert.match(app, /Gerar " \+ total \+ " imagens em lote/);
  // Countdown também na barra fixa
  assert.match(app, /batchStickyEl\.textContent/);
  // Motor de lote: espera robusta, sem a janela antiga de ~3s
  assert.match(app, /waitForBatch\(120000\)/);
  assert.doesNotMatch(app, /tries > 30/);
});
