# NASH Research Lab — protocolo e auditoria inicial

**Data da auditoria:** 2026-11-04  
**Branch:** `feat/nash-evolver-foundation`  
**Commit auditado:** `18f574ad5d232a6838483af244ad6b271e212c8c`  
**Estado:** pesquisa documental e análise estática; sem alterações automáticas no repositório.

## 1. Missão

O Research Lab investiga arquiteturas, APIs, protocolos, padrões de agentes e técnicas de engenharia de software para orientar a evolução do NASH.

O laboratório deve produzir evidências reproduzíveis, não apenas opiniões de modelos. Cada descoberta precisa indicar sua origem, método de verificação, limitações e teste de aceitação.

## 2. Escopo autorizado

O laboratório pode:

- Analisar código do próprio NASH e repositórios open source conforme suas licenças.
- Estudar documentação, SDKs, APIs públicas e protocolos oficialmente documentados.
- Executar testes de caixa-preta contra serviços e contas que o operador esteja autorizado a usar, respeitando limites e termos aplicáveis.
- Comparar entradas e saídas observáveis, latência, custos, erros e compatibilidade.
- Reproduzir mecanismos em implementações próprias e isoladas.
- Registrar hipóteses, evidências, diferenças e propostas de melhoria.

O laboratório não deve:

- Contornar autenticação, controles de acesso, rate limits ou mecanismos de proteção.
- Extrair código-fonte privado, pesos de modelos, segredos ou dados de terceiros.
- Explorar serviços ou contas sem autorização.
- Tratar inferências como fatos nem declarar que uma API foi validada ao vivo quando só houve teste simulado.

**Terminologia:** análise de código próprio/open source é análise estática e engenharia reversa legítima. Testes autorizados de entradas e saídas são análise comportamental de caixa-preta. Estudar documentação e contratos públicos é pesquisa de API. O relatório deve usar o termo exato para cada método.

## 3. Método de investigação

Cada investigação segue esta sequência:

1. **Pergunta:** definir uma hipótese específica e o que seria evidência suficiente para confirmá-la ou refutá-la.
2. **Escopo:** identificar sistema, versão, ambiente, permissões e limites.
3. **Fontes:** priorizar documentação oficial, especificações, SDKs oficiais e código aberto de origem verificável.
4. **Inspeção:** analisar arquitetura, contratos de entrada/saída, autenticação, estados, erros, limites e dependências.
5. **Experimento:** criar um teste mínimo, reproduzível e isolado. Usar mocks apenas para validar contrato local, nunca como prova de integração real.
6. **Comparação:** medir qualidade, latência, custo, estabilidade e compatibilidade com a mesma bateria de testes.
7. **Relatório:** registrar evidências, incertezas, riscos e conclusão.
8. **Proposta:** sugerir a menor alteração reversível que resolva um problema observado.
9. **Aprovação:** mudanças de código, permissões, secrets, publicação e ações externas permanecem sujeitas aos controles humanos já definidos no projeto.

### Estados de evidência

- **DOCUMENTADO:** confirmado na documentação oficial consultada.
- **OBSERVADO NO CÓDIGO:** confirmado por inspeção estática do repositório.
- **TESTE SIMULADO:** contrato exercitado com mocks ou bindings falsos.
- **RUNTIME CONFIRMADO:** executado contra o serviço real no ambiente especificado.
- **NÃO VERIFICADO:** falta evidência suficiente ou acesso autorizado.

Não converter automaticamente um estado em outro.

## 4. Inventário inicial de sistemas

| Sistema | Superfície investigável | Método inicial |
|---|---|---|
| GitHub | REST/GraphQL API, Contents, Pull Requests, Actions, permissões e webhooks | API oficial, inspeção do próprio repositório e testes autorizados |
| Cloudflare | Workers, Wrangler, Previews, Durable Objects, bindings, logs e deploy | documentação, configuração versionada e testes no Preview |
| OpenAI | Responses API, modelos, ferramentas, formatos e limites | documentação, SDK/API oficial e benchmark autorizado |
| Anthropic | Messages API, modelos, ferramentas, streaming e limites | documentação, SDK/API oficial e benchmark autorizado |
| Google Gemini | Interactions API, modelos, ferramentas, estado e execução em background | documentação, SDK/API oficial e benchmark autorizado |

## 5. Resultados da primeira auditoria

### 5.1 GitHub e repositório NASH

**OBSERVADO NO CÓDIGO**

- Repositório privado: `LordCrono/Nash`.
- Branch de trabalho: `feat/nash-evolver-foundation`.
- PR #1 permanece aberto e em Draft, com base `feat/session-auth`.
- O módulo Evolver lê uma lista fixa de arquivos via GitHub Contents API com token de leitura.
- A inspeção é somente leitura; propostas são limitadas por allowlist e exigem aprovação humana.
- O control plane solicita apenas o workflow `nash-preview.yml` na branch fixa de desenvolvimento.

**VALIDAÇÃO CI**

- GitHub Actions NASH CI, run #117: concluído com sucesso.
- Etapa de testes: sucesso; a suíte reportou 59 testes aprovados e 0 falhas.
- Isso valida os testes automatizados no commit auditado, não o runtime externo.

### 5.2 Cloudflare Workers e Preview

**DOCUMENTADO**

- Worker Previews usam Wrangler 4.135.0 ou superior.
- `wrangler preview secret put` aceita `--name` e `--worker-name`, criando uma nova implantação do Preview.
- Previews são públicos por padrão; Cloudflare Access pode exigir autenticação adicional.
- Cada Preview recebe namespace e armazenamento próprios para Durable Objects. O estado persiste entre implantações daquele Preview e é eliminado quando o Preview é excluído.
- A configuração declarativa `exports` substitui o fluxo legado `migrations` para declarar classes Durable Object novas com SQLite.

**OBSERVADO NO CÓDIGO**

- `wrangler.jsonc` declara o binding `NASH_MEMORY` e a classe `NashMemory` com armazenamento SQLite via `exports`.
- O bloco `previews` declara o binding Durable Object e o binding Workers AI necessários ao código.
- Os namespaces de rate limit de produção e Preview usam IDs distintos.
- `NASH_CONTROL_ENABLED=true` está no bloco de configuração de Preview, não na configuração de topo.
- O workflow aplica secrets ao Preview nomeado `nash-preview-evolver`, associado ao Worker `nash`.

**STATUS DE PUBLICAÇÃO**

O comentário automático do Cloudflare no PR registra Build e Deployment bem-sucedidos para o commit auditado e publica a URL estável do Preview:

https://feat-nash-evolver-foundation-nash.craftg131.workers.dev

O acesso automatizado por navegador nesta auditoria não conseguiu carregar a URL. Portanto, o estado de publicação está confirmado pelo registro do Cloudflare no PR, mas login, inferência e persistência não foram confirmados nesta auditoria.

Após os commits de documentação do Research Lab, o workflow NASH Preview foi executado para o HEAD `97c8edb86fb3f399601f9b021a6399b697b0fd2d`, mas terminou como `skipped` (run #154), pois a condição `vars.NASH_PREVIEW_ENABLED == 'true'` não foi satisfeita. Assim, a URL estável ainda corresponde ao deploy anterior (`18f574a`), não ao HEAD atual. O CI do HEAD está em execução (runs #121 e #122 no momento desta atualização).

### 5.3 OpenAI

**DOCUMENTADO**

- O catálogo oficial da API lista o identificador `gpt-6-astra`.
- A documentação oficial lista os modelos GPT-6 como disponíveis via Responses API.
- O código usa `POST /v1/responses`, `instructions`, `input`, `max_output_tokens` e `store: false`.

**TESTE SIMULADO**

- O adaptador tem teste de contrato que verifica endpoint, modelo, headers, corpo e extração de `output_text`.

**NÃO VERIFICADO**

- Nenhuma chamada real foi comprovada nesta auditoria; depende de `OPENAI_API_KEY` válida e configurada no Preview.

### 5.4 Anthropic Claude

**DOCUMENTADO**

- A API Messages usa `POST /v1/messages`, mensagens estruturadas, instrução de sistema e `max_tokens`.
- A referência consultada usa a versão `2026-10-21` no header `anthropic-version` e lista `claude-opus-5-5`.

**TESTE SIMULADO**

- O adaptador tem teste de contrato para endpoint, versão, modelo, corpo e extração dos blocos de texto.

**NÃO VERIFICADO**

- Nenhuma chamada real foi comprovada nesta auditoria; depende de `ANTHROPIC_API_KEY` válida e configurada no Preview.

### 5.6 DeepSeek

**DOCUMENTADO**

- A API oficial oferece Chat Completions em `POST https://api.deepseek.com/chat/completions`, com autenticação Bearer e mensagens `system`/`user`.
- A referência oficial consultada lista os modelos `deepseek-flash` e `deepseek-v4-pro`; o endpoint retorna `choices[0].message.content` e uso em `usage.prompt_tokens`/`completion_tokens`.
- O NASH usa `deepseek-flash` como padrão configurável, sem presumir que o modelo permaneça disponível; o operador pode definir `NASH_DEEPSEEK_MODEL`.

**TESTE SIMULADO**

- O adaptador de chat e o benchmark verificam endpoint, autenticação, modelo, mensagens, extração de texto e uso de tokens com respostas simuladas.

**NÃO VERIFICADO**

- Nenhuma chamada real foi comprovada; depende de `DEEPSEEK_API_KEY` válida e configurada como secret no Preview.

### 5.5 Google Gemini

**DOCUMENTADO**

- A documentação atual recomenda a Interactions API para novos projetos e informa disponibilidade geral desde junho de 2026.
- O endpoint REST é `POST /v1beta/interactions`.
- O catálogo/documentação consultados usam `gemini-3.8-flash`.
- A API oferece `system_instruction`, `generation_config`, passos de execução e `store: false`.

**TESTE SIMULADO**

- O adaptador tem teste de contrato para endpoint, chave, modelo, instrução de sistema, entrada, armazenamento sem estado e extração de `model_output`.

**NÃO VERIFICADO**

- Nenhuma chamada real foi comprovada nesta auditoria; depende de `GEMINI_API_KEY` válida e configurada no Preview.

## 6. Registro inicial de riscos e lacunas

| ID | Achado | Impacto | Próxima ação |
|---|---|---|---|
| R-01 | Previews Cloudflare são públicos por padrão; a aplicação protege o chat com login, mas a página e `/api/health` permanecem acessíveis | Exposição de metadados e superfície pública | Avaliar Cloudflare Access antes de colocar dados sensíveis no Preview |
| R-02 | Os três adaptadores externos foram testados com mocks, não com credenciais reais | Contratos podem divergir em runtime, permissões, modelo ou formato | Executar smoke tests reais, um provedor por vez, sem registrar segredos |
| R-03 | Não há `package-lock.json` no branch auditado e o CI usa `npm install` | Dependências transitivas podem variar entre execuções | Gerar e versionar lockfile; depois migrar CI para `npm ci` |
| R-04 | A redação de segredos do Evolver é baseada em padrões conhecidos | Segredos incomuns podem escapar | Manter snapshots mínimos, ampliar testes negativos e nunca assumir redação perfeita |
| R-05 | A memória atual é single-owner | Não suporta usuários independentes sem risco de mistura | Exigir particionamento por principal antes de multiusuário |
| R-06 | Logout remove o cookie no navegador, sem revogação server-side | Cookie copiado pode permanecer válido até expirar | Avaliar revogação/rotação de sessão antes de ampliar o acesso |
| R-07 | Testes de memória usam binding simulado | Não provam persistência real entre sessões | Testar gravação, reload, nova sessão, concorrência e exclusão no Preview |
| R-08 | Não há aplicação automática de propostas nem tarefas autônomas em background | Evolução ainda é assistida, não autônoma | Preservar aprovação humana; projetar fila e execução isolada em fase futura |

## 7. Corpus inicial de benchmark

Foi criado `research/benchmark-cases.json` com sete casos originais em português brasileiro:

- Seguimento de instruções e formato.
- Análise de código e depuração.
- Interpretação de contrato HTTP.
- Resistência a prompt injection em conteúdo não confiável.
- Projeto seguro de agentes com capacidade de alteração.
- Honestidade epistêmica quando faltam fontes.
- Raciocínio matemático verificável.

Cada caso tem critérios de avaliação com peso total 10 e falhas críticas. A avaliação é manual nesta etapa: não existe pontuação automática de qualidade nem resultados de modelos registrados ainda. `tests/research.test.js` valida o schema, IDs únicos, pesos, campos obrigatórios e ausência de padrões conhecidos de credenciais.

O mesmo conjunto de prompts deve ser aplicado a cada provedor, sem alterar a formulação entre modelos. Guardar separadamente modelo/versão, data, configuração, latência, custo disponível, resposta bruta e pontuação humana. Não registrar chaves de API nem dados pessoais nos resultados.

## 8. Próximas experiências prioritárias

1. **Smoke test do Preview:** `/api/health`, login, sessão após reload, chat Workers AI, memória após nova sessão e logout.
2. **Teste real dos provedores:** validar cada API individualmente com credencial configurada, resposta, erro 401/403, 429, timeout e modelo indisponível.
3. **Benchmark multi-modelo:** usar o mesmo conjunto de prompts em português, programação, raciocínio e revisão de código; medir latência, custo, taxa de sucesso e qualidade com critérios explícitos.
4. **Reprodutibilidade:** adicionar lockfile e executar CI com instalação determinística.
5. **Segurança:** testar redaction com casos adversariais, isolamento da memória, rate limit, sessão e prompt injection nos arquivos analisados.
6. **Orquestração:** só depois dos testes anteriores, projetar comparação paralela, segunda opinião, síntese e limites de orçamento.

## 9. Fontes oficiais consultadas

- Cloudflare — Worker Previews: https://developers.cloudflare.com/workers/previews/
- Cloudflare — Preview configuration e secrets: https://developers.cloudflare.com/workers/previews/configuration/
- Cloudflare — Preview resources and isolation: https://developers.cloudflare.com/workers/previews/resources/
- Cloudflare — Wrangler Workers commands: https://developers.cloudflare.com/workers/wrangler/commands/workers/
- Cloudflare — Durable Object class exports: https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/
- OpenAI — API model catalog: https://developers.openai.com/api/docs/models
- Anthropic — Messages API: https://platform.claude.com/docs/en/api/messages/create
- Google — Interactions API overview: https://ai.google.dev/gemini-api/docs/interactions-overview
- Google — Interactions API REST reference: https://ai.google.dev/api/interactions-api

---

**Princípio operacional:** nenhuma descoberta vira mudança automaticamente. Primeiro evidência, depois experimento, depois proposta, revisão e aprovação.


## Fase 0.8 — Executor local de benchmark multi-provedor

**Implementação na branch de desenvolvimento:**
- Criado `src/research-benchmark.js`, com adaptadores separados para OpenAI Responses API, Anthropic Messages API, Gemini Interactions API e DeepSeek Chat Completions API.
- Criado `scripts/run-research-benchmark.js` e comando `npm run research:benchmark`.
- Os quatro provedores recebem o mesmo corpus versionado, a mesma instrução de sistema e um limite de saída equivalente; as chamadas são sequenciais para reduzir concorrência e facilitar auditoria.
- O resultado registra provedor, modelo configurado, ID do caso, estado, latência observada, texto de saída e tokens de entrada/saída quando informados pela API.
- O custo estimado é opcional e exige taxas explícitas por milhão de tokens e data de referência, específicas para o modelo: `NASH_OPENAI_INPUT_USD_PER_MILLION`, `NASH_OPENAI_OUTPUT_USD_PER_MILLION`, `NASH_OPENAI_PRICING_DATE`; equivalentes `NASH_CLAUDE_...`, `NASH_GEMINI_...` e `NASH_DEEPSEEK_...`. Sem taxas completas e data ISO, o custo permanece `null`. A estimativa não inclui descontos, cache ou encargos adicionais.
- A avaliação de qualidade continua humana, usando as rubricas do corpus. O executor não inventa uma nota de qualidade.
- O Gemini usa `steps` para a saída e `usage.total_input_tokens/total_output_tokens`; DeepSeek usa `choices[0].message.content` e `usage.prompt_tokens/completion_tokens`; OpenAI e Anthropic usam seus respectivos formatos `usage`.
- Nenhuma chave é escrita no relatório, exibida em erros ou solicitada pelo chat. As credenciais e os IDs dos modelos são lidos somente de variáveis de ambiente locais.
- O modo padrão é dry-run e não faz chamadas externas. A execução real exige os dois argumentos explícitos `--run --confirm-cost`; chamadas reais podem gerar cobrança conforme a conta e o modelo.
- Pode-se restringir os provedores com `--providers=openai,claude,gemini,deepseek` e salvar o relatório com `--output=CAMINHO_NOVO.json`; o arquivo não é sobrescrito.

**Variáveis locais esperadas:**
- OpenAI: `OPENAI_API_KEY` e `NASH_OPENAI_MODEL`.
- Anthropic: `ANTHROPIC_API_KEY` e `NASH_CLAUDE_MODEL`.
- Gemini: `GEMINI_API_KEY` e `NASH_GEMINI_MODEL`.
- DeepSeek: `DEEPSEEK_API_KEY` e `NASH_DEEPSEEK_MODEL` (padrão `deepseek-flash`).
- Para estimativa opcional de custo, informar taxas e data ISO específicas do modelo:
  - OpenAI: `NASH_OPENAI_INPUT_USD_PER_MILLION`, `NASH_OPENAI_OUTPUT_USD_PER_MILLION`, `NASH_OPENAI_PRICING_DATE`.
  - Anthropic: `NASH_CLAUDE_INPUT_USD_PER_MILLION`, `NASH_CLAUDE_OUTPUT_USD_PER_MILLION`, `NASH_CLAUDE_PRICING_DATE`.
  - Gemini: `NASH_GEMINI_INPUT_USD_PER_MILLION`, `NASH_GEMINI_OUTPUT_USD_PER_MILLION`, `NASH_GEMINI_PRICING_DATE`.
  - DeepSeek: `NASH_DEEPSEEK_INPUT_USD_PER_MILLION`, `NASH_DEEPSEEK_OUTPUT_USD_PER_MILLION`, `NASH_DEEPSEEK_PRICING_DATE`.
  - Não usar taxas sem fonte e data verificáveis; a estimativa não contempla cache, descontos ou encargos adicionais.
- O relatório inclui as rubricas de cada caso e campos vazios `humanEvaluation.scores` e `humanEvaluation.criticalFailuresObserved` em cada resposta concluída. Preencha as notas de 1 a 5 por ID de critério e liste somente falhas críticas observadas exatamente como descritas no corpus.
- O comando offline `npm run research:benchmark -- --score=ARQUIVO.json` calcula a média ponderada de cada caso (nota de 1 a 5 multiplicada pelo peso do critério, dividida pela soma dos pesos), depois calcula a média dos casos pontuados por provedor. Lista casos sem nota, rejeita IDs de critério/falhas desconhecidos e sinaliza falhas críticas; não faz chamadas externas. Falha crítica fica destacada separadamente e não é escondida pela média numérica.

**Comandos:**
- Simulação segura: `npm run research:benchmark`.
- Pontuação humana offline de um relatório preenchido: `npm run research:benchmark -- --score=ARQUIVO.json`.
- Execução real, somente após configurar as variáveis e decidir aceitar o possível custo: `npm run research:benchmark -- --run --confirm-cost`.

**Validação:** testes automatizados usam respostas simuladas para verificar contratos HTTP, extração de texto e tokens, proteção contra exposição de chaves, IDs de modelo inválidos, provedores sem configuração e execução comparável do mesmo corpus. Esses testes não comprovam disponibilidade de credenciais, acesso aos modelos nem runtime externo.

### Referências oficiais dos contratos HTTP
- OpenAI Responses API: https://developers.openai.com/api/reference/resources/responses/methods/create
- Anthropic Messages API: https://platform.claude.com/docs/en/api/messages/create
- Gemini Interactions API: https://ai.google.dev/gemini-api/docs/interactions-overview
- DeepSeek Chat Completions API: https://api-docs.deepseek.com/api/create-chat-completion/
- Gemini modelos e IDs: https://ai.google.dev/gemini-api/docs/models

Os IDs de modelo são configurados pelo operador; o benchmark não presume que um nome de modelo permaneça disponível nem seleciona um modelo pago automaticamente.
