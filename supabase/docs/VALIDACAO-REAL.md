# Checklist de validação real — projeto Supabase do Nash

Integração **não** se declara concluída por SDK instalado nem por teste
unitário. Cada item só fecha com evidência (resposta real, tela no
iPhone, log sem segredos). Estados: PASS / FAIL / BLOCKED / NOT RUN.

## Pré-requisitos (dono)

- [x] Conta Supabase criada no plano Free, **sem cartão**
- [x] Projeto Free criado, região sa-east-1 (São Paulo)
- [x] Cadastro público de Auth desligado; usuário do dono criado e confirmado
- [x] Senha do banco gerada e fora de chat/repo (redefinível no painel)
- [ ] Publishable key e URL configuradas no ambiente do app
- [ ] Secret key inserida **só** como secret do Worker/Actions pelo dono
      — sem isso, conexão backend real = **BLOCKED**

## Banco e RLS

- [x] Migrações 0001 → 0002 → 0003 aplicadas e verificadas por consulta
      (13 tabelas com RLS, 45 policies public, 4 storage, buckets privados)
- [ ] Migração 0004 (integridade cross-owner) aplicada no projeto real
      — **NOT RUN** (exige sessão no painel/credencial do dono)
- [ ] Script `tests/sql/0004_cross_owner_negative.sql` executado em
      ambiente de teste com os 11 casos PASS — **NOT RUN**
- [ ] Conexão REST com publishable key + JWT do dono responde
- [ ] Sem login (anon): leitura de `library_items`/`memories` negada
- [ ] Com outro usuário de teste: linhas do dono invisíveis (isolamento)
- [ ] Insert com `owner_id` de outro usuário é rejeitado pela RLS
- [ ] Vínculo cross-owner (mensagem em conversa alheia etc.) rejeitado
      pela FK composta, inclusive via secret key
- [ ] Persistência: inserir, reler em sessão nova, conferir valor
- [ ] Recuperação: export (`db dump`) gerado e restore testado fora do
      projeto principal (Free não tem backup automático)

## Storage e bibliotecas

- [x] Buckets `beats`/`fotos`/`studio` criados privados com tetos/MIME
- [ ] URL pública de objeto falha; upload autenticado no próprio prefixo
      funciona; em prefixo alheio, negado
- [ ] Arquivo acima do teto do bucket é rejeitado
- [ ] Signed URL expira no TTL (≤ 3600 s) e para de funcionar
- [ ] **Range 206 no iPhone real:** play, seek para o meio, lock screen/
      MediaSession com 1 MP3 de teste em bucket privado
      (se falhar: adotar proxy com Range no Worker antes de migrar beats)

## Auth e CORE

- [ ] Login do app com Supabase Auth no iPhone; sessão persiste
- [ ] Auth atual do Worker continua funcionando em paralelo (sem regressão)
- [ ] Espelho de memória atrás de flag: escrita no DO aparece no
      Postgres; leitura comparativa DO × Postgres confere
- [ ] Reinicialização: após restart do Worker/DO, memória recuperada e
      espelho consistente

## Limites e continuidade

- [ ] Heartbeat agendado ativo (Actions 2×/dia e/ou cron do Worker) e
      registrado em `heartbeat` com sink persistente — desenho pronto em
      `docs/INTEGRACAO-BACKEND.md`, **pendente de ativação**; prevenção de
      pausa não declarada até haver registro real recorrente
- [ ] Free Resource Manager alimentado com uso real do dashboard;
      alertas de 70%/90% conferidos contra os números oficiais
- [ ] Limites de Realtime/Edge Functions/SMTP conferidos no dashboard
      antes de qualquer dependência deles (Realtime segue `pending`)
- [ ] Comportamento com projeto pausado: app mostra erro tratável e o
      CORE segue operando no DO
