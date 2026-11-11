# NASH CORE — Durable Task State Machine v1

## Persistência e identidade

A fila continua armazenada no Durable Object `NashMemory`, na chave SQLite `nash:durable-jobs:v1`. Cada tarefa criada pela API ou por uma ocorrência do agendador recebe:

- `id` e `missionId` distintos;
- `fingerprint` SHA-256 de uma serialização JSON canônica de título, entrada e chave de idempotência;
- `steps`, `cursor` e `completedResults` para progresso por ferramenta;
- `retryCount`, `attempts`, `nextAttemptAt` (ISO 8601) e `retryAt` legado;
- `checkpoint`, `revision`, `executionId` e `leaseUntil`.

A chave opcional `idempotencyKey` permite solicitar intencionalmente uma repetição do mesmo texto. Sem ela, um fingerprint já presente na fila retida é devolvido em vez de criar uma segunda tarefa. A retenção operacional da fila continua limitada a 50 tarefas; fingerprints de tarefas já removidas pela retenção não constituem um ledger histórico ilimitado.

## Estados e ações

Estados persistidos: `queued`, `running`, `checkpointed`, `retrying`, `paused`, `blocked`, `completed`, `failed` e `cancelled`.

A API autenticada aceita ações explícitas `cancel`, `pause`, `resume` e `retry`. O cliente não pode forjar `running`, `completed`, `failed` ou checkpoints internos. Retomar uma tarefa `blocked` ou pausada volta para `queued`, preservando cursor e resultados já verificados.

## Lease, alarme e recuperação

Cada execução recebe um `executionId` exclusivo e lease de 120 segundos. Checkpoints, resultado terminal e tratamento de falha exigem que o worker ainda possua o lease e que ele não esteja expirado. Um worker antigo não pode sobrescrever a execução que retomou a tarefa.

O `alarm()` recupera tarefas `running` com lease expirado ou ausente, tarefas `checkpointed` e tentativas `retrying` cujo `nextAttemptAt` venceu. Enquanto existir tarefa `queued`, `running`, `checkpointed` ou `retrying`, a fila tem prioridade sobre o ciclo de estudo autônomo: a evolução não disputa a janela de inferência e o alarme aguarda o próximo prazo de execução/retry, evitando despertares repetidos durante backoff. O alarme é removido quando não há tarefa, agenda ou ciclo de estudo pendente.

## Work Ledger e evidência

O fingerprint da tarefa e os fingerprints SHA-256 de cada par ferramenta/entrada ficam no registro persistente da tarefa. Uma etapa concluída guarda resultado sanitizado, hash, ID, ferramenta e estado `verified`; na retomada, o agente recebe esses resultados e reutiliza a saída quando o fingerprint da ferramenta coincide, em vez de executar novamente a mesma ferramenta.

O checkpoint de ferramenta é limitado a 1.200 caracteres. Se a evidência exceder o limite, recebe marcador de truncamento e a execução não pode ser concluída. A resposta final também recebe hash. Uma tarefa só passa a `completed` se o agente encerrar pelo protocolo `final`, retornar texto não vazio e todas as etapas executadas estiverem `completed`. Texto de planejamento sem executor é armazenado como saída do modelo, não como prova de ação externa.

## Retry e bloqueios

Somente falhas transitórias explícitas (timeout, rede, HTTP 408/425/5xx ou executor ocupado) recebem retry, com backoff de 5 s, 30 s e 120 s, no máximo três retries. Erros de credencial/autorização, configuração/modelo e quota (402/429 ou mensagens de quota) ficam `blocked` e aguardam ação manual. Falhas permanentes e evidência não verificada ficam `failed`; perda de lease não altera a tarefa, pois outro worker pode ser o proprietário atual.

## Limites de validação

Os testes Node simulam a recriação da instância do Durable Object mantendo o mesmo armazenamento e cobrem deduplicação, campos da missão, ações de pausa/retomada, bloqueio por configuração, retry transitório, recuperação de lease ausente, fencing e evidência por etapa. Isso é um contrato de persistência com storage harness; **não equivale a um restart real de SQLite/Cloudflare Durable Object em Preview ou produção**. Essa validação de integração ainda precisa ser executada em ambiente Cloudflare isolado, sem dados reais e sem deploy de produção.

A revisão de código fica registrada em `revision` quando `CF_VERSION_METADATA.id` ou `NASH_BUILD_REVISION` estiver disponível; caso contrário o campo permanece `null`.
