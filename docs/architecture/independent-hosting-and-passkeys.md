# NASH — Plataforma independente e autenticação por passkey

**Status:** proposta técnica em preparação; não é uma migração concluída.  
**Branch:** `feat/nash-independent-hosting-passkeys`  
**Ponto de partida:** Preview da PR #94, commit `0ef5a0c6`.

## Objetivo do produto

- Abrir o NASH no celular e no computador sem digitar senha.
- Usar passkey/WebAuthn do dispositivo (Face ID, Touch ID, Windows Hello ou PIN do autenticador).
- Remover a dependência operacional da Cloudflare.
- Preservar conversas, memória, arquivos, filas e configurações migráveis.
- Não deixar o app publicamente aberto: passwordless não significa autenticação desativada.

## Diagnóstico confirmado

O Preview atual carrega, mas mostra somente login por senha. A tela também expõe instruções administrativas de recuperação que mandam o usuário ao painel Cloudflare e citam secrets de Workers. O host atual é um subdomínio `.workers.dev`. A tela pública não atende ao requisito de independência.

A PR #94 implementa um fluxo de recuperação dependente de `NASH_RECOVERY_CODE` e `NASH_RECOVERY_VERSION`; isso não entrega autenticação por passkey nem remove Cloudflare.

## Arquitetura-alvo a validar

| Camada | Opção candidata | Responsabilidade |
|---|---|---|
| Frontend/PWA | Netlify Static Site (plano gratuito) | Interface e instalação PWA |
| Identidade | Supabase Auth com passkeys/WebAuthn | Cadastro inicial controlado, registro e login biométrico |
| Dados | Supabase Postgres | Conversas, memória, tarefas, metadados e sessões |
| Arquivos | Supabase Storage | Uploads, imagens, exports e mídia |
| Backend | Supabase Edge Functions ou API independente | Operações autenticadas e regras do NASH |
| Código e CI | GitHub Actions | Testes, builds e deploy |

Esta combinação é uma hipótese de migração, não uma afirmação de que todos os recursos já foram configurados. Supabase documenta passkeys como recurso **experimental**, exige opt-in no cliente e um RP ID/origin HTTPS estável. O primeiro registro de passkey requer uma conta confirmada e autenticada; por isso, a inicialização deve usar um link mágico de uso único ou bootstrap equivalente, seguido do cadastro de passkey. Depois, o acesso normal pode ser biométrico, sem senha digitada.

## Regras de segurança

1. Não remover a autenticação nem publicar um segredo compartilhado no frontend.
2. Não colocar chaves de serviço, tokens administrativos ou credenciais no JavaScript público.
3. Passkeys vinculadas a um RP ID estável; não trocar domínio depois do cadastro sem plano de recadastramento.
4. Proteger endpoints por sessão validada e autorização no servidor.
5. Remover da página pública instruções operacionais de Cloudflare e qualquer link administrativo.
6. Não alterar nem apagar dados da instalação atual durante a preparação.
7. Não migrar nem excluir o ambiente atual até que exportação, importação, integridade e login tenham sido testados no novo ambiente.

## Plano de execução e critérios de aceite

### Fase 1 — Inventário e segurança
- Mapear rotas, bindings, Durable Objects, chaves e formatos de dados.
- Identificar todos os endpoints de backup/restore e garantir que hashes, tokens e secrets não sejam exportados.
- Remover da UI pública instruções administrativas e referências de recuperação via Cloudflare.
- Documentar os dados que precisam ser migrados.

**Aceite:** inventário revisado; tela pública sem instruções administrativas; nenhum dado alterado.

### Fase 2 — Identidade passwordless
- Integrar Supabase Auth com passkeys habilitadas explicitamente.
- Implementar onboarding inicial por link mágico de uso único, sem senha.
- Adicionar cadastro de passkey e login por passkey.
- Manter recuperação segura por canal de confirmação; nunca criar acesso anônimo aberto.

**Aceite:** registro inicial, login e logout testados em desktop e iPhone; passkey recusada corretamente em dispositivo não cadastrado; sessões revogáveis.

### Fase 3 — Backend e persistência
- Criar schema Postgres com isolamento por proprietário/usuário.
- Migrar APIs do Worker para funções/API independentes do Cloudflare.
- Mover arquivos para storage independente.
- Implementar migração idempotente com contagem e checksum; manter export original intacto.

**Aceite:** conversas, memória, tarefas e arquivos importados e comparados; operações CRUD e permissões testadas.

### Fase 4 — Hospedagem e corte
- Publicar Preview em domínio HTTPS estável fora da Cloudflare.
- Validar PWA, login por passkey, endpoints, armazenamento e limites gratuitos.
- Fazer corte somente depois de aprovação explícita e backup verificado.

**Aceite:** URL independente funcionando; login biométrico real; nenhum request/runtime crítico para `workers.dev` ou Cloudflare; plano de rollback testado.

## Limitações e riscos conhecidos

- Passkeys do Supabase estão documentadas como experimentais; a API pode mudar.
- Netlify/Supabase exigem contas e configuração de projeto; nenhuma conta foi criada ou alterada nesta etapa.
- Planos gratuitos têm quotas e políticas de suspensão/limites que precisam ser verificadas antes do uso contínuo.
- Não há domínio próprio confirmado; o RP ID deve ser escolhido e estabilizado antes de cadastrar passkeys.
- O conector GitHub conseguiu ler a PR, mas as leituras diretas de conteúdo do repositório retornaram 404 nesta sessão. Não fazer alterações de runtime às cegas; recuperar acesso de leitura aos arquivos antes de codificar a migração.

## Referências técnicas

- Supabase Passkeys: https://supabase.com/docs/guides/auth/passkeys
- Supabase JavaScript signInWithPasskey: https://supabase.com/docs/reference/javascript/auth-signinwithpasskey
- Netlify deploys: https://docs.netlify.com/
- Render free-tier caveat (not selected as primary because free web services sleep and local files are ephemeral): https://render.com/docs/free
