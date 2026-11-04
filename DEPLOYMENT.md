# Conectar o NASH ao Cloudflare

Este guia configura somente o Preview da branch `feat/session-auth`. Ele não publica a versão de produção.

## 1. Criar um token Cloudflare restrito

1. Abra o painel da conta Cloudflare e entre em **Manage Account → Account API Tokens**. A documentação oficial explica que tokens de conta são a opção adequada para integrações duráveis de CI/CD: https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/
2. Selecione **Create Token** e escolha a configuração personalizada de permissões.
3. Adicione **Workers → Editor**.
4. No escopo de recursos, selecione somente o Worker existente **nash**, dentro da conta correta. Não escolha Admin nem o escopo de todos os Workers.
5. Crie o token, copie-o e guarde-o em local seguro. Ele será inserido diretamente no GitHub, nunca nesta conversa.

O Wrangler requer um token de conta para aplicar permissões granulares. A função Editor permite atualizar um Worker existente, mas não criar ou apagar Workers. Se a opção **Account API Tokens** não aparecer ou a Cloudflare negar a criação, pare e me avise; não use a Global API Key nem amplie permissões por conta própria. Referência: https://developers.cloudflare.com/workers/authorization/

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

## 3. Habilitar os motores externos (opcional)\n\nNo mesmo painel de GitHub Actions secrets, você pode adicionar as chaves oficiais que criar nos respectivos consoles:\n\n- `OPENAI_API_KEY` — OpenAI API.\n- `ANTHROPIC_API_KEY` — Claude API.\n- `GEMINI_API_KEY` — Gemini API.\n\nCadastre somente as chaves dos provedores que deseja habilitar. Elas serão enviadas diretamente ao Preview como secrets do Worker; nunca as coloque no código nem no chat. O NASH não usa credenciais de assinatura ChatGPT, Claude ou Gemini: são necessárias chaves de API separadas, sujeitas a faturamento, cotas e termos de cada fornecedor.\n\nOs modelos padrão podem ser substituídos por variáveis de ambiente `NASH_OPENAI_MODEL`, `NASH_CLAUDE_MODEL` e `NASH_GEMINI_MODEL` no Worker. A disponibilidade de cada modelo depende da conta e do fornecedor.\n\n## 4. O que acontece depois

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
