// Memória operacional do Arsenal: descobertas, integrações, problemas,
// soluções, desempenho, testes, limites e decisões — para nunca repetir
// pesquisa ou implementação já concluída.
// Persistência: arquivo JSON versionado no repo (log.json) nesta etapa;
// espelho no Supabase (tabela memories/decisions) é etapa futura atrás de flag.

export class OperationalMemory {
  constructor(entries = []) {
    this.entries = [...entries];
  }

  record(type, data = {}) {
    const entry = { type, at: new Date().toISOString(), ...data };
    this.entries.push(entry);
    return entry;
  }

  byType(type) { return this.entries.filter((e) => e.type === type); }

  // Já pesquisamos/integramos isto? Evita retrabalho.
  seen(name) {
    return this.entries.some((e) =>
      ['discovery', 'integration', 'audit-passed'].includes(e.type) && e.name === name);
  }

  decisions() { return this.byType('decision'); }

  toJSON() { return JSON.stringify(this.entries, null, 2); }

  static fromJSON(text) {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('log de memória deve ser array');
    return new OperationalMemory(parsed);
  }
}
