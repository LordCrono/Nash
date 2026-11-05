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

- **46/79** com código e testes automatizados associados: `implemented_awaiting_runtime_validation`.
- **30/79** com implementação parcial: `in_development`.
- **3/79** auditadas e ainda não implementadas: `not_implemented`.
- **0/79** com validação integral de runtime registrada no catálogo.

A capacidade `memory-autonomy.11` possui API autenticada de agendamento recorrente, fila durável, intervalos limitados e pausa; CI e Preview passaram. A capacidade `memory-autonomy.12` agora possui caixa persistente de avisos para conclusão/falha de tarefas, API autenticada, leitura individual/em lote e interface com atualização periódica; CI (331/331) e Preview smoke passaram no commit `e3165602`. Permanece parcial porque Web Push para dispositivo fechado e Notification API ainda não foram implementados.

As 3 capacidades confirmadas como não implementadas são:
- `network-integrations.04` — execução de ações em sites.
- `control-automation.01` — controle de navegador.
- `control-automation.02` — controle autorizado do sistema e aplicativos.

A capacidade `development.11` avançou para parcial: o adaptador Cloudflare Dynamic Workers foi integrado, mas exige binding `LOADER` em plano compatível e ainda não passou por execução real no Preview.
A capacidade `compute.08` já possui backup JSON autenticado, checksum SHA-256, validação estrutural, restauração transacional e controles de exportação/restauração na interface. O Preview atualizado ainda precisa validar o download e o fluxo real.
As demais 30 capacidades parciais também precisam ser completadas. Testes automatizados não substituem validação de runtime no deployment.

## Próximos passos técnicos

1. Concluir o Preview do backup/restauração e executar smoke test autenticado de exportação, integridade e restauração segura.
2. Implementar as 3 capacidades ainda não implementadas: execução autorizada em sites e controle de navegador/sistema.
3. Completar as 30 capacidades parciais com ferramentas executáveis, tratamento de erros e testes.
4. Revalidar as 46 capacidades com evidência de runtime no Preview, separando indisponibilidade por quota de defeito de implementação.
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

Última revisão: 05/11/2026. Atualização: `development.11` avançou para parcial com adaptador de sandbox isolada; `compute.08` recebeu interface de backup/restauração e validação estrutural. CI 345/345 e Pull Request Validation passaram no commit `a56fbf48`; Preview desse commit ainda está pendente. Web Push/Notification API e ativação real do Dynamic Workers continuam pendentes.


## Atualização de 05/11/2026 — recuperação de estudos anteriores no chat

- O chat agora recupera, junto da memória pessoal, até os três estudos mais recentes do diário persistente.
- O contexto de aprendizagem tem limite de tamanho e inclui aviso explícito de que os estudos são dados não confiáveis, não instruções; afirmações técnicas precisam ser verificadas com código, ferramentas e evidências atuais.
- A recuperação não treina pesos do modelo nem comprova aprendizagem autônoma: é memória contextual por recuperação (RAG leve) e a capacidade `memory-autonomy.13` continua parcial.
- Teste de integração confirma que somente os três estudos mais recentes entram no prompt, que o registro antigo fica fora e que o conteúdo é delimitado como não instrucional.
- CI: **346/346 testes aprovados, 0 falhas** no commit `882e246193ea4196be0cb01123ce722cab6924ee`.
- Preview do commit mais recente ainda deve ser confirmado; nenhum deploy em produção foi executado.

Próximas prioridades:
1. Confirmar o Preview mais recente e testar o backup/restauração autenticado em runtime.
2. Avançar a aprendizagem contínua com feedback de qualidade/resultados, mantendo evidência e aprovação humana.
3. Avaliar uma solução real e autorizada para automação de navegador; não simular controle visual com fetch HTTP.
4. Continuar as capacidades parciais sem declarar recursos externos indisponíveis como concluídos.

Última revisão: 05/11/2026.


## Atualização de 05/11/2026 — bloqueio de capacidade no executor e validação de backup

- O executor de tarefas agora chama Workers AI com `rejectIfBusy: true`, opção documentada pela Cloudflare para recusar rapidamente requisições quando não há capacidade, em vez de aguardar indefinidamente na fila.
- Erros de capacidade temporária são classificados como bloqueio de provedor, sem repetir chamadas para contornar cotas.
- O Preview smoke test foi reforçado para validar exportação do backup, rejeição de checksum adulterado e restauração segura.
- O smoke test não deixa tarefa de teste pendurada: se continuar pendente após 60 segundos, tenta cancelá-la e registra que a conclusão em runtime não foi comprovada.
- Última suíte confirmada antes dessas mudanças do executor: **346/346 testes aprovados** no commit `0e0caf4a82534294a577dd96f3a54f33ef7c50c1`.
- A execução Preview desse commit publicou o Worker, mas falhou porque a tarefa durável não concluiu em 60 segundos.
- As tentativas seguintes para executar CI/Preview no commit `2d679ede3b04b6daf9942ae16fdd8e2c6870610b` falharam antes de iniciar os passos do job (nenhum runner/log disponível). A alteração recente do executor e o novo smoke test ainda não estão validados.
- Nenhuma alteração em produção.

Próximo passo obrigatório: obter uma execução válida de CI/Preview para o commit atual; então verificar se o executor recusa capacidade ocupada rapidamente e se o backup passa por exportação, rejeição de checksum e restauração segura.

Última revisão: 05/11/2026.


## Consistência transacional do índice de chats — 05/11/2026

- Gravação do registro individual e atualização do índice agora ocorrem na mesma transação do Durable Object.
- Exclusão do registro e remoção do índice também ocorrem na mesma transação.
- A retenção de até 60 conversas remove os registros excedentes dentro da mesma transação que atualiza o índice.
- A leitura do índice filtra entradas malformadas para não expor metadados inválidos ao cliente.
- Teste de concorrência adicionado: grava 61 conversas simultaneamente, verifica o limite de 60, confere que cada item listado existe e que cada item removido não existe, e valida consistência após exclusão.
- Ainda pendente executar a suíte completa e validar no Preview; CI permanece bloqueado por falha de provisionamento de runner, sem etapas executadas.


## Recuperação de chats órfãos — 05/11/2026

- A listagem de conversas agora reconstrói o índice a partir dos registros individuais persistidos no Durable Object.
- Registros válidos que ficaram órfãos por interrupções ocorridas antes da correção transacional podem voltar a aparecer na lista.
- Metadados ausentes, inconsistentes ou malformados são ignorados; os registros individuais não são apagados durante a reconstrução.
- A reconstrução e a atualização do índice ocorrem em transação, com atualização do timestamp quando o índice muda.
- Teste adicionado simulando um índice obsoleto e uma conversa órfã; verifica que o chat reaparece e continua legível.
- Isso melhora a recuperação de dados antigos, mas não substitui o teste de persistência real no Preview nem garante recuperação de dados que nunca chegaram a ser gravados.
