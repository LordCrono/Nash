// Job operacional real do Arsenal Top 5 — mesma entrada para executor
// local efêmero e GitHub Actions (rota gratuita, R$ 0, só sintéticos).
// Uso: node arsenal/executor/run-job.mjs --tool markitdown|duckdb [--store jobs.json] [--evidence evidence.json]
// Fluxo: catálogo real -> createArsenal (Orchestrator + gate) -> JobQueue
// (idempotência/checkpoint/retry/custo) -> adaptador Python pinado ->
// validação de marcadores/valores conhecidos. Exit != 0 se não conferir.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArsenal } from '../index.js';
import { JobQueue } from './job-queue.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
    return acc;
  }, []));
const tool = args.tool;
if (!['markitdown', 'duckdb'].includes(tool)) {
  console.error('uso: --tool markitdown|duckdb');
  process.exit(2);
}
const route = process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'executor-local-efemero';
const work = mkdtempSync(join(tmpdir(), 'nash-operational-job-'));
const storePath = args.store ?? join(work, 'jobs.json');

const catalog = JSON.parse(readFileSync(new URL('../registry/catalog.json', import.meta.url), 'utf8'));
const { orchestrator, registry } = createArsenal({ catalog });
const queue = new JobQueue({ orchestrator, storePath, route, backoffMs: 500 });

let jobSpec;
let validate;
if (tool === 'markitdown') {
  const fixture = join(work, 'fixture.html');
  writeFileSync(fixture, '<html><body><h1>NASH OPERATIONAL</h1>'
    + '<p>marcador-alfa</p><ul><li>marcador-beta</li></ul></body></html>');
  jobSpec = { capability: 'HTML', operation: 'convert', params: { path: fixture } };
  validate = (result) => {
    const text = JSON.stringify(result);
    return ['NASH OPERATIONAL', 'marcador-alfa', 'marcador-beta'].every((m) => text.includes(m));
  };
} else {
  const records = [
    { genero: 'trap', plays: 100 }, { genero: 'trap', plays: 250 },
    { genero: 'boom_bap', plays: 70 }, { genero: 'drill', plays: 30 },
  ];
  jobSpec = {
    capability: 'SQL analítico', operation: 'analyze',
    params: {
      table: 'faixas', records,
      sql: 'SELECT genero, SUM(plays) AS total FROM faixas GROUP BY genero ORDER BY total DESC',
    },
  };
  validate = (result) => {
    const rows = result?.rows ?? [];
    const trap = rows.find((r) => JSON.stringify(r).includes('trap'));
    return result?.imported === 4 && trap != null && JSON.stringify(trap).includes('350');
  };
}

const started = Date.now();
const { job, deduplicated } = queue.enqueue(jobSpec);
const summary = await queue.runAll();
const done = queue.get(job.id);
const validated = done.state === 'COMPLETED' && validate(done.result);
const evidence = {
  tool,
  catalogStatus: registry.get(tool === 'markitdown' ? 'MarkItDown' : 'DuckDB')?.status ?? null,
  route,
  jobId: done.id,
  deduplicated,
  state: done.state,
  attempts: done.attempts,
  recovered: done.recovered,
  executedBy: done.tool,
  validated,
  cost: done.cost,
  resources: done.resources,
  checkpoints: done.checkpoints.map((c) => c.state),
  totalMs: Date.now() - started,
  summary,
  error: done.error,
};
if (args.evidence) writeFileSync(args.evidence, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 2));
process.exit(validated ? 0 : 1);
