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
