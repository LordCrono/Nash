# Checkpoint — missão Supabase Free-first + Hardening Ω

**Atualizado:** 2026-12-13 (hardening) · **Regra:** R$ 0, só plano Free,
sem merge/deploy, sem secrets no repo/chat.
Código implementado ≠ integração validada: estados abaixo distinguem
PASS / FAIL / BLOCKED / NOT RUN.

## Estado real alcançado (evidência fora deste repo)

- [x] Conta Supabase criada pelo dono via GitHub; organização e projeto
      `nash` no plano **Free**, região sa-east-1, sem cartão.
- [x] Migrações 0001–0003 aplicadas no projeto real e verificadas por
      consulta: 13 tabelas com RLS, 45 policies em `public`, 4 em
      `storage`, buckets privados `beats`/`fotos`/`studio`.
- [x] Cadastro público de usuários **desligado**; usuário de login do
      dono criado e confirmado (senha definida por ele, fora do repo).
- [ ] Migração 0004 (hardening cross-owner) **ainda não aplicada** no
      projeto real — ver bloqueios.
- [ ] Secret key ainda não inserida como secret do Worker/Actions.

## Hardening entregue nesta etapa (branch `feat/supabase-free-first`)

- [x] **Integridade cross-owner** → `migrations/0004_cross_owner_integrity.sql`
      FKs compostas `(coluna_pai, owner_id) → pai(id, owner_id)` nas 5
      relações (messages→conversations, checkpoints→missions,
      decisions→projects, missions→projects, agent_runs→missions),
      uniques `(id, owner_id)` nas tabelas-pai, idempotente, com queries
      de diagnóstico para linhas cross-owner pré-existentes. Vale também
      para secret key/service_role, que bypassa RLS.
- [x] **Testes negativos SQL** → `tests/sql/0004_cross_owner_negative.sql`
      11 casos (cross-owner, isolamento, anon, same-owner), transação com
      ROLLBACK. **NOT RUN** — rodar em ambiente de teste após aplicar a 0004.
- [x] **Cliente backend secret-only** → `src/backend-client.js`
      Exige `SUPABASE_URL` + `SUPABASE_SECRET_KEY` de ambiente; fail-closed
      sem rede; recusa publishable no lugar da secret; allowlist de
      tabelas/colunas; timeout; erros sem corpo/headers/chave;
      `heartbeat()` faz **INSERT real** e retorna a linha.
- [x] **Heartbeat observável** → `src/heartbeat-runner.js`
      Escrita real + registro em sink persistente obrigatório injetado
      (sem sink, não executa). Agendamento (Actions 2×/dia e/ou cron do
      Worker) apenas desenhado em `docs/INTEGRACAO-BACKEND.md` —
      **pendente de ativação**; prevenção de pausa NÃO declarada comprovada.
- [x] **Adaptadores** → `src/adapters.js`
      Auth, Storage (prefixo do dono, TTL de signed URL ≤ 3600 s) e
      espelho de memória: `implemented-untested-live`.
      Realtime: `pending` explícito (lança erro; limites Free não
      verificados). Adaptadores de cliente recusam a presença de
      `SUPABASE_SECRET_KEY` no ambiente.
- [x] Durable Objects seguem autoridade operacional; Postgres é espelho
      consultável atrás de flag desligada por padrão. Nenhuma migração de
      filas/memória/checkpoints foi feita.

## Testes

| Categoria | Resultado |
| --- | --- |
| Novos testes locais (hardening estrutural 22 + backend/adaptadores/heartbeat 40), fetch simulado, Node 24 | **PASS 62/62** |
| Suíte anterior do módulo (17 testes) | **NOT RUN** nesta etapa — clone local do repo falhou em checagem de risco de execução; não executamos código vindo do clone. Último registro: 17/17 em 2026-12-13 |
| Isolamento multiusuário / RLS ao vivo (script SQL negativo) | **NOT RUN** — exige aplicar a 0004 e rodar em ambiente de teste |
| Conexão backend real com secret key | **BLOCKED** — dono ainda não inseriu `SUPABASE_SECRET_KEY` como secret do Worker/Actions |
| Auth/Storage/Memória ao vivo | **NOT RUN** — sem validação no projeto real/iPhone |
| Range 206 no iPhone | **NOT RUN** — portão de teste antes de migrar beats |
| Build/CI | Sem build do módulo; check `Workers Builds: nash` do HEAD anterior: **FAIL** pré-existente (build Cloudflare, sem deploy) |

## Bloqueios restantes (motivo exato)

1. **Aplicar a migração 0004 no projeto real** — exige sessão no painel
   (SQL Editor) ou credencial de banco; agentes não têm a senha do banco
   nem devem tê-la. Dono aplica ou autoriza sessão assistida.
2. **Secret key no backend** — só o dono insere como secret do
   Worker/Actions pelo canal seguro. Sem isso, backend real = BLOCKED
   por desenho (fail-closed).
3. **Agendamento do heartbeat** — ativar Actions/cron depende de secret
   configurado e de decisão do dono; até lá, anti-pausa não é comprovada.
4. **Wiring no runtime do Worker/PWA** — não feito; entra atrás de flag,
   com DO como autoridade, só após 1–3 e validação real.
5. **Merge deste PR e qualquer deploy** — aprovação do dono.

## Próximo passo

Dono aplica a 0004 (ou autoriza sessão assistida) → rodar script SQL
negativo em ambiente de teste → inserir secret no Worker/Actions →
teste de conexão backend + Range no iPhone → só então wiring atrás de
flag, com rollback. O CORE segue no Durable Object o tempo todo.
