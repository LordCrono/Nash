/* Regressões dos achados da auditoria independente da PR #255.
   Cada cenário adversarial da auditoria vira teste permanente aqui. */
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

// --- Achado 1 (médio): redação incompleta em texto livre -------------------

const LEAK_SAMPLES = [
  'password=SEGREDO1',
  'token: SEGREDO2',
  'token=SEGREDO3 solto',
  '"api_key": "SEGREDO4"',
  "client_secret = 'SEGREDO5'",
  'secret:SEGREDO6',
  'gho_SEGREDO7abc',
  'ghu_SEGREDO8abc',
  'ghs_SEGREDO9abc',
  'ghr_SEGREDO10abc',
  'AKIASEGREDO123456789', // AKIA + 16
  'xoxb-SEGREDO11-abc',
  'xoxp-SEGREDO12-abc',
  '-----BEGIN RSA PRIVATE KEY-----\nSEGREDO13\n-----END RSA PRIVATE KEY-----',
  '-----BEGIN PRIVATE KEY-----\nSEGREDO14 truncado',
];

test('achado 1: redact cobre password=/token:/gho_/AKIA/xoxb-/PEM', () => {
  for (const sample of LEAK_SAMPLES) {
    const output = redact(`erro ao conectar: ${sample} (tentativa 2)`);
    assert.equal(output.includes('SEGREDO'), false, `vazou: ${sample} -> ${output}`);
    assert.ok(output.includes('[REDACTED]'), `sem marcador de redação: ${sample}`);
  }
  // Erro, objeto aninhado e resultado passam pelo mesmo caminho.
  const error = safeError(new Error('falha password=SEGREDO1 gho_SEGREDO7abc'));
  assert.equal(JSON.stringify(error).includes('SEGREDO'), false);
  assert.equal(JSON.stringify(redact({ a: [{ b: 'token: SEGREDO2' }] })).includes('SEGREDO'), false);
  // Idempotente: redigir de novo não acumula colchetes nem degrada o texto.
  assert.equal(redact(redact('token: SEGREDO2 fim')), 'token: [REDACTED] fim');
});

test('achado 1: redação não destrói texto legítimo sem valor de segredo', () => {
  const legit = [
    'token de acesso expirado, renovar sessão',
    'a secretaria confirmou o horário',
    'branch feat/token-refresh criada',
    'arquivo secret.txt movido para operations/',
    'passwordless login habilitado',
    'auth: fluxo revisado e aprovado', // chave + separador redige o valor seguinte por segurança
  ];
  for (const sample of legit.slice(0, 5)) assert.equal(redact(sample), sample);
  // Documentado: "auth: <palavra>" é tratado como chave=valor e redigido.
  assert.equal(redact(legit[5]).includes('fluxo'), false);
});

test('achado 1: owner/resources redigidos no estado vivo e persistido', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-'));
  const path = join(directory, 'missions.json');
  const store = new JsonFileStore(path);
  await store.load();
  const orchestrator = new TaskOrchestrator({ store });
  await orchestrator.register(
    mission('vazamento', {
      owner: 'dono password=SEGREDO1',
      responsible: 'agente gho_SEGREDO7abc',
      objective: 'usar token: SEGREDO2 no deploy',
      resources: {
        branch: 'feat/x password=SEGREDO1',
        files: ['operations/token=SEGREDO3.txt'],
        environment: 'preview xoxb-SEGREDO11-abc',
        database: ['db AKIASEGREDO123456789'],
        apis: ['api secret:SEGREDO6'],
      },
    }),
    { executor: async () => 'resultado password=SEGREDO1' },
  );
  await orchestrator.runAvailable();
  const live = JSON.stringify(await orchestrator.get('vazamento'));
  assert.equal(live.includes('SEGREDO'), false, `estado vivo vazou: ${live}`);
  const persisted = await readFile(path, 'utf8');
  assert.equal(persisted.includes('SEGREDO'), false, 'arquivo persistido vazou');
});

test('achado 1: painel renderizado não exibe segredo em nenhum campo', async () => {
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
  const marker = 'password=SEGREDO1 gho_SEGREDO7abc';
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

// --- Achado 2 (médio): CAS não atômico entre processos --------------------

test('achado 2: save sem load recusa sobrescrever arquivo existente', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-'));
  const path = join(directory, 'missions.json');
  const first = new JsonFileStore(path);
  await first.load();
  await first.save({ version: 1, note: 'original', missions: [], events: [] });

  const blind = new JsonFileStore(path);
  await assert.rejects(
    () => blind.save({ version: 1, note: 'sobrescrita cega', missions: [], events: [] }),
    (error) => error.code === 'STORE_NOT_LOADED' && /load\(\) obrigatório/.test(error.message),
  );
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'original');

  // Arquivo inexistente: primeiro save sem load continua permitido.
  const fresh = new JsonFileStore(join(directory, 'novo.json'));
  await fresh.save({ version: 1, note: 'criado', missions: [], events: [] });
  assert.equal(JSON.parse(await readFile(join(directory, 'novo.json'), 'utf8')).note, 'criado');
});

test('achado 2: lockfile ocupado recusa com timeout; lock stale é quebrado', async () => {
  const { writeFile, utimes } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-'));
  const path = join(directory, 'missions.json');
  const store = new JsonFileStore(path, { lockTimeoutMs: 200, lockRetryMs: 20, lockStaleMs: 1000 });
  await store.load();
  await store.save({ version: 1, note: 'v1', missions: [], events: [] });

  // Outro processo "segurando" o lock agora.
  await writeFile(`${path}.lock`, '999999:outro');
  await assert.rejects(
    () => store.save({ version: 1, note: 'v2', missions: [], events: [] }),
    (error) => error.code === 'STORE_LOCK_TIMEOUT',
  );
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'v1');

  // Lock abandonado (mtime antigo): quebrado e save prossegue.
  const old = new Date(Date.now() - 60_000);
  await utimes(`${path}.lock`, old, old);
  await store.save({ version: 1, note: 'v2', missions: [], events: [] });
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'v2');
});

test('achado 2: corrida real entre 2 processos não perde atualização em silêncio', async () => {
  const { spawn } = await import('node:child_process');
  const { writeFile } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-race-'));
  const path = join(directory, 'missions.json');
  const seed = new JsonFileStore(path);
  await seed.load();
  await seed.save({ version: 1, note: 'base', missions: [], events: [] });

  // Filho: carrega, espera a largada sincronizada e salva payload grande.
  const childSource = `
    import { existsSync } from 'node:fs';
    import { JsonFileStore } from ${JSON.stringify(new URL('../src/store.js', import.meta.url).href)};
    const [path, note, goFile] = process.argv.slice(2);
    const store = new JsonFileStore(path);
    await store.load();
    while (!existsSync(goFile)) await new Promise((r) => setTimeout(r, 2));
    try {
      await store.save({ version: 1, note, missions: [], events: [{ filler: 'x'.repeat(2_000_000) }] });
      console.log('ok');
    } catch (error) {
      console.log(error.code ?? 'ERRO');
    }
  `;
  const childPath = join(directory, 'child.mjs');
  await writeFile(childPath, childSource);
  const goFile = join(directory, 'go');
  const run = (note) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [childPath, path, note, goFile], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', () => resolve({ note, result: out.trim(), err }));
  });
  const racers = [run('processo-a'), run('processo-b')];
  await new Promise((resolve) => setTimeout(resolve, 300)); // ambos carregaram
  await writeFile(goFile, 'go');
  const results = await Promise.all(racers);

  const winners = results.filter((r) => r.result === 'ok');
  const losers = results.filter((r) => r.result === 'STORE_CONFLICT');
  assert.equal(winners.length, 1, `esperado 1 vencedor: ${JSON.stringify(results)}`);
  assert.equal(losers.length, 1, `perdedor deve ver STORE_CONFLICT: ${JSON.stringify(results)}`);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, winners[0].note);
});

// --- Achado 3 (baixo): lock não canonicalizado -----------------------------

test('achado 3: variantes de caminho conflitam com o lock original', async () => {
  const { ResourceLockManager, normalizeResourcePath } = await import('../src/index.js').then(
    async (index) => ({ ...index, ...(await import('../src/model.js')) }),
  );
  assert.equal(normalizeResourcePath('operations/src/../secret.txt'), 'operations/secret.txt');
  assert.equal(normalizeResourcePath('/operations/secret.txt'), 'operations/secret.txt');
  assert.equal(normalizeResourcePath('./operations//secret.txt'), 'operations/secret.txt');
  assert.equal(normalizeResourcePath('OPERATIONS/Secret.TXT'), 'operations/secret.txt');
  assert.equal(normalizeResourcePath('operations\\secret.txt'), 'operations/secret.txt');
  assert.equal(normalizeResourcePath('../fora.txt'), '../fora.txt');

  const locks = new ResourceLockManager();
  assert.equal(locks.tryAcquire('a', ['file:operations/secret.txt']).acquired, true);
  for (const variant of [
    'file:operations/src/../secret.txt',
    'file:/operations/secret.txt',
    'file:./operations//secret.txt',
    'file:OPERATIONS/SECRET.TXT',
    'file:operations\\secret.txt',
  ]) {
    assert.equal(locks.tryAcquire('b', [variant]).acquired, false, `furou o lock: ${variant}`);
  }
  // Glob continua funcional após canonicalização, inclusive com caixa.
  assert.equal(locks.tryAcquire('b', ['file:Operations/**']).acquired, false);
  // Caminho realmente distinto não conflita.
  assert.equal(locks.tryAcquire('b', ['file:operations/outro.txt']).acquired, true);
  assert.equal(locks.tryAcquire('b', ['file:../secret.txt']).acquired, true);
});

// --- Achado 4 (baixo): temporário previsível segue symlink -----------------

test('achado 4: symlink no temporário previsível não é seguido', async () => {
  const { lstat, symlink, writeFile } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-'));
  const path = join(directory, 'missions.json');
  const victim = join(directory, 'vitima.txt');
  await writeFile(victim, 'conteúdo original da vítima');
  // Symlink plantado exatamente no nome previsível antigo do 1º save.
  await symlink(victim, `${path}.tmp-${process.pid}-1`);

  const store = new JsonFileStore(path);
  await store.load();
  await store.save({ version: 1, note: 'estado', missions: [], events: [] });

  assert.equal(await readFile(victim, 'utf8'), 'conteúdo original da vítima');
  assert.equal((await lstat(path)).isSymbolicLink(), false);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'estado');
});

test('achado 4: symlink no caminho final é substituído, não seguido', async () => {
  const { lstat, symlink, writeFile } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'nash-audit-'));
  const path = join(directory, 'missions.json');
  const victim = join(directory, 'vitima.txt');
  await writeFile(victim, JSON.stringify({ version: 1, note: 'vítima', missions: [], events: [] }));
  await symlink(victim, path);

  const store = new JsonFileStore(path);
  await store.load();
  await store.save({ version: 1, note: 'novo estado', missions: [], events: [] });

  assert.equal(JSON.parse(await readFile(victim, 'utf8')).note, 'vítima');
  assert.equal((await lstat(path)).isSymbolicLink(), false);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).note, 'novo estado');
});

// --- Achado 5 (baixo): unhandled rejection no assentamento da quarentena --

test('achado 5: falha ao persistir quarantine-settled não derruba o host', async () => {
  const { MemoryStore } = await import('../src/index.js');
  const inner = new MemoryStore();
  let failSaves = false;
  const store = {
    load: () => inner.load(),
    save: async (state) => {
      if (failSaves) throw new Error('disco cheio password=SEGREDO1');
      return inner.save(state);
    },
  };
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const orchestrator = new TaskOrchestrator({
      store,
      heartbeatTimeoutMs: 20,
      quarantineGraceMs: 10,
      sleep: async () => {},
    });
    await orchestrator.register(mission('zombie-persistencia'), {
      executor: async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return 'tarde';
      },
    });
    const [result] = await orchestrator.runAvailable();
    assert.equal(result.state, 'BLOCKED'); // quarentena
    failSaves = true; // assentamento vai falhar ao persistir o evento
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.deepEqual(unhandled, [], 'unhandled rejection escapou para o host');
    assert.ok(orchestrator.persistenceError, 'erro de persistência não registrado');
    assert.equal(JSON.stringify(orchestrator.persistenceError).includes('SEGREDO'), false);
    // Locks liberados no assentamento apesar da falha de persistência.
    assert.deepEqual(orchestrator.locks.snapshot(), []);
    const settled = await orchestrator.get('zombie-persistencia');
    assert.match(settled.nextAction, /retomar explicitamente/i);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});
