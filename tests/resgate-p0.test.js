const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem: (k) => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function loadFresh(file, initialStore, hostname, fetchImpl) {
  global.localStorage = storage(initialStore);
  global.location = { protocol: 'https:', hostname: hostname || 'lordcrono.github.io' };
  global.fetch = fetchImpl || (async () => { throw new Error('fetch não esperado'); });
  const full = path.join(__dirname, '..', file);
  delete require.cache[require.resolve(full)];
  return require(full);
}

test('P0: no PWA publicado sem chave, só Pollinations é tentada', () => {
  const router = loadFresh('nash-router.js');
  assert.deepEqual(router.orderFor({ kind: 'simple' }, router.getConfig()), ['pollinations']);
});

test('P0: marca Mistral expirada não quebra o roteador', () => {
  const router = loadFresh('nash-router.js', {
    'nash:mistral-no-credits': String(Date.now() - 25 * 60 * 60 * 1000),
  });
  assert.deepEqual(router.orderFor({ kind: 'simple' }, router.getConfig()), ['pollinations']);
});

test('P0: chat sem chave chama Pollinations com system + histórico', async () => {
  let seen;
  const router = loadFresh('nash-router.js', {}, 'lordcrono.github.io', async (url, opts) => {
    seen = { url, body: JSON.parse(opts.body) };
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => 'Resposta real de teste',
    };
  });
  const result = await router.chat([
    { role: 'system', content: 'Você é o NASH.' },
    { role: 'user', content: 'oi' },
  ]);
  assert.equal(seen.url, 'https://text.pollinations.ai/');
  assert.deepEqual(seen.body.messages.map((m) => m.role), ['system', 'user']);
  assert.equal(result.provider, 'pollinations');
  assert.equal(result.text, 'Resposta real de teste');
});

test('P0: limite da Pollinations vira erro visível, não resposta enlatada', async () => {
  const router = loadFresh('nash-router.js', {}, 'lordcrono.github.io', async () => ({
    ok: false,
    status: 402,
    headers: { get: (name) => name === 'Retry-After' ? '45' : null },
    text: async () => 'limite anônimo atingido',
  }));
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(result.provider, 'local-fallback');
  assert.equal(result.text, 'Não consegui falar com nenhum provedor de IA agora.');
  assert.equal(result.attempts[0].provider, 'pollinations');
  assert.equal(result.attempts[0].status, 402);
  assert.equal(result.attempts[0].retryAfter, '45');
});

test('P0: Gemini recebe systemInstruction e contents começando no usuário', async () => {
  let seenBody;
  const router = loadFresh('nash-router.js', {
    'nash:key:gemini': 'chave-de-teste',
    'nash:gemini-model': JSON.stringify({ model: 'gemini-2.5-flash', at: Date.now() }),
  }, 'lordcrono.github.io', async (url, opts) => {
    seenBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
    };
  });
  const result = await router.chat([
    { role: 'system', content: 'Você é o NASH.' },
    { role: 'assistant', content: 'saudação fixa da UI' },
    { role: 'user', content: 'pergunta' },
  ]);
  assert.equal(result.provider, 'gemini');
  assert.equal(seenBody.systemInstruction.parts[0].text, 'Você é o NASH.');
  assert.deepEqual(seenBody.contents.map((c) => c.role), ['user']);
});

test('P1: semente antiga do Mistral 402 é aposentada', () => {
  const old = [{
    id: 'imp-old',
    title: 'Mistral 402: avisar "sem créditos"',
    status: 'pendente',
    edits: [{ kind: 'replace', path: 'nash-router.js', oldText: 'a', newText: 'b' }],
  }];
  const agent = loadFresh('nash-agent.js', {
    'nash:agent-improvements': JSON.stringify(old),
  });
  const list = agent.seedImprovements();
  assert.equal(list[0].status, 'fundida');
  assert.deepEqual(list[0].edits, []);
});

test('contratos da interface do resgate', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(app, /nash:chat-history:v1/);
  assert.match(app, /list\[i\]\.status === "running"/);
  assert.doesNotMatch(app, /Ainda estou em modo local/);
  assert.match(html, /id="chat-clear"/);
  assert.match(html, /maxlength="500"/);
  assert.match(html, /VERSÃO 2\.0\.2/);
  assert.doesNotMatch(html, /Mesmo rosto, mesmos piercings/);
});
