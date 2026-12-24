// Testes da Operação Aquisição Total: Capability Engine, agentes
// especializados e adaptadores locais reais (ffprobe/loudnorm/SQLite).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolRegistry } from '../registry/registry.js';
import catalog from '../registry/catalog.json' with { type: 'json' };
import { CapabilityEngine, ACQUISITION_CATEGORIES } from '../capability/capability-engine.js';
import { AgentEcosystem, SharedContext, SPECIALIZED_AGENTS } from '../agents/specialized-agents.js';
import { ffprobeAdapter, loudnormMeasureAdapter, sqliteAdapter } from '../adapter/local-tools.js';
import { ToolOrchestrator } from '../orchestrator/orchestrator.js';

const tools = catalog.tools ?? catalog;
const registry = new ToolRegistry(tools);

test('capability engine: resumo honesto a partir do catálogo real', () => {
  const engine = new CapabilityEngine(registry);
  const s = engine.summary();
  assert.ok(s.total_capacidades > 0);
  // FFmpeg/Cloudflare/GitHub ACTIVE => alguma capacidade possuída existe.
  assert.ok(s.possui.length > 0, 'deve haver capacidades possuídas (ACTIVE)');
  // Nenhuma capacidade só de ferramenta BLOCKED pode contar como possuída.
  for (const cap of s.possui) assert.ok(!s.bloqueada.includes(cap));
});

test('capability engine: lacunas cobrem as categorias de aquisição', () => {
  const engine = new CapabilityEngine(registry);
  const gaps = engine.categoryGaps();
  assert.equal(gaps.length, ACQUISITION_CATEGORIES.length);
  for (const g of gaps) assert.ok(['possui', 'incompleta', 'adquirivel', 'bloqueada', 'ausente'].includes(g.nivel));
});

test('capability engine: recomendações = fila de priorização', async () => {
  const engine = new CapabilityEngine(registry);
  const recs = await engine.recommendAcquisitions(10);
  assert.equal(recs.length, 10);
  for (const r of recs) assert.ok(['AUDITED', 'APPROVED', 'DISCOVERED'].includes(r.tool.status));
});

test('agentes: 10 especializados com verificador diferente de si', () => {
  assert.equal(SPECIALIZED_AGENTS.length, 10);
  for (const a of SPECIALIZED_AGENTS) assert.notEqual(a.verificador, a.id);
});

test('agentes: contexto compartilhado respeita escopo', () => {
  const eco = new AgentEcosystem();
  const audio = eco.agent('audio');
  eco.context.set(audio, 'studio-audio:mix', { lufs: -14 });
  assert.deepEqual(eco.context.get(audio, 'studio-audio:mix'), { lufs: -14 });
  assert.throws(() => eco.context.set(audio, 'security:secret', 1), /sem permissão/);
});

test('agentes: missão sem orchestrator falha claro, não finge', async () => {
  const eco = new AgentEcosystem();
  const r = await eco.runMission({ agentId: 'audio', capability: 'análise de loudness', operation: 'measure' });
  assert.equal(r.ok, false);
  assert.match(r.error, /não configurado/);
});

test('adaptadores locais reais: ffprobe + loudnorm medem sem alterar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nash-arsenal-'));
  const wav = join(dir, 'tom.wav');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ar', '48000', wav],
    { stdio: 'ignore' });
  const probe = await ffprobeAdapter().run('probe', { path: wav });
  assert.equal(probe.ok, true);
  assert.ok(probe.result.streams.length >= 1);
  const loud = await loudnormMeasureAdapter().run('measure', { path: wav });
  assert.equal(loud.ok, true);
  assert.ok(Number.isFinite(loud.result.integrated_lufs));
  assert.equal(loud.result.original_preservado, true);
  // Operação destrutiva é recusada por desenho.
  await assert.rejects(() => loudnormMeasureAdapter().run('normalize', { path: wav }), /não permitida/);
});

test('adaptador SQLite real: CRUD parametrizado em memória', async () => {
  const db = sqliteAdapter();
  await db.run('exec', { sql: 'create table memoria (chave text primary key, valor text)' });
  await db.run('run', { sql: 'insert into memoria values (?, ?)', values: ['teste', 'valor'] });
  const rows = await db.run('query', { sql: 'select valor from memoria where chave = ?', values: ['teste'] });
  assert.equal(rows.result[0].valor, 'valor');
  await assert.rejects(
    () => db.run('run', { sql: 'drop table memoria; select 1' }), /uma instrução/);
});

test('missão completa: agente de áudio + catálogo real + verificação cruzada', async () => {
  const { createArsenal } = await import('../index.js');
  const dir = mkdtempSync(join(tmpdir(), 'nash-arsenal-'));
  const wav = join(dir, 'tom.wav');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1', '-ar', '48000', wav],
    { stdio: 'ignore' });
  const { agents } = createArsenal({ catalog: tools, env: {} });
  const r = await agents.runMission({
    agentId: 'audio', capability: 'análise de loudness', operation: 'measure',
    params: { path: wav },
    verify: async (res) => Number.isFinite(res.result?.integrated_lufs),
  });
  assert.equal(r.ok, true);
  assert.equal(r.verified, true);
  assert.equal(r.verifier, 'validacao');
  // Agente fora da capacidade é recusado.
  const fora = await agents.runMission({
    agentId: 'imagem', capability: 'análise de loudness', operation: 'measure', params: { path: wav },
  });
  assert.equal(fora.ok, false);
  assert.match(fora.error, /não cobre/);
});

import priorities from '../registry/priorities.json' with { type: 'json' };
import { topPriorities, topForValidation } from '../registry/prioritization.js';
import { readFileSync } from 'node:fs';

test('catálogo expandido: 500+ candidatos, 30 categorias, sem duplicados', () => {
  assert.ok(tools.length >= 500, `esperado >=500, veio ${tools.length}`);
  const names = tools.map((t) => t.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, 'nomes duplicados no catálogo');
  const cats = new Set(tools.map((t) => t.acquisition_category));
  for (const c of ACQUISITION_CATEGORIES) assert.ok(cats.has(c), `categoria sem candidato: ${c}`);
  // Descoberta não auditada nunca alega rota gratuita verificada.
  for (const t of tools.filter((x) => x.status === 'DISCOVERED')) {
    assert.notEqual(t.cost?.free_route, true, `${t.name}: DISCOVERED com free_route=true`);
  }
  for (const t of tools.filter((x) => x.status === 'BLOCKED')) {
    assert.equal(t.cost?.free_route, false, `${t.name}: BLOCKED sem free_route=false`);
  }
});

test('priorização: top100 e top30 reproduzíveis a partir do catálogo', () => {
  assert.equal(priorities.top100.length, 100);
  assert.equal(priorities.top30_validation.length, 30);
  assert.deepEqual(topPriorities(tools, 100).map((x) => x.name),
    priorities.top100.map((x) => x.name));
  assert.deepEqual(topForValidation(tools, 30).map((x) => x.name),
    priorities.top30_validation.map((x) => x.name));
  for (const x of priorities.top30_validation) assert.equal(x.status, 'AUDITED');
});

test('adaptadores locais recusam URL, flag e SQL perigoso', async () => {
  await assert.rejects(() => ffprobeAdapter().run('probe', { path: 'http://169.254.169.254/latest' }), /path local inválido/);
  await assert.rejects(() => loudnormMeasureAdapter().run('measure', { path: '-i' }), /path local inválido/);
  const db = sqliteAdapter();
  await assert.rejects(() => db.run('query', { sql: 'with x as (insert into t values (1) returning *) select * from x' }), /apenas SELECT/);
  await assert.rejects(() => db.run('exec', { sql: 'attach database "x.db" as x' }), /CREATE TABLE\/INDEX|não permitida/);
  await assert.rejects(() => db.run('run', { sql: '/*c*/ pragma journal_mode=wal' }), /não permitida/);
  await assert.rejects(() => db.run('run', { sql: 'drop table t' }), /INSERT\/UPDATE\/DELETE/);
  await assert.rejects(() => ffprobeAdapter().run('probe', { path: 'concat:/etc/passwd' }), /path local inválido/);
});

test('painel escapa dados do catálogo e marca pendências', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8');
  assert.match(html, /const esc =/);
  assert.match(html, /esc\(t\.name\)/);
  assert.match(html, /Testar \(pendente\)/);
  assert.match(html, /id="status"/);
  assert.match(html, /id="stats"/);
});
