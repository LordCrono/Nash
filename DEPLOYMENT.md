# Conectar o NASH ao Cloudflare

Este guia configura somente o Preview da branch `feat/session-auth`. Ele não publica a versão de produção.

## 1. Criar um token Cloudflare restrito

1. Abra https://dash.cloudflare.com/profile/api-tokens
2. Escolha a opção para criar um token personalizado (custom token).
3. Na área de permissões do Developer Platform, selecione o produto **Workers** e a função **Editor**.
4. Em recursos/escopo, limite a permissão ao Worker existente **nash**, dentro da conta correta. Não escolha Admin e não conceda acesso a todos os Workers se a tela permitir selecionar apenas `nash`.
5. Crie o token, copie-o e guarde-o em local seguro. Ele será inserido diretamente no GitHub, nunca nesta conversa.

O Wrangler precisa de permissão de edição no Worker existente para criar/atualizar um Preview. Não estamos pedindo permissão para criar ou apagar Workers.

## 2. Cadastrar três GitHub Actions secrets

Abra https://github.com/LordCrono/Nash/settings/secrets/actions

Em **Repository secrets**, crie estes três itens, um de cada vez:

| Nome exato | Valor |
|---|---|
| `CLOUDFLARE_API_TOKEN` | O token criado no passo 1 |
| `CLOUDFLARE_ACCOUNT_ID` | `e9fe20dd8ca0860be1c0e3f0eb011cea` |
| `NASH_LOGIN_PASSWORD` | Uma senha nova e exclusiva, com pelo menos 12 caracteres |

Não envie o token nem a senha no chat, em comentários ou em commits.

O workflow gera sozinho `NASH_SESSION_SECRET` com um gerador criptográfico durante a publicação.

## 3. O que acontece depois

Quando os três secrets estiverem salvos, o próximo push na branch `feat/session-auth` ou uma execução manual do workflow:

1. instala as dependências;
2. executa os testes automatizados;
3. cria/atualiza o Preview `feat-session-auth` do Worker `nash`;
4. configura a senha e o segredo de sessão somente nesse Preview.

O endereço do Preview será informado pelo Wrangler no registro da execução do GitHub Actions. O formato esperado é `https://feat-session-auth-nash.<subdominio>.workers.dev`; o subdomínio exato só pode ser confirmado depois da publicação.

## Segurança

- Não usar o token Global API Key.
- Não cadastrar credenciais em variáveis de build do Cloudflare.
- Não publicar em produção.
- Se um token for exposto, revogue-o no Cloudflare e crie outro.
