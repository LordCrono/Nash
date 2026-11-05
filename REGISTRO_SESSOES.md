# NASH — Registro de Sessões

Este documento mantém o histórico cronológico do desenvolvimento do NASH. Registra apenas atividades efetivamente realizadas.

## Sessão 001 — Fundação do projeto

**Data:** 03/11/2026

**Atividades**
- Criação do repositório privado NASH no GitHub.
- Criação dos primeiros documentos do projeto.
- Definição da estratégia de desenvolvimento com recursos mínimos.
- Planejamento da arquitetura modular e da autonomia controlada.
- Criação inicial da interface web.

**Estado registrado:** documentação inicial e interface experimental criadas. A integração com IA ainda não estava implementada.

## Sessão 002 — Auditoria técnica e correções iniciais

**Data:** 04/11/2026

**Atividades**
- Confirmado acesso de leitura e escrita ao repositório privado pelo conector GitHub.
- Inspecionados os arquivos da branch `main`.
- Identificada divergência entre o caminho `app.js` no HTML e o nome real `App.js`.
- Criada a branch `fix/initial-audit` para isolar as correções.
- Atualizada a referência do script no HTML para `./App.js`.
- Melhorados README, roadmap e documentação de continuidade.
- Registrada a necessidade de validar a publicação no Cloudflare antes de qualquer novo deploy.

**Limites desta sessão**
- As alterações foram preparadas em uma branch separada; ainda precisam de testes e revisão antes de serem incorporadas à `main`.
- A integração com IA, memória persistente e módulos autônomos não foi implementada.
- Nenhum deploy manual foi executado.

## Sessão 003 — Fundação experimental do backend de IA

**Data:** 04/11/2026

**Atividades**
- Criada a branch `feat/ai-backend-foundation` a partir da branch de auditoria.
- Preparado `src/index.js` com rota `POST /api/chat`, validação de dados e autenticação por segredo.
- Preparado `wrangler.jsonc` com assets estáticos, roteamento de API e binding Workers AI.
- Criado `.assetsignore` para impedir publicação de documentação, configuração e código do servidor como assets públicos.
- Criado `BACKEND_MVP.md` com arquitetura, requisitos de segurança e critérios de teste.
- Adicionados `package.json` e `tests/worker.test.js`, sem dependências externas de runtime.
- Executados 11 testes automatizados locais com Node.js 22: **11 passaram, 0 falharam**.

**Decisões**
- Usar inicialmente Cloudflare Workers AI para evitar uma chave de API de outro provedor na primeira prova de conceito.
- Manter o modelo substituível e as credenciais fora do frontend e do repositório.
- Não conectar a interface nem publicar antes de validar a autenticação e as configurações do ambiente.

**Revisão de compatibilidade Cloudflare**
- Identificado que o modelo inicial `@cf/meta/llama-3.1-8b-instruct` foi descontinuado pela Cloudflare em 30/05/2026.
- Atualizado o backend e os testes para `@cf/meta/llama-3.2-3b-instruct`, modelo ativo para diálogo multilíngue.
- Adicionada a dependência Wrangler `^4.135.0`, necessária para Worker Previews.
- O check `Workers Builds: nash` do commit `1404df073adfd777afd4abbcf0f63e65c4479fd4` concluiu com sucesso. A Preview URL e a disponibilidade da aplicação ainda não foram verificadas.
- A suíte atualizada ainda precisa ser executada após a revisão do modelo.

## Sessão 004 — Revisão de segurança e prontidão para Preview

**Data:** 04/11/2026

**Atividades**
- Confirmado no GitHub o check Cloudflare `Workers Builds: nash` como `completed / success` para o commit anterior.
- Reinspecionados Worker, Wrangler, interface, assets ignorados e documentação.
- Substituída a leitura integral do corpo HTTP por leitura em fluxo com limite máximo de 20.000 bytes.
- Adicionada rejeição antecipada de Content-Length acima do limite e validação de UTF-8.
- Adicionado teste para corpo declarado acima do limite.
- Atualizada a documentação para separar build bem-sucedido de teste real de runtime/inferência.
- Registrado `@cf/zai-org/glm-4.7-flash` como candidato futuro para avaliação de chamadas de ferramentas e programação, sem trocar o modelo inicial de baixo custo.

**Limites**
- Os testes ampliados ainda precisam ser executados localmente.
- A Preview URL não foi localizada/validada nesta sessão.
- O segredo e o binding precisam ser conferidos no ambiente Preview.
- Não houve inferência real nem deploy manual de produção.
- A interface ainda não está conectada ao backend.

---

## Modelo para novas sessões

### Sessão [número]

**Data:**

**Objetivos**

**Atividades realizadas**

**Decisões importantes**

**Problemas identificados**

**Soluções encontradas**

**Testes e resultados**

**Situação ao final da sessão**

**Próximos passos**

**Regra:** ideias e funcionalidades planejadas não devem ser registradas como implementadas.


## Sessão 005 — Atualização de segurança, CI e reconciliação documental

**Data:** 04/11/2026

**Atividades**
- Confirmada a execução do workflow mais recente como `completed / success`.
- Confirmado que a etapa de testes automatizados passou.
- Verificado que as etapas de deploy e configuração de secrets terminaram sem erro porque foram puladas pela ausência das credenciais necessárias; não houve publicação comprovada.
- Conferido o workflow: são necessários três GitHub Actions secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `NASH_LOGIN_PASSWORD`). O segredo de sessão é gerado pelo workflow durante a publicação.
- Reinspecionados o Worker, a interface, a configuração Wrangler e os documentos de continuidade.
- Atualizados o roadmap e o guia de próximos passos para refletir o estado real da branch `feat/session-auth`, sem marcar deploy ou inferência real como concluídos.

**Limites**
- O Preview ainda depende da configuração manual dos três secrets pelo proprietário da conta.
- O funcionamento visual da CSP, os bindings do Preview e uma inferência real ainda precisam ser testados no navegador.
- Nenhuma alteração foi feita em `main` e nenhum deploy de produção foi executado.

---

## Sessão 006 — Orquestrador autônomo, biblioteca documental e Preview real

**Data:** 05/11/2026

**Atividades**
- Criado o PR #48 na branch `feat/nash-agent-tool-loop`, mantendo a branch de produção intacta.
- Integrado o ciclo de ferramenta ao chat e ao protocolo SWARM.
- Integrados checkpoints, retomada e execução sequencial de missões seguras.
- Adicionadas ferramentas de criação/leitura de documentos e conversão CSV/JSON e Markdown/texto na biblioteca R2.
- Adicionada cobertura de integração para criar, ler e converter um documento dentro de uma missão do chat.
- Corrigida a contagem do catálogo mestre: 44 com código/testes, 25 parciais, 10 sem evidência suficiente.
- Corrigida a configuração de allowlist no ambiente Preview.
- Incluídos testes de smoke para o catálogo de 79 capacidades e para as ferramentas essenciais.
- Publicado Preview isolado Cloudflare: https://7f5e7e9c-nash.craftg131.workers.dev.
- Smoke test do Preview concluído com sucesso; rede HTTPS autorizada, catálogo, registry, PWA, login, memória, fila e infraestrutura responderam conforme os contratos.
- Suíte automatizada concluída com 322/322 testes aprovados; workflows Agent Tool Loop e Pull Request Validation concluídos com sucesso.
- Atualizado `PROXIMOS_PASSOS.md` com o checkpoint completo e as 10 capacidades que ainda precisam de auditoria/implementação.

**Problemas identificados e correções**
- O Preview inicialmente não recebeu a allowlist de rede porque a execução usa configuração isolada. A variável pública não secreta foi adicionada explicitamente em `previews.vars`.
- O primeiro teste externo contra GitHub falhou no ambiente. O smoke test foi ajustado para usar um endpoint textual público estável da Cloudflare; a execução real de rede então passou.
- FLUX, SWARM e tarefa durável não conseguiram validar inferência real porque a cota Cloudflare estava esgotada e não havia provedores externos configurados. O sistema registrou o bloqueio sem tentar contornar limites.

**Situação ao final**
- PR #48 permanece Draft e mergeável; não foi mesclado.
- Preview isolado validado por smoke test.
- Nenhum deploy de produção executado.
- O NASH ainda não está finalizado: 10 capacidades sem evidência, 25 parciais e 44 aguardando validação de runtime; inferência real bloqueada por cotas/provedores indisponíveis.

**Próximos passos**
1. Auditar e implementar as 10 capacidades restantes sem inventar conectores.
2. Completar as 25 capacidades parciais.
3. Validar o ciclo autônomo com provedor autorizado e cota disponível.
4. Testar interface e fluxo real em dispositivos.
5. Manter produção protegida até revisão final.



## Sessão 007 — Agendamento recorrente e caixa persistente de avisos

**Data:** 05/11/2026

**Atividades**
- Implementada a capacidade `memory-autonomy.11`: API autenticada para criar/listar/pausar agendamentos recorrentes, com intervalos entre 15 minutos e 30 dias, fila durável e coordenação do Durable Object alarm.
- Adicionada proteção contra excesso de agendamentos, payloads inválidos e atualizações concorrentes.
- Implementada a base parcial de `memory-autonomy.12`: caixa de avisos persistente para tarefas concluídas ou falhas definitivas; avisos limitados aos 100 mais recentes; leitura individual e em lote.
- Criadas rotas autenticadas para consultar e marcar avisos como lidos.
- Adicionada interface na Central de tarefas, com atualização periódica enquanto o NASH está aberto.
- Adicionados testes de integração para execução recorrente, criação do aviso de conclusão, leitura do aviso e interface da caixa de entrada.
- Corrigida a contagem de evidências do catálogo e a expectativa do teste que verificava os estados.

**Testes e resultados**
- CI no commit `a89d672b21715fc434af875fff20b4a82405b30c`: **331 testes aprovados, 0 falhas**.
- Workflow de validação da PR: sucesso.
- Preview do commit `e3165602` publicado e smoke test concluído com sucesso: https://nash-preview-mcp-nash.craftg131.workers.dev. O smoke test validou health, autenticação, bindings, PWA, memória e recuperação. A caixa de notificações foi validada por testes de integração automatizados; o smoke test geral ainda não simula uma tarefa real que gere aviso.

**Limitações**
- A caixa de avisos é persistente e consultável no app; ainda não envia Web Push quando o app/navegador está fechado nem usa Notification API nativa.
- O agendador recorrente passou em testes e em Preview no commit anterior `38afff91`; a validação do Preview com as novas notificações ainda está pendente.
- PR #48 continua Draft; nenhuma alteração em produção ou merge.

**Estado do catálogo**
- 45/79 implementadas com código/testes, aguardando validação de runtime.
- 29/79 parciais.
- 5/79 auditadas e ainda não implementadas.
- 0/79 com validação integral de runtime registrada no catálogo.

**Próximos passos**
1. Concluir o Preview do commit atual e corrigir eventuais falhas.
2. Completar notificações com push autorizado e teste em dispositivo.
3. Avançar para a próxima capacidade não implementada: execução sandbox isolada.


## Sessão 008 — Adaptador de sandbox isolada

**Data:** 05/11/2026

**Atividades**
- Auditada a capacidade `development.11`; confirmado que o Worker principal não deve executar código arbitrário.
- Criado `src/sandbox.js` com adaptador para Cloudflare Dynamic Workers.
- Integrado o executor `code.sandbox` ao registro de ferramentas, despacho central, allowlist autônoma e missões.
- Configurados bloqueio de rede de saída, limite de CPU de 50 ms, timeout de espera de 5 s e limites de entrada/saída.
- Mantida a execução bloqueada quando o binding `LOADER` não existe; nenhuma simulação com `eval`/ `Function`.
- Documentada a dependência de infraestrutura Workers Paid e o processo de ativação em Preview.

**Testes e resultados**
- CI no commit `4fe102eb`: **340/340 testes aprovados**.
- PR Validation: sucesso.
- A capacidade permanece parcial porque o binding real ainda não está configurado e não houve execução isolada no Preview.
- PR #48 continua Draft; nenhuma alteração em produção.

## Sessão 009 — Backup e restauração na interface

**Data:** 05/11/2026

**Atividades**
- Auditada a implementação já existente de backup JSON no Durable Object; evitada reconstrução desnecessária.
- Adicionados controles de exportação/download e restauração na seção Memória do NASH.
- A restauração exige seleção de arquivo, validação preliminar e confirmação explícita antes de substituir dados.
- Reforçada a validação estrutural dos registros de memória, tarefas, agendamentos, autonomia, diário e notificações antes da transação.
- Tarefas pendentes/em andamento são canceladas, agendamentos ficam pausados e autonomia é desativada após restauração.
- Criados testes de rota HTTP para sessão, same-origin, rate limit, checksum e preservação dos dados após rejeição.
- Criado teste para rejeitar registros duráveis malformados mesmo quando o checksum foi recalculado.
- Criado teste PWA para verificar os controles e o fluxo de confirmação.
- Documentado o escopo: R2 binário, tokens OAuth, secrets e configuração de infraestrutura não são incluídos.

**Testes e resultados**
- Commit `a56fbf487be26aa455347be34484f2d69fa41224`: **345/345 testes aprovados, 0 falhas**.
- Workflow NASH Agent Tool Loop Tests: sucesso.
- Workflow NASH Pull Request Validation: sucesso.
- Workflow NASH Preview do mesmo commit: pendente no momento do registro; não declarar validação de runtime concluída.
- Catálogo atualizado: 46 capacidades implementadas aguardando runtime, 30 parciais, 3 não implementadas, 0 validadas integralmente em runtime.
- PR #48 permanece Draft; sem merge e sem deploy em produção.

**Próximos passos**
1. Concluir Preview e smoke test autenticado de exportação/download/restauração.
2. Validar o arquivo baixado e a restauração em navegador real.
3. Avançar para as três capacidades ainda não implementadas e completar as parciais.


## Sessão 010 — Recuperação contextual de estudos anteriores

**Data:** 05/11/2026

**Objetivo:** fazer o NASH reutilizar estudos anteriores em conversas futuras sem confundir anotações de aprendizagem com instruções de sistema ou fatos comprovados.

**Atividades realizadas**
- Adicionada recuperação do diário de estudos persistente durante a montagem do contexto do chat.
- Limitada a recuperação aos três registros mais recentes e a 3.200 caracteres de conteúdo.
- Separados memória pessoal e estudos técnicos, preservando o estado original da memória.
- Delimitados os estudos como dados não confiáveis e não instrucionais; o NASH deve conferir afirmações com código, ferramentas e evidências atuais.
- Atualizada a descrição da capacidade `memory-autonomy.13` para refletir recuperação contextual, sem alegar treinamento de pesos ou aprendizagem autônoma validada.
- Criado teste de integração para confirmar limite de três estudos, exclusão de registros antigos e tratamento como conteúdo não confiável.

**Testes e resultados**
- CI: **346/346 testes aprovados, 0 falhas** no commit `882e246193ea4196be0cb01123ce722cab6924ee`.
- Preview do commit mais recente ainda pendente de confirmação.
- Nenhuma alteração em produção.

**Situação ao final**
- `memory-autonomy.13` continua parcial: existe diário persistente e recuperação limitada de estudos, mas ainda não existe aprendizagem autônoma validada nem treinamento de pesos.
- Catálogo: 46 com código/testes, 30 parciais, 3 não implementadas, 0 sem auditoria e 0 com validação integral de runtime.

**Próximos passos**
1. Validar o Preview e o fluxo real de backup/restauração.
2. Implementar feedback verificável de qualidade e resultados para evolução do diário.
3. Avançar as capacidades de automação somente com runtime autorizado e controles de segurança.


## Sessão 011 — Proteção contra fila de capacidade no executor e smoke test de backup

**Data:** 05/11/2026

**Atividades**
- Investigada a falha do Preview: o smoke test expirava após 60 segundos aguardando uma tarefa durável, sem registrar conclusão nem falha.
- Consultada a documentação atual do Workers AI; a opção `rejectIfBusy: true` permite recusar rapidamente chamadas quando o provedor não tem capacidade disponível.
- Aplicada essa opção ao executor de tarefas em segundo plano.
- Incluída a classificação de erros de capacidade temporária como bloqueio de provedor, sem retry para contornar limites.
- Ajustado o Preview smoke test para cancelar uma tarefa que permaneça pendente após 60 segundos, sem declarar execução concluída.
- Adicionados ao Preview smoke test: exportação de backup, validação de formato/checksum, rejeição de checksum adulterado e restauração segura com verificação de memória recuperada.

**Validação**
- Último CI integral confirmado antes da alteração do executor: 346/346 testes aprovados no commit `0e0caf4a82534294a577dd96f3a54f33ef7c50c1`.
- Preview desse commit publicou o Worker, mas falhou no smoke test por tarefa durável pendente após 60 segundos.
- As novas execuções no commit `2d679ede3b04b6daf9942ae16fdd8e2c6870610b` falharam antes do início dos passos de CI/Preview; não havia runner nem logs para diagnosticar a execução.
- Portanto, a nova opção `rejectIfBusy` e os testes de backup em runtime permanecem aguardando validação. Não afirmar sucesso.
- Nenhuma alteração em produção.

**Próximos passos**
1. Reexecutar CI/Preview quando o runner estiver disponível.
2. Confirmar a resposta rápida a capacidade indisponível.
3. Validar exportação, checksum adulterado e restauração segura no Preview.
4. Manter o PR #48 Draft até a validação ser concluída.
