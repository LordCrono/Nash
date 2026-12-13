# Auditoria da arquitetura atual — NASH (para a integração Supabase)

**Data:** 2026-12-13 · **Método:** leitura do código real via API do GitHub
(`main` = PWA 2.0.1; linhagem do Worker em `fix/flaky-date-test-daily-cap`
@ `16591b9b`, a mesma deployada no preview fechado). Nenhum código do repo
foi executado nesta auditoria; nenhum dado pessoal é reproduzido aqui.

## O que existe hoje

### `main` (GitHub Pages, repo público) — PWA 2.0.1
- 43 arquivos, sem `src/`, sem testes, sem Worker. HTML/CSS/JS estático
  (`App.js`, `nash-agent.js`, `nash-router.js`, `nash-mission.js`).
- Persistência: **localStorage do navegador** (chaves de provedores em
  `nash:key:<provedor>`, estado do agente). Sem banco, sem auth de servidor.
- `nash-config.example.js` já segue a regra certa: exemplo sem valores reais,
  chave digitada na interface e guardada só no navegador.
- Workflows: `nash-preview.yml` (deploy de preview em branches específicas),
  `nash-evolve.yml`.

### Linhagem do Worker (CORE deployado no preview fechado)
- `wrangler.jsonc`: Worker `nash`, assets de `./public`, binding Workers AI,
  **Durable Object `NASH_MEMORY` (classe `NashMemory`) com storage `sqlite`**,
  rate limiter de login (5/min). **Sem binding R2, sem KV, sem D1** no
  arquivo atual.
- `src/memory.js` (o DO): fonte operacional de verdade hoje — memória do
  dono, notas, memória do CORE (teto 200 entradas / 256 KB), conversas
  arquivadas e chats indexados, jobs duráveis com máquina de estados
  (queued→running→checkpointed→…→completed/failed/cancelled), schedules,
  notificações, ledger de trabalho, leases de ferramentas, backup/restore
  (formato `nash-backup` v1, teto 1,5 MB), senha do dono. Tudo em chaves
  `nash:*:v1` dentro do DO.
- Auth atual: sessão própria do Worker (cookie `nash_session`, TTL 8 h) +
  senha do dono guardada no DO + rate limit. Fail-closed verificado ao vivo
  (anônimo recebe 401 em sessão/memória/comando).
- **Neon:** `src/neon-auth.js` verifica JWT do Neon Auth via JWKS (EdDSA),
  com e-mail e UUID do dono **hardcoded no código** (repo público — risco
  conhecido; não copiar para arquivos novos). É auth, não banco em uso pelo
  CORE: nenhuma query Postgres/Neon encontrada no caminho operacional.
- **R2:** `src/assets.js` implementa helpers de assets sobre um binding R2
  (`putAsset`/`readAsset`/…), e `src/core/storage-provider.js` os adapta ao
  contrato de Storage Provider — mas o `wrangler.jsonc` atual **não declara
  binding R2**, e os helpers retornam 503 "armazenamento R2 não conectado"
  sem bucket. Ou seja: código pronto, serviço não conectado (e ativar R2
  exige método de pagamento — fora do R$ 0, ver plano).
- **SQLite:** só como backend de storage do Durable Object. Sem SQLite
  local/arquivo no repo.
- Contratos existentes reaproveitáveis: `src/core/memory-provider.js`
  (get/put/delete/list; implementações em memória, KV e DO) e
  `src/core/storage-provider.js` (put/get/list/delete de assets).
  `src/checkpoints.js` compacta checkpoints e mascara chaves sensíveis.
- Testes: suíte `node --test` extensa na linhagem do Worker (1122 testes
  verdes no PR #247). `main` não tem testes.

## Duplicações, dependências e riscos

1. **Duas superfícies, dois estados:** PWA em `main` (localStorage) e CORE
   na linhagem do Worker (DO) não compartilham persistência. Bibliotecas de
   beats/fotos validadas localmente não estão em nenhum dos dois.
2. **Auth dupla em potencial:** sessão própria do Worker + Neon Auth
   (verificação de JWT). Adicionar Supabase Auth como terceira sem plano de
   convergência viraria bagunça — por isso o desenho mantém a auth do
   Worker e usa o Supabase Auth primeiro só para RLS das bibliotecas.
3. **Identidade hardcoded** em `src/neon-auth.js` (e-mail/UUID do dono em
   repo público). A integração nova não repete o padrão: identidade vem de
   `auth.uid()` e configuração de ambiente.
4. **R2 fantasma:** código de assets sem binding — risco de alguém ativar
   R2 (com cartão) só para "ligar" o que já existe. O Supabase Storage
   cobre o papel sem método de pagamento.
5. **Fonte única frágil:** memória/conversas/jobs vivem num único DO, sem
   espelho consultável nem backup externo automático além do export manual.
6. **Sem monitoramento de cotas** de nenhum serviço gratuito hoje.

## Conclusão da auditoria

Nada existente precisa ser substituído agora. O Supabase entra como camada
nova e reversível: (1) Storage privado + metadados das bibliotecas,
(2) Auth para RLS, (3) Postgres como **espelho consultável** da memória do
CORE — o DO continua fonte operacional até prova de restart/consistência e
decisão específica do dono. A abstração nova (`src/provider-abstraction.js`
deste módulo) segue o espírito dos contratos já existentes no CORE, sem
duplicar os providers de memória/storage de lá.
