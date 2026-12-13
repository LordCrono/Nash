# Checklist de validação real — quando a conta Supabase existir

Nada aqui foi executado ainda: não há conta. Integração **não** se declara
concluída por SDK instalado nem por teste unitário. Cada item só fecha com
evidência (resposta real, tela no iPhone, log sem segredos).

## Pré-requisitos (dono)
- [ ] Conta Supabase criada no plano Free, **sem cartão** (se pedir, parar)
- [ ] Projeto Free criado, região próxima do Brasil
- [ ] Cadastro público de Auth desligado; usuário do dono criado
- [ ] Senha do banco guardada pelo dono fora de chat/repo
- [ ] Publishable key e URL configuradas; secret key só como secret do
      Worker/Actions, inserida pelo dono pelo canal seguro

## Banco e RLS
- [ ] Migrações 0001 → 0002 → 0003 aplicadas sem erro
- [ ] Conexão REST com publishable key + JWT do dono responde
- [ ] Sem login (anon): leitura de `library_items`/`memories` negada
- [ ] Com outro usuário de teste: linhas do dono invisíveis (isolamento)
- [ ] Insert com `owner_id` de outro usuário é rejeitado pela RLS
- [ ] Persistência: inserir, reler em sessão nova, conferir valor
- [ ] Recuperação: export (`db dump`) gerado e restore testado fora do
      projeto principal

## Storage e bibliotecas
- [ ] Buckets `beats`/`fotos`/`studio` privados (URL pública falha)
- [ ] Upload autenticado no próprio prefixo funciona; em prefixo alheio, negado
- [ ] Arquivo acima do teto do bucket é rejeitado
- [ ] Signed URL expira no TTL e para de funcionar
- [ ] **Range 206 no iPhone real:** play, seek para o meio, lock screen/
      MediaSession com 1 MP3 de teste em bucket privado
      (se falhar: adotar proxy com Range no Worker antes de migrar beats)

## Auth e CORE
- [ ] Login do app com Supabase Auth no iPhone; sessão persiste
- [ ] Auth atual do Worker continua funcionando em paralelo (sem regressão)
- [ ] Espelho de memória: escrita no DO aparece no Postgres; leitura
      comparativa DO × Postgres confere
- [ ] Reinicialização: após restart do Worker/DO, memória recuperada e
      espelho consistente

## Limites e continuidade
- [ ] Heartbeat agendado rodando (Actions e/ou cron do Worker) e
      registrado em `heartbeat`
- [ ] Free Resource Manager alimentado com uso real do dashboard;
      alertas de 70%/90% conferidos contra os números oficiais
- [ ] Limites de Realtime/Edge Functions/SMTP conferidos no dashboard
      antes de qualquer dependência deles
- [ ] Comportamento com projeto pausado: app mostra erro tratável e o
      CORE segue operando no DO
