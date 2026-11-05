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

- **45/79** com código e testes automatizados associados: `implemented_awaiting_runtime_validation`.
- **25/79** com implementação parcial: `in_development`.
- **9/79** ainda sem evidência suficiente: `needs_audit`.
- **0/79** marcadas como runtime totalmente validado no catálogo. O smoke test do Preview valida apenas os fluxos que executa explicitamente.

Os 10 IDs que ainda exigem auditoria/implementação são:

- `memory-autonomy.12` — notificações e alertas persistentes.
- `development.11` — execução sandbox.
- `compute.03` — integração operacional com Google Colab.
- `compute.08` — backup e restauração.
- `network-integrations.04` — execução de tarefas em sites.
- `files-productivity.05` — análise de PDFs.
- `files-productivity.07` — análise de imagens/projetos.
- `control-automation.01` — controle de navegador.
- `control-automation.02` — controle autorizado de sistema/aplicativos.

## Próximos passos técnicos

1. Auditar cada uma das 10 capacidades acima no código e nos bindings existentes; implementar somente quando houver caminho real, seguro e testável.
2. Completar as 25 capacidades parciais com ferramentas executáveis, tratamento de erros e testes.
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

Última revisão: 05/11/2026.


## Atualização de 05/11/2026 — Agendamento recorrente

- Implementação adicionada na branch `feat/nash-recurring-scheduler-v1`, derivada da linha do PR #48.
- Endpoint autenticado `/api/schedules` e ferramenta de agente `schedules.manage`.
- Agendamentos persistidos no Durable Object; alarmes inserem ocorrências na fila durável existente.
- Limites: 15 minutos–30 dias por intervalo, 25 agendas ativas, 50 tarefas na fila.
- A capacidade `memory-autonomy.11` tem código e testes associados; Preview validou criação/listagem/desativação da agenda. O disparo real do alarme e a execução recorrente após o intervalo ainda aguardam validação.
- Notificações persistentes continuam pendentes e não fazem parte desta entrega.
- O PR desta implementação deverá permanecer Draft até CI e Preview confirmarem os fluxos.
