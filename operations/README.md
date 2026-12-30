# NASH Continuous Operations

Universal Task Orchestrator isolado para coordenar missões do NASH em paralelo, sem que uma operação interrompa, sobrescreva ou bloqueie outra desnecessariamente.

## O que é real nesta etapa

- Registro persistente de missões com prioridade P0–P5, dependências, recursos, branch/ambiente, estado, checkpoint, logs, resultado e próxima ação.
- Execução paralela **em processo**, quando um host Node chama `runAvailable()`, com limite de concorrência e controle de admissão por budgets declarados de CPU, memória, armazenamento e unidades de API (uso real do executor não é medido nem limitado pelo sistema operacional).
- Locks cooperativos por arquivo, branch, banco e API; detecção de conflito e de operação duplicada por chave de idempotência.
- Dependências com espera/retomada automática; falha ou bloqueio de uma missão não paralisa as independentes.
- Retry com limite, backoff e reexecução apenas das etapas ainda não concluídas.
- Checkpoints por etapa, recuperação de estado ativo após reinicialização do executor e store JSON com escrita atômica local.
- Heartbeat, timeout de executor, detecção de missão travada, pausa cooperativa, cancelamento e encerramento controlado.
- Painel estático de leitura em `public/`, responsivo para iPhone. Os botões de controle estão marcados como pendentes porque ainda não há backend conectado.

## O que ainda não é operação contínua ativa

Este módulo **não** instala daemon, cron, GitHub Actions, Worker ou qualquer executor em segundo plano. Sem um host chamando o orquestrador, nenhuma missão roda sozinha. Também não substitui Durable Objects como autoridade operacional do CORE, nem implementa lock distribuído entre máquinas. Essas ativações dependem de wiring e aprovação posteriores.

## Uso local

```js
import { JsonFileStore, TaskOrchestrator } from './src/index.js';

const orchestrator = new TaskOrchestrator({
  store: new JsonFileStore(new URL('./state/missions.json', import.meta.url).pathname),
  limits: { concurrency: 3, cpu: 4, memoryMb: 4096, storageMb: 8192, apiUnits: 100 },
});

await orchestrator.register(
  {
    id: 'exemplo',
    name: 'Missão de exemplo',
    objective: 'Executar uma etapa real e registrar evidência',
    priority: 'P2',
    resources: { branch: 'feat/exemplo', files: ['operations/README.md'] },
    steps: ['executar', 'validar'],
  },
  {
    executor: {
      executar: async ({ heartbeat }) => {
        await heartbeat();
        return { ok: true };
      },
      validar: async () => ({ valid: true }),
    },
  },
);

await orchestrator.recover();
await orchestrator.runAvailable();
console.log(await orchestrator.summary());
```

## Testes

```bash
cd operations
npm test
```

Os testes cobrem paralelismo com 2 e 10 missões, dependências, falha isolada, reinicialização/recuperação, conflito de arquivo/branch, API indisponível com retry, checkpoint, idempotência, prioridade, limites de recursos, executor travado, pausa/cancelamento e redação de segredos.
