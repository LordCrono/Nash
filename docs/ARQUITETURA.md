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
- ComfyUI, Colab, edição com imagem de referência, geração de vídeo e histórico de imagens ainda não estão integrados.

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
- Workflow `nash-evolve.yml` usa OIDC do GitHub Actions para solicitar proposta ao Worker, executa `git diff --check` e `npm test`, e pode abrir PR draft usando permissões do workflow.
- O ciclo completo de missão real, criação autônoma de PR e revisão posterior ainda precisa de validação ponta a ponta em uma execução atual.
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
| Geração de imagens | FLUX.1 schnell conectado; geração real validada no Preview; download local, sem arquivo persistente |
| Geração de vídeos | Não conectada |
| ComfyUI | Não conectado |
| Google Colab | Não integrado |
| Google OAuth privado | Não implementado |
| Arquivo integral de conversas | Não implementado |
| Voz em tempo real | Não implementada |
| Checkpoints de trabalho parcial | Não implementados |
| Agente geral com ferramentas externas | Não implementado |
| Deploy de produção automático | Desativado |

## Validação

A suíte CI mais recente validou os testes automatizados do Worker, incluindo autenticação e contrato da rota FLUX. O Preview smoke test confirmou health, bindings, login/sessão, shell PWA, memória recuperada em nova sessão, execução de tarefa textual e geração real de imagem com FLUX. Consulte a execução mais recente do workflow para o SHA e a URL efêmera do Preview.

Essa evidência não valida chamadas reais aos provedores opcionais, MCP OAuth externo, Colab, ComfyUI, geração de vídeo ou um ciclo completo de autoevolução.


## Plano de evolução do Studio com executor Colab

> Plano de arquitetura; não representa implementação nem geração de imagem/vídeo já disponível.

### Studio orientado a nós

O futuro Studio deverá representar cada etapa como nó conectado por portas tipadas e validar o grafo antes de executar. Nós planejados:

- **Entrada**: texto, imagem de referência e seleção de arquivos.
- **Prompt**: prompt positivo, negativo e templates.
- **Modelo**: checkpoint e identificação/versão de modelo.
- **Sampler**: sampler, scheduler, steps, CFG, seed e resolução.
- **Composição**: proporção, dimensões, ControlNet/IP-Adapter quando a compatibilidade estiver confirmada.
- **Execução**: fila, estado, cancelamento, tentativas e logs resumidos.
- **Saída**: prévia, download e metadados de execução.

### Contrato mínimo de configuração

Cada execução deverá registrar prompt, modelo, sampler, steps, CFG, seed, proporção/dimensões, referência(s), versão do workflow, timestamps, estado e mensagem de erro sanitizada. Valores ausentes devem ser explicitados como defaults; seeds aleatórias devem ser preservadas para reprodutibilidade quando o backend permitir.

### Executor Colab sob demanda

- Usar somente APIs oficiais e um fluxo de autorização OAuth claramente apresentado, se disponível e suportado.
- Não armazenar tokens de sessão em logs, prompts, arquivos do repositório ou frontend persistente.
- Solicitar consentimento antes de iniciar runtime ou consumir recursos; permitir cancelamento e indicar o estado.
- Definir timeout, limites de fila, política de retries e encerramento explícito do runtime.
- Tratar desconexão, quota, runtime indisponível e incompatibilidade de modelo como estados previsíveis, sem loops de retry.
- O executor deve ser isolado do Worker de produção e enviar somente resultados/metadados autorizados.
- Fallback: instruções para exportar workflow e executar manualmente em ambiente compatível; não alegar fallback automático.
- Não presumir GPU gratuita, disponibilidade, quota, estabilidade ou custo zero. Exibir limites e riscos antes da execução e nunca iniciar cobrança.

### Etapas de implementação

1. Prototipar UI do grafo e validação local do workflow sem backend.
2. Definir contrato de jobs e armazenamento temporário de resultados.
3. Implementar executor de teste com backend mock e validar cancelamento, timeout, erros e quota.
4. Investigar autenticação/execução Colab por APIs oficiais e revisar viabilidade antes de integrar.
5. Implementar integração somente após revisão de segurança e aprovação explícita.
6. Validar geração real, fidelidade de referência, cleanup e limites; documentar evidências.

### Critérios de aceite

- Grafo inválido não inicia execução.
- Parâmetros e seed são recuperáveis para reproduzir.
- Cancelamento, timeout e falha são estados visíveis e testados.
- Credenciais nunca são expostas.
- Runtime não inicia sem consentimento.
- Nenhuma UI/documentação declara integração pronta antes de testes reais.
