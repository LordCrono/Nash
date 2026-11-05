# NASH — Próximos Passos e Continuidade

## Estado confirmado em 05/11/2026

- Repositório: `LordCrono/Nash`.
- Branch atual de trabalho: `feat/nash-agent-tool-loop`.
- Pull Request: [#48 — Agent Tool Loop](https://github.com/LordCrono/Nash/pull/48), aberto como Draft, base `feat/nash-capability-catalog-delta`/camada anterior de rede autorizada.
- Nenhum merge em produção foi realizado.
- Preview isolado Cloudflare publicado e validado por smoke test: https://7f5e7e9c-nash.craftg131.workers.dev
- Workflow Preview: [run 42100836608](https://github.com/LordCrono/Nash/actions/runs/42100836608), `completed / success`.
- Suíte automatizada: **322 testes, 322 aprovados, 0 falhas** no commit `c0dbf946c271f4a488992a8a72b3a7306fe5a7d7`.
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

Após a implementação do agendador recorrente, a classificação registrada no catálogo é:

- **45/79** com código e testes automatizados associados: `implemented_awaiting_runtime_validation`.
- **29/79** com implementação parcial: `in_development`.
- **5/79** auditadas e ainda não implementadas: `not_implemented`.
- **0/79** com validação integral de runtime registrada no catálogo.

A capacidade `memory-autonomy.11` possui API autenticada de agendamento recorrente, fila durável, intervalos limitados e pausa; CI e Preview passaram. A capacidade `memory-autonomy.12` agora possui caixa persistente de avisos para conclusão/falha de tarefas, API autenticada, leitura individual/em lote e interface com atualização periódica; CI (331/331) e Preview smoke passaram no commit `e3165602`. Permanece parcial porque Web Push para dispositivo fechado e Notification API ainda não foram implementados.

As 6 capacidades confirmadas como não implementadas são:
- (nenhuma; notificações persistentes agora estão parciais, não completas).
- `development.11` — execução sandbox isolada.
- `compute.08` — backup e restauração verificáveis.
- `network-integrations.04` — execução de ações em sites.
- `control-automation.01` — controle de navegador.
- `control-automation.02` — controle autorizado do sistema e aplicativos.

As demais 29 capacidades parciais também precisam ser completadas. Testes automatizados não substituem validação de runtime no deployment.

## Próximos passos técnicos

1. Validar no CI e no Preview o agendador recorrente recém-implementado; depois implementar as 5 capacidades ainda não implementadas e completar as 29 parciais.
2. Completar as 29 capacidades parciais com ferramentas executáveis, tratamento de erros e testes.
3. Revalidar as 44 capacidades com evidência de runtime no Preview, separando indisponibilidade por quota de defeito de implementação.
4. Quando houver provedor autorizado e cota disponível, testar o ciclo completo de agente em runtime, não apenas os mocks.
5. Validar a interface no navegador e em iPhone/Android.
6. Atualizar este arquivo e `REGISTRO_SESSOES.md` após cada etapa.
7. Manter o PR #48 Draft enquanto houver falhas de runtime ou capacidades críticas pendentes. Não mesclar nem publicar em produção sem autorização específica.

## Limites operacionais

- Não burlar limites/cotas, não rotacionar contas para contorná-los e não expor segredos.
- Não presumir acesso ao Colab, navegador ou sistema operacional sem integração e permissões reais.
- Não marcar capacidade como concluída apenas por existir no catálogo, prompt ou interface.
- Não declarar NASH finalizado enquanto o ciclo missão -> escolha de ferramenta -> execução -> verificação -> entrega não estiver validado em ambiente real e as capacidades prometidas não tiverem estado honesto.
- O assistente não continua executando em segundo plano depois que a sessão de trabalho termina; retomar a partir deste checkpoint.

Última revisão: 05/11/2026. Atualização: `memory-autonomy.11` validada em CI/Preview; `memory-autonomy.12` possui caixa de avisos persistente e testes. CI 331/331 e Preview smoke aprovados no commit `e3165602`; Web Push e Notification API continuam pendentes.
