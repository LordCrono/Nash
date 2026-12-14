const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

// Simula o service worker novo (2.0.3) assumindo sobre um cache
// antigo (2.0.1): é a transição que prendeu o dono no iPhone.
function loadSW(existingCaches) {
  const handlers = {};
  const deleted = [];
  const navigated = [];
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  const cacheStore = new Map(existingCaches.map((k) => [k, new Map()]));
  const self = {
    registration: { scope: 'https://lordcrono.github.io/Nash/' },
    location: { origin: 'https://lordcrono.github.io' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => { skipWaitingCalls++; },
    clients: {
      claim: async () => { claimCalls++; },
      matchAll: async () => [{
        url: 'https://lordcrono.github.io/Nash/index.html',
        navigate: async (url) => { navigated.push(url); },
      }],
    },
  };
  const caches = {
    open: async (name) => {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      return { add: async () => {}, put: async () => {} };
    },
    keys: async () => [...cacheStore.keys()],
    delete: async (key) => { deleted.push(key); return cacheStore.delete(key); },
    match: async () => undefined,
  };
  const sandbox = { self, caches, URL, Request, Response, console, Promise };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), sandbox);
  async function fire(type) {
    let waited;
    handlers[type]({ waitUntil: (p) => { waited = p; } });
    await waited;
  }
  return { fire, deleted, navigated, stats: () => ({ skipWaitingCalls, claimCalls }) };
}

test('transição 2.0.1 -> 2.0.3: install ativa sozinho (skipWaiting), sem clique', async () => {
  const sw = loadSW(['nash-2.0.1-shell']);
  await sw.fire('install');
  assert.equal(sw.stats().skipWaitingCalls, 1);
});

test('transição 2.0.1 -> 2.0.3: activate apaga cache antigo, assume e navega cliente aberto', async () => {
  const sw = loadSW(['nash-2.0.1-shell', 'outro-projeto-cache']);
  await sw.fire('install');
  await sw.fire('activate');
  assert.deepEqual(sw.deleted, ['nash-2.0.1-shell']); // não apaga cache de outro projeto
  assert.equal(sw.stats().claimCalls, 1);
  assert.deepEqual(sw.navigated, ['https://lordcrono.github.io/Nash/index.html']);
});

test('primeira instalação: não navega cliente (sem cache antigo)', async () => {
  const sw = loadSW([]);
  await sw.fire('install');
  await sw.fire('activate');
  assert.deepEqual(sw.deleted, []);
  assert.deepEqual(sw.navigated, []);
});

test('versão coerente 2.0.3 em todos os lugares', () => {
  for (const f of ['index.html', 'VERSION', 'sw.js', 'nash-updates.js']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(s, /2\.0\.3/, f);
    assert.doesNotMatch(s, /2\.0\.2/, f);
  }
  const updates = JSON.parse(fs.readFileSync(path.join(root, 'updates.json'), 'utf8'));
  assert.equal(updates.channels.stable.latest, '2.0.3');
  assert.equal(updates.versions[0].version, '2.0.3');
});

test('atualização não depende de clique: auto-apply + waiting liberado + reload no controllerchange', () => {
  const s = fs.readFileSync(path.join(root, 'nash-updates.js'), 'utf8');
  // checkForUpdate aplica sozinho ao detectar versão nova
  assert.match(s, /checkState = "available";\s+render\(\);\s+\/\/ RECUPERAÇÃO P0[\s\S]{0,200}applyUpdate\(\);/);
  // worker em waiting recebe SKIP_WAITING sem clique
  assert.match(s, /worker\.postMessage\(\{ type: "SKIP_WAITING" \}\)/);
  // controllerchange recarrega uma vez
  assert.match(s, /controllerchange/);
});

test('banner de missão parada obsoleto é dispensado; histórico salva ao fechar', () => {
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  assert.match(app, /list\[list\.length - 1\]\.id !== interrupted\.id/);
  assert.match(app, /nash:mission-resume-dismissed/);
  assert.match(app, /addEventListener\("pagehide", saveChatHistory\)/);
  assert.match(app, /nash:chat-history:v1/);
});
