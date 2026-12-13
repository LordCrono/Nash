// Executor local efêmero do Arsenal — fila de jobs persistente, rastreável
// e recuperável, acionada pelo Orchestrator (que consulta o gate de
// autorização a cada execução; este módulo nunca executa ferramenta por
// conta própria nem promove status).
//
// Garantias:
//  - idempotência: mesma chave (explícita ou hash de capability+operation+
//    params) retorna o job existente — nunca duplica execução;
//  - checkpoint persistido a cada transição de estado (escrita atômica
//    tmp+rename, permissão 0600);
//  - recuperação: job RUNNING encontrado na carga (processo morreu no meio)
//    volta para QUEUED se ainda houver tentativas, marcado como recuperado;
//  - retry limitado com backoff apenas para falhas transitórias do
//    Orchestrator (ok:false com tried não vazio); recusa de gate/sem
//    candidata (tried vazio) é terminal — repetir não muda autorização;
//  - registro de custo (R$ 0, rota declarada) e de recursos (ms, RSS)
//    por tentativa;
//  - payload limitado: params serializados acima do teto são recusados
//    antes de enfileirar (comunicação NASH↔executor é JSON validado).
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const JOB_STATES = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED'];
const MAX_PARAMS_BYTES = 256 * 1024;

export function idempotencyKeyFor({ capability, operation, params = {} }) {
  const canonical = JSON.stringify({ capability, operation, params },
    Object.keys({ capability, operation, params }).sort());
  return createHash('sha256').update(canonical).digest('hex');
}

export class JobQueue {
  // orchestrator: ToolOrchestrator real (execute(capability, operation, params)).
  // storePath: arquivo JSON de checkpoints. sleep: injetável p/ testes.
  constructor({ orchestrator, storePath, maxAttempts = 3, backoffMs = 1000, sleep = null, route = 'executor-local-efemero' } = {}) {
    if (!orchestrator || typeof orchestrator.execute !== 'function') {
      throw new Error('JobQueue exige o Orchestrator real');
    }
    if (!storePath) throw new Error('JobQueue exige storePath para checkpoints');
    this.orchestrator = orchestrator;
    this.storePath = storePath;
    this.maxAttempts = maxAttempts;
    this.backoffMs = backoffMs;
    this.route = route;
    this._sleep = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.jobs = new Map();
    this._load();
    this._recover();
  }

  _load() {
    if (!existsSync(this.storePath)) return;
    const raw = JSON.parse(readFileSync(this.storePath, 'utf8'));
    for (const job of raw.jobs ?? []) this.jobs.set(job.id, job);
  }

  // Processo anterior morreu com job RUNNING: sem prova de conclusão,
  // o job volta à fila (idempotência protege contra duplicação lógica;
  // a ferramenta pode rodar de novo, o resultado é o do checkpoint final).
  _recover() {
    let changed = false;
    for (const job of this.jobs.values()) {
      if (job.state === 'RUNNING') {
        job.recovered = (job.recovered ?? 0) + 1;
        job.state = job.attempts < this.maxAttempts ? 'QUEUED' : 'FAILED';
        if (job.state === 'FAILED') job.error = 'interrompido sem tentativas restantes';
        job.checkpoints.push({ state: job.state, at: new Date().toISOString(), note: 'recuperação após reinicialização' });
        changed = true;
      }
    }
    if (changed) this._persist();
  }

  _persist() {
    mkdirSync(dirname(this.storePath), { recursive: true });
    const tmp = `${this.storePath}.tmp-${process.pid}-${randomUUID()}`;
    writeFileSync(tmp, JSON.stringify({ jobs: [...this.jobs.values()] }, null, 2),
      { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.storePath);
  }

  enqueue({ capability, operation, params = {}, idempotencyKey = null } = {}) {
    if (!capability || !operation) throw new Error('job exige capability e operation');
    const paramsJson = JSON.stringify(params);
    if (Buffer.byteLength(paramsJson) > MAX_PARAMS_BYTES) {
      throw new Error(`params acima do limite de ${MAX_PARAMS_BYTES} bytes`);
    }
    const key = idempotencyKey ?? idempotencyKeyFor({ capability, operation, params });
    for (const job of this.jobs.values()) {
      if (job.idempotencyKey === key) return { job, deduplicated: true };
    }
    const job = {
      id: randomUUID(),
      idempotencyKey: key,
      capability, operation, params,
      state: 'QUEUED',
      attempts: 0,
      recovered: 0,
      tool: null,
      result: null,
      error: null,
      cost: { currency: 'BRL', amount: 0, route: this.route },
      resources: [],
      checkpoints: [{ state: 'QUEUED', at: new Date().toISOString() }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    this._persist();
    return { job, deduplicated: false };
  }

  get(id) { return this.jobs.get(id) ?? null; }
  list() { return [...this.jobs.values()]; }

  // Processa a fila em ordem de criação, um job por vez (isolamento:
  // falha de um job não impede os seguintes).
  async runAll() {
    const summary = { completed: 0, failed: 0, skipped: 0 };
    for (const job of this.jobs.values()) {
      if (job.state !== 'QUEUED') { summary.skipped += 1; continue; }
      const ok = await this._runJob(job);
      if (ok) summary.completed += 1; else summary.failed += 1;
    }
    return summary;
  }

  async _runJob(job) {
    while (job.attempts < this.maxAttempts) {
      job.attempts += 1;
      job.state = 'RUNNING';
      job.updatedAt = new Date().toISOString();
      job.checkpoints.push({ state: 'RUNNING', attempt: job.attempts, at: job.updatedAt });
      this._persist();
      const started = Date.now();
      const rssBefore = process.memoryUsage().rss;
      let outcome;
      try {
        outcome = await this.orchestrator.execute(job.capability, job.operation, job.params);
      } catch (err) {
        outcome = { ok: false, error: err?.code ?? 'ERROR', tried: [{ error: err?.code ?? 'ERROR' }] };
      }
      job.resources.push({
        attempt: job.attempts,
        ms: Date.now() - started,
        rssDeltaBytes: process.memoryUsage().rss - rssBefore,
        route: this.route,
        costBrl: 0,
      });
      if (outcome.ok) {
        job.state = 'COMPLETED';
        job.tool = outcome.tool ?? null;
        job.result = outcome.result ?? null;
        job.error = null;
        job.updatedAt = new Date().toISOString();
        job.checkpoints.push({ state: 'COMPLETED', attempt: job.attempts, tool: job.tool, at: job.updatedAt });
        this._persist();
        return true;
      }
      job.error = outcome.error ?? 'falha sem detalhe';
      // Sem candidata/gate (tried vazio) é recusa de autorização: terminal.
      const terminal = !outcome.tried || outcome.tried.length === 0;
      if (terminal || job.attempts >= this.maxAttempts) {
        job.state = 'FAILED';
        job.updatedAt = new Date().toISOString();
        job.checkpoints.push({ state: 'FAILED', attempt: job.attempts, error: job.error, at: job.updatedAt });
        this._persist();
        return false;
      }
      job.state = 'QUEUED';
      job.checkpoints.push({ state: 'QUEUED', attempt: job.attempts, note: 'retry com backoff', at: new Date().toISOString() });
      this._persist();
      await this._sleep(this.backoffMs * 2 ** (job.attempts - 1));
    }
    return false;
  }
}
