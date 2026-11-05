# Auditoria das 33 capacidades do NASH

Atualização: 2026-11-05. Este quadro separa implementação de integração real. Nenhum item recebe status "100% funcional" sem testes automatizados, teste no Preview e, quando houver serviço externo, chamada real autorizada.

| # | Capacidade | Estado técnico atual | O que falta para aprovação integral |
|---:|---|---|---|
| 1 | Login e autenticação | implemented; testes automatizados e smoke test anterior no Preview | Repetir smoke test no Preview consolidado e validar expiração/logout em iPhone |
| 2 | Chat com o NASH | implemented; chamada real Workers AI testada anteriormente | Revalidar no Preview consolidado e contexto multi-turn |
| 3 | Motor Cloudflare Workers AI | implemented; binding e execução real já exercitados no Preview | Revalidar após integração final |
| 4 | GPT, Claude, Gemini e DeepSeek | adaptadores implementados | Chamada real individual de cada provedor com credenciais do proprietário |
| 5 | Pesquisa pública Google | adaptador Google Search via Gemini implementado | Consulta real, fontes e links verificados com chave válida |
| 6 | Entrada de comandos por voz | implemented, dependente de navegador | Teste manual no Safari do iPhone e fallback de ditado |
| 7 | Respostas faladas | implemented, síntese do navegador | Teste manual de voz pt-BR, interrupção e compatibilidade iOS |
| 8 | PWA instalável | implemented | Teste de instalação, atualização e modo offline no iPhone e Chromium |
| 9 | Geração de imagens FLUX | implemented; geração real exercitada no Preview anterior | Repetir geração e validar imagem após consolidação |
| 10 | Download e compartilhamento | implemented no navegador | Teste de download/compartilhamento no Safari iOS |
| 11 | Memória persistente | implemented; gravação/leitura exercitada no Preview anterior | Revalidar CRUD e isolamento na versão consolidada |
| 12 | Diário de aprendizagem | implemented e coberto por testes | Teste de CRUD e concorrência no Preview |
| 13 | Fila persistente de tarefas | implemented; execução durável testada no Preview anterior | Revalidar lease expirado e recuperação no Preview consolidado |
| 14 | Execução de tarefas textuais | implemented via Workers AI | Revalidar tarefa real ponta a ponta e saída |
| 15 | Tentativas, cancelamento e controle de execução | implemented e coberto por testes | Teste de falha/retry/cancelamento no Preview com corrida real |
| 16 | Inspeção do próprio repositório GitHub | implemented | Validar permissões mínimas e redaction em repositório de teste |
| 17 | Propostas de evolução do próprio código | implemented | Testar proposta real e PR draft com token restrito |
| 18 | Conselho multi-modelo e NASH SWARM | código de orquestração paralela implementado; teste automatizado em andamento | Testar simultaneamente pelo menos dois provedores externos reais e validar falha parcial |
| 19 | Diagnóstico e recuperação supervisionada | implemented | Injetar falhas reais conhecidas no Preview e auditar aprovações |
| 20 | Servidor MCP e autenticação OAuth | servidor MCP e camada de autorização presentes | Cliente MCP real, consentimento, scopes e token inválido no Preview |
| 21 | Painel de capacidades | implemented; estados de configuração e integração reportados | Health checks reais para cada serviço; não tratar presença de chave como prova de disponibilidade |
| 22 | GitHub Actions e criação de Pull Requests | workflows e propostas de PR implementados | Executar missão autorizada end-to-end e validar escopo sem merge/deploy |
| 23 | Compute Manager | dispatcher automático para imagem; health checks autenticados de ComfyUI primário/secundário; fallback FLUX em falha de submissão | validar dispatch no Preview com executores reais, fila/custos e falha durante execução após aceitação |
| 24 | ComfyUI integrado ao gerador | rotas autenticadas, Estúdio de imagens e gateway integrados no PR #33 | Configurar endpoint HTTPS, token, checkpoint e testar imagem real no Preview |
| 25 | Google Colab | notebook interativo/manual | Executar notebook em sessão autorizada; integração automática persistente não é suportada no Colab gratuito |
| 26 | Geração de vídeos | executor de workflows ComfyUI importados adicionado nesta branch | Workflow API compatível, ComfyUI conectado, chave Higgsfield válida e vídeo real gerado/reproduzido |
| 27 | Armazenamento permanente R2 | API e interface de biblioteca adicionadas nesta branch | Criar bucket privado, vincular NASH_R2 e testar upload/listagem/leitura/exclusão reais |
| 28 | Google OAuth Gmail/Drive | OAuth read-only, estado assinado, refresh token AES-GCM e pesquisa Gmail/Drive implementados | testar consentimento real com projeto Google Cloud, refresh token, busca Gmail e busca Drive no Preview |
| 29 | Histórico integral de conversas | implementado com páginas duráveis de 20 mensagens e leitura paginada sem descarte | validar paginação e recuperação de mais de 100 mensagens no Preview atual |
| 30 | Conversação por voz em tempo real | endpoint de token efêmero e cliente WebRTC implementados; depende de OPENAI_API_KEY | testar microfone, áudio bidirecional, interrupção, latência e custo real em iPhone |
| 31 | Checkpoints e retomada de tarefas | checkpoint de resultado persistido e retomável adicionado nesta branch | Testar interrupção após checkpoint; ampliar para retomada por etapas de workflows multimodais |
| 32 | Controle geral de navegador, sistema e aplicativos | not_implemented no Worker/PWA atual | Runtime de agente controlado, permissões por ação, sandbox, confirmação e auditoria |
| 33 | Alternância automática entre executores GPU | suporte a dois endpoints ComfyUI e failover na submissão implementado; estado só fica pronto com ambos saudáveis | configurar duas GPUs/endpoints independentes e testar falha primária durante execução e recuperação de resultado |

## Critério para declarar concluído

- **implemented** não significa testado em produção.
- **integration_pending** significa que o código existe, mas depende de endpoint, conta, credencial, bucket ou hardware.
- **verified_preview** exige evidência de execução real no Preview atual.
- **blocked_external** significa que a próxima ação depende de configuração ou autorização do proprietário.
- Nenhum serviço externo é considerado conectado por existir apenas uma variável de ambiente.

## Dependências externas que não podem ser simuladas

- GPT, Claude, Gemini e DeepSeek: chaves e limites válidos de cada API.
- ComfyUI/Higgsfield: instância HTTPS autenticada, plugin, credencial e saldo/acesso do proprietário.
- Colab: sessão iniciada pelo proprietário; não é runtime 24/7.
- R2: bucket privado e binding NASH_R2.
- Gmail/Drive: projeto Google Cloud, tela de consentimento, client ID/secret e autorização da conta.
- GPU failover: pelo menos dois executores de GPU acessíveis e autorizados.
- Voz em tempo real: credencial/modelo e transporte compatível com o dispositivo.


## Snapshot real do Preview — 2026-11-05

Execução de Preview: smoke test aprovado. O Worker retornou este estado de configuração (valores booleanos/estados, sem segredos):

| Grupo | Estado observado |
|---|---|
| Workers AI / Cloudflare | conectado |
| GPT / OpenAI | não conectado |
| Gemini | não conectado |
| Claude | não conectado |
| DeepSeek | não conectado |
| NASH SWARM | disponível com Workers AI; agentes externos ausentes |
| Google Search | não conectado (Gemini ausente) |
| GitHub Evolution | não conectado |
| ComfyUI / Higgsfield | não conectado |
| R2 | não conectado |
| Google OAuth Gmail/Drive | não configurado |
| Voz Realtime | não configurada; permanecem os recursos de voz do navegador |
| GPU secundária | não configurada; failover GPU indisponível |
| Fila durável / executor textual | disponíveis |
| Checkpoint de resultado | disponível |
| Histórico integral paginado | disponível |
| Compute Manager | dispatcher de imagem disponível; atualmente sem ComfyUI, portanto o executor real de imagem é Workers AI/FLUX |
| Deploy de produção | não executado |

**Conclusão do snapshot:** o núcleo PWA, autenticação, Workers AI, FLUX, memória, fila textual, SWARM com um agente e Compute Manager foram validados no Preview. Os conectores externos acima continuam indisponíveis porque os respectivos endpoints, bindings ou credenciais não estão configurados neste ambiente. Este snapshot não certifica geração de vídeo real, R2, Gmail/Drive, voz Realtime, controle de navegador ou failover entre GPUs.

## Atualização — comando universal v1 (2026-11-05)

- **Implementado no código:** campo único de comando natural em `/api/command`, com classificador de intenções e estado explícito por habilidade.
- **Entrada de voz:** botão de microfone usa Web Speech API em pt-BR quando disponível; quando o Safari/iOS não expõe a API, a interface orienta usar o ditado do teclado do iPhone.
- **Execução integrada nesta versão:** conversa pelo motor Cloudflare AI; geração de imagem pelo FLUX, com retorno de imagem na própria conversa; pesquisa web encaminhada ao Gemini quando a chave está configurada; criação de tarefas na fila durável; envio de workflows de imagem ao ComfyUI quando endpoint, token e checkpoint estão configurados.
- **Roteamento reconhecido, ainda sem execução universal:** Gmail e Drive já têm encaminhamento direto para as APIs oficiais, condicionado ao OAuth e à autorização do proprietário; vídeo depende de workflow e provedor de vídeo real; controle de navegador ainda não tem runtime de agente. Esses comandos retornam estado de integração/bloqueio explícito em vez de fingir execução.
- **Testes adicionados:** classificação de intenções, conversa comum, limites de entrada e estados de dependência.

**Estado desta entrega:** base funcional do comando geral implementada; não equivale à integração de todas as 33 capacidades. A aprovação depende do CI, do Preview atualizado, de testes reais de FLUX e voz no dispositivo e da integração das habilidades ainda pendentes.

## Atualização — entrega de continuidade e execução assíncrona (2026-11-05)

- A entrada geral envia comandos para `/api/command` e identifica intenções de conversa, imagem, pesquisa, Gmail, Drive, ComfyUI, vídeo, tarefas e controle de navegador.
- FLUX retorna o arquivo de imagem no próprio fluxo quando a cota do Workers AI permite.
- ComfyUI: o comando pode enviar o workflow e retornar rapidamente o `promptId`; a interface acompanha a tarefa por consultas curtas, sem manter a solicitação original aberta, e apresenta imagens/vídeos quando o histórico disponibiliza saídas.
- Voz: reconhecimento `pt-BR` pela Web Speech API quando o navegador oferece suporte; no Safari/iOS sem essa API, o botão orienta o uso do ditado do teclado do iPhone. Ainda falta validar fisicamente no iPhone.
- Timeout: ComfyUI tem limites explícitos de requisição (padrão de 30 s, verificações de nós em 5 s); provedores externos têm timeout explícito de 45 s; chamadas Google têm timeout de 10 s. A regra de produto exige fila/checkpoints para operações longas e não aguardar indefinidamente.
- CI passou na revisão do código universal e dos testes de roteamento. O Preview mais recente está em validação.
- A cota diária gratuita de Workers AI foi esgotada durante a validação; FLUX e SWARM ficam classificados como bloqueados por cota até a renovação ou conexão de outro provedor autorizado. Não houve nova tentativa para evitar consumo improdutivo.
- As capacidades de vídeo por Seedance/Genjutsu, browser control, voz em tempo real, providers externos, R2, Colab e failover continuam sujeitas a conexão/configuração e testes reais. O reconhecimento de intenção não significa que essas ferramentas estejam concluídas.

## Correção após o Preview 2026-11-05 (commit 8283e211)

- O CI da revisão anterior passou, mas o Preview **não passou**: deploy isolado concluído; smoke test interrompido no SWARM com HTTP 502.
- Diagnóstico: quando todos os agentes falhavam por esgotamento da cota do Workers AI, o orquestrador descartava a causa original e retornava uma mensagem genérica. O teste não reconhecia o bloqueio de cota.
- Correção aplicada em `src/index.js`: se todos os agentes falharem e o motivo técnico indicar esgotamento de cota/neurons, o SWARM agora retorna uma mensagem explícita de cota esgotada, sem expor detalhes internos ou segredos.
- Teste de regressão adicionado em `tests/worker.test.js`: simula a resposta de cota esgotada e exige HTTP 503 com diagnóstico explícito.
- **Validação desta correção:** pendente de nova execução CI e Preview. Não declarar o Preview aprovado até o smoke test completo passar.
- URL do deploy que falhou: `https://nash-preview-mcp-nash.craftg131.workers.dev`. Não usar como link de teste aprovado.
