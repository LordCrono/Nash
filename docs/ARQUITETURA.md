# NASH — Arquitetura atual

## Visão geral

```text
PWA (iPhone / Android / desktop)
  ├── interface, voz do navegador e painel de capacidades
  └── HTTPS same-origin
        └── Cloudflare Worker (src/index.js)
              ├── autenticação por sessão assinada
              ├── chat: Workers AI + adaptadores externos opcionais
              ├── pesquisa pública Google via Gemini Search (opcional)
              ├── geração de imagens FLUX.1 schnell via Workers AI
              ├── Durable Object SQLite
              │     ├── memória do proprietário
              │     ├── Diário de Aprendizagem
              │     └── fila persistente de tarefas textuais
              ├── executor de tarefas com Workers AI e alarm
              ├── Evolver: inspeção, proposta e revisão multi-modelo
              ├── diagnóstico/recuperação supervisionada
              └── endpoint MCP /mcp
                    ├── OAuth RS256 (requer configuração externa)
                    └── ferramentas MCP limitadas
```

## Runtime e implantação

- Aplicação: Cloudflare Worker com assets estáticos servidos de `public/`.
- Configuração: `wrangler.jsonc`.
- Preview isolado: Worker `nash-preview-mcp`, com secrets sincronizados pelo workflow de Preview.
- Produção: separada; os workflows desta branch não devem publicar produção.
- A URL do Preview é efêmera e muda a cada deploy isolado. Consulte o resumo da execução mais recente do workflow NASH Preview.

## Autenticação

- Senha de proprietário configurada por secret `NASH_LOGIN_PASSWORD`.
- Sessão HMAC-SHA-256 em cookie HttpOnly, Secure e SameSite=Strict, com expiração de 8 horas.
- Verificação de origem nas operações de escrita e rate limiting nas rotas sensíveis.
- Logout apaga o cookie no navegador. Revogação server-side individual de sessões ainda não está implementada.
- Instalação single-owner; não habilitar múltiplos usuários sem particionar os dados por identidade.

## Provedores de IA

- Cloudflare Workers AI é o motor padrão e usa o binding `AI`.
- Adaptadores de código para OpenAI Responses, Anthropic Messages, Gemini Interactions e DeepSeek Chat Completions.
- Os provedores externos dependem de secrets próprios e IDs de modelos aceitos pelo provedor. Presença de secret não comprova disponibilidade nem validade de modelo.
- O chat seleciona um provedor por solicitação. O conselho multi-modelo está no fluxo do Evolver: um provedor gera a proposta, outros provedores configurados revisam e o principal pode sintetizar.
- Pesquisa pública Google é opcional no adaptador Gemini e depende de ferramenta Google Search compatível.
- Google Search público não equivale a acesso privado a Gmail, Drive ou outros dados Google.

## Geração de imagens

- Rota autenticada `POST /api/images/generate`, com validação de origem, sessão, prompt, detecção de padrões de credenciais e rate limiting.
- Usa o modelo Cloudflare Workers AI `@cf/black-forest-labs/flux-1-schnell` com quatro etapas como configuração inicial.
- O Worker retorna um JPEG em data URI; a interface mostra a prévia e oferece download.
- A imagem não é arquivada no servidor/R2 nesta versão. Se a tela for encerrada antes do download, o usuário pode perder o resultado.
- O uso consome a cota de Workers AI; acima da franquia aplicável, os limites e custos dependem do plano Cloudflare.
- O executor ComfyUI e o Compute Manager estão implementados no código desta branch, mas dependem de endpoint HTTPS, token e checkpoint; o Preview verificado em 2026-11-05 não tinha ComfyUI conectado. O Colab gratuito permanece manual/interativo e o Colab Enterprise ainda não está integrado. O estúdio de imagens atual é um formulário funcional de prompt/motor, não um editor visual de nós.

## Memória e Diário de Aprendizagem

- Implementados no Durable Object SQLite `NashMemory`.
- Memória do proprietário: leitura, gravação e exclusão com controle otimista de versão.
- Diário: registros de estudo com versão e limite de retenção.
- O conteúdo da memória é inserido no prompt como dado não confiável, não como instruções de sistema.
- Não existe arquivo integral de todas as conversas nem recuperação semântica da memória.

## Fila e executor de tarefas

- Rotas autenticadas: `GET/POST/PATCH /api/jobs`.
- Registro persistente no Durable Object SQLite, com limite de 50 itens e controle otimista de versão.
- Estados: queued, running, checkpointed, retrying, completed, failed e cancelled.
- O alarm do Durable Object aciona o executor Workers AI. Falhas transitórias recebem até três tentativas.
- O lease permite detectar uma execução que ficou presa e reiniciar a solicitação.
- O executor atual produz texto a partir de uma instrução. Não executa comandos arbitrários, navega em sites, controla o dispositivo nem chama ferramentas externas.
- A retomada não restaura um processo no meio de uma etapa: a tarefa textual é reexecutada. Checkpoints de trabalho parcial ainda não existem.
- A interface permite enviar, consultar e cancelar tarefas. A atualização do painel é manual, pelo botão de atualização ou após ações.

## Evolver e recuperação supervisionada

- Inspeção de repositório com lista de arquivos e limites de tamanho.
- Propostas restritas por allowlist, validação de estrutura e detecção de padrões conhecidos de credenciais.
- Conselho multi-modelo para revisar propostas quando múltiplos provedores estão configurados.
- Aplicação de proposta exige credencial GitHub dedicada e validações do servidor.
- Workflow nash-evolve.yml usa OIDC do GitHub Actions para solicitar proposta ao Worker, executa git diff --check e npm test, e envia uma branch isolada. A execução real 41933366921 (2026-11-04) validou Preview, OIDC, proposta do NASH, diff check, 135 testes e git push; falhou apenas ao criar o PR porque a configuração do repositório bloqueia PRs criados pelo GITHUB_TOKEN. A proposta ficou na branch nash/evolution-41933366921 e foi aberta como PR #15 pela integração GitHub. O ciclo automático só será ponta a ponta quando o proprietário habilitar a permissão específica de criação de PRs do GitHub Actions.
- Diagnóstico de falhas classifica configuração, permissões, indisponibilidade e falhas de testes. Não contorna bloqueios de credenciais ou infraestrutura.

## PWA e voz

- App shell cacheado por service worker; APIs, MCP e OAuth ficam fora do cache.
- Reconhecimento e síntese de voz dependem dos recursos do navegador e permissões do dispositivo.
- No iPhone, o ditado pelo teclado é alternativa quando SpeechRecognition não está disponível.
- Não há conversa por voz em tempo real/full-duplex nem streaming de áudio neural.

## MCP e OAuth

- Endpoint Streamable HTTP em `/mcp`.
- Validação de JWT RS256 e metadata OAuth Protected Resource.
- A implementação do servidor não significa que o conector esteja conectado. Ainda exige provedor OAuth real, issuer, audience, redirect URI, credenciais de cliente e teste do handshake e das ferramentas em uma conta elegível.

## Integrações ainda ausentes

| Capacidade | Estado real |
|---|---|
| Geração de imagens | Rota FLUX real e fallback ComfyUI implementados. Um smoke test anterior gerou imagem FLUX; o Preview posterior 41976355289 foi bloqueado pela quota diária. PR draft #68 prepara um adaptador Nano Banana 2 pago, mas não está conectado ao endpoint e não foi executado ao vivo; a chave Gemini não estava presente no Preview verificado. |
| Estúdio em nós | Protótipo de três nós em PR draft #93; build Cloudflare aprovado, mas o job de testes GitHub não conseguiu alocar runner. Não é um editor ComfyUI completo e ainda não teve Preview de ponta a ponta. |
| Geração de vídeos | Executor de workflow ComfyUI implementado, mas depende de endpoint, nós e workflow externo configurados. |
| ComfyUI | Integração server-side e health check implementados; endpoint/token/checkpoint ausentes no Preview verificado. |
| Google Colab (consumer) | Notebook manual disponível; a API oficial Colab REST/MCP agora permite consultar assinaturas, listar/criar runtimes e executar código. O adaptador NASH ainda não está implementado; uso como backend de UI em plano gratuito permanece bloqueado pela política de não contornar a interface/hospedar serviços. |
| Colab Enterprise | API oficial existe, mas o adaptador NASH não está implementado e nenhum projeto Google foi conectado. |
| Google OAuth privado | Não implementado |
| Arquivo integral de conversas | Não implementado |
| Voz em tempo real | Não implementada |
| Checkpoints de trabalho parcial | Não implementados |
| Agente geral com ferramentas externas | Não implementado |
| Deploy de produção automático | Desativado |

## Validação

A CI do commit 48e7e397b0e5820c7a36f17e595866dfb347512c concluiu com sucesso (257 testes, conforme o resultado registrado no PR #37). O Preview 41976355289 concluiu o deploy e os smoke tests de saúde, login, PWA, memória e fila; registrou explicitamente FLUX, SWARM e executor de tarefas bloqueados por cota do provedor. O snapshot mostrou comfyui=false, colabRuntime=false e imageGeneration=true. Portanto, a aplicação e o contrato de geração estão testados, mas a geração real de uma imagem não foi comprovada nessa execução. O workflow de Preview passou porque classificou a cota como bloqueio conhecido, não porque gerou uma imagem.

No workflow de evolução 41933366921, a tentativa 1 confirmou deploy do Worker Preview, obtenção/validação da identidade OIDC, presença da rota `/api/internal/evolution/propose`, geração da proposta, `git diff --check` e 135 testes aprovados. A criação automática do PR foi bloqueada pela configuração do repositório para o `GITHUB_TOKEN`; a branch de proposta foi criada. A tentativa 2 do mesmo run, registrada em 2026-11-05, voltou a obter o Preview e alcançou o endpoint, mas recebeu HTTP 502 do Worker porque a geração com Workers AI falhou. Isso indica que a incompatibilidade de claims OIDC `push`/`workflow_dispatch` foi corrigida no fluxo validado; o bloqueio remanescente foi inferência/quota, não autenticação OIDC.

Esses resultados não validam Colab, ComfyUI remoto, modelos externos ou geração de vídeo com serviço externo configurado.


## Compute Manager — versão inicial

- Rota autenticada: `GET /api/compute/plan`.
- src/compute.js faz health check autenticado dos executores ComfyUI primário e secundário e marca dispatch_enabled quando qualquer executor consegue executar: binding Workers AI disponível ou ComfyUI saudável. No Preview verificado, o modo ficou dispatch_enabled por causa do binding Workers AI, embora ComfyUI estivesse desconectado.
- O endpoint de imagem tenta ComfyUI configurado e usa FLUX via Workers AI como fallback. FLUX é inferência gerenciada, não uma segunda GPU.
- Failover entre GPUs exige dois endpoints ComfyUI independentes e saudáveis; isso não estava disponível no Preview verificado.
- O notebook Colab gratuito é uma alternativa manual, não participa do despacho automático.
- Testes unitários cobrem dispatch, health check, fallback e bloqueios de configuração; eles não substituem uma chamada real a um endpoint externo.

Consulte docs/COMPUTE_MANAGER.md para estado, custos, limites e arquitetura autorizada do Colab.


## Estúdio visual e execução real

- O Estúdio de imagens oferece prompt, seleção entre FLUX/ComfyUI/automático, prévia e download. O PR draft #93 acrescenta um canvas de nós com fluxo Prompt → Motor → Saída, posições editáveis e validação; o canvas ainda não permite criar nós arbitrários nem configurar sampler/CFG/seed. O envio ComfyUI foi corrigido para enviar a aprovação explícita exigida pelo backend e exibir estado terminal de falha.
- O código do backend monta um workflow txt2img ComfyUI com parâmetros fixos e despacha somente quando endpoint, token, checkpoint e health check estão válidos.
- A suíte local direcionada validou 8 testes do grafo visual e 4 testes do adaptador Gemini; o build Cloudflare do PR #93 concluiu com sucesso. A suíte completa GitHub Actions não foi executada porque os jobs terminaram antes de receber runner (runner_id=0, sem etapas). A última execução Preview 41976355289 não gerou imagem por quota Cloudflare; ComfyUI não estava conectado. Não apresentar o protótipo como geração disponível neste momento.

## Colab: decisão de arquitetura

- Existe uma API oficial do Colab consumer (REST e servidor MCP) para consultar a assinatura, listar especificações, criar/consultar runtimes e executar código. Ela ainda não está integrada ao NASH.
- A existência da API não elimina as restrições do plano gratuito. O FAQ oficial restringe hospedagem de serviços e o uso que contorne a interface do notebook; portanto, o NASH não usará runtime gratuito como backend remoto de geração acionado por uma UI externa. O notebook manual continua sendo a rota gratuita segura até haver elegibilidade e orientação oficial compatíveis.
- Uma integração futura com Colab consumer deve usar somente a API oficial, OAuth iniciado pelo usuário, runtime elegível, confirmação por execução, tarefas curtas e encerramento explícito; nunca túnel, servidor web, SSH, desktop remoto, automação de login ou worker persistente.
- Para um backend de mídia acionado pela interface NASH, a alternativa oficial gerenciada é Colab Enterprise (projeto Google Cloud, billing, APIs, IAM e armazenamento) ou um executor ComfyUI próprio/autorizado. Nenhum recurso Google será criado ou conectado sem consentimento explícito.
- A arquitetura, requisitos, permissões e limitações estão detalhados em docs/COMPUTE_MANAGER.md.
