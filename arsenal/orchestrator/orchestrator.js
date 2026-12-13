// Tool Orchestrator — escolhe ferramenta por capacidade, confiabilidade,
// segurança e custo (nunca por preferência de fornecedor), executa via
// adaptador, verifica, registra e tenta alternativa em caso de falha.

const STATUS_RANK = {
  ACTIVE: 5, VALIDATED: 4, IMPLEMENTED: 3, APPROVED: 2,
  AUDITED: 1, DISCOVERED: 0, BLOCKED: -1, DEPRECATED: -1,
};

export function scoreTool(tool) {
  let score = (STATUS_RANK[tool.status] ?? 0) * 10;
  if (tool.cost?.free_route) score += 5;               // custo zero primeiro
  if (tool.cost?.credit_card_required) score -= 20;    // cartão = penalidade dura
  if (tool.license && /mit|apache|bsd|gpl|mpl|isc|unlicense/i.test(tool.license)) score += 3; // open source
  if (tool.reliability != null) score += Math.max(0, Math.min(10, tool.reliability));
  return score;
}

export class ToolOrchestrator {
  constructor({ registry, adapters = new Map(), memory = null }) {
    this.registry = registry;
    this.adapters = adapters; // nome da ferramenta -> BaseAdapter
    this.memory = memory;     // OperationalMemory opcional
    this.history = [];
  }

  registerAdapter(adapter) { this.adapters.set(adapter.name, adapter); }

  // Candidatas executáveis para uma capacidade, ordenadas por score.
  candidates(capability) {
    return this.registry.byCapability(capability)
      .filter((t) => STATUS_RANK[t.status] >= 0)
      .filter((t) => this.adapters.has(t.name) && this.adapters.get(t.name).enabled)
      .map((t) => ({ tool: t, score: scoreTool(t) }))
      .sort((a, b) => b.score - a.score);
  }

  async execute(capability, operation, params = {}, schema = {}) {
    const candidates = this.candidates(capability);
    if (!candidates.length) {
      const failure = {
        ok: false, capability, operation,
        error: `nenhuma ferramenta executável para a capacidade "${capability}"`,
        tried: [],
      };
      this.history.push({ ...failure, at: new Date().toISOString() });
      this.memory?.record('orchestration-failure', failure);
      return failure;
    }
    const tried = [];
    for (const { tool } of candidates) {
      const adapter = this.adapters.get(tool.name);
      try {
        const out = await adapter.run(operation, params, schema);
        const success = { ok: true, capability, operation, tool: tool.name, result: out.result, ms: out.ms, tried };
        this.history.push({ ...success, at: new Date().toISOString() });
        this.memory?.record('orchestration-success', { capability, operation, tool: tool.name, ms: out.ms });
        return success;
      } catch (err) {
        tried.push({ tool: tool.name, error: err.code ?? 'ERROR' });
        this.memory?.record('orchestration-attempt-failed', { capability, operation, tool: tool.name, error: err.code ?? 'ERROR' });
        // tenta a próxima alternativa
      }
    }
    const failure = {
      ok: false, capability, operation,
      error: `todas as ferramentas falharam para "${capability}"`,
      tried,
    };
    this.history.push({ ...failure, at: new Date().toISOString() });
    this.memory?.record('orchestration-failure', failure);
    return failure;
  }
}
