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
      ["Motor Força Delta", "Método central de engenharia direta, reversa e inversa para projetar, investigar, reconstruir, testar, diagnosticar e aprimorar módulos do NASH."],
      ["Protocolo Ômega de Convergência", "Método de convergência que mapeia evidências, elimina duplicações, ordena dependências, integra blocos ponta a ponta e exige validação antes de concluir."]
    ]
  },
  {
    id: "engineering-integrations",
    name: "Integrações do ambiente de engenharia",
    capabilities: [
      ["GitHub — engenharia de repositório", "Conector de código, branches, commits, Pull Requests e Actions no ambiente de construção; não está automaticamente integrado ao runtime do NASH."],
      ["TinyFish — pesquisa e auditoria web", "Conector para pesquisa, leitura e verificação de páginas e fluxos web autorizados no ambiente de construção; não está automaticamente integrado ao runtime do NASH."],
      ["Neon — PostgreSQL e backend", "Conector para inspecionar e administrar projetos PostgreSQL/serviços Neon quando autorizados; o backend do NASH ainda precisa de provisionamento e adaptador próprios."],
      ["PostHog — observabilidade", "Conector para métricas, eventos, erros e feature flags quando houver projeto autorizado; ainda não está ligado ao runtime do NASH."],
      ["Vercel — hospedagem e deploy", "Conector para projetos, previews, deployments e logs Vercel quando autorizados; não implica migração ou publicação automática."],
      ["Railway — serviços e execução", "Conector para inspecionar e operar serviços Railway quando autorizados; nenhum serviço do NASH é presumido como provisionado."],
      ["Render — APIs e hospedagem", "Conector para serviços, deploys, logs e recursos Render quando autorizados; nenhum serviço do NASH é presumido como provisionado."],
      ["Replit — desenvolvimento assistido", "Conector para prototipagem e desenvolvimento em projetos Replit autorizados; não substitui o repositório oficial."],
      ["Higgsfield — geração audiovisual", "Conector para fluxos de criação de imagens e vídeos quando autorizados; disponibilidade de modelos, créditos e limites depende da conta."]
    ]
  }
];

export const NASH_CAPABILITY_CATALOG_VERSION = 5;

export function rankNashWorkItems(items) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  return items.map((item, index) => {
    if (!item || typeof item.id !== "string" || !item.id.trim()) throw new TypeError("stable id required");
    for (const key of ["impact", "unblocks", "riskReduction", "effort"]) {
      if (!Number.isFinite(item[key]) || item[key] < 0 || item[key] > 100) throw new RangeError(key + " must be 0..100");
    }
    if (item.criticalBlocker !== undefined && typeof item.criticalBlocker !== "boolean") {
      throw new TypeError("criticalBlocker must be boolean");
    }
    return {
      ...item,
      criticalBlocker: item.criticalBlocker === true,
      priorityScore: item.impact * 5 + item.unblocks * 4 + item.riskReduction * 4 - item.effort * 2,
      _order: index
    };
  }).sort((a, b) =>
    Number(b.criticalBlocker) - Number(a.criticalBlocker) ||
    b.priorityScore - a.priorityScore ||
    a.id.localeCompare(b.id) || a._order - b._order
  ).map(({ _order, ...item }) => item);
}


export const NASH_CAPABILITY_CATALOG = groups.flatMap(group =>
  group.capabilities.map(([name, description], index) => ({
    id: group.id + "." + String(index + 1).padStart(2, "0"),
    number: null,
    groupId: group.id,
    group: group.name,
    name,
    description,
    status: "needs_audit",
    proofRequired: true,
    ...(group.id === "engineering-integrations" ? {
      integration: {
        scope: "chatgpt_engineering_environment",
        runtimeStatus: "not_integrated",
        runtimeStatusLabel: "Não integrado ao runtime NASH",
        evidenceSource: "docs/PLUGIN_INTEGRATION_MATRIX.md",
      }
    } : {})
  }))
).map((item, index) => ({ ...item, number: index + 1 }));

const CAPABILITY_EVIDENCE = {
  "intelligence.01": { code: ["src/index.js", "src/agent-orchestrator.js"], tests: ["tests/agent-integration.test.js"], note: "Chat com seleção, execução e retorno de ferramentas." },
  "intelligence.02": { partial: true, code: ["src/core.js", "src/agent-orchestrator.js"], tests: ["tests/agent-orchestrator.test.js", "tests/force-delta.test.js"], note: "NASH Core oferece planejamento determinístico e orquestração; ainda não é um modelo neural próprio." },
  "intelligence.07": { partial: true, code: ["public/App.js"], tests: ["tests/pwa.test.js"], note: "Reconhecimento de voz pelo Web Speech API do navegador; suporte depende do navegador e dispositivo." },
  "intelligence.08": { partial: true, code: ["public/App.js"], tests: ["tests/pwa.test.js"], note: "Leitura por SpeechSynthesis do navegador; vozes e disponibilidade dependem do dispositivo." },
  "intelligence.03": { code: ["src/inference.js"], tests: ["tests/worker.test.js"], note: "Adaptadores e testes de provedores; credenciais e disponibilidade variam por ambiente." },
  "intelligence.04": { code: ["src/inference.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Roteamento e failover exercitados com provedores simulados." },
  "intelligence.10": { code: ["src/index.js", "src/agent-orchestrator.js"], tests: ["tests/agent-integration.test.js", "tests/worker.test.js"], note: "Conselho SWARM e síntese estruturada com execução segura de ferramentas." },
  "memory-autonomy.01": { code: ["src/memory.js", "src/index.js"], tests: ["tests/agent-integration.test.js"], note: "Persistência de conversas, execuções e checkpoints testada com armazenamento simulado." },
  "memory-autonomy.06": { code: ["src/tool-runtime.js", "src/agent-orchestrator.js"], tests: ["tests/agent-integration.test.js"], note: "Executor de ferramentas e missões com retorno de resultados." },
  "memory-autonomy.09": { code: ["src/tool-runtime.js", "src/index.js"], tests: ["tests/agent-integration.test.js"], note: "Checkpoints persistentes e retomada de missão após falha transitória." },
  "memory-autonomy.10": { code: ["src/core.js", "src/force-delta.js"], tests: ["tests/agent-integration.test.js", "tests/force-delta.test.js"], note: "Planejamento de comandos e planos Delta diretos, reversos e inversos." },
  "development.01": { code: ["src/evolver.js", "src/tool-runtime.js"], tests: ["tests/force-delta.test.js"], note: "Auditoria reversa somente leitura de repositório autorizado." },
  "development.02": { code: ["src/evolver.js", "src/force-delta.js"], tests: ["tests/force-delta.test.js"], note: "Leitura e avaliação estruturada do código do repositório." },
  "development.09": { code: ["src/tool-registry.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Registro de ferramentas, disponibilidade e despacho por contrato." },
  "development.10": { partial: true, code: ["src/tool-registry.js", "src/mcp.js"], tests: ["tests/worker.test.js", "tests/mcp.test.js"], note: "Registro e conectores MCP existem; instalação dinâmica e ciclo de vida completo de extensões ainda não." },
  "development.12": { code: ["src/agent-orchestrator.js", ".github/workflows/nash-agent-tool-loop.yml"], tests: ["tests/agent-orchestrator.test.js", "tests/force-delta.test.js"], note: "Workflow de testes automatizados configurado; execução da head atual ainda não comprovada, pois os jobs falharam antes de publicar etapas ou logs." },
  "network-integrations.01": { code: ["src/network.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Acesso HTTPS público com allowlist, limites e bloqueio de destinos não autorizados." },
  "files-productivity.08": { code: ["src/tool-registry.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Biblioteca pessoal conectada por ferramentas de leitura; disponibilidade depende de R2." },
  "control-automation.04": { code: ["src/tool-runtime.js", "src/index.js"], tests: ["tests/agent-integration.test.js"], note: "Missões de ponta a ponta limitadas, com checkpoints e recuperação de falhas." },
  "control-automation.05": { code: ["src/agent-orchestrator.js", "src/tool-runtime.js"], tests: ["tests/agent-integration.test.js"], note: "Orquestração multi-ferramenta com validação de subetapas." },
  "control-automation.06": { code: ["src/tool-runtime.js", "src/agent-orchestrator.js"], tests: ["tests/worker.test.js", "tests/agent-orchestrator.test.js"], note: "Allowlist e bloqueio de ações fora do escopo autônomo." },
  "delta.01": { code: ["src/force-delta.js", "src/tool-runtime.js", "src/evolver.js"], tests: ["tests/force-delta.test.js", "tests/agent-integration.test.js"], note: "Planejador direto/reverso/inverso e auditoria reversa somente leitura." },
  "delta.02": { partial: true, code: ["src/capability-catalog.js", "src/mission-sequencer.js", "src/tool-runtime.js"], tests: ["tests/capability-catalog.test.js", "tests/mission-sequencer.test.js"], note: "Princípios de convergência e evidência estão representados; coordenação integral das 89 capacidades ainda está em implementação." },
  "engineering-integrations.01": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/agent-orchestrator.js"], tests: ["tests/capability-catalog.test.js"], note: "GitHub está disponível no ambiente de engenharia desta sessão; o conector não foi integrado ao runtime do NASH." },
  "engineering-integrations.02": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/network.js"], tests: ["tests/capability-catalog.test.js"], note: "TinyFish está disponível no ambiente de engenharia desta sessão; não existe adaptador TinyFish validado no runtime do NASH." },
  "engineering-integrations.03": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/memory.js"], tests: ["tests/capability-catalog.test.js"], note: "Neon está disponível como conector de engenharia; nenhum projeto Neon foi ligado ao runtime do NASH." },
  "engineering-integrations.04": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/index.js"], tests: ["tests/capability-catalog.test.js"], note: "PostHog está disponível como ferramenta de engenharia; telemetria do runtime NASH ainda não está conectada." },
  "engineering-integrations.05": { notImplemented: true, auditedFiles: ["src/tool-registry.js", ".github/workflows/nash-preview.yml"], tests: ["tests/capability-catalog.test.js"], note: "Vercel está disponível como ferramenta de engenharia; nenhum deployment NASH em Vercel foi validado." },
  "engineering-integrations.06": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "DEPLOYMENT.md"], tests: ["tests/capability-catalog.test.js"], note: "Railway está disponível como ferramenta de engenharia; nenhum serviço NASH em Railway foi provisionado ou validado." },
  "engineering-integrations.07": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "DEPLOYMENT.md"], tests: ["tests/capability-catalog.test.js"], note: "Render está disponível como ferramenta de engenharia; nenhum serviço NASH em Render foi provisionado ou validado." },
  "engineering-integrations.08": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/evolver.js"], tests: ["tests/capability-catalog.test.js"], note: "Replit está disponível como ferramenta de engenharia; o projeto oficial continua no GitHub e não foi migrado para Replit." },
  "engineering-integrations.09": { notImplemented: true, auditedFiles: ["src/tool-registry.js", "src/assets.js"], tests: ["tests/capability-catalog.test.js"], note: "Higgsfield está disponível como ferramenta de engenharia; ainda não há adaptador de runtime NASH nem prova de execução audiovisual pelo produto." },
  "intelligence.05": { partial: true, code: ["src/inference.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Pesquisa pública disponível pelo grounding Google Search do Gemini; não é navegação geral do navegador." },
  "intelligence.06": { partial: true, code: ["src/google-tools.js", "src/inference.js"], tests: ["tests/worker.test.js"], note: "Pesquisa contextual em fontes conectadas; cobertura e escopos dependem das integrações." },
  "intelligence.09": { partial: true, code: ["src/index.js"], tests: ["tests/worker.test.js"], note: "Endpoint de inicialização de sessão de voz em tempo real; a sessão precisa ser validada no cliente/dispositivo." },
  "intelligence.11": { code: ["public/manifest.webmanifest", "public/sw.js", "public/App.js"], tests: ["tests/pwa.test.js"], note: "Shell PWA, manifest, service worker e controles conectados testados." },
  "intelligence.12": { code: ["src/index.js", "src/assets.js"], tests: ["tests/worker.test.js", "tests/pwa.test.js"], note: "Geração FLUX e fluxo ComfyUI conectados; disponibilidade depende do executor." },
  "intelligence.13": { partial: true, code: ["src/assets.js", "src/index.js"], tests: ["tests/worker.test.js", "tests/assets.test.js"], note: "Entrega e armazenamento de imagens testados; compartilhamento nativo depende do dispositivo." },
  "memory-autonomy.02": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Diário de estudo persistente com controle de versão e bloqueio de credenciais." },
  "memory-autonomy.03": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Arquivo durável de conversas com paginação e validação." },
  "memory-autonomy.04": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Chats independentes sincronizados entre sessões." },
  "memory-autonomy.05": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Fila durável com ledger de tarefas e execução persistida." },
  "memory-autonomy.07": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Retentativa limitada e retomada de tarefa a partir de checkpoint." },
  "memory-autonomy.08": { code: ["src/memory.js", "src/tool-runtime.js"], tests: ["tests/agent-integration.test.js"], note: "Criar, listar, cancelar e retomar tarefas duráveis; retomada bloqueia falhas por quota." },
  "memory-autonomy.13": { partial: true, code: ["src/memory.js", "src/evolver.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Diário persistente e recuperação limitada dos três estudos mais recentes no contexto do chat; estudos são tratados como dados não confiáveis e precisam ser verificados. Não há treinamento de pesos nem aprendizagem autônoma validada." },
  "development.03": { code: ["src/evolver.js"], tests: ["tests/worker.test.js"], note: "Propostas de código com validação de caminhos, limites e revisão; não aplicam alterações automaticamente." },
  "development.04": { code: ["src/evolver.js"], tests: ["tests/worker.test.js"], note: "Aplicação supervisionada em branch isolada e Pull Request; sem publicação direta." },
  "development.05": { code: ["src/index.js", "src/inference.js"], tests: ["tests/worker.test.js", "tests/agent-integration.test.js"], note: "Conselho multi-modelo e síntese; provedores externos exigem aprovação por solicitação." },
  "development.06": { code: ["src/control-plane.js", ".github/workflows/nash-preview.yml"], tests: ["tests/worker.test.js"], note: "Dispatch controlado do workflow Preview; produção permanece bloqueada." },
  "development.07": { partial: true, code: ["src/evolver.js"], tests: ["tests/worker.test.js"], note: "Criação de PRs isolados testada; gerenciamento completo do ciclo de revisão ainda precisa de auditoria." },
  "development.08": { partial: true, code: ["src/evolver.js", "src/force-delta.js"], tests: ["tests/worker.test.js", "tests/force-delta.test.js"], note: "Diagnóstico e proposta de reparo supervisionado; reparo autônomo amplo não está habilitado." },
  "compute.01": { partial: true, code: ["src/compute.js", "src/index.js"], tests: ["tests/compute.test.js", "tests/worker.test.js"], note: "Planejamento, health checks e despacho de imagem implementados; orquestração geral de todos os jobs ainda é parcial." },
  "compute.02": { code: ["src/index.js", "src/compute.js"], tests: ["tests/worker.test.js", "tests/assets.test.js"], note: "Submissão, status, histórico e recuperação de saídas ComfyUI testados." },
  "compute.04": { partial: true, code: ["src/index.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Status e recuperação de mídia de vídeo ComfyUI; geração de vídeo ponta a ponta depende de workflow e executor configurados." },
  "compute.05": { code: ["src/assets.js", "src/index.js"], tests: ["tests/worker.test.js", "tests/assets.test.js"], note: "Armazenamento R2 com upload, listagem, leitura, exclusão e limites." },
  "compute.06": { code: ["src/compute.js", "src/index.js"], tests: ["tests/compute.test.js", "tests/worker.test.js"], note: "Failover entre dois executores ComfyUI independentes e saudáveis testado." },
  "compute.07": { code: ["src/compute.js", "src/index.js"], tests: ["tests/compute.test.js", "tests/worker.test.js"], note: "FLUX e ComfyUI compartilham fluxo de despacho e fallback." },
  "compute.09": { partial: true, code: ["src/memory.js", "src/index.js", "src/control-plane.js"], tests: ["tests/worker.test.js"], note: "Ledger de tarefas, tool-runs e auditoria de dispatch; métricas e tracing completos ainda não." },
  "compute.10": { partial: true, code: ["src/index.js", "src/inference.js"], tests: ["tests/worker.test.js"], note: "Detecção de quotas e failover de provedores; painel de custos por tarefa e faturamento ainda não." },
  "compute.11": { code: ["src/memory.js", "src/index.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js", "tests/agent-integration.test.js"], note: "Checkpoints duráveis em jobs e missões multi-etapas." },
  "compute.12": { code: ["src/compute.js", "src/index.js"], tests: ["tests/compute.test.js"], note: "Falha de executor detectada e redirecionamento para executor saudável ou FLUX testado." },
  "network-integrations.02": { partial: true, code: ["src/network.js"], tests: ["tests/network.test.js"], note: "Conector privado VPC e allowlist de portas implementados; depende de binding privado configurado." },
  "network-integrations.03": { partial: true, code: ["src/network.js", "src/inference.js"], tests: ["tests/network.test.js", "tests/worker.test.js"], note: "Pesquisa e leitura HTTPS autorizadas; navegação visual geral ainda não." },
  "network-integrations.05": { code: ["src/mcp.js", "src/mcp-auth.js"], tests: ["tests/mcp.test.js"], note: "Servidor MCP com autenticação, escopos e ferramentas de leitura/escrita controladas." },
  "network-integrations.06": { partial: true, code: ["src/index.js", "src/google-tools.js"], tests: ["tests/worker.test.js"], note: "OAuth Google com state assinado e refresh token criptografado; não é um gerenciador OAuth universal." },
  "network-integrations.07": { code: ["src/google-tools.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Conexão Google por OAuth e renovação de sessão protegida." },
  "network-integrations.08": { code: ["src/google-tools.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Pesquisa Gmail em escopo de leitura; envio e exclusão não são autônomos." },
  "network-integrations.09": { partial: true, code: ["src/google-tools.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js"], note: "Pesquisa Google Drive disponível; gerenciamento amplo de arquivos ainda não." },
  "network-integrations.10": { code: ["src/google-tools.js", "src/mcp-auth.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js", "tests/mcp.test.js"], note: "Escopos OAuth, bearer tokens e confirmação para ferramentas sensíveis." },
  "network-integrations.11": { code: ["src/google-tools.js", "src/mcp.js", "src/network.js", "src/tool-registry.js"], tests: ["tests/worker.test.js", "tests/mcp.test.js", "tests/network.test.js"], note: "Conectores Google, MCP e rede autorizada com contratos registrados." },
  "network-integrations.12": { code: ["src/network.js", "src/compute.js"], tests: ["tests/network.test.js", "tests/compute.test.js"], note: "Allowlist de hosts/portas, validação HTTPS e política de destinos privados." },
  "files-productivity.01": { code: ["src/assets.js", "src/index.js"], tests: ["tests/worker.test.js", "tests/assets.test.js"], note: "CRUD de arquivos R2 com tipos MIME e limites validados." },
  "files-productivity.02": { partial: true, code: ["src/assets.js", "src/tool-runtime.js"], tests: ["tests/assets-text.test.js", "tests/agent-integration.test.js"], note: "Criação, leitura, conversão CSV/JSON e edição in-place com ETag/controle de concorrência; formatos Office/binários e interface avançada ainda não." },
  "files-productivity.03": { partial: true, code: ["src/assets.js", "src/tool-runtime.js"], tests: ["tests/assets.test.js", "tests/agent-integration.test.js"], note: "Listagem paginada e identificação por metadados; organização semântica automática ainda não." },
  "files-productivity.04": { partial: true, code: ["src/assets.js", "src/tool-runtime.js"], tests: ["tests/assets-text.test.js", "tests/agent-integration.test.js"], note: "Conversão CSV/JSON e Markdown/texto simples; formatos binários e Office ainda não." },
  "files-productivity.06": { partial: true, code: ["src/assets.js", "src/tool-runtime.js"], tests: ["tests/assets-text.test.js", "tests/agent-integration.test.js"], note: "CSV pode ser lido como texto para análise pelo modelo; XLSX e planilhas complexas ainda não." },
  "files-productivity.09": { partial: true, code: ["src/assets.js", "src/index.js"], tests: ["tests/assets.test.js", "tests/assets-text.test.js"], note: "Upload e download unitário em R2; importação/exportação em lote ainda não." },
  "control-automation.03": { code: ["src/memory.js", "src/index.js", "src/tool-runtime.js"], tests: ["tests/worker.test.js", "tests/agent-integration.test.js"], note: "Workflows duráveis e missões encadeadas com checkpoints." },
  "control-automation.07": { partial: true, code: ["src/tool-registry.js", "src/compute.js"], tests: ["tests/worker.test.js", "tests/compute.test.js"], note: "Registro central e seleção de executores de imagem; gestão completa de executores externos ainda é parcial." },
  "memory-autonomy.11": { code: ["src/memory.js", "src/index.js"], tests: ["tests/worker.test.js"], note: "Agenda recorrente autenticada com criação, listagem, pausa, intervalos limitados, fila durável e execução por Durable Object alarm; validação em runtime no Preview ainda pendente." },
  "memory-autonomy.12": { partial: true, code: ["src/memory.js", "src/index.js", "public/App.js", "public/index.html"], tests: ["tests/worker.test.js"], note: "Caixa de avisos persistente registra conclusão/falha de tarefas, permite leitura individual/em lote e atualiza a interface; push para dispositivo fechado e Notification API ainda não estão implementados." },
  "development.11": { partial: true, code: ["src/sandbox.js", "src/tool-runtime.js", "src/tool-registry.js"], tests: ["tests/sandbox.test.js", "tests/tool-runtime.test.js", "tests/tool-registry.test.js"], note: "Executor integrado ao despacho central via Cloudflare Dynamic Workers, com saída de rede bloqueada, limite de CPU de 50 ms, timeout de 5 s e saída limitada; exige binding LOADER disponível em Workers Paid e ainda não está conectado/validado no Preview atual." },
  "compute.03": { partial: true, code: ["src/compute.js", "public/App.js"], tests: ["tests/compute.test.js"], note: "Colab é reconhecido como sessão manual temporária; OAuth e despacho automático para runtime Colab não existem." },
  "compute.08": { code: ["src/memory.js", "src/index.js", "public/App.js", "public/index.html"], tests: ["tests/worker.test.js", "tests/pwa.test.js"], note: "Backup JSON autenticado com checksum SHA-256, exportação/download na interface e restauração transacional com validação de estrutura; exclui credenciais e arquivos R2, pausa agendas e cancela tarefas pendentes. Testes automatizados cobrem sessão, origem, integridade e preservação de dados; Preview ainda pendente." },
  "network-integrations.04": { notImplemented: true, auditedFiles: ["src/network.js", "src/mcp.js", "src/index.js"], tests: ["tests/network.test.js", "tests/mcp.test.js"], note: "Fetch HTTPS autorizado não executa ações em sites; não há navegador automatizado nem executor de formulários/cliques." },
  "files-productivity.05": { partial: true, code: ["src/assets.js", "src/index.js"], tests: ["tests/assets.test.js"], note: "PDF é aceito como arquivo armazenável; extração de texto, indexação por página e análise semântica ainda não existem." },
  "files-productivity.07": { partial: true, code: ["src/assets.js", "src/index.js"], tests: ["tests/assets.test.js"], note: "Imagens e arquivos de projeto podem ser armazenados; visão computacional e parsers nativos de projetos ainda não existem." },
  "control-automation.01": { notImplemented: true, auditedFiles: ["src/network.js", "src/index.js", "public/App.js"], tests: ["tests/network.test.js", "tests/pwa.test.js"], note: "Não existe runtime de controle de navegador; requisições HTTPS não equivalem a automação visual de páginas." },
  "control-automation.02": { notImplemented: true, auditedFiles: ["public/App.js", "src/index.js", "src/tool-runtime.js"], tests: ["tests/pwa.test.js", "tests/worker.test.js"], note: "Não existe ponte privilegiada para controlar sistema operacional ou aplicativos instalados no dispositivo." },
};

export function getNashCapabilityCatalog() {
  const capabilities = NASH_CAPABILITY_CATALOG.map(item => {
    const evidence = CAPABILITY_EVIDENCE[item.id];
    return evidence ? {
      ...item,
      status: evidence.notImplemented ? "not_implemented" : evidence.partial ? "in_development" : "implemented_awaiting_runtime_validation",
      statusLabel: item.integration?.runtimeStatus === "not_integrated"
        ? item.integration.runtimeStatusLabel
        : evidence.notImplemented ? "Auditada; ainda não implementada" : evidence.partial ? "Implementação parcial; validação pendente" : "Implementada; aguardando validação em runtime",
      evidenceLevel: evidence.notImplemented ? "audited_absent" : evidence.partial ? "partial_code_and_tests" : "code_and_automated_tests",
      proofRequired: true,
      evidence,
    } : {
      ...item,
      status: "needs_audit",
      statusLabel: "Auditoria pendente",
      evidenceLevel: "not_audited",
      proofRequired: true,
    };
  });
  const implementedAwaitingRuntime = capabilities.filter(item => item.status === "implemented_awaiting_runtime_validation").length;
  const inDevelopment = capabilities.filter(item => item.status === "in_development").length;
  const notImplemented = capabilities.filter(item => item.status === "not_implemented").length;
  return {
    version: NASH_CAPABILITY_CATALOG_VERSION,
    total: capabilities.length,
    auditSummary: {
      implementedAwaitingRuntime,
      inDevelopment,
      notImplemented,
      needsAudit: capabilities.length - implementedAwaitingRuntime - inDevelopment - notImplemented,
      liveRuntimeVerified: 0,
      note: "Nenhuma capacidade recebe status verde sem evidência de execução em ambiente real. Testes automatizados não substituem validação no deployment.",
    },
    groups: groups.map(group => ({
      id: group.id,
      name: group.name,
      count: group.capabilities.length
    })),
    capabilities,
    policy: {
      statusMeaning: "implemented_awaiting_runtime_validation significa código e testes associados, mas falta validação em runtime; in_development significa cobertura parcial; not_implemented significa que a auditoria confirmou ausência da implementação; needs_audit significa evidência insuficiente.",
      singularity: {
        id: "nash-singularity-90",
        name: "NASH SINGULARITY",
        role: "função mãe das 89 capacidades",
        priority: "absolute",
        law: "Nada é escolhido aleatoriamente; tudo segue prioridade da mais importante para a menos importante.",
        ordering: ["bloqueio crítico", "impacto", "dependências desbloqueadas", "redução de risco", "menor esforço", "id estável"],
        executionRules: ["uma missão prioritária por vez", "respeitar pré-requisitos", "não refazer trabalho comprovado sem nova evidência", "exigir resultado verificável", "buscar alternativa segura diante de bloqueio"],
        methodStack: ["Sem Freio", "Força Delta", "Protocolo Ômega de Convergência"],
        rankingFunction: "rankNashWorkItems"
      },
      completionRequires: ["implementation", "execution", "integration", "failureHandling", "verifiedEvidence"],
      omega: {
        id: "poc-80",
        name: "Protocolo Ômega de Convergência",
        role: "coordenar convergência das capacidades sob a Singularity",
        stages: ["mapear realidade e evidências", "eliminar duplicações e retrabalho", "ordenar dependências e desbloqueios", "construir blocos ponta a ponta", "validar com testes e execução real", "consolidar e repetir"],
        rules: ["uma fonte de verdade", "não reabrir item comprovado sem regressão ou nova evidência", "bloqueio não é parada; buscar alternativa segura", "código e testes escritos não equivalem a conclusão"]
      },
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
  const catalog = getNashCapabilityCatalog();
  return "CATÁLOGO OFICIAL NASH (" + catalog.total + " capacidades-alvo; não presumir que estão implementadas):\n" +
    catalog.capabilities.map(item => item.number + ". " + item.name + " [" + item.status + "]" +
      (item.evidence ? " — arquivos auditados: " + (item.evidence.auditedFiles || item.evidence.code || []).join(", ") + " | testes: " + (item.evidence.tests || []).join(", ") + " | " + item.evidence.note : "")).join("\n") +
    "\nNASH SINGULARITY (HABILIDADE " + (catalog.total + 1) + ") é a função mãe das " + catalog.total + " capacidades. LEI DA ORDEM: nada é escolhido aleatoriamente; priorize bloqueios críticos, impacto, dependências desbloqueadas, redução de risco, esforço e desempate estável. Força Delta é o método central de engenharia direta, reversa e inversa. Antes de afirmar que uma capacidade existe, verifique seu executor e evidência. Status implemented_awaiting_runtime_validation ainda não significa validação em produção.";
}
