# Acesso e recuperação do NASH

## Login principal: Neon Auth por e-mail

A tela atual do NASH usa autenticação sem senha por código de uso único (OTP), fornecida pelo Neon Auth:

1. O navegador solicita o código em `POST /api/auth/email-otp/send-verification-otp`.
2. O Worker aceita somente o endereço de proprietário configurado no código e aplica o binding `LOGIN_RATE_LIMITER`.
3. O navegador envia o código em `POST /api/auth/sign-in/email-otp`.
4. O cliente recupera a sessão por `GET /api/auth/token` e anexa o token Bearer às chamadas protegidas do NASH.
5. O Worker valida assinatura EdDSA, emissor, audiência, proprietário e expiração usando o JWKS público do Neon Auth.

O cliente `public/neon-auth.js` é carregado antes de `public/App.js`. Ele mantém o token apenas em memória do navegador e não o grava no armazenamento local.

### O que o health check significa

- `authConfigured`: endpoint Neon Auth estático válido e binding `LOGIN_RATE_LIMITER.limit` disponível.
- `memoryConfigured`: binding Durable Object de memória disponível; é uma dependência separada da autenticação.
- `neonAuthEndpointConfigured` não significa que a entrega de e-mail foi testada. O envio real de OTP e o login só podem ser comprovados com uma operação autorizada do proprietário.

Um GET em `/api/auth/token` sem sessão deve retornar 401. Um GET na rota de envio OTP deve retornar 405; esse teste confirma apenas o método permitido e não envia código.

## Recuperação legada por senha (não integrada à tela atual)

O repositório ainda contém as rotas legadas `POST /api/password/recovery/request` e `POST /api/password/recover`. Elas usam Resend para enviar um código de oito dígitos, guardam apenas o hash no Durable Object, limitam tentativas e expiram o código em dez minutos.

Essas rotas exigem `NASH_SESSION_SECRET`, `NASH_MEMORY`, `LOGIN_RATE_LIMITER`, `RESEND_API_KEY`, `NASH_OWNER_EMAIL` e `NASH_FROM_EMAIL`. O script `public/password-recovery.js` existe no repositório, mas não é carregado por `public/index.html` e não há formulário de recuperação na interface atual; a recuperação legada não está conectada à interface atual. Portanto, esse fluxo não deve ser anunciado como disponível ao usuário.

A recuperação legada grava uma senha no armazenamento do NASH; ela **não redefine a identidade Neon Auth** e não substitui o OTP usado pela tela atual. `NASH_LOGIN_PASSWORD` é apenas fallback do login legado quando ainda não existe um registro de senha no Durable Object. `NASH_SESSION_SECRET` assina cookies legados e participa do hash do código de recuperação; não o rotacione como tentativa de corrigir o Neon Auth.

## Se o proprietário não consegue receber o OTP

A interface atual não oferece um segundo canal de recuperação para a identidade Neon Auth. É necessário recuperar o acesso ao e-mail de proprietário cadastrado ou autorizar explicitamente a configuração de outro canal verificado. Não tente redefinir a senha legada esperando que isso altere a conta Neon Auth.

Nenhum código OTP deve ser enviado, nenhuma conta deve ser acessada e nenhum dado deve ser alterado sem autorização operacional específica do proprietário. Nunca compartilhe senhas, tokens ou secrets no chat, em issues ou em logs.
