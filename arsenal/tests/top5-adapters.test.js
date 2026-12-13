// Integração Top 5 provada no módulo real: Registry + Orchestrator +
// CapabilityEngine + gate. Execução Python real só com venv pinado
// apontado por NASH_TOP5_PYTHON_<ID> (senão skip declarado, nunca PASS falso).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArsenal } from '../index.js';
import { assertExecutable } from '../adapters/gate.js';
import { TOP5_TOOLS } from '../adapters/top5.js';

const catalog = JSON.parse(readFileSync(new URL('../registry/catalog.json', import.meta.url), 'utf8'));
const arsenal = createArsenal({ catalog });
const { registry, orchestrator, capability } = arsenal;

test('catálogo: status Top 5 conforme evidência (sem pular degrau)', () => {
  assert.equal(registry.get('MarkItDown').status, 'VALIDATED');
  assert.equal(registry.get('DuckDB').status, 'VALIDATED');
  assert.equal(registry.get('librosa').status, 'IMPLEMENTED');
  assert.equal(registry.get('faster-whisper').status, 'IMPLEMENTED');
  assert.equal(registry.get('Demucs (HTDemucs v4)').status, 'AUDITED');
  for (const name of ['MarkItDown', 'DuckDB', 'librosa', 'faster-whisper']) {
    const t = registry.get(name);
    assert.ok(t.evidence.integration.includes('arsenal/adapters/'), name);
    assert.ok(t.evidence.test.includes('no módulo'), name);
  }
});

test('gate: autorizadas executam; Demucs/DISCOVERED/versão errada recusados', () => {
  for (const spec of TOP5_TOOLS) {
    const tool = registry.get(spec.name);
    assertExecutable({ id: spec.id, status: tool.status, version: spec.version });
    assert.throws(
      () => assertExecutable({ id: spec.id, status: tool.status, version: '9.9.9' }),
      /VERSÃO NÃO VALIDADA/);
  }
  assert.throws(() => assertExecutable({ id: 'demucs', status: 'AUDITED' }), /BLOCKED/);
  assert.throws(() => assertExecutable({ id: 'desconhecida', status: 'DISCOVERED' }), /NÃO AUTORIZADA/);
  assert.throws(() => assertExecutable({ status: 'VALIDATED' }), /sem id/);
});

test('orchestrator real: só VALIDATED são candidatas; IMPLEMENTED/Demucs fora', () => {
  const names = (cap) => orchestrator.candidates(cap).map((c) => c.tool.name);
  assert.ok(names('HTML').includes('MarkItDown'));
  assert.ok(names('SQL analítico').includes('DuckDB'));
  assert.ok(!names('BPM/beat tracking').includes('librosa'));
  assert.ok(!names('STT').includes('faster-whisper'));
  assert.ok(!names('stems').some((n) => n.includes('Demucs')));
  assert.equal(orchestrator.adapters.has('Demucs (HTDemucs v4)'), false);
});

test('capability engine real reconhece as capacidades validadas', () => {
  const map = capability.capabilityMap();
  assert.equal(map.get('HTML').nivel, 'possui');
  assert.equal(map.get('SQL analítico').nivel, 'possui');
  assert.equal(map.get('BPM/beat tracking').nivel, 'incompleta');
});

test('operação fora da allowlist é recusada antes de qualquer processo', async () => {
  const adapter = orchestrator.adapters.get('DuckDB');
  await assert.rejects(() => adapter.run('drop-tudo', {}), /operação não permitida/);
});

const duckPython = process.env.NASH_TOP5_PYTHON_DUCKDB;
test('job real DuckDB via Orchestrator (venv pinado)', { skip: !duckPython && 'NASH_TOP5_PYTHON_DUCKDB não definido' }, async () => {
  const out = await orchestrator.execute('SQL analítico', 'analyze', {
    table: 'faixas',
    records: [
      { genero: 'trap', plays: 10 }, { genero: 'trap', plays: 5 },
      { genero: 'boombap', plays: 7 },
    ],
    sql: 'SELECT genero, SUM(plays) AS total FROM faixas GROUP BY genero ORDER BY genero',
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.tool, 'DuckDB');
  assert.deepEqual(out.result.rows, [
    { genero: 'boombap', total: 7 }, { genero: 'trap', total: 15 },
  ]);
});

const mdPython = process.env.NASH_TOP5_PYTHON_MARKITDOWN;
test('job real MarkItDown via Orchestrator (venv pinado)', { skip: !mdPython && 'NASH_TOP5_PYTHON_MARKITDOWN não definido' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nash-top5-'));
  const file = join(dir, 'doc.html');
  writeFileSync(file, '<html><body><h1>Marcador Nash</h1><p>conteudo sintetico</p></body></html>');
  const out = await orchestrator.execute('HTML', 'convert', { path: file });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.tool, 'MarkItDown');
  assert.match(out.result.markdown, /Marcador Nash/);
});
