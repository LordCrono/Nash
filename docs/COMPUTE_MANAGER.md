# NASH Compute Manager — estado verificado

## Objetivo

Selecionar executores de imagem/vídeo com base em configuração e health check reais, sem transformar uma sessão temporária gratuita em servidor remoto e sem prometer GPU ilimitada.

## Estado implementado nesta branch

- GET /api/compute/plan inspeciona Workers AI e os executores ComfyUI configurados. O modo dispatch_enabled significa que ao menos um executor pode receber trabalho (Workers AI ou ComfyUI saudável); não significa que ComfyUI esteja conectado.
- POST /api/compute/execute aceita tarefas de imagem, verifica origem/sessão e tenta os executores ComfyUI saudáveis antes do fallback FLUX.
- O ComfyUI primário exige COMFYUI_BASE_URL HTTPS público, COMFYUI_API_TOKEN e COMFYUI_CHECKPOINT; o endpoint precisa responder ao health check autenticado.
- O ComfyUI secundário exige COMFYUI_SECONDARY_BASE_URL e COMFYUI_SECONDARY_API_TOKEN. Failover real entre GPUs exige dois endpoints independentes e saudáveis.
- FLUX.1 schnell (@cf/black-forest-labs/flux-1-schnell) é o fallback gerenciado pelo binding Workers AI. Não é uma segunda GPU ComfyUI.
- O Preview verificado em 2026-11-05 reportou comfyui=false, colabRuntime=false e imageGeneration=true. A chamada real FLUX foi bloqueada pela alocação diária gratuita da Cloudflare; nenhum arquivo de imagem foi gerado nessa execução.
- O estúdio de imagens da interface ainda é um formulário de prompt e seleção de motor. O canvas de nós ComfyUI-like continua pendente.

## Google Colab gratuito: executor manual, não remoto

O Colab gratuito não oferece ao NASH uma API pública suportada para iniciar, controlar e manter sessões de runtime de uma conta pessoal como backend remoto. A arquitetura autorizada é:

1. O usuário abre o notebook na própria interface do Colab.
2. O usuário inicia/conecta o runtime e executa as células interativas.
3. O notebook produz artefatos no próprio fluxo interativo e oferece download/exportação.
4. O usuário importa o artefato na Biblioteca NASH ou no dispositivo.

Não implementar túnel público, servidor web/API remoto, SSH, desktop remoto, worker distribuído, automação de login ou bypass da interface do notebook em runtimes gratuitos. A FAQ do Google diz que os recursos são dinâmicos e não garantidos, prioriza programação ativa no notebook e restringe hospedagem de arquivos/mídia/serviços web e controle remoto/bypass da interface. A disponibilidade de GPU pode variar e sessões podem terminar.

Referência oficial: https://research.google.com/colaboratory/intl/pt-BR/faq.html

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
