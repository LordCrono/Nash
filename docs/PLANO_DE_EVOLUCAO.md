# NASH — Plano de evolução

## Marcos estratégicos do projeto

- **Nível 1 — Concepção e identidade:** concluído como marco conceitual. Documento oficial: [Documento Fundador](DOCUMENTO_FUNDADOR_NIVEL_1.md).
- **Nível 2 — Planejamento técnico e construção:** etapa atual. Auditar o que já existe, comparar tecnologias/custos, escolher arquitetura sustentável e evoluir o sistema existente até o NASH 0.1 funcional.
- **Nível 3 em diante:** ainda não definido; será organizado após os resultados do Nível 2.

O roadmap de capacidades 0.1–1.0 é conceitual. Não confundir esses marcos com o número de versão do pacote, interface ou servidor. A implementação deve ser avaliada por critérios de aceite, testes e validação de runtime.


Este documento separa o que já existe do que ainda é planejamento. Nenhuma etapa futura deve ser descrita como funcional antes de passar pelos critérios de aceite.

## Estado confirmado no código

- Interface web responsiva com tela de login, conversa e painel do NASH EVOLVER, servida exclusivamente pelo diretório `public/`.
- Arquivos-fonte, testes, documentação e configuração do Worker ficam fora do diretório de assets públicos.
- Auditoria somente leitura do repositório via `POST /api/evolution/inspect`, autenticada e limitada a arquivos permitidos.
- Memória persistente do proprietário via Durable Object SQLite, com leitura, gravação, exclusão, controle otimista de versão e injeção como contexto não confiável no chat; aguarda validação no Preview.
- Cloudflare Worker com endpoints `/api/health`, `/api/login`, `/api/session`, `/api/logout`, `/api/evolution/inspect`, `/api/evolution/propose`, `/api/memory`, `/api/control/preview-deploy` e `/api/chat`.
- Sessão assinada com HMAC-SHA-256 em cookie HttpOnly, Secure e SameSite=Strict, validade de 8 horas.
- Verificação de origem nas operações de escrita.
- Limites de tamanho e validação de histórico antes da chamada ao modelo.
- Rate limiter por IP de conexão.
- Adaptadores iniciais para Workers AI, OpenAI Responses API, Anthropic Messages API, Gemini Interactions API e DeepSeek Chat Completions API.
- Seletor de provedor na interface; credenciais externas permanecem somente nos secrets do Worker.
- A seleção multi-provedor é manual; ainda não há colaboração automática, votação ou consenso entre modelos.
- Workers AI com o modelo inicial `@cf/meta/llama-3.2-3b-instruct`.
- Testes automatizados com binding de IA simulado.
- Preview de branch por Wrangler 4.135 ou superior, separado da configuração de produção.

## Fase 0 — Publicar e validar o MVP

**Objetivo:** obter um endereço de Preview funcional e testar o fluxo real de ponta a ponta.

1. Cadastrar no GitHub Actions os secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `NASH_LOGIN_PASSWORD`.
2. Habilitar `NASH_PREVIEW_ENABLED=true` e executar o workflow `nash-preview.yml` na branch `feat/nash-evolver-foundation`.
3. Guardar a Preview URL e validar a página inicial.
4. Consultar `GET /api/health`; esperar `status=online`, `aiConfigured=true`, `authConfigured=true` e `memoryConfigured=true`.
5. Entrar com a senha privada e confirmar que a sessão sobrevive a uma atualização da página.
6. Enviar uma mensagem e confirmar uma resposta real do Workers AI.
7. Testar senha incorreta, logout, sessão expirada e acesso sem login.
8. Conferir logs e consumo do Workers AI; não presumir gratuidade ilimitada.

**Aceite:** interface, autenticação e inferência real funcionam no Preview, sem alterar produção.

## Fase 1 — Evolução assistida do próprio código

- Permitir que o EVOLVER gere propostas estruturadas de alterações (patches) sem aplicá-las.
- Validar patches contra allowlist de arquivos, limites de diff e política de segurança.
- Criar branches de trabalho isoladas e executar testes em CI somente após aprovação explícita para conceder permissão de escrita.
- Exigir revisão humana antes de merge ou publicação.

**Aceite:** o agente produz uma proposta reproduzível, os testes avaliam a proposta e nenhuma alteração chega à branch base sem aprovação.

## Fase 2 — Orquestração multi-IA

- Validar chamadas reais dos três provedores externos em Preview.
- Implementar modo de segunda opinião e comparação lado a lado.
- Adicionar síntese final do NASH, limites de custo, timeouts e fallback controlado.
- Registrar provedor/modelo usado sem armazenar prompts ou credenciais desnecessariamente.

**Aceite:** o usuário consegue solicitar comparação entre modelos e o NASH apresenta diferenças e uma síntese identificando claramente as fontes.

## Fase 3 — Qualidade de conversa

- Melhorar estados de carregamento, erros recuperáveis e acessibilidade.
- Permitir iniciar uma conversa nova e limpar o histórico local.
- Implementar tratamento explícito de falhas e evitar duplicação de mensagens ao repetir uma solicitação.
- Definir limites de uso e mensagens claras quando o provedor estiver indisponível.
- Comparar modelos usando uma pequena bateria de prompts em português, código e raciocínio; medir qualidade, latência e custo antes de trocar o modelo.

**Aceite:** experiência estável em celular e desktop, com erros compreensíveis e sem alegar capacidades inexistentes.

## Fase 4 — Memória persistente controlada

**Implementação inicial presente nesta branch:** Durable Object SQLite de instância única para o proprietário, com API autenticada `GET/PUT/DELETE /api/memory`, limite de 8.000 caracteres, controle otimista de versão e editor na interface. O chat injeta o conteúdo como contexto não confiável. O Preview recebe namespace/storage próprios; a persistência real ainda depende de deploy e validação.

Requisitos:
- Memórias explícitas e resumos de conversa separados.
- Controles para consultar, corrigir, exportar e apagar dados.
- A versão atual é single-owner, com um identificador fixo de memória; antes de oferecer múltiplas contas, particionar o armazenamento por principal autenticado para nunca misturar usuários.
- Política de retenção e minimização de dados.
- Não armazenar senhas, tokens ou informações sensíveis no histórico.
- Migrações versionadas e testes de acesso.

**Aceite:** confirmar no Preview que a memória persiste após reload e nova sessão, é consultável, evita sobrescrita concorrente e pode ser corrigida ou apagada pelo usuário.

## Fase 5 — Ferramentas com permissão

Integrar ferramentas uma por vez, começando por ações somente de leitura. Cada ferramenta deve ter:
- Esquema de entrada validado no servidor.
- Lista de permissões e escopo mínimo.
- Registro de auditoria.
- Limites de tempo, tamanho e frequência.
- Aprovação humana antes de ações externas, irreversíveis ou de produção.

**Aceite:** NASH explica o que pretende fazer, executa somente ferramentas autorizadas e registra o resultado real.

## Fase 6 — Agente supervisionado

- Fila de tarefas e execução assíncrona com estado persistente.
- Agendamentos e verificações periódicas somente após análise de custo e limites.
- Botão de parar, cancelamento, timeout e orçamento máximo por tarefa.
- Checkpoints, logs e rollback para operações compatíveis.
- Aprovação humana para publicar, comprar, enviar mensagens ou alterar dados externos.

**Aceite:** tarefas retomáveis e auditáveis, sem autonomia ilimitada nem execução escondida.

## Fase 7 — Evolução e operação

- Monitoramento de disponibilidade, latência, erros e custos.
- Backup e restauração testados.
- Gestão de versões e ambientes.
- Revisão periódica de dependências e segurança.
- Produção somente após aprovação explícita.

## Fase 0.6 — NASH Research Lab

- Protocolo de pesquisa e auditoria inicial registrado em `docs/RESEARCH_LAB.md`.
- Inventário documental de GitHub, Cloudflare Workers, OpenAI, Anthropic e Gemini.
- Classificação explícita de evidências: documentado, observado no código, teste simulado, runtime confirmado e não verificado.
- Registro inicial de riscos, lacunas e próximos experimentos.
- Corpus versionado com sete casos de benchmark em português e critérios de avaliação manual.
- Testes de schema para o corpus, IDs, rubricas e padrões conhecidos de credenciais.
- Nenhuma engenharia reversa de código proprietário, extração de pesos ou contorno de controles; testes comportamentais somente em serviços e contas autorizados.

**Aceite:** cada descoberta deve ser reproduzível, ter fonte e método registrados, separar mock de runtime real e resultar em uma proposta pequena e revisável antes de qualquer mudança.

## Fase 0.7 — NASH Study Engine

**Implementação inicial na branch de desenvolvimento:**
- O botão de auditoria passa a representar uma sessão de estudo técnico da própria arquitetura.
- O modelo recebe um snapshot limitado e com redação de padrões conhecidos de segredos.
- O prompt exige mapa de componentes, responsabilidades, dependências, fluxos de dados, capacidades existentes e ausentes.
- Cada afirmação deve distinguir evidência observada no código, documentação, teste simulado, runtime confirmado e item não verificado.
- O relatório inclui lacunas de conhecimento, plano de estudo, experimento mínimo e uma próxima missão de evolução.
- O módulo é somente leitura; não pode alegar que executou testes, pesquisou na internet ou alterou código.

**Evolução adicionada nesta branch — Diário de Aprendizagem:**
- Armazenamento separado da memória pessoal do operador, no Durable Object SQLite já associado ao NASH.
- Endpoint autenticado `/api/study/journal` para consultar, acrescentar e limpar registros, com controle otimista de versão e proteção same-origin nas escritas.
- Cada sessão de estudo é registrada automaticamente quando o binding persistente está configurado.
- As cinco entradas mais recentes são recuperadas e fornecidas ao próximo estudo como evidências não confiáveis, limitadas a 6.000 caracteres no total e sujeitas a reavaliação.
- Cada registro guarda título, relatório, origem e data; limite de 30 registros, mantendo os mais recentes.
- Conteúdo limitado a 6.000 caracteres por registro e rejeição de padrões conhecidos de credenciais.
- A interface informa se o registro foi persistido ou se o armazenamento estava indisponível.
- A interface apresenta os cinco estudos mais recentes, com data e conteúdo, e permite atualizar a consulta manualmente.
- Cada relatório recebe uma avaliação determinística de completude: presença das dez seções esperadas e dos cinco rótulos de evidência; a pontuação e os critérios ausentes são devolvidos à interface e registrados junto ao estudo.
- A avaliação mede somente estrutura textual; não verifica veracidade, precisão, profundidade nem qualidade técnica. Não deve ser apresentada como nota de inteligência.
- A exclusão do diário existe na API e exige sessão autenticada, origem autorizada e versão atual; ainda não há botão dedicado na interface.

**Limitações:** os relatórios são conhecimento técnico versionado, não treinamento ou alteração dos pesos do modelo. O diário ainda não faz recuperação semântica, sumarização automática nem avaliação de validade ao longo do tempo. O estudo continua limitado ao snapshot e às fontes fornecidas pelo sistema.

**Aceite:** testes verificam autenticação, persistência, concorrência, rejeição de credenciais e salvamento automático; a validação real depende de executar o estudo no Preview e confirmar o registro após nova sessão.

## Fase 0.10 — Diagnóstico e recuperação supervisionada

**Implementação inicial nesta branch:**
- Endpoint autenticado `POST /api/evolution/recover` recebe etapa, código e relato limitado de uma falha.
- Classificador determinístico separa configuração ausente, permissão negada, workflow indisponível, falha de testes, limite de frequência, indisponibilidade temporária e casos desconhecidos.
- Falhas de credenciais, permissões e implantação não são contornadas nem corrigidas automaticamente.
- Para falhas de testes, quando os tokens e o motor de IA já estão configurados, o NASH pode analisar o repositório, propor uma correção dentro da allowlist e criar branch/PR em rascunho.
- O relato é tratado como dado não confiável; não pode ampliar permissões nem alterar secrets, workflows, autenticação ou deploy.
- O resultado do diagnóstico é registrado no Diário de Aprendizagem quando a memória persistente está disponível.
- A interface chama o endpoint automaticamente quando uma missão de proposta ou execução falha, exibindo o diagnóstico e o próximo passo.
- O workflow de Preview isolado também foi habilitado para a branch de desenvolvimento atual, condicionado à variável `NASH_PREVIEW_ENABLED` e aos secrets já existentes.
- O CI é obrigatório no PR; o NASH não faz merge nem publica em produção.
- O branch-base padrão do Evolver foi alinhado para `feat/nash-multi-model-council`.

**Limites:** o endpoint foi implementado, mas ainda precisa passar pela CI e por um teste real no Preview. A correção autônoma cobre apenas falhas de código/testes dentro dos arquivos permitidos. Bloqueios de infraestrutura e credenciais ainda exigem configuração no painel seguro.

**Aceite:** testes de classificação, autenticação e limites passam; uma falha simulada de teste gera uma proposta isolada; a CI valida o PR; nenhuma alteração de produção é feita.

## Limites atuais

A memória persistente single-owner está implementada no código e coberta por testes com Durable Object simulado, mas ainda aguarda validação real no Preview. Ainda não existem histórico de conversa persistente, ferramentas gerais invocáveis pelo modelo, aplicação automática de patches, tarefas em segundo plano, painel de auditoria completo ou autonomia supervisionada. Existe uma integração restrita para solicitar o workflow fixo de Preview pelo GitHub Actions. Os testes automatizados usam IA e armazenamento simulados; somente o Preview pode confirmar inferência real e persistência entre sessões.


## Fase 0.5 — Controle remoto limitado

- Implementado no código da branch: endpoint autenticado para solicitar somente o workflow de Preview, em uma branch fixa.
- O token de dispatch é separado do token de leitura do Evolver e não fica no frontend.
- A rota não oferece comandos arbitrários, publicação de produção ou operações de gestão de secrets.
- `NASH_CONTROL_ENABLED=true` está definido exclusivamente em `previews.vars` no `wrangler.jsonc`; o workflow injeta `GITHUB_ACTIONS_TOKEN` como secret somente no Preview quando o secret do GitHub Actions existe.
- Ainda depende de configurar `GITHUB_ACTIONS_TOKEN` (Actions: Read and write) nos GitHub Actions secrets e `NASH_PREVIEW_ENABLED=true` nas variáveis do repositório.
- O retorno 202 não substitui a inspeção do resultado e dos logs do GitHub Actions.


## Fase 0.8 — NASH Research Benchmark multi-provedor

- Corpus versionado com sete tarefas em português e rubricas de avaliação humana.
- Executor local com adaptadores para OpenAI Responses API, Anthropic Messages API e Gemini Interactions API.
- Mesma bateria, instrução de sistema e limite de saída; chamadas sequenciais e resultados identificados por provedor, modelo e caso.
- Coleta latência observada e uso de tokens reportado pelas APIs.
- Custo é estimado somente quando taxas USD por milhão de tokens e data ISO são fornecidas explicitamente por modelo; sem isso permanece nulo. Qualidade não recebe pontuação automática.
- Chaves, IDs de modelos e taxas de preços ficam em variáveis de ambiente locais, nunca no frontend, no repositório ou no relatório.
- O relatório exportado inclui rubricas e campos vazios de avaliação humana por resposta; comando offline calcula médias ponderadas por provedor e sinaliza falhas críticas observadas.
- Dry-run por padrão; execução real exige confirmação explícita na linha de comando.
- Testes com mocks verificam os contratos dos quatro adaptadores e a não exposição de credenciais.

**Aceite:** dry-run não faz chamadas externas; testes automatizados validam os adaptadores simulados; um benchmark real só será considerado concluído depois de executado com credenciais autorizadas e avaliação humana das respostas.


## Fase 0.9 — Provedor DeepSeek

- DeepSeek adicionado ao seletor de motor de IA do chat.
- Adaptador do Worker usa Chat Completions API, chave `DEEPSEEK_API_KEY` e modelo padrão configurável `NASH_DEEPSEEK_MODEL` (`deepseek-flash`).
- Research Benchmark inclui adaptador DeepSeek no mesmo corpus, coleta latência, texto e tokens, e permite estimativa de custo somente com taxas e data fornecidas pelo operador.
- Workflow de Preview sincroniza opcionalmente `DEEPSEEK_API_KEY` sem expor o valor nos logs ou no frontend.
- Testes simulados cobrem autenticação, formato de mensagens, extração de resposta e comportamento sem chave.

**Limite:** o provedor só responderá no Preview depois que `DEEPSEEK_API_KEY` for configurada como secret no GitHub Actions e o workflow de Preview for executado. Nenhuma chave foi criada ou configurada nesta alteração; chamadas reais podem gerar cobrança.
