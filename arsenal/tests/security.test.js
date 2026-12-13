// Testes adversariais (revisão independente 2026-12-13): gates P0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToolRegistry } from '../registry/registry.js';
import { restAdapter, localProcessAdapter } from '../adapter/adapter.js';
import { supabaseAdapter } from '../adapter/supabase-adapter.js';
import { ToolOrchestrator } from '../orchestrator/orchestrator.js';
import { DiscoveryEngine, evaluateCandidate } from '../discovery/discovery.js';
import { OperationalMemory } from '../memory/operational-memory.js';

const base = (over = {}) => ({
  name: 'X', category: 'database', description: 'd', capabilities: ['database'],
  status: 'DISCOVERED', docs_url: 'https://example.com', credentials_required: 'none',
  permissions: [], limits: 'free', cost: { free_route: true, credit_card_required: false },
  version: '1', dependencies: [], tests: 'none', last_verified: '2026-12-13',
  license: 'MIT', evidence: {}, ...over,
});

test('orchestrator nunca executa DISCOVERED nem quem exige cartão', async () => {
  const registry = new ToolRegistry([
    base({ name: 'Descoberta', status: 'DISCOVERED' }),
    base({ name: 'Cartao', status: 'VALIDATED', evidence: { integration: 'x', test: 'y' },
      cost: { free_route: true, credit_card_required: true } }),
  ]);
  const orch = new ToolOrchestrator({ registry });
  assert.equal(orch.candidates('database').length, 0);
  const out = await orch.execute('database', 'select');
  assert.equal(out.ok, false);
});

test('REST recusa SSRF (URL absoluta/protocol-relative) e DELETE', async () => {
  const a = restAdapter({ name: 'R', baseUrl: 'https://api.example.com',
    fetchImpl: async () => { throw new Error('não devia chamar'); } });
  await assert.rejects(() => a.run('op', { path: 'https://evil.example/x' }), /relativo/);
  await assert.rejects(() => a.run('op', { path: '//evil.example/x' }), /relativo/);
  await assert.rejects(() => a.run('op', { path: '/x', method: 'DELETE' }), /método/);
});

test('processo local sem template de operação é recusado', async () => {
  const a = localProcessAdapter({ name: 'P', command: 'ffmpeg', allowedCommands: ['ffmpeg'] });
  await assert.rejects(() => a.run('qualquer', { args: ['-i', '/etc/passwd'] }), /template/);
});

test('registry não vaza referência mutável', () => {
  const r = new ToolRegistry([base()]);
  r.get('X').status = 'ACTIVE';
  assert.equal(r.get('X').status, 'DISCOVERED');
});

test('discovery: cartão desconhecido não promove a AUDITED', () => {
  const cand = { name: 'Y', category: 'database', purpose: 'p', capabilities: ['database'],
    license: 'MIT', free_limits: 'x', credit_card_required: 'talvez',
    dependencies: [], architecture_compatibility: 'REST', self_hosting: 'sim',
    security_risks: 'baixo', real_cost: 'R$ 0', alternatives: ['Z'],
    credentials_required: 'none', docs_url: 'https://example.com' };
  assert.equal(evaluateCandidate(cand).complete, false);
  const engine = new DiscoveryEngine({ registry: new ToolRegistry([base({ name: 'Y' })]) });
  assert.equal(engine.audit('Y', { ...cand, name: 'Outro' }).ok, false);
});

test('supabase select com só secret é recusado (RLS)', async () => {
  const a = supabaseAdapter({ env: { SUPABASE_URL: 'https://x.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_teste' },
    fetchImpl: async () => { throw new Error('não devia chamar'); } });
  await assert.rejects(() => a.run('select', { table: 'memories' }), /publishable/);
});

test('memória operacional: type/at não são forjáveis', () => {
  const m = new OperationalMemory();
  const e = m.record('decision', { type: 'forjado', at: '2000-01-01', decision: 'x' });
  assert.equal(e.type, 'decision');
  assert.notEqual(e.at, '2000-01-01');
});
