/* Regressões dos itens 1–3 da auditoria final das PRs #255+#256.
   Cada cenário adversarial reproduzido pela auditoria vira teste permanente. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { JsonFileStore, TaskOrchestrator, redact, safeError } from '../src/index.js';

const mission = (id, overrides = {}) => ({
  id,
  name: id,
  objective: `Objetivo ${id}`,
  priority: 'P2',
  resources: { branch: `feat/${id}`, files: [`${id}.txt`] },
  ...overrides,
});

// --- Item 1 (média-alta): redação vazava nomes comuns fora da lista --------

const COMPOSITE_LEAKS = [
  'senha=SEGREDO1',
  'senha: SEGREDO2',
  'SENHA=SEGREDO3',
  'Senha: SEGREDO4',
  'secret_key=SEGREDO5',
  'db_password=SEGREDO6',
  'my_token=SEGREDO7',
  'authToken=SEGREDO8',
  'session_id=SEGREDO9',
  'aws_secret_access_key=SEGREDO10',
  'DB_PASSWORD=SEGREDO11',
  'dbPassword=SEGREDO12',
  'apiKey=SEGREDO13',
  'private_key=SEGREDO14',
  'accessKey=SEGREDO15',
  'authtoken=SEGREDO16',
  'app.senha=SEGREDO17',
  '--token SEGREDO18',
  '--senha=SEGREDO19',
  '--api-key SEGREDO20',
  '--auth-token SEGREDO21',
  '<password>SEGREDO22</password>',
  '<authToken>SEGREDO23</authToken>',
  '<senha>SEGREDO24</senha>',
  '<user password="SEGREDO25">x</user>',
  String.raw`{\"password\": \"SEGREDO26\"}`,
  String.raw`\"senha\":\"SEGREDO27\"`,
  '?senha=SEGREDO28&x=1',
  'https://exemplo.invalid/?session_id=SEGREDO29&author=joao',
  'erro: senha=SEGREDO30',
  'note: token: SEGREDO31',
  'token_value=SEGREDO32',
];

test('item 1: chaves compostas, CLI, XML e JSON escapado não vazam', () => {
  for (const sample of COMPOSITE_LEAKS) {
    const output = redact(`falha ao conectar: ${sample} (tentativa 2)`);
    assert.equal(output.includes('SEGREDO'), false, `vazou: ${sample} -> ${output}`);
    assert.ok(output.includes('[REDACTED]'), `sem marcador de redação: ${sample}`);
  }
  // Erro, objeto aninhado e chaves de objeto compostas: mesmo caminho.
  const error = safeError(new Error('falha senha=SEGREDO1 --token SEGREDO18'));
  assert.equal(JSON.stringify(error).includes('SEGREDO'), false);
  const object = redact({
    author: 'equipe',
    authToken: 'SEGREDO8',
    idempotencyKey: 'abc-123',
    nested: { db_password: 'SEGREDO6', senha: 'SEGREDO1', name: 'ok' },
  });
  assert.equal(JSON.stringify(object).includes('SEGREDO'), false);
  assert.equal(object.author, 'equipe');
  assert.equal(object.idempotencyKey, 'abc-123');
  // Idempotente também nos formatos novos.
  assert.equal(redact(redact('senha=SEGREDO1 fim')), 'senha=[REDACTED] fim');
  assert.equal(redact(redact('--token SEGREDO18 fim')), '--token [REDACTED] fim');
});

test('item 1: redação não destrói texto legítimo (author inclusive)', () => {
  const legit = [
    'token de acesso expirado, renovar sessão',
    'a secretaria confirmou o horário',
    'branch feat/token-refresh criada',
    'arquivo secret.txt movido para operations/',
    'secret.txt: movido ontem',
    'passwordless login habilitado',
    'author=equipe-nash',
    'author: equipe',
    'Author=Equipe',
    'authority=local',
    'idempotencyKey=abc-123',
    'monkey=banana',
    'keyboard=abnt2',
    'secretaria=recepcao',
    'tokenizer=bert',
    '--verbose ligado',
    '--token --verbose',
    '<author>equipe</author>',
    '?author=joao&page=2',
    'erro: operacao concluida',
  ];
  for (const sample of legit) assert.equal(redact(sample), sample, `destruiu: ${sample}`);
});

test('item 1: formatos compostos redigidos no estado vivo e persistido', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit2-'));
  const path = join(directory, 'missions.json');
  const store = new JsonFileStore(path);
  await store.load();
  const orchestrator = new TaskOrchestrator({ store });
  await orchestrator.register(
    mission('vazamento-composto', {
      owner: 'dono senha=SEGREDO1',
      responsible: 'agente --token SEGREDO18',
      objective: 'usar authToken=SEGREDO8 e <password>SEGREDO22</password>',
      resources: {
        branch: 'feat/x session_id=SEGREDO9',
        files: ['operations/secret_key=SEGREDO5.txt'],
        environment: 'preview aws_secret_access_key=SEGREDO10',
        database: ['db db_password=SEGREDO6'],
        apis: ['api my_token=SEGREDO7'],
      },
    }),
    { executor: async () => 'resultado senha: SEGREDO2' },
  );
  await orchestrator.runAvailable();
  const live = JSON.stringify(await orchestrator.get('vazamento-composto'));
  assert.equal(live.includes('SEGREDO'), false, `estado vivo vazou: ${live}`);
  const persisted = await readFile(path, 'utf8');
  assert.equal(persisted.includes('SEGREDO'), false, 'arquivo persistido vazou');
});

test('item 1: painel renderizado não exibe formatos compostos', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  class StubElement {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.dataset = {};
      this._text = '';
    }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(' '); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; this._text = ''; }
    setAttribute() {}
  }
  const byId = new Map();
  const document = {
    createElement: (tag) => new StubElement(tag),
    getElementById: (id) => {
      if (!byId.has(id)) byId.set(id, new StubElement('div'));
      return byId.get(id);
    },
  };
  const marker = 'senha=SEGREDO1 authToken=SEGREDO8 --token SEGREDO18 <password>SEGREDO22</password>';
  const state = {
    updatedAt: '2026-12-13T22:00:00-03:00',
    missions: [{
      id: 'm1', name: `Missão ${marker}`, objective: `Objetivo ${marker}`,
      priority: 'P2', state: 'BLOCKED', owner: `dono ${marker}`,
      responsible: `agente ${marker}`, dependencies: [`dep ${marker}`],
      resources: {
        branch: `feat/x ${marker}`, environment: `preview ${marker}`,
        files: [`operations/${marker}.txt`], database: [`db ${marker}`],
        apis: [`api ${marker}`], cpu: 1, memoryMb: 128, storageMb: 16, apiUnits: 1,
      },
      checkpoint: { summary: `Checkpoint ${marker}`, completedSteps: [`etapa ${marker}`], updatedAt: '2026-12-13T22:00:00-03:00' },
      createdAt: '2026-12-13T22:00:00-03:00', updatedAt: '2026-12-13T22:00:00-03:00',
      attempts: 1, paused: false, lastHeartbeatAt: null,
      error: { message: `Erro ${marker}` }, logs: [],
      result: { summary: `Resultado ${marker}` }, nextAction: `Ação ${marker}`,
    }],
  };
  const context = vm.createContext({
    document,
    fetch: async () => ({ ok: true, json: async () => state }),
    Intl, Date, Set, Map, console,
  });
  vm.runInContext(source, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const rendered = [...byId.values()].map((el) => el.textContent).join('\n');
  assert.equal(rendered.includes('SEGREDO'), false, `painel vazou:\n${rendered}`);
  assert.ok(rendered.includes('Missão'), 'painel não renderizou a missão');
  assert.ok(rendered.includes('[REDACTED]'));
});

// --- Item 2 (média-alta): lost update com holder pausado além do stale ----

test('item 2: heartbeat impede quebra de lock de save longo além do stale', async () => {
  const { access } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit2-'));
  const path = join(directory, 'missions.json');
  const seed = new JsonFileStore(path);
  await seed.load();
  await seed.save({ version: 1, note: 'base', missions: [], events: [] });

  // Holder "lento": pausa 900ms com o temporário pronto, 3x a janela stale.
  const holder = new JsonFileStore(path, {
    lockStaleMs: 300,
    lockTimeoutMs: 4000,
    lockRetryMs: 20,
    onBeforeRename: () => new Promise((resolve) => setTimeout(resolve, 900)),
  });
  await holder.load();
  const contender = new JsonFileStore(path, {
    lockStaleMs: 300,
    lockTimeoutMs: 4000,
    lockRetryMs: 20,
  });
  await contender.load();

  const holderSave = holder.save({ version: 1, note: 'holder', missions: [], events: [] });
  // Espera o holder adquirir o lock antes de lançar o concorrente.
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      await access(`${path}.lock`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  const contenderSave = contender.save({ version: 1, note: 'contender', missions: [], events: [] });

  await holderSave; // heartbeat manteve o lock vivo durante a pausa
  await assert.rejects(
    contenderSave,
    (error) => error.code === 'STORE_CONFLICT',
    'concorrente deveria ver STORE_CONFLICT, não sobrescrever',
  );
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'holder');
});

test('item 2: holder pausado com lock quebrado aborta sem sobrescrever', async () => {
  const { readdir, writeFile } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit2-'));
  const path = join(directory, 'missions.json');
  const seed = new JsonFileStore(path);
  await seed.load();
  await seed.save({ version: 1, note: 'base', missions: [], events: [] });

  // Simula o interleaving do SIGSTOP: enquanto o holder está pausado antes
  // do rename, outro escritor quebra o lock stale, grava a versão nova e
  // mantém o lock dele. Ao retomar, o holder deve abortar.
  const holder = new JsonFileStore(path, {
    lockStaleMs: 300,
    onBeforeRename: async () => {
      await writeFile(`${path}.lock`, '999999:breaker');
      await writeFile(path, `${JSON.stringify({ version: 1, note: 'breaker', missions: [], events: [] })}\n`);
    },
  });
  await holder.load();
  await assert.rejects(
    () => holder.save({ version: 1, note: 'holder-pausado', missions: [], events: [] }),
    (error) => error.code === 'STORE_CONFLICT',
  );
  // Versão mais nova intacta, lock do breaker não removido pelo holder e
  // nenhum temporário órfão deixado para trás.
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'breaker');
  assert.equal(await readFile(`${path}.lock`, 'utf8'), '999999:breaker');
  const leftovers = (await readdir(directory)).filter((name) => name.includes('.tmp-'));
  assert.deepEqual(leftovers, []);
});

// --- Item 3 (média-alta): falha de store na entrada da quarentena ---------

// Store que falha só ao persistir a entrada em quarentena (blockedReason
// quarantine/validation-quarantine), com segredo na mensagem de erro.
async function quarantineEntryFailureStore() {
  const { MemoryStore } = await import('../src/index.js');
  const inner = new MemoryStore();
  const control = { armed: true };
  const store = {
    load: () => inner.load(),
    save: async (state) => {
      const entering = state.missions.some((m) =>
        ['quarantine', 'validation-quarantine'].includes(m.blockedReason),
      );
      if (control.armed && entering) throw new Error('disco cheio senha=SEGREDO1');
      return inner.save(state);
    },
  };
  return { store, control };
}

test('item 3: falha ao persistir entrada em quarentena não vaza lock nem erro cru', async () => {
  const { store, control } = await quarantineEntryFailureStore();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    let calls = 0;
    const orchestrator = new TaskOrchestrator({
      store,
      heartbeatTimeoutMs: 20,
      quarantineGraceMs: 10,
      sleep: async () => {},
    });
    await orchestrator.register(mission('zombie-entrada'), {
      executor: async () => {
        calls += 1;
        if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 150));
        return 'ok';
      },
    });

    // Não lança erro cru: resolve com a missão BLOCKED em quarentena.
    const [result] = await orchestrator.runAvailable();
    assert.equal(result.state, 'BLOCKED');
    assert.equal(result.blockedReason, 'quarantine');
    assert.match(result.nextAction, /quarentena/i);
    assert.ok(orchestrator.persistenceError, 'falha de persistência não registrada');
    assert.equal(JSON.stringify(orchestrator.persistenceError).includes('SEGREDO'), false);
    // Lock preservado durante a quarentena (com dono), não vazado.
    assert.equal(orchestrator.locks.snapshot().length > 0, true);

    control.armed = false;
    await new Promise((resolve) => setTimeout(resolve, 300)); // assentamento
    assert.deepEqual(unhandled, [], 'unhandled rejection escapou para o host');
    assert.deepEqual(orchestrator.locks.snapshot(), [], 'lock vazou após assentamento');
    const settled = await orchestrator.get('zombie-entrada');
    assert.match(settled.nextAction, /retomar explicitamente/i);

    // Retomada explícita funciona: nenhum lock permanente bloqueia o recurso.
    await orchestrator.resume('zombie-entrada');
    const done = await orchestrator.execute('zombie-entrada');
    assert.equal(done.state, 'COMPLETED');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('item 3: falha ao persistir quarentena do validador não vaza lock', async () => {
  const { store, control } = await quarantineEntryFailureStore();
  let validations = 0;
  const orchestrator = new TaskOrchestrator({
    store,
    heartbeatTimeoutMs: 20,
    quarantineGraceMs: 10,
    sleep: async () => {},
  });
  await orchestrator.register(mission('validador-entrada'), {
    executor: async () => 'resultado',
    validator: async () => {
      validations += 1;
      if (validations === 1) await new Promise((resolve) => setTimeout(resolve, 150));
      return true;
    },
  });

  const [result] = await orchestrator.runAvailable();
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.blockedReason, 'validation-quarantine');
  assert.ok(orchestrator.persistenceError, 'falha de persistência não registrada');
  assert.equal(JSON.stringify(orchestrator.persistenceError).includes('SEGREDO'), false);
  assert.equal(orchestrator.locks.snapshot().length > 0, true);

  control.armed = false;
  await new Promise((resolve) => setTimeout(resolve, 300)); // assentamento
  assert.deepEqual(orchestrator.locks.snapshot(), [], 'lock vazou após assentamento');

  await orchestrator.resume('validador-entrada');
  const done = await orchestrator.execute('validador-entrada');
  assert.equal(done.state, 'COMPLETED');
});
