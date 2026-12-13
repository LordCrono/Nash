# Checkpoint — missão Supabase Free-first

**Atualizado:** 2026-12-13 · **Regra:** R$ 0, só plano Free, sem conta criada
nesta missão, sem merge/deploy.

## Feito (com evidência)

- [x] Auditoria do código real (`main` PWA 2.0.1 + linhagem do Worker
      @ `16591b9b`) → `docs/AUDITORIA.md`
- [x] Arquitetura com diagrama Mermaid e fonte única de verdade por
      entidade → `docs/ARQUITETURA.md`
- [x] Schema SQL versionado (conversas, mensagens, memórias, preferências,
      projetos, decisões, missões, checkpoints, execuções de agentes,
      `library_items`, `media_assets`, `heartbeat`, `usage_snapshots`)
      → `migrations/0001_schema.sql`
- [x] RLS de isolamento por usuário em todas as tabelas privadas
      → `migrations/0002_rls.sql`
- [x] Buckets privados `beats`/`fotos`/`studio` com teto de tamanho, MIME
      restrito e policies por prefixo do dono
      → `migrations/0003_storage_buckets.sql`
- [x] Free Resource Manager (cotas oficiais, alerta 70%, corte 90%,
      anti-pausa 48 h/crítico 5 dias, registro de bloqueios)
      → `src/free-resource-manager.js`
- [x] Abstração de provedor + cliente Supabase encapsulado, fail-closed,
      secret key recusada fora de backend → `src/provider-abstraction.js`,
      `src/config.js`
- [x] Checklist de validação real → `docs/VALIDACAO-REAL.md`

## Testes executados (sem conta Supabase)

`npm test` (Node 24, `node --test`): **17/17 verdes** em 2026-12-13.

- Free Resource Manager: ok/warn/blocked, corte de upload com registro,
  leitura/exclusão nunca cortadas, teto de 50 MB, anti-pausa.
- Abstração: contrato no provedor em memória; Supabase sem configuração
  falha fechado sem rede; secret key recusada no frontend; REST montado
  com publishable key + JWT (fetch simulado); erro HTTP sem vazamento.
- Migrações (estrutural): tabelas + `owner_id`, RLS + `auth.uid()`, anon
  sem policy, buckets privados com tetos/MIME, nenhum segredo/dado pessoal.

**Não testado** (exige conta): conexão real, isolamento RLS ao vivo,
upload/download, Range 206 no iPhone, Realtime, reinicialização.
Ver `docs/VALIDACAO-REAL.md`. Integração não está "concluída" — está
pronta para conectar.

## Bloqueios registrados (sem custo)

- Conta Supabase inexistente → implementação fail-closed até o dono criar.
- Range 206 em signed URL não garantido → portão de teste; plano B proxy
  no Worker.
- Limites Realtime/Edge Functions/SMTP não verificados → nada depende
  deles; conferir no dashboard.
- R2 exige método de pagamento → fora do R$ 0; só com decisão do dono.

## Depende do dono

1. Criar a conta e o projeto Supabase **Free, sem cartão** (se pedir
   cartão, parar e decidir antes).
2. Guardar a senha do banco; fornecer URL + publishable key e inserir a
   secret key como secret do Worker/Actions pelo canal seguro — nunca em
   chat/repo.
3. Criar o usuário de login do app; manter cadastro público desligado.
4. Aprovar merge deste PR e qualquer deploy (nada disso é automático).
5. Testar no iPhone real (login, play/seek/Range, lock screen) e dar o
   veredito.

## Próximo passo

Dono cria a conta (item 1) → aplicar migrações 0001–0003 → rodar o
checklist de validação real → só então ligar bibliotecas atrás de flag,
com rollback. O CORE segue no Durable Object o tempo todo.
