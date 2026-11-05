const groups = [
  {
    id: "intelligence",
    name: "Inteligência e comunicação",
    capabilities: [
      ["Chat inteligente com o NASH", "Conversa contextual com o usuário e histórico."],
      ["Motor próprio de inteligência artificial", "Núcleo cognitivo modular e substituível."],
      ["Integração com GPT, Claude, Gemini e DeepSeek", "Adaptadores para modelos externos autorizados."],
      ["Roteamento inteligente entre modelos", "Seleção e failover conforme tarefa, disponibilidade e custo."],
      ["Pesquisa pública na internet", "Pesquisa em fontes públicas e apresentação de referências."],
      ["Pesquisa contextual e coleta de informações", "Reunir, comparar e sintetizar fontes relevantes."],
      ["Reconhecimento de comandos por voz", "Entrada de voz com consentimento do usuário."],
      ["Respostas e leitura de textos por voz", "Síntese de fala por navegador ou motor conectado."],
      ["Conversação por voz em tempo real", "Sessões de voz bidirecionais com provedor autorizado."],
      ["Conselho multi-modelo para análise e decisões", "Análises independentes, comparação de divergências e síntese."],
      ["PWA instalável", "Aplicativo web instalável em dispositivos compatíveis."],
      ["Geração de imagens", "Geração por FLUX, ComfyUI ou motores substituíveis."],
      ["Download, exportação e compartilhamento de imagens", "Entrega de artefatos em formatos compatíveis."]
    ]
  },
  {
    id: "memory-autonomy",
    name: "Memória, aprendizagem e autonomia",
    capabilities: [
      ["Memória persistente", "Guardar e recuperar informações autorizadas."],
      ["Diário de aprendizagem", "Registrar descobertas, decisões e resultados."],
      ["Histórico completo de conversas", "Arquivo pesquisável e paginado de conversas."],
      ["Múltiplos chats independentes", "Conversas separadas e sincronizadas."],
      ["Fila persistente de tarefas", "Registrar tarefas e estados de execução."],
      ["Executor de tarefas textuais", "Executar tarefas com resultado e evidência."],
      ["Retentativas automáticas de execução", "Repetir falhas transitórias com limites e backoff."],
      ["Cancelamento e gerenciamento de tarefas", "Controlar, cancelar e acompanhar execuções."],
      ["Checkpoints e retomada de tarefas", "Persistir etapas e retomar trabalhos recuperáveis."],
      ["Planejador inteligente de missões", "Decompor objetivos em etapas verificáveis."],
      ["Agendamento de tarefas recorrentes", "Executar tarefas agendadas com limites e autorização."],
      ["Sistema de notificações e alertas", "Notificar estados, falhas e resultados."],
      ["Aprendizagem contínua a partir de resultados", "Transformar resultados validados em conhecimento reutilizável."]
    ]
  },
  {
    id: "development",
    name: "Desenvolvimento e evolução própria",
    capabilities: [
      ["Inspeção e análise de repositórios GitHub", "Ler código e histórico em repositórios autorizados."],
      ["Leitura e análise do próprio código", "Mapear módulos, dependências, rotas e contratos."],
      ["Propostas de evolução do próprio código", "Gerar alterações justificadas e delimitadas."],
      ["Modificação supervisionada do próprio código", "Aplicar mudanças em branches isoladas e revisáveis."],
      ["Conselho de revisão multi-IA para melhorias", "Confrontar propostas e identificar riscos."],
      ["Evolução por GitHub Actions", "Automatizar testes e etapas controladas de evolução."],
      ["Criação e gerenciamento de Pull Requests", "Publicar propostas para revisão humana."],
      ["Diagnóstico de erros e recuperação supervisionada", "Classificar falhas e executar reparos permitidos."],
      ["Registro de ferramentas, capacidades e dependências", "Manter inventário operacional e estados honestos."],
      ["Gerenciador de extensões e novos conectores", "Instalar e administrar integrações autorizadas."],
      ["Execução de código em ambiente isolado", "Executar código limitado em sandbox com recursos controlados."],
      ["Testes automáticos e validação de funcionalidades", "Validar contratos, integração, segurança e regressões."]
    ]
  },
  {
    id: "compute",
    name: "Computação e infraestrutura",
    capabilities: [
      ["Compute Manager e gerenciamento de recursos", "Descobrir, selecionar e monitorar executores."],
      ["Integração com ComfyUI", "Enviar workflows, acompanhar e recuperar resultados."],
      ["Integração com Google Colab", "Usar sessões compatíveis e autorizadas, respeitando seus limites."],
      ["Geração de vídeos por inteligência artificial", "Executar workflows de vídeo em motores conectados."],
      ["Armazenamento persistente com Cloudflare R2", "Armazenar e recuperar arquivos com permissões."],
      ["Alternância automática entre executores GPU", "Failover entre executores independentes e saudáveis."],
      ["Gerenciamento de múltiplos motores de processamento", "Unificar contratos de execução de diferentes motores."],
      ["Backup e restauração de dados", "Criar cópias e restaurar dados com integridade."],
      ["Observabilidade e auditoria de execuções", "Registrar eventos, métricas, rastros e evidências."],
      ["Monitoramento de consumo e custos", "Acompanhar recursos, cotas, latência e custos."],
      ["Gerenciamento de checkpoints de processamento", "Persistir progresso e metadados de execução."],
      ["Recuperação de executores indisponíveis", "Detectar falhas e redirecionar tarefas recuperáveis."]
    ]
  },
  {
    id: "network-integrations",
    name: "Internet, redes e integrações",
    capabilities: [
      ["Conectividade com redes públicas autorizadas", "Acessar endpoints públicos por allowlist e políticas seguras."],
      ["Conectividade com redes privadas autorizadas", "Acessar serviços privados somente por conectividade e autorização configuradas."],
      ["Navegação inteligente pela internet", "Pesquisar, abrir e interpretar páginas permitidas."],
      ["Execução de tarefas em sites", "Interagir com sites dentro de permissões e limites explícitos."],
      ["Integração MCP", "Expor e consumir ferramentas via Model Context Protocol."],
      ["Autenticação OAuth", "Gerenciar consentimento, tokens e escopos."],
      ["Integração com Google", "Conectar serviços Google mediante autorização."],
      ["Integração com Gmail", "Pesquisar e operar e-mails conforme escopos autorizados."],
      ["Integração com Google Drive", "Pesquisar e gerenciar arquivos conforme escopos autorizados."],
      ["Gerenciamento de permissões e autorizações", "Aplicar menor privilégio e confirmação para ações sensíveis."],
      ["Comunicação com serviços externos por conectores", "Usar adaptadores substituíveis e contratos consistentes."],
      ["Gerenciamento de conexões e destinos autorizados", "Administrar allowlists, estado e escopo das conexões."]
    ]
  },
  {
    id: "files-productivity",
    name: "Arquivos e produtividade",
    capabilities: [
      ["Gerenciamento de arquivos", "Listar, armazenar, recuperar e excluir arquivos autorizados."],
      ["Criação e edição de documentos", "Criar e atualizar documentos em formatos suportados."],
      ["Organização e localização de arquivos", "Classificar, indexar e pesquisar arquivos."],
      ["Conversão de formatos", "Converter arquivos com validação de integridade."],
      ["Análise de PDFs", "Extrair e interpretar texto, tabelas e páginas."],
      ["Análise de planilhas", "Ler, calcular e validar dados tabulares."],
      ["Análise de imagens e arquivos de projeto", "Inspecionar conteúdo visual e metadados suportados."],
      ["Biblioteca pessoal persistente", "Manter acervo privado com metadados e busca."],
      ["Importação e exportação de dados", "Mover dados em formatos documentados."]
    ]
  },
  {
    id: "control-automation",
    name: "Controle, automação e execução",
    capabilities: [
      ["Controle de navegador", "Automatizar navegador em ambiente autorizado e observável."],
      ["Controle autorizado de sistema e aplicativos", "Interagir com interfaces e aplicativos com consentimento."],
      ["Automação de fluxos de trabalho", "Encadear tarefas e validar transições."],
      ["Execução de missões completas de ponta a ponta", "Coordenar ferramentas até a entrega verificável."],
      ["Orquestração de múltiplas ferramentas em uma missão", "Passar resultados entre etapas por referências seguras."],
      ["Aprovação humana para ações sensíveis", "Exigir confirmação antes de operações de risco ou irreversíveis."],
      ["Gerenciamento centralizado dos executores próprios e externos", "Administrar disponibilidade, permissões e seleção de executores."]
    ]
  },
  {
    id: "delta",
    name: "Força Delta",
    capabilities: [
      ["Motor Força Delta", "Método central de engenharia direta, reversa e inversa para projetar, investigar, reconstruir, testar, diagnosticar e aprimorar módulos do NASH."]
    ]
  }
];

export const NASH_CAPABILITY_CATALOG_VERSION = 1;

export const NASH_CAPABILITY_CATALOG = groups.flatMap(group =>
  group.capabilities.map(([name, description], index) => ({
    id: group.id + "." + String(index + 1).padStart(2, "0"),
    number: null,
    groupId: group.id,
    group: group.name,
    name,
    description,
    status: "needs_audit",
    proofRequired: true
  }))
).map((item, index) => ({ ...item, number: index + 1 }));

export function getNashCapabilityCatalog() {
  return {
    version: NASH_CAPABILITY_CATALOG_VERSION,
    total: NASH_CAPABILITY_CATALOG.length,
    groups: groups.map(group => ({
      id: group.id,
      name: group.name,
      count: group.capabilities.length
    })),
    capabilities: NASH_CAPABILITY_CATALOG,
    policy: {
      statusMeaning: "needs_audit significa que a capacidade ainda precisa ser auditada no código e validada em execução; não declara implementação concluída.",
      completionRequires: ["implementation", "execution", "integration", "failureHandling", "verifiedEvidence"],
      forceDelta: {
        centralMethod: true,
        modalities: ["engenharia direta", "engenharia reversa", "engenharia inversa"],
        useFor: ["design", "implementation", "audit", "testing", "diagnosis", "repair", "evolution"],
        guardrails: ["respeitar direitos e permissões", "usar ambiente controlado", "testar alterações", "exigir revisão humana para mudanças sensíveis e publicação"]
      }
    }
  };
}

export function buildNashCapabilityPrompt() {
  return "CATÁLOGO OFICIAL NASH (" + NASH_CAPABILITY_CATALOG.length + " capacidades-alvo; não presumir que estão implementadas):\n" +
    NASH_CAPABILITY_CATALOG.map(item => item.number + ". " + item.name).join("\n") +
    "\nForça Delta é o método central de engenharia direta, reversa e inversa. Antes de afirmar que uma capacidade existe, verifique seu executor e evidência. Status needs_audit não significa funcional.";
}
