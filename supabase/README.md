# NASH — Supabase Free-first (R$ 0)

Integração do Supabase ao Nash usando **exclusivamente o plano gratuito**:
bibliotecas de beats/fotos, autenticação para RLS e memória do CORE em
Postgres (espelho consultável). Sem Pro, sem cartão, sem cobrança
automática. Se um recurso exigir pagamento: alternativa gratuita ou
bloqueio registrado.

**Estado:** conta e projeto Free reais criados pelo dono (sa-east-1),
migrações 0001–0003 aplicadas e verificadas, cadastro público desligado,
usuário do dono criado. Hardening cross-owner (0004), cliente backend
secret-only, heartbeat real e adaptadores implementados e testados
localmente com fetch simulado — **validação ao vivo pendente** (ver
`CHECKPOINT.md`). Sem configuração, tudo falha fechado e nenhuma chamada
de rede é feita. Durable Objects seguem a autoridade operacional.

## Conteúdo

- `docs/AUDITORIA.md` — estado real do Nash (Neon, SQLite/DO, Cloudflare,
  R2, auth, persistência, tarefas/checkpoints) e riscos
- `docs/ARQUITETURA.md` — diagrama, fonte única de verdade por entidade,
  cotas × consumo, limitações e alternativas
- `docs/INTEGRACAO-BACKEND.md` — publishable × secret, espelho atrás de
  flag, heartbeat/agendamento, limites Free e comportamento por limite
- `docs/VALIDACAO-REAL.md` — checklist de validação no projeto real
- `migrations/` — schema (0001), RLS por usuário (0002), buckets privados
  beats/fotos/studio (0003), integridade cross-owner (0004)
- `src/free-resource-manager.js` — monitoramento de cotas com limites
  internos (alerta 70%, corte 90%) e registro de bloqueios
- `src/provider-abstraction.js` — interface única de dados
  (Supabase/Neon/SQLite/Cloudflare por papel; memória p/ testes)
- `src/backend-client.js` — cliente backend secret-only, fail-closed,
  allowlists, timeout, heartbeat com INSERT real
- `src/adapters.js` — Auth, Storage, espelho de memória
  (`implemented-untested-live`); Realtime `pending` explícito
- `src/heartbeat-runner.js` — heartbeat com sink persistente obrigatório
- `src/config.js` — configuração por ambiente, fail-closed, secret key
  recusada fora de backend controlado
- `tests/` — testes locais sem rede real: `npm test` (Node ≥ 20);
  `tests/sql/` — script negativo cross-owner para ambiente de teste

## Configuração

Variáveis de ambiente — nunca valores reais no repo (ver `.env.example`):

- `SUPABASE_URL` — URL do projeto
- `SUPABASE_PUBLISHABLE_KEY` — pode ir ao frontend; só alcança o que a
  RLS permitir
- `SUPABASE_SECRET_KEY` — **somente backend controlado** (secret do
  Worker/Actions, inserida pelo dono); bypassa RLS, nunca no
  frontend/repo/chat
- `NASH_SUPABASE_MIRROR` — flag do espelho DO→Postgres; desligada por
  padrão (`off`)
