# NASH — Supabase Free-first (R$ 0)

Integração do Supabase ao Nash usando **exclusivamente o plano gratuito**:
bibliotecas de beats/fotos, autenticação para RLS e memória do CORE em
Postgres (espelho consultável). Sem Pro, sem cartão, sem cobrança
automática. Se um recurso exigir pagamento: alternativa gratuita ou
bloqueio registrado.

**Estado:** implementação pronta para conectar, **sem conta ativa**.
Sem configuração, tudo falha fechado e nenhuma chamada de rede é feita.
A conta é criada pelo dono (ver `CHECKPOINT.md` → "Depende do dono").

## Conteúdo

- `docs/AUDITORIA.md` — estado real do Nash (Neon, SQLite/DO, Cloudflare,
  R2, auth, persistência, tarefas/checkpoints) e riscos
- `docs/ARQUITETURA.md` — diagrama, fonte única de verdade por entidade,
  cotas × consumo, limitações e alternativas
- `docs/VALIDACAO-REAL.md` — checklist para quando a conta existir
- `migrations/` — schema (0001), RLS por usuário (0002), buckets privados
  beats/fotos/studio (0003), versionados e idempotentes
- `src/free-resource-manager.js` — monitoramento de cotas com limites
  internos (alerta 70%, corte 90%), anti-pausa e registro de bloqueios
- `src/provider-abstraction.js` — interface única de dados
  (Supabase/Neon/SQLite/Cloudflare por papel; memória p/ testes)
- `src/config.js` — configuração por ambiente, fail-closed, secret key
  recusada fora de backend controlado
- `tests/` — testes que rodam sem conta: `npm test` (Node ≥ 20)

## Configuração (quando o dono criar a conta)

Variáveis de ambiente — nunca valores reais no repo (ver `.env.example`):

- `SUPABASE_URL` — URL do projeto
- `SUPABASE_PUBLISHABLE_KEY` — pode ir ao frontend; só alcança o que a
  RLS permitir
- `SUPABASE_SECRET_KEY` — **somente backend controlado** (secret do
  Worker/Actions); bypassa RLS, nunca no frontend/repo/chat
