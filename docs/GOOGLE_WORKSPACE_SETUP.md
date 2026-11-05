# Conexão Google Workspace (Gmail e Drive)

O NASH implementa OAuth 2.0 com estado assinado, cookie SameSite=Lax de curta duração, troca de código server-side, refresh token criptografado com AES-GCM e armazenamento privado no Durable Object.

## Permissões solicitadas

A primeira versão é estritamente somente leitura:
- `openid` e `email`
- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/drive.readonly`

O NASH não envia, apaga ou modifica e-mails e não altera arquivos do Drive. Escrita exige uma etapa futura com novos scopes e consentimento explícito.

## Configuração Google Cloud

1. Crie ou selecione um projeto no Google Cloud Console.
2. Ative **Gmail API** e **Google Drive API**.
3. Configure a tela de consentimento OAuth e adicione a conta proprietária como test user enquanto o app estiver em teste.
4. Crie um OAuth Client ID do tipo **Web application**.
5. Adicione como Authorized redirect URI o endereço exato:
   `https://SEU_HOST_NASH/api/google/oauth/callback`
6. Configure no Worker Preview os secrets:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` (deve corresponder exatamente ao endereço acima)
7. Mantenha o binding `NASH_MEMORY` conectado e os secrets de sessão NASH configurados.
8. Abra o NASH, entre em **Gmail e Drive** e toque em **Conectar conta Google**. Revise e aceite os scopes.

Para URL de Preview temporária, o redirect URI autorizado precisa corresponder exatamente ao host do Preview usado no teste. Um domínio fixo próprio é preferível.

## Rotas

- `POST /api/google/oauth/start`: inicia o fluxo e cria state assinado.
- `GET /api/google/oauth/callback`: valida cookie/state, troca o código e salva o refresh token criptografado.
- `GET /api/google/status`: retorna apenas configuração e estado de conexão.
- `GET /api/google/gmail?q=...`: pesquisa mensagens e retorna metadados/snippets.
- `GET /api/google/drive?q=...`: pesquisa arquivos e metadados.
- `POST /api/google/disconnect`: apaga a credencial armazenada.

## Segurança e limitações

- Client secret e refresh token nunca são enviados ao frontend.
- Refresh token é criptografado com AES-GCM derivado de `NASH_SESSION_SECRET` antes de persistir no Durable Object.
- O callback usa state HMAC com expiração e cookie HttpOnly/Secure/SameSite=Lax.
- A primeira versão só possui escopos de leitura.
- Revogação no Google Account continua disponível ao proprietário; desconectar no NASH apaga o token local, mas não revoga o consentimento no Google.
- A conexão real só pode ser aprovada depois de concluir o consentimento com um projeto Google Cloud válido e testar Gmail/Drive no Preview.
