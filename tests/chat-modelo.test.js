// Regressão 2026-12-14: chat quebrado no iPhone com HTTP 400
// "Invalid model or alias: openai/gpt-6-luna:classic". Causa: o app
// chamava a Classic API sem o campo model e o padrão do servidor
// ficou inválido. Correção: modelo explícito válido + fallback.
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

function loadRouter(initialStore, fetchImpl) {
  global.localStorage = storage(initialStore);
  global.location = { protocol: 'https:', hostname: 'lordcrono.github.io' };
  global.fetch = fetchImpl;
  const full = path.join(__dirname, '..', 'nash-router.js');
  delete require.cache[require.resolve(full)];
  return require(full);
}

function res(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => body,
  };
}

const INVALID = JSON.stringify({
  success: false,
  error: { message: 'Invalid model or alias: "x". Must be a valid model name or alias.', code: 'BAD_REQUEST' },
  status: 400,
});

test('modelo padrão configurado está na lista válida conhecida', () => {
  const router = loadRouter({}, async () => { throw new Error('sem rede'); });
  assert.ok(router.POLLINATIONS_MODELS.includes(router.DEFAULT_CONFIG.pollinations.model));
  assert.equal(router.DEFAULT_CONFIG.pollinations.model, 'openai-fast');
});

test('chat sem chave envia model explícito válido na rota /openai', async () => {
  let seen, seenUrl;
  const router = loadRouter({}, async (url, opts) => {
    seenUrl = url;
    seen = JSON.parse(opts.body);
    // Formato real provado ao vivo em 2026-12-14 (OpenAI-compatível).
    return res(200, JSON.stringify({
      choices: [{ message: { role: 'assistant', content: 'ok' } }],
    }));
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(seenUrl, 'https://text.pollinations.ai/openai');
  assert.equal(seen.model, 'openai-fast');
  assert.equal(result.provider, 'pollinations');
  assert.equal(result.model, 'openai-fast');
  assert.equal(result.text, 'ok');
});

test('config antiga salva com modelo inválido nunca é enviada', async () => {
  const bodies = [];
  const router = loadRouter({
    'nash:config': JSON.stringify({ pollinations: { model: 'pollinations-classic' } }),
  }, async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return res(200, 'ok');
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].model, 'openai-fast');
  assert.equal(result.text, 'ok');
});

test('400 de modelo inválido cai para o próximo candidato automaticamente', async () => {
  const models = [];
  const router = loadRouter({}, async (url, opts) => {
    const body = JSON.parse(opts.body);
    models.push(body.model);
    if (body.model === 'openai-fast') return res(400, INVALID);
    return res(200, 'respondeu no fallback');
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.deepEqual(models, ['openai-fast', 'openai']);
  assert.equal(result.provider, 'pollinations');
  assert.equal(result.model, 'openai');
  assert.equal(result.text, 'respondeu no fallback');
});

test('limite 402 não queima fallback e erro final é humano, sem JSON cru', async () => {
  let calls = 0;
  const router = loadRouter({}, async () => {
    calls++;
    return res(402, 'Free limit reached: 1 reply every 45 seconds');
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(calls, 1);
  assert.equal(result.provider, 'local-fallback');
  const attempt = result.attempts[0];
  assert.equal(attempt.status, 402);
  assert.ok(!String(attempt.message).includes('{'), 'sem JSON cru: ' + attempt.message);
  assert.match(attempt.message, /limite gratuito/);
});

test('provedor inconsistente: 400 em tudo tenta 2 rodadas + GET e erro é humano', async () => {
  const calls = [];
  const router = loadRouter({}, async (url, opts) => {
    calls.push(opts && opts.method ? opts.method : 'GET');
    return res(400, INVALID);
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.deepEqual(calls, ['POST', 'POST', 'POST', 'POST', 'POST', 'POST', 'GET']);
  assert.equal(result.provider, 'local-fallback');
  assert.ok(!String(result.attempts[0].message).includes('{'));
  assert.match(result.attempts[0].message, /modelo indisponível/);
});

test('GET é o último recurso quando o POST esgota em 400', async () => {
  const router = loadRouter({}, async (url, opts) => {
    if (!opts || !opts.method || opts.method === 'GET') return res(200, 'resposta via GET');
    return res(400, INVALID);
  });
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(result.provider, 'pollinations');
  assert.equal(result.text, 'resposta via GET');
});

test('App.js não despeja JSON cru do provedor na tela', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  assert.match(app, /indexOf\("\{"\) === -1/);
});
