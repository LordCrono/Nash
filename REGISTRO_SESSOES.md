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



---

## Sessão 007 — Agendamento recorrente com fila durável

**Data:** 05/11/2026

**Objetivo:** implementar a capacidade de agendar tarefas recorrentes sem criar execução ilimitada ou contornar cotas dos provedores.

**Implementações**
- Criado endpoint autenticado `/api/schedules` para listar, criar e desativar agendamentos.
- Persistidos os agendamentos no Durable Object `NASH_MEMORY`.
- Integrado o disparo por Durable Object Alarm à fila de tarefas já existente.
- Criada a ferramenta de agente `schedules.manage`, com ações `list`, `create` e `disable`.
- Limitados intervalos a 15 minutos–30 dias, 25 agendas ativas e fila existente de 50 tarefas.
- Adicionado controle de versão otimista, validação de conteúdo e bloqueio de credenciais.
- Definido comportamento de pular ocorrências perdidas, evitando rajadas de execução após indisponibilidade.
- Adicionados testes de API, autenticação, intervalos, execução do agendamento e validação do agente.
- Atualizado o catálogo para registrar evidência da capacidade `memory-autonomy.11`, sem declará-la validada em runtime.

**Limitações**
- A execução depende de provedor de IA configurado e cota disponível.
- Notificações persistentes são uma capacidade separada e continuam pendentes.
- CI: 332/332 testes aprovados. Preview isolado publicado e smoke test passou, validando catálogo, registro da ferramenta e criação/listagem/desativação de agendamento. O disparo real do alarme após 15 minutos ainda não foi aguardado/testado. URL: https://f974300b-nash.craftg131.workers.dev. Workflow Preview 42104586663 concluído com sucesso.

**Situação ao final**
- Implementação e testes adicionados na branch `feat/nash-recurring-scheduler-v2`, baseada na linha de desenvolvimento do PR #48.
- Nenhum merge em produção ou deploy de produção realizado.
- Capacidade 11 passa para `implemented_awaiting_runtime_validation` somente após CI confirmar os testes; runtime ainda pendente.


## 05/11/2026 — Missão: notificações persistentes

Implementação em `feat/nash-persistent-notifications-v1`, derivada do estado do PR #53.

- Ledger persistente no Durable Object, limitado aos 100 alertas mais recentes.
- Eventos automáticos para tarefas concluídas e falhas terminais, gravados na mesma transação do estado da fila e protegidos contra duplicação por eventKey.
- API autenticada `/api/notifications` com consulta, marcação individual e marcação em lote.
- Ferramenta `notifications.manage` conectada ao tool registry, dispatcher e allowlist do agente.
- Central visual na PWA com contador, atualização, leitura de alertas e permissão explícita para Notification API.
- Polling de 30 segundos enquanto o app está aberto. Web Push com o app fechado permanece pendente e não foi simulado.
- Catálogo atualizado: 46 implementadas aguardando validação em runtime, 28 parciais, 5 não implementadas, 0 sem auditoria.
- CI: 337/337 testes aprovados, 0 falhas. Preview isolado: smoke test passou, incluindo leitura e marcação de notificações como lidas. Run: https://github.com/LordCrono/Nash/actions/runs/42107397758. URL: https://10f1a931-nash-notifications.craftg131.workers.dev.
