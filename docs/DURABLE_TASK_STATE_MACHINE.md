# NASH CORE — Durable Task State Machine v1

## Persistência e identidade

A fila continua armazenada no Durable Object `NashMemory`, na chave SQLite `nash:durable-jobs:v1`. Cada tarefa criada pela API ou por uma ocorrência do agendador recebe:

- `id` e `missionId` distintos;
- `fingerprint` SHA-256 de uma serialização JSON canônica de título, entrada e chave de idempotência;
- `steps`, `cursor` e `completedResults` para progresso por ferramenta;
- `retryCount`, `attempts`, `nextAttemptAt` (ISO 8601) e `retryAt` legado;
- `paidInferenceConsent`, autorização booleana específica da tarefa, falsa por padrão;
- `checkpoint`, `revision`, `executionId` e `leaseUntil`.

A chave opcional `idempotencyKey` permite solicitar intencionalmente uma repetição do mesmo texto. Sem ela, um fingerprint já presente na fila retida é devolvido em vez de criar uma segunda tarefa. A retenção operacional da fila continua limitada a 50 tarefas; fingerprints de tarefas já removidas pela retenção não constituem um ledger histórico ilimitado.

## Estados e ações

Estados persistidos: `queued`, `running`, `checkpointed`, `retrying`, `paused`, `blocked`, `completed`, `failed` e `cancelled`.

A API autenticada aceita ações explícitas `cancel`, `pause`, `resume` e `retry`. O cliente não pode forjar `running`, `completed`, `failed` ou checkpoints internos. Retomar uma tarefa `blocked` ou pausada volta para `queued`, preservando cursor e resultados já verificados.

## Lease, alarme e recuperação

Cada execução recebe um `executionId` exclusivo e lease de 120 segundos. A fila opera em modo single-flight: apenas uma missão pode manter lease ativo por vez no mesmo Durable Object. O claim transacional revalida a ausência de outro lease ativo, e `scheduleNextAlarm()` espera a expiração/conclusão do lease atual antes de acordar tarefas, agendamentos ou estudo autônomo. Checkpoints, resultado terminal e tratamento de falha exigem que o worker ainda possua o lease e que ele não esteja expirado. Um worker antigo não pode sobrescrever a execução que retomou a tarefa.

O `alarm()` recupera tarefas `running` com lease expirado ou ausente, tarefas `checkpointed` e tentativas `retrying` cujo `nextAttemptAt` venceu. O alarme é removido quando não há tarefa, agenda ou ciclo de estudo pendente.

## Work Ledger e evidência

O fingerprint da tarefa e os fingerprints SHA-256 de cada par ferramenta/entrada ficam no registro persistente da tarefa. Uma etapa concluída guarda resultado sanitizado, hash, ID, ferramenta e estado `verified`; na retomada, o agente recebe esses resultados e reutiliza a saída quando o fingerprint da ferramenta coincide, em vez de executar novamente a mesma ferramenta.

Além do checkpoint local da missão, o Work Ledger global fica em `nash:durable-work-ledger:v1` no mesmo Durable Object SQLite. Ele registra somente resultados sanitizados, sem armazenar a entrada original: fingerprint SHA-256 ferramenta/entrada, revisão, `missionId`, `stepId`, hash do resultado e referências de evidência. A gravação ocorre na mesma transação SQLite que salva o checkpoint da etapa e exige status `completed`, evidência não truncada e revisão identificável. O ledger é limitado a 300 registros e faz parte do backup/restore.

A reutilização entre missões é deliberadamente restrita a `delta.plan`, que é puro e determinístico. `core.plan` depende do estado das integrações e variáveis do ambiente, portanto não é reutilizado globalmente. O agente só reutiliza um registro quando fingerprint, ferramenta e revisão coincidem e o hash do resultado é recalculado com sucesso. A etapa reutilizada persiste `ledgerReused`, `sourceMissionId` e `sourceStepId`, preservando a trilha de auditoria até a missão que originou o resultado. Resultados de rede, pesquisa, status externo e leitura de arquivos não são reutilizados globalmente, pois podem ficar obsoletos mesmo sem uma nova revisão de deployment.

## Histórico de auditoria das missões

O Durable Object mantém um journal sequencial separado da fila e do Work Ledger, com eventos para criação, início/retomada, início e conclusão/reutilização de etapas, checkpoint do resultado final, conclusão, retry, bloqueio, falha, pausa, retomada e cancelamento. Cada evento é gravado na mesma transação SQLite que altera o estado correspondente; se a gravação ou a verificação da cadeia falhar, a alteração da missão é revertida.

O endpoint autenticado e somente leitura `GET /api/jobs/audit?limit=100` retorna até 200 eventos por página. A resposta fornece `nextBeforeSequence`; use esse valor em `before` na próxima chamada para percorrer páginas mais antigas sem sobreposição. Cada evento usa uma cadeia SHA-256 (`previousHash` → `hash`). A verificação confirma os hashes dos eventos e a continuidade dentro da página; na página mais recente também compara o último hash com a cabeça atual. Ela não recalcula todo o histórico retido em cada leitura. Uma inconsistência retorna HTTP 409, sem expor os eventos adulterados, e impede novas transições que precisem acrescentar eventos.

Privacidade: o journal guarda apenas IDs de missão/tarefa, tipo de evento, estados, ator técnico, etapa/ferramenta, contadores, classificação de falha e hashes. Não armazena título, prompt/entrada, resultado ou mensagem bruta de erro. A retenção é limitada aos 5.000 eventos mais recentes; ao atingir o limite, os eventos mais antigos são removidos. O journal fica fora do backup/restore comum para impedir que a restauração de um backup antigo apague ou reescreva o histórico atual.

O hash-chain torna alterações internas detectáveis, mas não é uma assinatura externa nem prova contra um administrador com acesso direto ao armazenamento. A validação de restart real do SQLite/Cloudflare continua separada do harness de testes.

O campo `verificationScope: deterministic_plan_integrity` deixa explícito que o ledger verifica integridade SHA-256 e proveniência de um resultado de planejamento; ele não comprova execução de ação externa nem autoriza marcar uma missão externa como concluída. O resultado sanitizado e o checkpoint de ferramenta são limitados a 4.096 bytes. Se a evidência exceder o limite, recebe marcador de truncamento e a execução não pode ser concluída. A resposta final também recebe hash. A retomada de `result_ready` é fail-closed: exige pelo menos uma etapa, todas em `completed`, `cursor` igual ao total de etapas, correspondência um-a-um com `completedResults`, fingerprints SHA-256 válidos e recálculo dos hashes de cada resultado e da resposta final. O snapshot do checkpoint deve coincidir com os campos da fila; etapas vazias, pendentes, bloqueadas, falhas, truncadas, adulteradas ou divergentes terminam em `failed`, sem retry automático e sem reexecução silenciosa. Uma tarefa só passa a `completed` se o agente encerrar pelo protocolo `final`, retornar texto não vazio e toda a evidência persistida passar por esses gates. Texto de planejamento sem executor é armazenado como saída do modelo, não como prova de ação externa.

## Permissões explícitas de execução em segundo plano

Cada tarefa e agendamento persiste uma lista normalizada de permissões. Sem permissões adicionais, o agente recebe somente ferramentas locais de planejamento, inspeção de compute, sandbox e status da conexão Google. Acesso a repositório, rede, biblioteca, mídia, Gmail e Drive exige a permissão específica correspondente. O agente filtra tanto as ferramentas disponíveis quanto os resultados verificados reaproveitáveis; um resultado antigo de ferramenta sem permissão atual não pode ser reutilizado.

A API autenticada valida as permissões antes de persistir a missão e aplica rate limiting às alterações da fila e da agenda. Uma repetição idempotente com o mesmo texto, mas permissões diferentes, retorna conflito em vez de ampliar privilégios silenciosamente. O registro da missão mantém as permissões concedidas junto aos checkpoints e resultados; recusas por falta de autorização terminam em `blocked`, aguardando correção manual. O conjunto não inclui ferramentas de escrita, publicação, exclusão, envio ou alteração de serviços.

## Consentimento de inferência por tarefa

A autorização de inferência paga é persistida em `paidInferenceConsent` e vale somente para a tarefa (ou agendamento) que a recebeu. O padrão é `false`; tarefas antigas sem o campo continuam sem consentimento. A interface exige confirmação adicional quando a caixa é marcada. Sem consentimento, o agente não chama Workers AI nem habilita os fallbacks Gemini/Groq; pode usar somente o modelo fixo `openrouter/free`. Se um provedor pago estiver configurado, mas faltar consentimento, a tarefa fica `blocked` com `blockedReason=paid_inference_consent`; se nenhum provedor estiver configurado, fica bloqueada por configuração. Falhas de quota ou indisponibilidade do provedor gratuito mantêm sua própria classificação, sem tentar um motor pago silenciosamente.

O endpoint autenticado aceita apenas booleano. A deduplicação idempotente compara também o consentimento: a mesma missão não pode ser reaproveitada com autorização diferente; uma nova execução exige uma nova `idempotencyKey`. Agendamentos persistem o mesmo campo e cada ocorrência herda a autorização explicitamente concedida na criação. Backup/restore valida o tipo e mantém o valor; registros antigos que não possuem o campo são tratados como não autorizados.

## Retry e bloqueios

Somente falhas transitórias explícitas (timeout, rede, HTTP 408/425/5xx ou executor ocupado) recebem retry, com backoff de 5 s, 30 s e 120 s, no máximo três retries. A classificação do executor é propagada em metadados sanitizados (`failure.kind/reason`) até o agente de segundo plano: erros de credencial/autorização, configuração/modelo e quota (402/429 ou mensagens de quota) ficam `blocked` e aguardam ação manual; falhas transitórias preservam o sinal de retry mesmo quando o despacho central normaliza o erro. Falhas permanentes e evidência não verificada ficam `failed`; perda de lease não altera a tarefa, pois outro worker pode ser o proprietário atual.

## Limites de validação

Os testes Node simulam a recriação da instância do Durable Object mantendo o mesmo armazenamento e cobrem deduplicação, campos da missão, ações de pausa/retomada, bloqueio por configuração, retry transitório, recuperação de lease ausente, fencing, exclusão mútua single-flight entre missões distintas, evidência por etapa e backup/restore do Work Ledger. Isso é um contrato de persistência com storage harness; **não equivale a um restart real de SQLite/Cloudflare Durable Object em Preview ou produção**. Essa validação de integração ainda precisa ser executada em ambiente Cloudflare isolado, sem dados reais e sem deploy de produção.

A revisão de código fica registrada em `revision` quando `CF_VERSION_METADATA.id` ou `NASH_BUILD_REVISION` estiver disponível; caso contrário o campo permanece `null`.
