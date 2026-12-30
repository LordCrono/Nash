// CORE Ω — fallback multi-provedor e recuperação de quota (2026-12-29).
// Sem rede real: fetch simulado, storage em memória, R$ 0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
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

function res(status, body, retryAfter) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (n === 'Retry-After' ? retryAfter || null : null) },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => body,
  };
}

test('quota 429 no Pollinations cai na hora para fallback já configurado (sem esperar 42s)', async () => {
  const calls = [];
  const router = loadRouter(
    {
      'nash:key:groq': 'chave-de-teste',
      'nash:config': JSON.stringify({ providerPriority: ['pollinations', 'groq'] }),
    },
    async (url) => {
      calls.push(url);
      if (url.includes('pollinations')) return res(429, 'limite', '42');
      return res(200, { choices: [{ message: { content: 'resposta do fallback' } }] });
    }
  );
  const started = Date.now();
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.ok(Date.now() - started < 5000, 'não bloqueou esperando o Retry-After');
  assert.equal(result.provider, 'groq');
  assert.equal(result.text, 'resposta do fallback');
  assert.equal(result.fallbackUsed, true);
  assert.equal(calls.length, 2);
  assert.equal(router.isCircuitOpen('pollinations'), true, 'circuito abriu pelo prazo');
  assert.ok(!router.orderFor({ kind: 'simple' }, router.getConfig()).includes('pollinations'));
});

test('402 sem fallback: quota estruturada, degradado, sem resposta simulada', async () => {
  const router = loadRouter({}, async () => res(402, 'limite anônimo', '42'));
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(result.provider, 'local-fallback');
  assert.equal(result.degraded, true);
  assert.equal(result.quota.provider, 'pollinations');
  assert.equal(result.quota.status, 402);
  assert.equal(result.quota.retryAfterSeconds, 42);
  assert.ok(Date.parse(result.quota.retryAt) > Date.now());
  assert.equal(result.attempts[0].quota, true);
});

test('circuito aberto: próxima chamada não bate na rede (sem loop) e informa prazo', async () => {
  let calls = 0;
  const router = loadRouter({}, async () => { calls += 1; return res(429, 'limite', '42'); });
  await router.chat([{ role: 'user', content: 'oi' }]);
  const second = await router.chat([{ role: 'user', content: 'de novo' }]);
  assert.equal(calls, 1, 'segunda chamada não tentou o provedor em pausa');
  assert.equal(second.degraded, true);
  assert.equal(second.attempts[0].reason, 'circuit_open');
  assert.ok(second.quota.retryAfterSeconds > 0 && second.quota.retryAfterSeconds <= 42);
});

test('timeout/rede num provedor tenta o próximo; 5xx repetido abre circuito', async () => {
  const router = loadRouter(
    {
      'nash:key:groq': 'chave-de-teste',
      'nash:config': JSON.stringify({ providerPriority: ['pollinations', 'groq'] }),
    },
    async (url) => {
      if (url.includes('pollinations')) throw new Error('The operation was aborted');
      return res(200, { choices: [{ message: { content: 'ok via groq' } }] });
    }
  );
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(result.provider, 'groq');
  assert.equal(result.attempts[0].reason, 'network');

  let calls = 0;
  const router5xx = loadRouter({}, async () => { calls += 1; return res(503, 'lotado'); });
  for (let i = 0; i < 3; i += 1) await router5xx.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(router5xx.isCircuitOpen('pollinations'), true, '3x 5xx abre o circuito');
  await router5xx.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(calls, 3, 'com circuito aberto não chama de novo');
});

test('todos indisponíveis: attempts completos e nenhum provedor inventado', async () => {
  const router = loadRouter(
    { 'nash:key:groq': 'chave-de-teste' },
    async (url) => (url.includes('pollinations') ? res(503, 'lotado') : res(500, 'erro'))
  );
  const result = await router.chat([{ role: 'user', content: 'oi' }]);
  assert.equal(result.provider, 'local-fallback');
  assert.equal(result.degraded, true);
  assert.deepEqual(result.attempts.map((a) => a.provider).sort(), ['groq', 'pollinations']);
});

test('parseRetryAfter aceita segundos e data HTTP', () => {
  const router = loadRouter({}, async () => res(200, 'ok'));
  assert.equal(router.parseRetryAfter('42'), 42);
  const future = new Date(Date.now() + 60000).toUTCString();
  const parsed = router.parseRetryAfter(future);
  assert.ok(parsed > 50 && parsed <= 60);
  assert.equal(router.parseRetryAfter(null), null);
  assert.equal(router.parseRetryAfter('lixo'), null);
});

// ---------- UI: fila idempotente ----------
function fakeElement(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [], listeners: {}, attributes: {}, className: '',
    textContent: '', value: '', disabled: false, hidden: false,
    parentNode: null, scrollTop: 0, scrollHeight: 0,
    classList: {
      _set: new Set(),
      add(...n) { n.forEach((x) => this._set.add(x)); },
      toggle(n, f) { if (f) this._set.add(n); else this._set.delete(n); },
      contains(n) { return this._set.has(n); },
    },
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
    setAttribute(n, v) { this.attributes[n] = String(v); },
    getAttribute(n) { return n in this.attributes ? this.attributes[n] : null; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    prepend(c) { c.parentNode = this; this.children.unshift(c); },
    remove() {
      if (this.parentNode) {
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
      }
    },
    contains() { return false; },
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    click() {
      const ev = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      (this.listeners.click || []).forEach((fn) => fn(ev));
      return ev;
    },
  };
  return el;
}

function loadApp(store, router) {
  const form = fakeElement('form');
  const input = fakeElement('input');
  const messageList = fakeElement('div');
  const statusText = fakeElement('span');
  const sendButton = fakeElement('button');
  const chatRoot = fakeElement('section');
  chatRoot.querySelector = (sel) => (sel.includes('#messages') ? messageList : null);
  chatRoot.querySelectorAll = () => [];
  form.closest = () => chatRoot;
  form.querySelector = () => sendButton;
  form.parentElement = chatRoot;
  form.parentNode = chatRoot;
  const windowListeners = {};
  const sandbox = {
    document: {
      getElementById: (id) => ({ 'chat-form': form, 'user-input': input }[id] || null),
      querySelector: (sel) => (sel === '.status-text' ? statusText : null),
      querySelectorAll: () => [],
      createElement: (tag) => fakeElement(tag),
      addEventListener() {},
    },
    window: {
      localStorage: store,
      NashRouter: router,
      addEventListener(t, fn) { (windowListeners[t] = windowListeners[t] || []).push(fn); },
    },
    navigator: {},
    console: { log() {}, warn() {}, error() {} },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout, clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8'), sandbox, { filename: 'App.js' });
  return { form, input, messageList, statusText, windowListeners };
}

test('UI: quota preserva mensagem na fila, reenvio não duplica e limpa a fila', async () => {
  const store = storage();
  let mode = 'quota';
  const router = {
    chat: async () => (mode === 'quota'
      ? {
          provider: 'local-fallback', degraded: true,
          text: 'Não consegui falar com nenhum provedor de IA agora.',
          quota: { provider: 'pollinations', status: 402, retryAfterSeconds: 42, retryAt: new Date(Date.now() + 42000).toISOString() },
          attempts: [{ provider: 'pollinations', ok: false, status: 402, retryAfter: '42', message: 'limite gratuito atingido' }],
        }
      : { provider: 'groq', text: 'resposta no reenvio' }),
  };
  const app = loadApp(store, router);
  app.input.value = 'pergunta importante';
  await app.form.listeners.submit[0]({ preventDefault() {} });

  const outbox = JSON.parse(store.map.get('nash:chat-outbox:v1'));
  assert.equal(outbox.length, 1, 'mensagem ficou na fila');
  assert.equal(outbox[0].status, 'quota');
  assert.ok(outbox[0].retryAt);
  let history = JSON.parse(store.map.get('nash:chat-history:v1'));
  assert.equal(history.filter((m) => m.content === 'pergunta importante').length, 1);
  const rendered = app.messageList.children.map((c) => c.textContent).join('\n');
  assert.match(rendered, /limite\/quota do provedor/);
  assert.match(rendered, /modo degradado/);

  // Botão Reenviar do aviso, agora com provedor disponível.
  const notice = app.messageList.children[app.messageList.children.length - 1];
  const button = notice.children.find((c) => c.textContent === 'Reenviar');
  assert.ok(button, 'botão Reenviar existe');
  mode = 'ok';
  button.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(JSON.parse(store.map.get('nash:chat-outbox:v1')).length, 0, 'fila limpa após sucesso');
  history = JSON.parse(store.map.get('nash:chat-history:v1'));
  assert.equal(history.filter((m) => m.content === 'pergunta importante').length, 1, 'sem duplicata');
  assert.ok(history.some((m) => m.content === 'resposta no reenvio'));
});

test('UI: pendência de sessão anterior aparece ao abrir, sem gerar IA sozinha', async () => {
  const store = storage({
    'nash:chat-outbox:v1': JSON.stringify([{
      id: 'msg_antiga', content: 'oi', createdAt: new Date().toISOString(),
      status: 'quota', retryAt: null, attempts: 1,
    }]),
    'nash:chat-history:v1': JSON.stringify([{ role: 'user', content: 'oi', id: 'msg_antiga' }]),
  });
  let chatCalls = 0;
  const app = loadApp(store, { chat: async () => { chatCalls += 1; return { provider: 'groq', text: 'ok' }; } });
  const rendered = app.messageList.children.map((c) => c.textContent).join('\n');
  assert.match(rendered, /na fila aguardando provedor/);
  assert.equal(chatCalls, 0, 'não chamou IA sozinha ao abrir');
  assert.ok((app.windowListeners.online || []).length >= 1, 'recuperação ao reconectar registrada');
});
