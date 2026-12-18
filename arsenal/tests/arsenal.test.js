import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToolRegistry, validateTool } from '../registry/registry.js';
import { BaseAdapter, restAdapter, mcpAdapter, localProcessAdapter, databaseAdapter } from '../adapter/adapter.js';
import { supabaseAdapter } from '../adapter/supabase-adapter.js';
import { ToolOrchestrator, scoreTool } from '../orchestrator/orchestrator.js';
import { DiscoveryEngine, evaluateCandidate, securityGate } from '../discovery/discovery.js';
import { OperationalMemory } from '../memory/operational-memory.js';

const baseTool = (over = {}) => ({
  name: 'FerramentaX', category: 'database', description: 'banco de teste',
  capabilities: ['database'], status: 'DISCOVERED', docs_url: 'https://example.com/docs',
  credentials_required: 'none', permissions: [], limits: 'free tier',
  cost: { free_route: true, credit_card_required: false, real_cost: 'R$ 0' },
  version: '1.0', dependencies: [], tests: 'none', last_verified: '2026-12-13',
  license: 'MIT', evidence: {}, ...over,
});

test('registry: ACTIVE sem evidência é recusado', () => {
  const errors = validateTool(baseTool({ status: 'ACTIVE' }));
  assert.ok(errors.some((e) => e.includes('evidence.integration')));
  assert.ok(errors.some((e) => e.includes('evidence.test')));
});

test('registry: segredo embutido é recusado', () => {
  const errors = validateTool(baseTool({ description: 'chave sk-1234567890abcdef' }));
  assert.ok(errors.some((e) => e.includes('segredo')));
});

test('registry: transições respeitam a escada de evidência', () => {
  const r = new ToolRegistry([baseTool()]);
  assert.throws(() => r.transition('FerramentaX', 'ACTIVE'), /transição proibida/);
  r.transition('FerramentaX', 'AUDITED');
  r.transition('FerramentaX', 'APPROVED');
  assert.throws(() => r.transition('FerramentaX', 'IMPLEMENTED'), /evidence.integration/);
  r.transition('FerramentaX', 'IMPLEMENTED', { integration: 'adapter x' });
  assert.throws(() => r.transition('FerramentaX', 'VALIDATED'), /evidence.test nova/);
  r.transition('FerramentaX', 'VALIDATED', { test: 'suite 10/10' });
  assert.throws(() => r.transition('FerramentaX', 'ACTIVE'), /novas/);
  const active = r.transition('FerramentaX', 'ACTIVE',
    { integration: 'wiring runtime v1', test: 'smoke runtime 5/5' });
  assert.equal(active.status, 'ACTIVE');
});

test('registry: busca por capacidade e freeOnly', () => {
  const r = new ToolRegistry([
    baseTool(),
    baseTool({ name: 'PagaY', capabilities: ['database'], cost: { free_route: false, credit_card_required: true } }),
  ]);
  assert.equal(r.byCapability('database').length, 2);
  assert.deepEqual(r.freeOnly().map((t) => t.name), ['FerramentaX']);
});

test('adapter: validação de parâmetros e desativação', async () => {
  const a = new BaseAdapter({ name: 'T', kind: 'rest', execute: async () => 1 });
  await assert.rejects(() => a.run('op', {}, { q: { type: 'string', required: true } }), /obrigatório/);
  a.disable();
  await assert.rejects(() => a.run('op'), /desativado/);
});

test('adapter: timeout é respeitado', async () => {
  const a = new BaseAdapter({ name: 'Lenta', kind: 'rest', timeoutMs: 30, execute: () => new Promise((r) => setTimeout(r, 200)) });
  await assert.rejects(() => a.run('op'), /timeout/);
});

test('adapter REST com fetch simulado', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => '{"pong":true}' });
  const a = restAdapter({ name: 'API', baseUrl: 'https://api.example.com', capabilities: ['ping'], fetchImpl });
  const out = await a.run('ping', { path: '/ping' });
  assert.deepEqual(out.result, { pong: true });
});

test('adapter MCP sem transporte falha claro; com transporte funciona', async () => {
  const sem = mcpAdapter({ name: 'MCP1', capabilities: ['tools'] });
  await assert.rejects(() => sem.run('tools/list'), /não configurado/);
  const com = mcpAdapter({
    name: 'MCP2', capabilities: ['tools'],
    transport: { send: async (msg) => ({ jsonrpc: '2.0', id: msg.id, result: { tools: [] } }) },
  });
  const out = await com.run('tools/list');
  assert.deepEqual(out.result, { tools: [] });
});

test('adapter banco recusa tabela inválida e sem cliente', async () => {
  const sem = databaseAdapter({ name: 'DB1', capabilities: ['database'] });
  await assert.rejects(() => sem.run('select', { table: 'x' }), /não configurado/);
  const com = databaseAdapter({ name: 'DB2', capabilities: ['database'], client: { query: async (q) => q } });
  await assert.rejects(() => com.run('select', { table: 'x; drop table y' }), /inválida/);
});

test('adapter Supabase fail-closed sem configuração', async () => {
  const a = supabaseAdapter({ env: {} });
  await assert.rejects(() => a.run('select', { table: 'memories' }), /não configurado/);
});

test('adapter Supabase heartbeat exige secret e faz INSERT real (simulado)', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, method: opts.method });
    return { ok: true, status: 201, json: async () => [{ id: 1, source: 'nash-arsenal' }] };
  };
  const semSecret = supabaseAdapter({ env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pub' }, fetchImpl });
  await assert.rejects(() => semSecret.run('heartbeat', {}), /secret/);
  const comSecret = supabaseAdapter({ env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sec' }, fetchImpl });
  const out = await comSecret.run('heartbeat', {});
  assert.equal(out.result[0].id, 1);
  assert.equal(calls.at(-1).method, 'POST');
});

test('discovery: candidato pago vira BLOCKED; incompleto fica DISCOVERED', () => {
  const registry = new ToolRegistry();
  const engine = new DiscoveryEngine({ registry, memory: new OperationalMemory() });
  const pago = engine.ingest({ name: 'PagoZ', category: 'ai', purpose: 'modelo', credit_card_required: true, free_route: false });
  assert.equal(pago.tool.status, 'BLOCKED');
  const incompleto = engine.ingest({ name: 'NovoW', category: 'ai', purpose: 'modelo', free_route: true, credit_card_required: false });
  assert.equal(incompleto.tool.status, 'DISCOVERED');
  const audit = engine.audit('NovoW', { name: 'NovoW', free_route: true });
  assert.equal(audit.ok, false);
});

test('discovery: avaliação completa + gate promove para AUDITED', () => {
  const registry = new ToolRegistry();
  const engine = new DiscoveryEngine({ registry });
  const candidate = {
    name: 'BoaV', category: 'database', purpose: 'banco', capabilities: ['database'],
    license: 'Apache-2.0', free_limits: '500MB', credit_card_required: false, free_route: true,
    dependencies: [], architecture_compatibility: 'REST', self_hosting: 'sim',
    security_risks: 'baixo', real_cost: 'R$ 0', alternatives: ['Supabase'],
    credentials_required: 'api key em secret/env', docs_url: 'https://example.com',
  };
  engine.ingest(candidate);
  assert.equal(evaluateCandidate(candidate).complete, true);
  assert.equal(securityGate(candidate).pass, true);
  const audit = engine.audit('BoaV', candidate);
  assert.equal(audit.ok, true);
  assert.equal(registry.get('BoaV').status, 'AUDITED');
});

test('orchestrator: escolhe por score e tenta alternativa em falha', async () => {
  const registry = new ToolRegistry([
    baseTool({ name: 'Fraca', status: 'VALIDATED', capabilities: ['audio'], evidence: { integration: 'x', test: 'y' } }),
    baseTool({ name: 'Forte', status: 'VALIDATED', capabilities: ['audio'], reliability: 10, evidence: { integration: 'x', test: 'y' } }),
  ]);
  const memory = new OperationalMemory();
  const orch = new ToolOrchestrator({ registry, memory });
  orch.registerAdapter(new BaseAdapter({ name: 'Forte', kind: 'rest', execute: async () => { throw Object.assign(new Error('caiu'), { code: 'DOWN' }); } }));
  orch.registerAdapter(new BaseAdapter({ name: 'Fraca', kind: 'rest', execute: async () => 'ok' }));
  const out = await orch.execute('audio', 'process');
  assert.equal(out.ok, true);
  assert.equal(out.tool, 'Fraca');
  assert.equal(out.tried[0].tool, 'Forte');
  assert.ok(memory.byType('orchestration-success').length === 1);
});

test('orchestrator: capacidade sem ferramenta informa claramente', async () => {
  const orch = new ToolOrchestrator({ registry: new ToolRegistry() });
  const out = await orch.execute('teletransporte', 'go');
  assert.equal(out.ok, false);
  assert.match(out.error, /nenhuma ferramenta/);
});

test('score penaliza cartão e premia free/open source', () => {
  const free = scoreTool(baseTool({ status: 'AUDITED' }));
  const paid = scoreTool(baseTool({ status: 'AUDITED', cost: { free_route: false, credit_card_required: true } }));
  assert.ok(free > paid);
});

test('caminho real local: FFmpeg via adaptador de processo', async () => {
  const ffmpeg = localProcessAdapter({
    name: 'FFmpeg', command: 'ffmpeg', allowedCommands: ['ffmpeg'],
    operationTemplates: { version: ['-version'] },
    capabilities: ['audio', 'video'], timeoutMs: 10000,
  });
  const registry = new ToolRegistry([
    baseTool({
      name: 'FFmpeg', category: 'audio', description: 'processamento de áudio/vídeo',
      capabilities: ['audio', 'video'], status: 'VALIDATED',
      evidence: { integration: 'local-process adapter', test: 'este teste' },
    }),
  ]);
  const orch = new ToolOrchestrator({ registry });
  orch.registerAdapter(ffmpeg);
  const out = await orch.execute('audio', 'version');
  assert.equal(out.ok, true);
  assert.match(out.result.stdout + out.result.stderr, /ffmpeg version/i);
});

test('catálogo inicial carrega e respeita a regra ACTIVE', async () => {
  const fs = await import('node:fs');
  const catalog = JSON.parse(fs.readFileSync(new URL('../registry/catalog.json', import.meta.url), 'utf8'));
  const registry = new ToolRegistry(catalog);
  assert.ok(registry.list().length >= 40);
  for (const t of registry.byStatus('ACTIVE')) {
    assert.ok(t.evidence.integration && t.evidence.test, `${t.name} ACTIVE sem evidência`);
  }
  for (const t of registry.byStatus('BLOCKED')) {
    assert.ok(t.status_reason, `${t.name} BLOCKED sem motivo`);
  }
});
