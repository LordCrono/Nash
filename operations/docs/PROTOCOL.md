# NASH Continuous Operations — Protocolo

> Módulo isolado `operations/` na branch `feat/continuous-operations` do repo
> `LordCrono/Nash`. Sem merge, sem deploy, R$0 nesta etapa.
> **Background contínuo NÃO está ativo.** Nada aqui roda sozinho entre sessões.

## 1. O que é real nesta etapa

- **Universal Task Orchestrator em processo** (`src/orchestrator.js`): quando um
  host Node chama `runAvailable()`, ele seleciona missões por prioridade,
  respeita dependências, limites de concorrência/recursos e locks, executa em
  paralelo, registra checkpoints/logs e persiste o estado.
- **Registro persistente** (`state/missions.json`): ID, nome, objetivo,
  prioridade, dono/responsável, dependências, recursos, branch/ambiente,
  estado, checkpoint, logs, resultado/erro, próxima ação, chave de
  idempotência, etapas, tentativas e datas. Nenhuma missão registrada é
  apagada pelo orquestrador.
- **Store JSON local** com escrita por temporário aleatório exclusivo
  (`open 'wx'`) + rename, para não deixar JSON parcial em queda do processo
  nem seguir symlink plantado. `load()` é obrigatório antes do primeiro
  `save()` sobre arquivo existente, e um lockfile exclusivo serializa
  escritores de processos diferentes no mesmo host, com revalidação de hash
  (CAS) dentro do lock. Durante o save o holder renova o lockfile
  (heartbeat) e, imediatamente antes do rename, reverifica posse do lock e
  hash atual: um processo pausado além da janela stale (ex.: SIGSTOP) cujo
  lock foi quebrado aborta com `STORE_CONFLICT` em vez de sobrescrever a
  versão mais nova. Resta uma janela residual mínima entre essa
  reverificação e o rename, sem compare-and-rename atômico no filesystem
  local para fechá-la por completo.
- **Painel somente leitura** (`public/`): lê `../state/missions.json`, mostra
  totais, estados, recursos declarados, dependências, checkpoints e próximas
  ações. Iniciar/pausar/retomar/cancelar estão desabilitados e marcados
  "(pendente — sem backend conectado)".
- **Isolamento por missão**: branch/ambiente e arquivos declarados; esta etapa
  não toca runtime/PWA/Worker nem `arsenal/`.

## 2. O que está pendente

- Daemon, cron, GitHub Actions, Worker ou outro executor externo que acorde o
  orquestrador sem um host chamar.
- Backend autenticado do painel para iniciar/pausar/retomar/cancelar de verdade.
- Wiring no app/PWA/Worker.
- Lock distribuído entre máquinas. Os locks de recurso são cooperativos
  dentro de um processo; o lockfile do store cobre escritores no mesmo host,
  mas não é confiável em filesystem de rede nem entre máquinas. Um
  coordenador como Durable Object ainda precisa ser desenhado, aprovado e
  validado antes de substituir qualquer autoridade do CORE.
- Merge/deploy de qualquer branch citada, sempre com aprovação do dono.

Durable Objects continuam sendo a autoridade operacional atual de filas,
memória operacional e checkpoints do CORE. Este módulo coordena missões; não
substitui essa autoridade sem equivalência comprovada.

## 3. Prioridades

| Prioridade | Significado |
|---|---|
| P0 | Recuperação do funcionamento do NASH |
| P1 | Chat, backend, navegação e persistência |
| P2 | Integrações e agentes |
| P3 | NASH Studio e processamento multimodal |
| P4 | Expansão do arsenal |
| P5 | Melhorias, pesquisa e otimizações |

Missões independentes podem rodar simultaneamente mesmo com prioridades
diferentes, respeitando concorrência, recursos, dependências e locks. Prioridade
não atropela dependência nem recurso travado.

## 4. Estados

`QUEUED` · `RUNNING` · `WAITING` · `BLOCKED` · `RETRYING` · `VALIDATING` ·
`COMPLETED` · `FAILED` · `CANCELLED`.

Transições inválidas são rejeitadas. Pausa é registrada no campo `paused` e,
quando cooperativa, aplicada entre etapas sem perder o checkpoint. Toda
transição relevante atualiza checkpoint, logs, `updatedAt` e `nextAction`.

## 5. Isolamento, locks e conflitos

Antes de executar, o orquestrador verifica:

- dependências ausentes, incompletas, bloqueadas ou circulares;
- executor real registrado (ausência = `BLOCKED`, nunca execução simulada);
- recursos declarados e budgets de admissão de CPU, memória, armazenamento e API (valores declarados, não medição/enforcement do consumo real);
- locks de arquivos, branch, banco e APIs;
- operação duplicada por `id` ou `idempotencyKey`.

Recurso disputado faz a missão aguardar (`WAITING`) enquanto independentes
continuam. Recurso não declarado (`null`) bloqueia execução pelo orquestrador
até ser declarado; ausência honesta não vira zero inventado. Caminhos de
arquivo são canonicalizados (`.`/`..`, barras, caixa) antes do lock. O lock
de recurso atual não coordena processos/máquinas diferentes.

## 6. Dependências

Etapa dependente não começa antes de todas as dependências estarem
`COMPLETED`. Dependência ausente, falha ou bloqueada marca somente a dependente
como `BLOCKED`; o restante do ecossistema continua. Quando a dependência
conclui, a próxima seleção do orquestrador retoma a dependente automaticamente
enquanto o host estiver executando `runAvailable()`.

## 7. Falhas, retry, checkpoint e idempotência

- Erro é registrado com segredos redigidos; estado e checkpoint anteriores são
  preservados.
- Retry tem limite de tentativas e backoff exponencial configurável.
- Missões com etapas salvam `completedSteps` e resultados por etapa; retry e
  recuperação executam somente etapas pendentes.
- `idempotencyKey` impede registro duplicado e reexecução de missão concluída
  neste orquestrador; etapas concluídas são puladas em retry/recuperação.
  Executores externos ainda devem honrar a chave recebida para efeitos
  colaterais fora do processo, especialmente após crash entre efeito e checkpoint.
- Bloqueio externo vira `BLOCKED`; falha final vira `FAILED`; nenhuma das duas
  interrompe missões independentes.
- Heartbeat e timeout detectam executor travado e isolam a tentativa. Se o
  executor ignorar cancelamento/timeout, o processo subjacente pode continuar
  fora do controle do orquestrador — limitação explícita do host.

## 8. Continuidade honesta

O que existe é **continuidade de estado entre execuções**: um host chama
`recover()` e `runAvailable()`, missões ativas interrompidas voltam para a fila
ou espera com checkpoint preservado, e o trabalho continua da próxima etapa.

O que não existe ainda é execução ininterrupta em segundo plano. Sem executor
externo ativo, fechar a sessão encerra a execução; o estado salvo permite
retomar depois, sem declarar que algo rodou no intervalo.

## 9. Segurança e limites

- R$0: sem billing, assinatura, crédito pago ou estouro de cota.
- Segredos nunca entram em estado, logs, painel ou frontend; logs/resultados
  passam por redação de campos e padrões conhecidos. A chave sensível é
  detectada por segmento do nome (separadores `_`/`-`/`.` ou camelCase),
  cobrindo compostos como `senha=`, `secret_key=`, `authToken=`,
  `session_id=`, flag de CLI (`--token <valor>`), elemento XML
  (`<password>...</password>`), JSON escapado, query string, Bearer/Basic,
  GitHub `gh[pousr]_`, AWS `AKIA`, Slack `xox[baprs]-`, PEM, JWT e URL com
  senha — sem destruir nomes legítimos como `author`, `secretaria` ou
  `idempotencyKey`. Redação é por padrões conhecidos, não garantia absoluta
  contra formatos novos. O painel redige todo texto exibido, sem exceção de
  campo.
- Falha de persistência na entrada ou no assentamento da quarentena é
  registrada redigida em `persistenceError`, sem vazar lock, sem unhandled
  rejection e sem erro cru ao chamador; a missão fica `BLOCKED` com próxima
  ação clara e o lock é liberado no assentamento do zombie.
- Permissões mínimas, isolamento por branch/módulo e limites de recursos.
- Compras, billing, produção, exclusões irreversíveis, segurança crítica,
  elevação de privilégios e dados privados exigem aprovação humana.
- NEVER STOP não autoriza ignorar segurança, orçamento ou infraestrutura.

## 10. Próximos passos

1. Revisar o PR draft e decidir merge separadamente.
2. Escolher e aprovar um host executor gratuito antes de falar em daemon.
3. Se aprovado, conectar backend autenticado do painel e lock distribuído,
   com testes de concorrência entre processos.
4. Só então avaliar wiring no app, com validação real no iPhone.
