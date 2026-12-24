// Universal Capability Engine — o Nash reconhece, a partir do Registry,
// quais capacidades possui, quais estão incompletas e quais pode adquirir.
// Nenhuma capacidade é declarada possuída sem evidência no catálogo:
//  - possuída: ferramenta ACTIVE ou VALIDATED (integração + teste)
//  - incompleta: IMPLEMENTED/APPROVED/AUDITED (existe caminho, falta prova)
//  - adquirível: apenas DISCOVERED (candidata, sem auditoria completa)
//  - bloqueada: só BLOCKED/DEPRECATED (sem rota gratuita viável hoje)

// As 30 categorias de aquisição da Operação Aquisição Total.
export const ACQUISITION_CATEGORIES = [
  'agentes autônomos/multiagentes', 'memória de curto/longo prazo',
  'RAG e busca semântica', 'bancos SQL/NoSQL', 'autenticação e autorização',
  'armazenamento de arquivos', 'automação de tarefas',
  'orquestração de workflows', 'modelos de linguagem', 'inferência local',
  'geração de imagens', 'geração de vídeos', 'edição/processamento de imagens',
  'produção musical/processamento de áudio', 'separação de stems',
  'mixagem/masterização assistidas', 'reconhecimento/síntese de voz',
  'transcrição automática', 'pesquisa/navegação web',
  'automação de navegadores', 'programação autônoma', 'Git/gestão de projetos',
  'segurança/auditoria', 'monitoramento/observabilidade',
  'infraestrutura/hospedagem', 'comunicação entre agentes',
  'APIs/integrações universais', 'análise de dados',
  'processamento de documentos', 'interfaces multimodais',
];

const LEVEL = {
  ACTIVE: 'possui', VALIDATED: 'possui',
  IMPLEMENTED: 'incompleta', APPROVED: 'incompleta', AUDITED: 'incompleta',
  DISCOVERED: 'adquirivel', BLOCKED: 'bloqueada', DEPRECATED: 'bloqueada',
};
const RANK = { possui: 3, incompleta: 2, adquirivel: 1, bloqueada: 0, ausente: -1 };

export class CapabilityEngine {
  constructor(registry) {
    if (!registry || typeof registry.list !== 'function') {
      throw new Error('CapabilityEngine exige um ToolRegistry');
    }
    this.registry = registry;
  }

  // Mapa capacidade -> { nivel, ferramentas: [{name,status}] }.
  // O nível de uma capacidade é o melhor nível entre suas ferramentas.
  capabilityMap() {
    const map = new Map();
    for (const tool of this.registry.list()) {
      for (const cap of tool.capabilities ?? []) {
        const nivel = LEVEL[tool.status] ?? 'adquirivel';
        const entry = map.get(cap) ?? { capability: cap, nivel: 'bloqueada', ferramentas: [] };
        entry.ferramentas.push({ name: tool.name, status: tool.status });
        if (RANK[nivel] > RANK[entry.nivel]) entry.nivel = nivel;
        map.set(cap, entry);
      }
    }
    return map;
  }

  // Resumo honesto: o que possui, o que está incompleto, o que pode adquirir.
  summary() {
    const map = this.capabilityMap();
    const out = { possui: [], incompleta: [], adquirivel: [], bloqueada: [] };
    for (const entry of map.values()) out[entry.nivel].push(entry.capability);
    for (const k of Object.keys(out)) out[k].sort();
    return { ...out, total_capacidades: map.size };
  }

  // Lacunas por categoria de aquisição: categoria sem nenhuma ferramenta
  // que a cubra (por category ou capability contendo o termo) é "ausente";
  // com ferramenta, herda o melhor nível dela.
  categoryGaps(categories = ACQUISITION_CATEGORIES) {
    const tools = this.registry.list();
    return categories.map((category) => {
      const covering = tools.filter((t) =>
        t.acquisition_category === category ||
        (t.acquisition_categories ?? []).includes(category));
      if (!covering.length) return { category, nivel: 'ausente', ferramentas: [] };
      let nivel = 'bloqueada';
      for (const t of covering) {
        const n = LEVEL[t.status] ?? 'adquirivel';
        if (RANK[n] > RANK[nivel]) nivel = n;
      }
      const executaveis = covering.filter((t) => ['VALIDATED', 'ACTIVE'].includes(t.status)).length;
      return {
        category, nivel,
        ferramentas: covering.map((t) => t.name),
        cobertura: { total: covering.length, validadas_ou_ativas: executaveis },
      };
    });
  }

  // Recomendações de aquisição: fila única de registry/prioritization.js
  // (sem motor divergente). Import dinâmico evita ciclo de módulos.
  async recommendAcquisitions(limit = 20) {
    const { acquisitionQueue } = await import('../registry/prioritization.js');
    return acquisitionQueue(this.registry.list()).slice(0, limit);
  }
}
