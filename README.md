# NASH

NASH é um assistente pessoal em desenvolvimento, executado como PWA e Cloudflare Worker. Esta branch é o ambiente de desenvolvimento; produção permanece separada.

## Estado verificado

- Branch de desenvolvimento: `feat/nash-multi-model-council`.
- GitHub Actions: acompanhe a execução mais recente de CI e Preview para ver o estado verificado da branch.
- Preview: abra a [execução mais recente do workflow NASH Preview](https://github.com/LordCrono/Nash/actions/workflows/nash-preview.yml) e use a URL exibida no resumo. O endereço muda a cada deploy isolado.
- O Preview smoke test agora verifica health, autenticação, sessão, PWA, memória entre sessões, execução de tarefa textual e geração real de uma imagem pelo FLUX.1 schnell.
- Isso não valida todas as integrações externas nem equivale a publicação em produção.

## O que existe no código

- PWA responsivo com login, chat e controles de voz do navegador (STT/TTS dependentes do navegador).
- Cloudflare Workers AI como motor padrão; adaptadores opcionais para OpenAI, Anthropic, Gemini e DeepSeek, condicionados a secrets e modelos válidos.
- Pesquisa pública Google via ferramenta Gemini Search, quando Gemini está configurado e a opção é habilitada.
- Estúdio de imagens integrado ao FLUX.1 schnell via Workers AI, com prévia e download no navegador.
- Memória do proprietário e Diário de Aprendizagem em Durable Object SQLite, com controle otimista de versão.
- Evolver para inspecionar o repositório e propor mudanças limitadas por allowlist.
- Conselho multi-modelo no fluxo de propostas do Evolver: um provedor gera a proposta, outros provedores configurados revisam e o provedor principal pode sintetizar. Isso não é consenso automático no chat.
- Diagnóstico e recuperação supervisionada de falhas.
- Fila persistente de tarefas textuais, executor Workers AI, tentativas limitadas, lease e cancelamento.
- NASH Compute Manager v1: inventário autenticado de executores e plano de seleção, com estados explícitos para Workers AI, ComfyUI e Colab.
- Endpoint autenticado de capacidades para mostrar presença de bindings e credenciais sem revelar seus valores.\n- Arsenal canônico das 33 capacidades originais em `src/arsenal.js`, exposto por `GET /api/arsenal` com estados honestos (`available`, `configured_unverified`, `partial`, `blocked` etc.).

## O que ainda não está concluído

- Geração de vídeos: ainda não implementada. ComfyUI não está conectado; a geração de imagens atual usa FLUX diretamente no Workers AI.
- Arquivamento permanente de imagens: ainda não implementado; a imagem gerada fica na sessão do navegador até ser baixada pelo usuário.
- Google Colab: runtime ainda não integrado; nesta fase é listado como sessão manual temporária.
- NASH Compute Manager: ainda está em modo `planning_only`; não despacha tarefas nem faz failover automático.
- Google OAuth para dados privados: não implementado.
- Conversa de voz em tempo real/full-duplex: não implementada.
- Histórico integral de conversas: não implementado.
- Retomada de checkpoints de trabalho parcial: não comprovada; o executor atual retenta a tarefa textual inteira após falhas transitórias.
- Criação autônoma de PR pelo NASH: existe um workflow de evolução supervisionada, mas o ciclo autônomo completo ainda não foi validado de ponta a ponta.
- Integrações OpenAI, Anthropic, Gemini e DeepSeek: só podem ser consideradas conectadas após configurar secrets válidos e testar chamadas reais.

## Estrutura

- `public/`: PWA, interface e service worker.
- `src/index.js`: Cloudflare Worker, autenticação, chat, capacidades, fila e rotas.
- `src/memory.js`: Durable Object SQLite para memória, diário e registro de tarefas.
- `src/evolver.js`: inspeção, propostas e revisão multi-modelo.
- `src/github-oidc.js`: validação de identidade OIDC do GitHub Actions.
- `src/recovery.js`: classificação de falhas e missão de recuperação.
- `src/mcp.js` e `src/mcp-auth.js`: servidor MCP e autenticação OAuth.
- `wrangler.jsonc`: bindings e configuração do Worker.
- `tests/`: testes automatizados.

## Desenvolvimento

Requer Node.js 20 ou superior.

```sh
npm install
npm test
npm run dev
```

O workflow `NASH CI` executa a suíte automatizada. O workflow `NASH Preview` publica um ambiente isolado quando habilitado e executa smoke tests. Use sempre a URL produzida pelo run mais recente; URLs de Preview podem mudar.

## Segurança e operação

- Não colocar tokens, senhas ou chaves no código, em commits ou no chat.
- Configurar credenciais somente em GitHub Actions Secrets / Cloudflare Worker Secrets.
- O ambiente de Preview é isolado da produção.
- Não há deploy automático em produção, execução de comandos arbitrários ou autonomia ilimitada.
- Propostas do Evolver são limitadas por allowlist e devem passar por testes e revisão humana.
- A fila executa tarefas textuais com Workers AI; não é um executor geral de navegador, sistema operacional ou ferramentas externas.
- A geração de imagens consome a cota de Workers AI. A interface não promete uso ilimitado; consulte os limites e preços da Cloudflare antes de ampliar o uso.
- Testes com mocks validam contratos de código, não substituem chamadas reais a serviços externos.

## Documentos

- [Documento Fundador — Nível 1](docs/DOCUMENTO_FUNDADOR_NIVEL_1.md)
- [Continuidade — Nível 2](docs/PROMPT_CONTINUIDADE_NIVEL_2.md)
- [Arquitetura atual](docs/ARQUITETURA.md)
- [Plano de evolução](docs/PLANO_DE_EVOLUCAO.md)
- [Guia de validação do Preview](docs/GUIA_DE_TESTE_PREVIEW.md)
- [Research Lab](docs/RESEARCH_LAB.md)


## Arsenal das 33 capacidades\n\nO endpoint autenticado `GET /api/arsenal` lista as 33 capacidades escolhidas para o NASH, o executor associado, a situação real e o motivo de qualquer bloqueio. A lista distingue implementação, configuração não verificada, dependência do navegador, sessão manual, suporte parcial e recurso ainda não implementado. O registro não declara uma integração funcional só porque uma chave existe.\n\n## NASH Compute Manager v1

A rota autenticada `GET /api/compute/plan` informa quais executores estão realmente disponíveis e quais ainda são apenas candidatos. Workers AI só é marcado disponível quando `AI.run` existe. Um `COMFYUI_BASE_URL` HTTPS válido é mostrado como configurado, mas não conectado. Colab permanece sessão manual. O plano não cria contas nem contorna cotas. Consulte [Compute Manager](docs/COMPUTE_MANAGER.md) para as fases seguintes.


## Conectividade de rede do NASH

O NASH inclui um executor HTTP de saída restrito a destinos autorizados:

- Ferramenta `network.fetch`: somente GET, HTTPS para hosts públicos cadastrados exatamente em `NASH_NETWORK_ALLOWED_HOSTS`.
- Redes privadas: prefira um binding `NASH_PRIVATE_SERVICE` (Cloudflare Workers VPC Service) para expor apenas um serviço específico. Um binding `NASH_PRIVATE_NETWORK` também é aceito quando o proprietário precisa de Cloudflare Mesh/Tunnel com escopo mais amplo. Ambos exigem a allowlist exata `NASH_PRIVATE_NETWORK_ALLOWED_HOSTS`.
- Sem redirecionamentos, credenciais embutidas na URL, acesso arbitrário a IPs locais, métodos de escrita ou conteúdo binário.
- Resposta limitada a 64 KB e timeout de 8 segundos. Leituras públicas são armazenadas em cache por 15 segundos (até 12 URLs por isolate) e requisições simultâneas para a mesma URL são deduplicadas; conteúdo privado nunca é armazenado em cache. A configuração pode ser consultada em `GET /api/network/status`, com sessão autenticada.
- O NASH não descobre, invade, contorna autenticação ou atravessa redes privadas por conta própria. Hosts privados só são alcançáveis quando a infraestrutura VPC e a autorização já existem.

Exemplo de configuração de hosts públicos (Cloudflare Worker secrets/vars):

```text
NASH_NETWORK_ALLOWED_HOSTS=api.example.com,docs.example.com
```

Para rede privada, crie primeiro um VPC Service no Cloudflare conectado a um Tunnel autorizado. Depois, adicione o binding com o ID real do serviço ao `wrangler.jsonc` (não use o ID de exemplo):\n\n```jsonc\n\"vpc_services\": [\n  { \"binding\": \"NASH_PRIVATE_SERVICE\", \"service_id\": \"SEU-VPC-SERVICE-ID\", \"remote\": true }\n]\n```\n\nEm seguida, configure a variável:

```text
NASH_PRIVATE_NETWORK_ALLOWED_HOSTS=10.20.0.8,service.corp.internal
```

Se você optar por VPC Network em vez de VPC Service, use o binding `NASH_PRIVATE_NETWORK`, configure-o para um Tunnel/Mesh autorizado e defina `NASH_PRIVATE_NETWORK_ALLOWED_PORTS` (por exemplo, `443,8080`). O código bloqueia portas não listadas. VPC Services é a opção recomendada porque limita o alcance a um serviço e usa a porta configurada no próprio serviço. A disponibilidade depende das permissões de conectividade da conta; Workers VPC está em beta. Não configure hosts que não controla ou para os quais não possui autorização.


## Auditoria do catálogo oficial de capacidades

O catálogo oficial contém 79 capacidades e usa quatro estados distintos:

| Estado | Significado |
| --- | --- |
| `implemented_awaiting_runtime_validation` | Código e testes associados; falta validação em runtime no ambiente implantado. |
| `in_development` | Implementação parcial; lacunas registradas por capacidade. |
| `not_implemented` | Auditoria confirmou que a implementação ainda não existe. |
| `needs_audit` | Evidência insuficiente; não foi possível concluir a auditoria. |

Na versão 2, a auditoria registra 44 capacidades com código/testes, 29 parciais, 6 explicitamente não implementadas e nenhuma sem auditoria. Nenhuma capacidade é considerada validada em produção sem evidência de runtime.

A Força Delta permanece como método central de engenharia direta, reversa e inversa. O catálogo não transforma documentação ou presença de arquivos em prova de execução.


## Ativar integrações opcionais no Preview

O Preview continua disponível mesmo quando uma integração opcional não está configurada. Para habilitar os recursos:

### IA alternativa gratuita (Gemini)
1. Gere uma chave no [Google AI Studio](https://aistudio.google.com/app/apikey).
2. No GitHub, abra **Settings → Secrets and variables → Actions → Secrets** e crie `GEMINI_API_KEY`.
3. Em **Variables**, crie `NASH_ALLOW_GEMINI_FALLBACK` com valor `true`.
4. Execute um novo Preview. O workflow copia a chave como segredo do Worker; a chave não fica no código.

O fallback Gemini só é usado quando explicitamente habilitado. Respeita os limites e a disponibilidade do plano gratuito do Google.

### Armazenamento R2
1. Atualize o token Cloudflare usado pelo segredo GitHub `CLOUDFLARE_API_TOKEN`.
2. Preserve as permissões atuais de deploy de Workers e acrescente **Workers R2 Storage Write** no escopo da conta.
3. Execute um novo Preview. O workflow provisiona `nash-assets` e `nash-assets-preview` e executa o teste de upload, leitura, edição por ETag e exclusão.

### MCP por token
1. Gere um token aleatório com pelo menos 32 caracteres.
2. Salve-o no GitHub Actions Secrets com o nome `NASH_MCP_TOKEN`.
3. Execute um novo Preview. O workflow configura o segredo no Worker e testa `initialize` e `tools/list`.

Nunca coloque chaves ou tokens no código, em issues ou em mensagens de log.
