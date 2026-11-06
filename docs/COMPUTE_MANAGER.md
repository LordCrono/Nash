# NASH Compute Manager — estado verificado

## Objetivo

Selecionar executores de imagem/vídeo com base em configuração e health check reais, sem transformar uma sessão temporária gratuita em servidor remoto e sem prometer GPU ilimitada.

## Estado implementado nesta branch

- GET /api/compute/plan inspeciona Workers AI e os executores ComfyUI configurados. O modo dispatch_enabled significa que ao menos um executor pode receber trabalho (Workers AI ou ComfyUI saudável); não significa que ComfyUI esteja conectado.
- POST /api/compute/execute aceita tarefas de imagem, verifica origem/sessão e tenta os executores ComfyUI saudáveis antes do fallback FLUX.
- O ComfyUI primário exige COMFYUI_BASE_URL HTTPS público, COMFYUI_API_TOKEN e COMFYUI_CHECKPOINT; o endpoint precisa responder ao health check autenticado.
- O ComfyUI secundário exige COMFYUI_SECONDARY_BASE_URL e COMFYUI_SECONDARY_API_TOKEN. Failover real entre GPUs exige dois endpoints independentes e saudáveis.
- FLUX.1 schnell (@cf/black-forest-labs/flux-1-schnell) é o fallback gerenciado pelo binding Workers AI. Não é uma segunda GPU ComfyUI.
- O Preview verificado em 2026-11-05 reportou comfyui=false, colabRuntime=false e imageGeneration=true. Uma execução anterior de smoke test gerou FLUX real; a execução posterior 41976355289 foi bloqueada pela alocação diária gratuita da Cloudflare e não produziu arquivo. Portanto, o backend real existe, mas a disponibilidade não é garantida pela quota.
- O PR draft #93 adiciona um protótipo de canvas com três nós (Prompt → Motor → Saída), posições arrastáveis, validação das conexões e despacho pelo formulário de imagem existente. Ainda não é um editor ComfyUI completo: não há criação livre de nós, sampler/CFG/seed configuráveis nem edição arbitrária de workflows. O Preview do PR não foi validado.

## Google Colab consumer: API oficial REST/MCP e limites por plano

O Colab consumer agora publica uma API oficial para agentes e ferramentas externas. Ela é diferente da API do Colab Enterprise:

- REST API: `https://colaboratory.googleapis.com/v1beta`.
- Servidor MCP oficial: `https://colaboratory.googleapis.com/mcp`.
- Ferramentas documentadas incluem consulta da assinatura, listagem de especificações de runtime, criação/consulta/listagem de runtimes e sessões, execução de código e exclusão de sessões/runtimes.
- `execute_code` executa código em uma sessão/runtime escolhido; a resposta da ferramenta é textual e não deve ser confundida com uma API de geração de mídia que já entrega um arquivo binário.
- `get_subscription` informa somente o nível `FREE`, `PRO` ou `PRO_PLUS`; não fornece saldo de Compute Units. Um fluxo que dependa de saldo positivo precisa de confirmação explícita do usuário.
- `create_runtime` tem quotas por minuto. A API recomenda reutilizar um runtime existente e criar sessões de kernel para trabalhos separados, em vez de criar um runtime para cada tarefa.
- `execute_code` transmite stdout/stderr e tem deadline de streaming de 600 segundos. Um `executionId` estável permite reconectar à execução em andamento; depois que o resultado final é entregue, a saída é liberada. A resposta MCP continua sendo textual e pode ser truncada.
- Para baixar um artefato próprio gerado no runtime, `get_runtime` fornece `connectionInfo.url` e um token de proxy curto; a documentação orienta usar a API REST padrão do Jupyter e enviar `X-Colab-Runtime-Proxy-Token`. Esse caminho exige OAuth e ainda não está implementado no NASH. O token deve ser tratado como segredo e nunca registrado.
- O estado de runtime e os resultados precisam ser verificados; a disponibilidade de aceleradores e a elegibilidade dependem da conta e do momento.

A API oficial não remove as condições do plano. A FAQ do Colab continua alertando que runtimes gratuitos não devem ser usados para hospedar serviços web, contornar a interface do notebook, criar controle remoto/desktop remoto ou manter workers/túneis. Assim:

1. **Plano gratuito:** manter o notebook `colab/NASH_ComfyUI_Colab.ipynb` como fluxo manual iniciado e controlado pelo usuário. Não usar o runtime gratuito como backend de imagem acionado por uma UI externa do NASH.
2. **Plano pago consumer:** só considerar a API oficial depois de o usuário conectar a conta por OAuth e confirmar a execução. Antes de criar runtime, consultar assinatura e runtime specs elegíveis; aplicar limites de tempo/execução e encerrar runtime ao final. Não presumir saldo de Compute Units nem GPU disponível.
3. **Backend da UI NASH:** para geração acionada remotamente pela interface, preferir Colab Enterprise ou ComfyUI próprio/autorizado. Não transformar uma sessão consumer em servidor web ou túnel.

A integração NASH ainda não está implementada nem conectada. A implementação futura deve usar apenas o endpoint MCP/REST oficial, OAuth explícito e armazenamento criptografado de credenciais. O token de conexão do runtime é temporário e não pode aparecer em logs, prompts ou histórico.

Referências oficiais:
- Colab API REST: https://developers.google.com/colab/api/reference/rest
- Colab API MCP: https://developers.google.com/colab/api/reference/mcp
- Ferramentas MCP: https://developers.google.com/colab/api/reference/mcp/tools_list
- FAQ de limites do Colab: https://research.google.com/colaboratory/intl/pt-BR/faq.html

## Colab Enterprise: API oficial opcional, com custo

O Colab Enterprise é um produto Google Cloud separado do Colab gratuito. A API oficial do Agent Platform expõe:

- notebookExecutionJobs.create/get/list/delete para executar e acompanhar notebooks;
- notebookRuntimes.start/stop/get/list para administrar runtimes;
- fontes de notebook por Dataform, Cloud Storage ou conteúdo direto;
- runtime template ou configuração de ambiente própria;
- saída em Cloud Storage;
- identidade de execução por usuário Colab ou service account.

A criação de execução usa POST https://{service-endpoint}/v1/projects/{project}/locations/{region}/notebookExecutionJobs e exige a permissão IAM aiplatform.notebookExecutionJobs.create. O job aceita executionTimeout (padrão documentado de 24 horas), notebookRuntimeTemplateResourceName, gcsOutputUri e uma identidade de execução. Isso é execução de notebook gerenciada, não um endpoint de GPU gratuito do Colab consumer.

Pré-requisitos e custos:

- Projeto Google Cloud e billing habilitado.
- Agent Platform, Dataform e Compute Engine APIs habilitadas.
- Região, runtime template, notebook de origem e bucket GCS de saída.
- IAM mínimo para criar jobs, administrar o runtime selecionado e gravar/ler apenas o bucket de artefatos.
- A criação de runtimes requer Colab Enterprise Admin ou permissões equivalentes; a função Colab Enterprise User cobre operações de usuário, mas pode não incluir criação do runtime template.
- Compute, acelerador e armazenamento são cobrados conforme configuração/região. Runtimes padrão têm idle shutdown e política de autoexclusão documentados pelo Google; não assumir duração ou GPU garantida.

Referências oficiais:
- REST API: https://docs.cloud.google.com/colab/docs/reference/rest
- Execução de notebooks: https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/projects.locations.notebookExecutionJobs
- Criar job: https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/projects.locations.notebookExecutionJobs/create
- Criar runtime: https://docs.cloud.google.com/colab/docs/create-runtime
- Runtimes e templates: https://docs.cloud.google.com/colab/docs/runtimes

## Decisão de implementação

- Não integrar OAuth Google nem criar projeto, runtime, bucket, service account ou billing sem consentimento explícito do proprietário.
- Se o proprietário optar pelo Colab gratuito, manter o notebook manual/interativo e o fluxo de importação de artefatos.
- Se optar pelo Colab Enterprise, implementar adaptador separado com autenticação Google Cloud oficial, IAM mínimo, orçamento/limite por job, confirmação antes de iniciar, timeout, polling, cancelamento quando suportado, download do artefato e limpeza de recursos.
- Não armazenar refresh tokens em memória, prompts ou logs; usar armazenamento de credenciais protegido e revogação suportada.
- Não usar cookies de navegador, automação de login ou scraping da interface do Colab.

## Segurança e recuperação

- Nenhuma execução paga começa sem consentimento explícito e estimativa de custo quando disponível.
- Nenhum token, senha ou cookie deve aparecer em prompt, diário, log ou commit.
- O estado da tarefa e checkpoints ficam no NASH, não apenas no runtime.
- Erros de quota, billing, IAM, região ou indisponibilidade são bloqueios explícitos; não alternar contas para contornar limites.
- Uma sessão Colab gratuita que termina não é retomada automaticamente. O NASH deve preservar o pedido e permitir reexecução manual ou encaminhamento a outro executor autorizado.
