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
  assert.equal(seen.url, 'https://text.pollinations.ai/openai');
  assert.equal(seen.body.model, 'openai-fast');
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
  assert.match(html, /VERSÃO 2\.10\.0/);
  assert.doesNotMatch(html, /Mesmo rosto, mesmos piercings/);
});

// ---------- Finalização PR #254: download, persistência, limites, mobile ----------

const vm = require('node:vm');

function fakeElement(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    listeners: {},
    attributes: {},
    className: '',
    textContent: '',
    value: '',
    disabled: false,
    hidden: false,
    parentNode: null,
    scrollTop: 0,
    scrollHeight: 0,
    classList: {
      _set: new Set(),
      add(...names) { names.forEach((n) => this._set.add(n)); },
      toggle(name, force) { if (force) this._set.add(name); else this._set.delete(name); },
      contains(name) { return this._set.has(name); },
    },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    prepend(child) { child.parentNode = this; this.children.unshift(child); },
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
      const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      (this.listeners.click || []).forEach((fn) => fn(event));
      return event;
    },
  };
  // href/download como no navegador: a propriedade reflete o atributo.
  for (const prop of ['href', 'download']) {
    Object.defineProperty(el, prop, {
      get() { return el.attributes[prop] || ''; },
      set(v) { el.attributes[prop] = String(v); },
    });
  }
  return el;
}

// Carrega o App.js de verdade num DOM mínimo (sem jsdom, R$ 0).
// store: objeto de storage reutilizável entre "recarregamentos".
function loadApp(options) {
  const opts = options || {};
  const store = opts.store || storage();
  const form = fakeElement('form');
  const input = fakeElement('input');
  const messageList = fakeElement('div');
  const statusText = fakeElement('span');
  const sendButton = fakeElement('button');
  const downloadEl = opts.withDownload === false ? null : fakeElement('a');
  const chatRoot = fakeElement('section');
  chatRoot.querySelector = (sel) => (sel.includes('#messages') ? messageList : null);
  chatRoot.querySelectorAll = () => [];
  form.closest = () => chatRoot;
  form.querySelector = () => sendButton;
  form.parentElement = chatRoot;
  form.parentNode = chatRoot;
  const byId = { 'chat-form': form, 'user-input': input };
  if (downloadEl) byId['mission-download'] = downloadEl;
  const documentStub = {
    getElementById: (id) => byId[id] || null,
    querySelector: (sel) => (sel === '.status-text' ? statusText : null),
    querySelectorAll: () => [],
    createElement: (tag) => fakeElement(tag),
    addEventListener() {},
  };
  const windowStub = {
    localStorage: store,
    NashRouter: opts.router || null,
    addEventListener() {},
  };
  const sandbox = {
    document: documentStub,
    window: windowStub,
    navigator: {},
    console: { log() {}, warn() {}, error() {} },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout,
    clearTimeout,
  };
  const code = fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'App.js' });
  return { form, input, messageList, statusText, downloadEl, store };
}

test('download: listener de clique registrado e clique baixa com nome do arquivo', () => {
  const app = loadApp();
  assert.ok(app.downloadEl, 'elemento mission-download existe no DOM simulado');
  assert.equal((app.downloadEl.listeners.click || []).length, 1,
    'exatamente um listener de click registrado');
  // Como showMissionResult faz ao concluir a missão:
  app.downloadEl.href = 'blob:https://lordcrono.github.io/abc-123';
  app.downloadEl.download = 'nash-imagem-42.png';
  const event = app.downloadEl.click();
  assert.equal(event.defaultPrevented, false, 'clique com imagem não é bloqueado');
  assert.equal(app.downloadEl.getAttribute('href'), 'blob:https://lordcrono.github.io/abc-123');
  assert.equal(app.downloadEl.download, 'nash-imagem-42.png', 'nome do arquivo preservado');
});

test('download: sem imagem gerada, clique não navega para "#" nem quebra', () => {
  const app = loadApp();
  const event = app.downloadEl.click(); // href ainda ausente (estado inicial do HTML)
  assert.equal(event.defaultPrevented, true);
  app.downloadEl.href = '#';
  assert.equal(app.downloadEl.click().defaultPrevented, true);
  // Com href mas sem nome: ganha nome padrão em vez de baixar sem nome.
  app.downloadEl.href = 'https://image.pollinations.ai/prompt/teste?seed=1';
  app.downloadEl.download = '';
  assert.equal(app.downloadEl.click().defaultPrevented, false);
  assert.equal(app.downloadEl.download, 'nash-imagem.png');
});

test('download: elemento ausente não quebra a inicialização do chat', () => {
  const app = loadApp({ withDownload: false });
  assert.equal(app.statusText.textContent, 'Chat pronto');
});

test('histórico persiste após "recarregar" (novo carregamento lê o storage)', async () => {
  const store = storage();
  const router = {
    chat: async () => ({ provider: 'pollinations', text: 'Resposta que deve sobreviver.' }),
  };
  const first = loadApp({ store, router });
  first.input.value = 'pergunta antes de recarregar';
  await first.form.listeners.submit[0]({ preventDefault() {} });
  const saved = JSON.parse(store.map.get('nash:chat-history:v1'));
  assert.deepEqual(saved.map((m) => m.role), ['user', 'assistant']);

  // "Recarregar": App.js roda de novo, mesmo localStorage, DOM novo.
  const second = loadApp({ store, router });
  const rendered = second.messageList.children.map((c) => c.textContent);
  assert.deepEqual(rendered, ['pergunta antes de recarregar', 'Resposta que deve sobreviver.']);
});

for (const status of [402, 429, 503]) {
  test(`limite HTTP ${status}: erro visível com HTTP/retry e mensagem salva`, async () => {
    const store = storage();
    const router = {
      chat: async () => ({
        provider: 'local-fallback',
        text: 'Não consegui falar com nenhum provedor de IA agora.',
        attempts: [{
          provider: 'pollinations', ok: false, status,
          retryAfter: '45', message: 'limite anônimo atingido',
        }],
      }),
    };
    const app = loadApp({ store, router });
    app.input.value = 'oi';
    await app.form.listeners.submit[0]({ preventDefault() {} });
    const rendered = app.messageList.children.map((c) => c.textContent).join('\n');
    assert.match(rendered, new RegExp(`HTTP ${status}`), 'HTTP visível na conversa');
    assert.match(rendered, /tente novamente após 45s/, 'retry visível na conversa');
    assert.equal(app.statusText.textContent, 'IA indisponível');
    const saved = JSON.parse(store.map.get('nash:chat-history:v1'));
    assert.equal(saved[0].content, 'oi', 'mensagem do usuário ficou salva');
    // O roteador preserva status/retryAfter da tentativa (contrato já coberto
    // no 402; aqui o mesmo formato é exercido para 429/503 na UI).
  });
}

test('roteador preserva HTTP 429/503 e Retry-After nas tentativas', async () => {
  for (const status of [429, 503]) {
    const router = loadFresh('nash-router.js', {}, 'lordcrono.github.io', async () => ({
      ok: false,
      status,
      headers: { get: (name) => (name === 'Retry-After' ? '45' : null) },
      text: async () => 'indisponível no momento',
    }));
    const result = await router.chat([{ role: 'user', content: 'oi' }]);
    assert.equal(result.provider, 'local-fallback');
    assert.equal(result.attempts[0].provider, 'pollinations');
    assert.equal(result.attempts[0].status, status);
    assert.equal(result.attempts[0].retryAfter, '45');
  }
});

test('contratos mobile 375pt verificáveis em HTML/CSS', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  // Viewport e elementos acessíveis do chat/status/download.
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover">/);
  assert.match(html, /class="status-text"/);
  assert.match(html, /id="messages"/);
  assert.match(html, /id="chat-form"/);
  assert.match(html, /id="user-input"/);
  assert.match(html, /id="mission-download"[^>]*download/);
  // Sem rolagem horizontal e largura fluida.
  assert.match(css, /html \{[^}]*overflow-x: hidden;/s);
  assert.match(css, /body \{[^}]*overflow-x: hidden;/s);
  assert.match(css, /\.app \{[^}]*width: 100%;/s);
  assert.match(css, /img, svg, video \{\s*max-width: 100%;/);
  // Faixa que cobre 375pt: status visível (inline, com ellipsis) e bolha <= 94%.
  const small = css.match(/@media \(max-width: 400px\) \{([\s\S]*?)\n\}/);
  assert.ok(small, 'media query max-width:400px existe (cobre 375pt)');
  assert.match(small[1], /\.status-text \{\s*display: inline;/);
  assert.match(small[1], /\.message \{\s*max-width: 94%;/);
  // Nenhuma largura fixa acima de 375px que force overflow (max-width não conta).
  const fixed = [...css.matchAll(/(?<![-\w])width: (\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(fixed.every((w) => w <= 375), `larguras fixas: ${fixed.join(', ')}`);
});
