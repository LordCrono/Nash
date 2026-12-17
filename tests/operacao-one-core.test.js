// OPERAÇÃO ONE fatia 1B — cliente CORE no PWA.
// Contrato 1A (PR #268): login devolve token Bearer; rotas da fatia
// com Bearer; anônimo rejeitado. Token só no localStorage, nunca
// exibido; status de chamada real; erro humano sem JSON cru.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}
function res(status, body) {
  return { ok: status >= 200 && status < 300, status,
           text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}
function loadCore(initialStore, fetchImpl) {
  global.localStorage = storage(initialStore);
  global.fetch = fetchImpl;
  const full = path.join(root, 'nash-core.js');
  delete require.cache[require.resolve(full)];
  return require(full);
}
const HEALTH_OK = { aiConfigured: true, authConfigured: true, memoryConfigured: true };

test('login guarda token sem expor valor na API pública', async () => {
  const calls = [];
  const core = loadCore({}, async (url, opts) => {
    calls.push({ url, opts });
    return res(200, { token: 'segredo-de-sessao', tokenType: 'Bearer', expiresIn: 28800 });
  });
  assert.equal(core.hasToken(), false);
  await core.login('senha-do-dono');
  assert.equal(core.hasToken(), true);
  assert.match(calls[0].url, /\/api\/login$/);
  assert.equal(JSON.parse(calls[0].opts.body).password, 'senha-do-dono');
  // Nenhum método público devolve o token.
  for (const key of Object.keys(core)) {
    if (typeof core[key] === 'function') {
      assert.ok(!String(core[key]).includes('segredo-de-sessao'));
    }
  }
  assert.equal(core.token, undefined);
  assert.equal(global.localStorage.getItem('nash:core:token'), 'segredo-de-sessao');
});

test('login errado: erro humano, sem JSON cru, sem token salvo', async () => {
  const core = loadCore({}, async () =>
    res(401, { success: false, error: { message: 'invalid credentials' } }));
  await assert.rejects(core.login('errada'), (e) => {
    assert.equal(e.message, 'Senha incorreta.');
    assert.ok(!e.message.includes('{'));
    return true;
  });
  assert.equal(core.hasToken(), false);
});

test('chat via CORE: Bearer enviado, resposta com modelo p/ selo', async () => {
  const calls = [];
  const core = loadCore({}, async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    return res(200, { reply: 'Fala comigo.', model: '@cf/meta/llama', provider: 'workers-ai' });
  });
  await core.login('senha');
  const out = await core.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(out.text, 'Fala comigo.');
  assert.equal(out.model, '@cf/meta/llama');
  assert.equal(out.provider, 'core');
  const chatCall = calls.find((c) => c.url.endsWith('/api/chat'));
  assert.equal(chatCall.opts.headers.Authorization, 'Bearer tok-1');
});

test('regressão 2026-12-15: payload real do app (system + 20) vira contrato do servidor', async () => {
  // buildHistory() do App.js: [{role:'system'}] + chatHistory.slice(-20).
  // O Worker (validateMessages) só aceita user/assistant, máx. 10,
  // 4.000/mensagem, 12.000 total — antes disso o chat logado dava 400
  // sempre e caía na rota gratuita.
  const calls = [];
  const core = loadCore({}, async (url, opts) => {
    calls.push({ url, opts });
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    return res(200, { reply: 'Oi.', model: 'm', provider: 'cloudflare' });
  });
  await core.login('senha');
  const history = [{ role: 'system', content: 'Você é o NASH...' }];
  for (let i = 0; i < 19; i++) {
    history.push({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(2000) });
  }
  history.push({ role: 'user', content: 'Olá' });
  const out = await core.chat(history);
  assert.equal(out.text, 'Oi.');
  const sent = JSON.parse(calls.find((c) => c.url.endsWith('/api/chat')).opts.body).messages;
  assert.ok(sent.length <= 10, 'no máximo 10 mensagens');
  assert.ok(sent.every((m) => m.role === 'user' || m.role === 'assistant'), 'sem system');
  assert.ok(sent.every((m) => m.content.length <= 4000));
  assert.ok(sent.reduce((s, m) => s + m.content.length, 0) <= 12000, 'total dentro do teto');
  assert.equal(sent[sent.length - 1].content, 'Olá');
});

test('400 no chat: erro humano distinguindo a causa, sem JSON cru', async () => {
  const core = loadCore({}, async (url) => {
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    return res(400, { error: 'Histórico inválido ou muito longo.' });
  });
  await core.login('senha');
  await assert.rejects(core.chat([{ role: 'user', content: 'oi' }]), (e) => {
    assert.equal(e.status, 400);
    assert.match(e.message, /histórico/);
    assert.ok(!e.message.includes('{'));
    return true;
  });
});

test('CORE cai no chat: erro humano com código p/ fallback visível', async () => {
  const core = loadCore({}, async (url) => {
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    throw new TypeError('Failed to fetch');
  });
  await core.login('senha');
  await assert.rejects(core.chat([{ role: 'user', content: 'oi' }]), (e) => {
    assert.equal(e.code, 'core-offline');
    assert.ok(!e.message.includes('{'));
    return true;
  });
});

test('sessão expirada (401 no chat): token limpo e aviso de reentrar', async () => {
  const core = loadCore({}, async (url) => {
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    return res(401, { error: 'unauthorized' });
  });
  await core.login('senha');
  await assert.rejects(core.chat([{ role: 'user', content: 'oi' }]), (e) => {
    assert.equal(e.code, 'core-sessao-expirada');
    assert.match(e.message, /expirada/);
    return true;
  });
  assert.equal(core.hasToken(), false);
});

test('status honesto: offline, sem ponte (403), online sem login, logado', async () => {
  let core = loadCore({}, async () => { throw new TypeError('Failed to fetch'); });
  assert.equal((await core.status()).state, 'offline');

  core = loadCore({}, async () => res(403, { error: 'Origem não autorizada' }));
  const semPonte = await core.status();
  assert.equal(semPonte.state, 'sem-ponte');
  assert.ok(!semPonte.detail.includes('{'));

  core = loadCore({}, async () => res(200, HEALTH_OK));
  assert.equal((await core.status()).state, 'online');

  core = loadCore({}, async (url) => {
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    if (url.endsWith('/api/session')) return res(200, { authenticated: true });
    return res(200, HEALTH_OK);
  });
  await core.login('senha');
  assert.equal((await core.status()).state, 'logado');
});

test('URL do servidor: padrão preview, só https (http só localhost)', () => {
  const core = loadCore({}, async () => res(200, HEALTH_OK));
  assert.equal(core.getUrl(), 'https://nash-preview-mcp.craftg131.workers.dev');
  assert.equal(core.setUrl('http://exemplo.com'), core.DEFAULT_URL);
  assert.equal(core.setUrl('https://meu-worker.workers.dev/'), 'https://meu-worker.workers.dev');
  assert.equal(core.setUrl('lixo'), core.DEFAULT_URL);
});

test('logout limpa a sessão mesmo se o servidor não responder', async () => {
  const core = loadCore({}, async (url) => {
    if (url.endsWith('/api/login')) return res(200, { token: 'tok-1', expiresIn: 28800 });
    throw new TypeError('Failed to fetch');
  });
  await core.login('senha');
  await core.logout();
  assert.equal(core.hasToken(), false);
});

test('UI 2.5.0: seção CORE, card na Home, selo e fallback no App', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const id of ['core-url', 'core-password', 'core-login', 'core-logout', 'core-status']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id + ' único');
  }
  assert.match(html, /data-stat="core"/);
  assert.match(html, /nash-preview-mcp\.craftg131\.workers\.dev/);
  assert.match(html, /<script src="nash-core\.js"><\/script>/);
  assert.match(app, /via CORE/);
  assert.match(app, /core-fallback-notice/);
  assert.match(app, /Respondendo pela rota gratuita/);
  assert.match(sw, /nash-core\.js/);
  // IDs críticos antigos intactos e únicos
  for (const id of ['chat-form', 'user-input', 'messages', 'settings-form']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id);
  }
  assert.equal(fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(), '2.12.0');
});
