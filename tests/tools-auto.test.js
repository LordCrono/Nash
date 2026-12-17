// Ferramentas rodando sozinhas e simultâneas via broadcast/fila:
// disparo paralelo real, estado honesto vindo do servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const auto = require(path.join(root, 'nash-tools-auto.js'));
const tools = require(path.join(root, 'nash-tools-manual.js'));

test('Auto: texto do broadcast manda executar, com regra R$0', () => {
  const tool = tools.toolById('arena-multi-modelo');
  const text = auto.buildJobText(tool, '  Qual o melhor refrão?  ');
  assert.match(text, /FERRAMENTA AUTOMÁTICA/);
  assert.match(text, /Arena/);
  assert.match(text, /Executem esta tarefa agora/);
  assert.match(text, /R\$0/);
  assert.match(text, /Qual o melhor refrão\?$/);
});

test('Auto: fila enfileira, limita e ignora prompt vazio', () => {
  let q = [];
  q = auto.enqueue(q, auto.createJob(tools.toolById('ponytail'), 'revisa isso'));
  q = auto.enqueue(q, auto.createJob(tools.toolById('wan'), '   '));
  assert.equal(q.length, 1);
  assert.equal(q[0].estado, 'na-fila');
  for (let i = 0; i < 30; i++) {
    q = auto.enqueue(q, auto.createJob(tools.toolById('wan'), 'job ' + i));
  }
  assert.equal(q.length, auto.MAX_JOBS);
});

test('Auto: dispara TODOS ao mesmo tempo (concorrência provada)', async () => {
  let q = [];
  for (const id of ['ponytail', 'arena-multi-modelo', 'ruflo-exercito', 'hyperframes-html-video']) {
    q = auto.enqueue(q, auto.createJob(tools.toolById(id), 'tarefa ' + id));
  }
  let inFlight = 0;
  let maxInFlight = 0;
  const sent = [];
  const sendFn = (texto) => new Promise((resolve) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    sent.push(texto);
    setTimeout(() => {
      inFlight -= 1;
      resolve({ message: { id: 'm' + sent.length,
        broadcast: { aguardando: ['gpt', 'claude', 'gemini'], respostas: {} } } });
    }, 30);
  });
  const done = await auto.runQueue(q, sendFn);
  assert.equal(sent.length, 4);
  assert.equal(maxInFlight, 4, 'os 4 broadcasts estavam em voo juntos');
  for (const job of done) {
    assert.equal(job.estado, 'aguardando');
    assert.deepEqual(job.aguardando, ['gpt', 'claude', 'gemini']);
    assert.ok(job.messageId);
  }
});

test('Auto: erro num job não trava os outros', async () => {
  let q = [];
  q = auto.enqueue(q, auto.createJob(tools.toolById('wan'), 'a'));
  q = auto.enqueue(q, auto.createJob(tools.toolById('wan'), 'b'));
  let n = 0;
  const sendFn = () => {
    n += 1;
    if (n === 1) return Promise.reject(new Error('CORE sem login.'));
    return Promise.resolve({ message: { id: 'm2',
      broadcast: { aguardando: [], respostas: { muse: 'ok' } } } });
  };
  const done = await auto.runQueue(q, sendFn);
  assert.equal(done[0].estado, 'erro');
  assert.match(done[0].erro, /CORE sem login/);
  assert.equal(done[1].estado, 'respondido');
  assert.match(auto.jobLabel(done[1]), /todos responderam/);
});

test('Auto: estado vem do servidor (quem respondeu / aguardando)', async () => {
  let q = auto.enqueue([], auto.createJob(tools.toolById('ecc-equipe-completa'), 'x'));
  await auto.runQueue(q, () => Promise.resolve({ message: { id: 'msg-1',
    broadcast: { aguardando: ['gpt', 'gemini'], respostas: {} } } }));
  assert.match(auto.jobLabel(q[0]), /ninguém respondeu ainda/);
  auto.applyMessages(q, [{ id: 'msg-1',
    broadcast: { aguardando: ['gemini'], respostas: { gpt: 'r', muse: 'r' } } }]);
  assert.equal(q[0].estado, 'aguardando');
  assert.match(auto.jobLabel(q[0]), /GPT, Muse respondeu/);
  assert.match(auto.jobLabel(q[0]), /aguardando Gemini/);
  auto.applyMessages(q, [{ id: 'msg-1',
    broadcast: { aguardando: [], respostas: { gpt: 'r', muse: 'r', gemini: 'r' } } }]);
  assert.equal(q[0].estado, 'respondido');
});

test('Auto: UI ligada no painel, script no shell offline, sem scraping', () => {
  for (const id of ['tools-auto-add', 'tools-auto-run', 'tools-auto-clear',
    'tools-auto-status', 'tools-auto-queue']) {
    assert.match(html, new RegExp('id="' + id + '"'), id);
  }
  assert.match(html, /Rodar tudo simultâneo/);
  assert.match(html, /ao mesmo tempo/);
  assert.match(html, /<script src="nash-tools-auto\.js"><\/script>/);
  assert.equal((sw.match(/nash-tools-auto\.js/g) || []).length, 2);
  const js = fs.readFileSync(path.join(root, 'nash-tools-auto.js'), 'utf8');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest/);
  assert.match(js, /teamSend\(texto, "equipe"\)/);
  assert.match(js, /teamMessages\(100\)/);
});
