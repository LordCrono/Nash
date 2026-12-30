# Checkpoint — Continuous Operations

- **Checkpoint inicial das missões:** 2026-12-13T22:02:17-03:00
  (America/Sao_Paulo)
- **Branch:** `feat/continuous-operations`, criada da `main`
  (`b2ff878fee38f12b8f8aeeca29384e2db5019e84`).
- **Módulo:** `operations/`, isolado de runtime/PWA/Worker e `arsenal/`.
- **Não feito:** merge, deploy, wiring no app, daemon/agendador, backend do
  painel ou lock distribuído.
- **Background contínuo NÃO está ativo.** A execução real é em processo,
  quando um host chama o orquestrador.

## Missões registradas em `state/missions.json`

| Missão | Prioridade | Estado | Branch / ambiente declarado | Próxima ação |
|---|---|---|---|---|
| Resgate Total | P0 | RUNNING | branch própria não nomeada neste checkpoint | Checkpoint da frente com evidências |
| Aquisição Total | P4 | RUNNING | `feat/arsenal-infinito` — PR #253, HEAD `146c850` | Continuar descoberta/validação |
| Supabase | P2 | BLOCKED | `feat/supabase-free-first` — PR #252, HEAD `a1931e3` | Dono inserir secret key só como secret do backend |
| Arsenal — primeira etapa | P4 | COMPLETED | `feat/arsenal-infinito` — PR #253 | Nenhuma desta etapa |
| Continuous Operations | P2 | RUNNING | `feat/continuous-operations` — módulo `operations/` | Validar testes e publicar PR draft |

Resumo declarado: 5 total · 3 em andamento · 0 aguardando · 1 bloqueada ·
1 concluída · 0 falhas. CPU/memória/storage/API das missões externas estão
`null` quando não declarados — ausência honesta, não medição zero. Nenhum
segredo foi registrado e a branch do Resgate não foi inventada.

## Entregue nesta etapa

- `src/model.js` — schema, prioridades P0–P5, estados e transições.
- `src/orchestrator.js` — fila prioritária, paralelismo com limites,
  dependências, locks, budgets, retry/backoff, heartbeat/timeout, pausa,
  cancelamento, validação, recuperação e resumo.
- `src/locks.js` — locks cooperativos em processo e detecção de conflitos de
  arquivo, branch e operação duplicada.
- `src/store.js` — store em memória e JSON local com escrita atômica.
- `src/redact.js` — redação de segredos em logs, erros e resultados.
- `src/panel-model.js` — resumo e ações do painel com backend pendente honesto.
- `state/missions.json` — registro inicial das cinco missões reais.
- `public/` — NASH OPERATIONS CENTER Ω estático e responsivo para iPhone;
  botões de controle desabilitados como pendentes, sem backend conectado.
- `docs/PROTOCOL.md` — protocolo, limites e separação real vs. pendente.
- `tests/` — testes do orquestrador e teste estático do painel/docs.

## Testes executados

Comando, de dentro de `operations/`:

```sh
npm test
```

Resultado local em Node v24.22.1: **31/31 PASS, 0 FAIL**.

Cobertura executada: 2 missões simultâneas; 10 missões com limite de
concorrência; dependências com retomada; falha isolada e dependente bloqueada;
reinicialização com recuperação de checkpoint sem repetir etapa; conflito de
arquivo e detecção de branch; API indisponível com retry/backoff; idempotência;
prioridade P0 antes de P4; limite de recursos; executor travado por heartbeat;
pausa cooperativa e retomada; cancelamento com redação de segredos; executor
ausente bloqueando sem simulação; painel/docs estáticos.

Não testado nesta etapa: execução em daemon/agendador externo, backend real do
painel, lock entre processos/máquinas, wiring no app e validação visual no
iPhone do dono.

## Como ver o painel

Sirva a pasta `operations/` por HTTP local e abra `public/`:

```sh
cd operations
python3 -m http.server 8000
# http://localhost:8000/public/
```

O painel é somente leitura nesta etapa.

## Pendências e próximos passos

1. Publicar/revisar PR draft; merge somente com aprovação específica.
2. Decidir host executor gratuito antes de qualquer daemon contínuo.
3. Backend autenticado do painel e lock distribuído, se aprovados, com testes
   entre processos.
4. Wiring no app somente depois do núcleo validado e com teste real no iPhone.
5. Atualizar `state/missions.json` a cada checkpoint das frentes paralelas.
