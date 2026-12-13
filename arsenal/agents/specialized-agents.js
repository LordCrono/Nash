// Ecossistema de agentes especializados do Nash.
// Desenho honesto: agentes são papéis com capacidades declaradas, escopo de
// permissão mínimo e protocolo de verificação cruzada. Eles NÃO executam
// nada por conta própria — execução só via adaptadores registrados no
// Orchestrator, e resultado só é aceito após verificação de outro agente
// (validação) ou evidência de teste. Contexto compartilhado é explícito e
// autorizado: cada agente lê/escreve apenas as chaves do seu escopo.

export const SPECIALIZED_AGENTS = [
  { id: 'pesquisador', categorias: ['pesquisa/navegação web','automação de navegadores'], nome: 'Agente Pesquisador', capacidades: ['pesquisa web', 'descoberta de ferramentas', 'auditoria de fontes'], escopo: ['research'], verificador: 'validacao' },
  { id: 'programador', categorias: ['programação autônoma','Git/gestão de projetos'], nome: 'Agente Programador', capacidades: ['programação autônoma', 'revisão de código', 'testes automatizados'], escopo: ['code'], verificador: 'validacao' },
  { id: 'seguranca', categorias: ['segurança/auditoria','autenticação e autorização'], nome: 'Agente de Segurança', capacidades: ['auditoria de dependências', 'verificação de licenças', 'proteção contra prompt injection'], escopo: ['security'], verificador: 'validacao' },
  { id: 'audio', categorias: ['produção musical/processamento de áudio','separação de stems','mixagem/masterização assistidas'], nome: 'Agente de Áudio', capacidades: ['produção musical/áudio', 'separação de stems', 'mixagem/masterização', 'análise de loudness'], escopo: ['studio-audio'], verificador: 'validacao', regra: 'preservar originais/timbres/samples; transformação reversível e comparável' },
  { id: 'imagem', categorias: ['geração de imagens','edição/processamento de imagens'], nome: 'Agente de Imagem', capacidades: ['geração de imagens', 'consistência facial', 'upscaling'], escopo: ['studio-imagem'], verificador: 'validacao' },
  { id: 'video', categorias: ['geração de vídeos','interfaces multimodais'], nome: 'Agente de Vídeo', capacidades: ['geração de vídeos', 'edição audiovisual', 'interpolação de frames'], escopo: ['studio-video'], verificador: 'validacao' },
  { id: 'memoria', categorias: ['memória de curto/longo prazo','RAG e busca semântica','bancos SQL/NoSQL'], nome: 'Agente de Memória', capacidades: ['memória', 'RAG/busca semântica', 'registro operacional'], escopo: ['memory'], verificador: 'validacao' },
  { id: 'infraestrutura', categorias: ['infraestrutura/hospedagem','monitoramento/observabilidade','armazenamento de arquivos'], nome: 'Agente de Infraestrutura', capacidades: ['infraestrutura/hospedagem', 'observabilidade', 'Free Resource Manager'], escopo: ['infra'], verificador: 'seguranca' },
  { id: 'planejamento', categorias: ['orquestração de workflows','automação de tarefas','agentes autônomos/multiagentes','comunicação entre agentes'], nome: 'Agente de Planejamento', capacidades: ['gestão de projetos', 'orquestração de workflows', 'priorização'], escopo: ['planning'], verificador: 'validacao' },
  { id: 'validacao', categorias: ['segurança/auditoria','monitoramento/observabilidade'], nome: 'Agente de Validação', capacidades: ['testes automatizados', 'verificação cruzada', 'evidências'], escopo: ['validation'], verificador: 'seguranca' },
];

// Contexto compartilhado autorizado: leitura/escrita só dentro do escopo.
export class SharedContext {
  constructor() { this.store = new Map(); }
  #check(agent, key) {
    if (!SPECIALIZED_AGENTS.includes(agent)) {
      throw new Error('agente não reconhecido — identidade só via roster oficial');
    }
    const scope = key.split(':')[0];
    if (!agent.escopo.includes(scope)) {
      throw new Error(`agente ${agent.id} sem permissão para o escopo "${scope}"`);
    }
  }
  set(agent, key, value) { this.#check(agent, key); this.store.set(key, value); }
  get(agent, key) { this.#check(agent, key); return this.store.get(key) ?? null; }
}

export class AgentEcosystem {
  constructor({ orchestrator = null, context = new SharedContext() } = {}) {
    this.agents = new Map(SPECIALIZED_AGENTS.map((a) => [a.id, a]));
    this.orchestrator = orchestrator;
    this.context = context;
    this.history = [];
  }

  agent(id) {
    const a = this.agents.get(id);
    if (!a) throw new Error(`agente desconhecido: ${id}`);
    return a;
  }

  // Qual agente cobre uma capacidade (match parcial, case-insensitive).
  route(capability) {
    const q = capability.toLowerCase();
    return [...this.agents.values()]
      .filter((a) => (a.categorias ?? []).some((c) => c.toLowerCase() === q)
        || a.capacidades.some((c) => c.toLowerCase().includes(q) || q.includes(c.toLowerCase())));
  }

  // Executa uma missão: agente responsável -> orchestrator -> verificação
  // cruzada obrigatória. Sem orchestrator/adaptador, falha claro (nunca
  // finge execução). verify(result) deve retornar true para aceitar.
  async runMission({ agentId, capability, operation, params = {}, schema = {}, verify = null }) {
    const agent = this.agent(agentId);
    const record = { agent: agentId, capability, operation, ok: false, verified: false, at: new Date().toISOString() };
    if (!this.route(capability).some((a) => a.id === agentId)) {
      record.error = `agente ${agentId} não cobre a capacidade "${capability}"`;
      this.history.push(record);
      return record;
    }
    if (!this.orchestrator) {
      record.error = 'orchestrator não configurado — execução não realizada';
      this.history.push(record);
      return record;
    }
    const result = await this.orchestrator.execute(capability, operation, params, schema);
    record.result = result;
    if (!result.ok) {
      record.error = result.error ?? 'falha na execução';
      this.history.push(record);
      return record;
    }
    // Verificação cruzada: quem executa nunca valida o próprio resultado.
    const verifier = this.agent(agent.verificador);
    record.verifier = verifier.id;
    try {
      record.verified = typeof verify === 'function' ? (await verify(result)) === true : false;
    } catch {
      record.verified = false;
      record.error = 'verificação lançou erro — resultado não aceito';
    }
    record.ok = record.verified;
    if (!record.verified) record.error = 'resultado não verificado — não aceito como concluído';
    this.history.push(record);
    return record;
  }
}
