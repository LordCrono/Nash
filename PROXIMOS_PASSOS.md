# NASH — Próximos Passos e Continuidade

## Estado confirmado em 05/11/2026

- Repositório: `LordCrono/Nash`.
- Branch de integração: `feat/nash-agent-tool-loop`.
- Branch da missão anterior: `feat/nash-recurring-scheduler-v2`.
- Branch da missão atual: `feat/nash-persistent-notifications-v1`.
- Pull Request: [#48 — Agent Tool Loop](https://github.com/LordCrono/Nash/pull/48), aberto como Draft, base `feat/nash-capability-catalog-delta`/camada anterior de rede autorizada.
- PR #53 — [Agendamento recorrente durável](https://github.com/LordCrono/Nash/pull/53), Draft, base `feat/nash-agent-tool-loop`.
- PR #56 — [Notificações persistentes](https://github.com/LordCrono/Nash/pull/56), Draft, base `feat/nash-recurring-scheduler-v2`.
- Nenhum merge em produção foi realizado.
- Preview isolado Cloudflare publicado e validado por smoke test: https://f974300b-nash.craftg131.workers.dev
- Workflow Preview: [run 42104586663](https://github.com/LordCrono/Nash/actions/runs/42104586663), `completed / success`.
- Suíte automatizada: **332 testes, 332 aprovados, 0 falhas** no commit `c0dbf946c271f4a488992a8a72b3a7306fe5a7d7`.
- Workflows `NASH Agent Tool Loop Tests` e `NASH Pull Request Validation`: sucesso.
- O Preview validou health, autenticação, PWA, memória persistente entre sessões, catálogo com 79 capacidades, registro de ferramentas, rede HTTPS pública autorizada, Compute Manager, fila durável e R2 quando configurado.
- A validação real de FLUX, SWARM e execução de tarefas foi bloqueada por cotas/ausência de provedores externos configurados. Não contornar cotas.

## Núcleo já implementado nesta branch

1. Ciclo de agente: decisão estruturada -> ferramenta autorizada -> execução -> retorno ao modelo -> continuação.
2. SWARM com protocolo de decisão e ferramentas seguras.
3. Missões multi-etapas, checkpoints e retomada.
4. Fila durável de tarefas com criar, listar, cancelar e retomar.
5. Biblioteca R2 com listagem, leitura de metadados, criação e leitura de documentos de texto.
6. Conversão CSV <-> JSON e Markdown <-> texto simples; original preservado.
7. Força Delta com planejamento, engenharia reversa/auditoria somente leitura e avaliação de evidências.
8. Catálogo mestre de 79 capacidades no contexto do agente e endpoint autenticado.
9. Rede pública HTTPS com allowlist, limites de resposta, timeout e bloqueio de redirects.
10. Preview workflow habilitado para a branch atual e smoke tests para catálogo/ferramentas.

## Auditoria honesta das 79 capacidades

- **46/79** com código e testes automatizados associados: `implemented_awaiting_runtime_validation`.
- **28/79** com implementação parcial: `in_development`.
- **5/79** auditadas e ainda não implementadas: `not_implemented`.
- **0/79** sem auditoria pendente: `needs_audit`.
- **0/79** marcadas como runtime totalmente validado no catálogo. O smoke test do Preview valida apenas os fluxos que executa explicitamente.

Lacunas específicas confirmadas na auditoria (as 28 parciais continuam exigindo conclusão):

- `development.11` — execução sandbox (**não implementada**).
- `compute.08` — backup e restauração (**não implementada**).
- `network-integrations.04` — execução de tarefas em sites (**não implementada**).
- `control-automation.01` — controle de navegador (**não implementada**).
- `control-automation.02` — controle autorizado de sistema/aplicativos (**não implementada**).
- `compute.03` — integração operacional com Google Colab (**parcial**).
- `files-productivity.05` — análise de PDFs (**parcial**).
- `files-productivity.07` — análise de imagens/projetos (**parcial**).

## Próximos passos técnicos

1. Implementar as 5 capacidades auditadas como ausentes, começando pelas que têm caminho seguro e viável; concluir as 28 capacidades parciais.
2. Completar as 28 capacidades parciais com ferramentas executáveis, tratamento de erros e testes.
3. Revalidar as 46 capacidades com evidência de runtime no Preview, separando indisponibilidade por quota de defeito de implementação.
4. Quando houver provedor autorizado e cota disponível, testar o ciclo completo de agente em runtime, não apenas os mocks.
5. Validar a interface no navegador e em iPhone/Android.
6. Atualizar este arquivo e `REGISTRO_SESSOES.md` após cada etapa.
7. Manter os PRs #48, #53 e #56 em Draft enquanto houver falhas de runtime ou capacidades críticas pendentes. Não mesclar nem publicar em produção sem autorização específica.

## Limites operacionais

- Não burlar limites/cotas, não rotacionar contas para contorná-los e não expor segredos.
- Não presumir acesso ao Colab, navegador ou sistema operacional sem integração e permissões reais.
- Não marcar capacidade como concluída apenas por existir no catálogo, prompt ou interface.
- Não declarar NASH finalizado enquanto o ciclo missão -> escolha de ferramenta -> execução -> verificação -> entrega não estiver validado em ambiente real e as capacidades prometidas não tiverem estado honesto.
- A fila durável e os agendamentos podem disparar tarefas após o fechamento da sessão, via Durable Object Alarm. Isso não é execução contínua ilimitada: depende do ambiente Cloudflare, da configuração e de um provedor autorizado; o disparo temporal recorrente ainda aguarda validação.

Última revisão: 05/11/2026.


## Atualização de 05/11/2026 — Agendamento recorrente

- Implementação adicionada na branch `feat/nash-recurring-scheduler-v2`, derivada da linha do PR #48.
- Endpoint autenticado `/api/schedules` e ferramenta de agente `schedules.manage`.
- Agendamentos persistidos no Durable Object; alarmes inserem ocorrências na fila durável existente.
- Limites: 15 minutos–30 dias por intervalo, 25 agendas ativas, 50 tarefas na fila.
- A capacidade `memory-autonomy.11` tem código e testes associados; Preview validou criação/listagem/desativação da agenda. O disparo real do alarme e a execução recorrente após o intervalo ainda aguardam validação.
- Notificações persistentes continuam pendentes e não fazem parte desta entrega.
- O PR desta implementação permanece Draft até revisão e validação temporal do alarme.


## Reconciliação do catálogo v2 — 05/11/2026

A auditoria mais recente classificou todos os 79 itens: 45 com código/testes associados, 28 parciais, 6 explicitamente não implementados e 0 sem auditoria. A nova implementação de agendamentos recorrentes eleva `memory-autonomy.11` de parcial para implementada com testes associados. Isso não equivale a validação completa em runtime.

- CI da implementação recorrente: 332/332 testes aprovados.
- Preview isolado: smoke test validou criação, listagem e desativação de agendamentos e registro da ferramenta `schedules.manage`.
- O alarme real após o intervalo mínimo ainda não foi aguardado; permanece pendente a validação temporal.
- FLUX, SWARM e execução de tarefas foram bloqueados por cota diária no Preview; nenhuma cota foi contornada.


## Atualização de 05/11/2026 — Notificações persistentes

- Branch: `feat/nash-persistent-notifications-v1`, derivada do PR #53 (agendamento recorrente).
- A capacidade `memory-autonomy.12` passou de não implementada para `implemented_awaiting_runtime_validation`.
- O Durable Object mantém até 100 notificações, com versão, data de criação e leitura.
- O executor registra automaticamente notificações de tarefa concluída ou falha terminal, na mesma transação que atualiza a fila, evitando duplicação por reexecução.
- API autenticada `/api/notifications`: consulta e marca individualmente/todas como lidas; proteção de sessão, origem, rate limit e controle de versão.
- Ferramenta `notifications.manage` integrada ao registro, validador, dispatcher e allowlist do agente.
- Interface inclui Central de notificações, contador de não lidas, ações de leitura e permissão explícita para avisos nativos do navegador.
- A interface consulta alertas a cada 30 segundos enquanto a sessão está aberta. Avisos nativos dependem de suporte/permissão do navegador.
- **Limite importante:** Web Push com o aplicativo totalmente fechado ainda não está implementado; requer VAPID, subscriptions e validação específica. Não declarar push offline.
- Testes automatizados cobrem conclusão, falha, persistência, leitura, autenticação, origem, contrato do agente e interface. A validação em Preview ainda está pendente.
