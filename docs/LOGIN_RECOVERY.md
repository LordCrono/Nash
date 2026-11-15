# Recuperação de acesso ao NASH

## Fluxo de recuperação implementado

A tela **Esqueci minha senha** solicita um código de oito dígitos para o e-mail fixo do proprietário configurado no Worker. O usuário não informa nem pode trocar o destinatário pelo formulário.

1. A interface chama `POST /api/password/recovery/request`.
2. O Worker gera um código aleatório, armazena somente o hash e define expiração de 10 minutos.
3. O Worker envia o código usando Resend.
4. O proprietário informa o código e a nova senha (mínimo de 12 caracteres) em `POST /api/password/recover`.
5. O Durable Object verifica expiração, tentativas e uso único; grava a senha com PBKDF2 e retorna uma sessão assinada.

O código não é retornado à interface nem gravado em texto puro. O endpoint limita solicitações e tentativas. A redefinição preserva conversas e memória.

## Configuração necessária no ambiente Cloudflare

A recuperação só funciona quando **todos** estes recursos estão configurados no mesmo ambiente (Preview ou produção) que serve a URL:

- `NASH_SESSION_SECRET`: secret aleatório forte, com pelo menos 32 caracteres.
- `NASH_MEMORY`: binding para o Durable Object `NashMemory` com storage SQLite.
- `LOGIN_RATE_LIMITER`: binding de rate limiting.
- `RESEND_API_KEY`: API key privada do Resend.
- `NASH_OWNER_EMAIL`: endereço fixo e verificado do proprietário.
- `NASH_FROM_EMAIL`: remetente em domínio verificado no Resend.

O domínio remetente precisa estar validado no painel Resend. Preview e produção possuem configurações separadas. Não coloque valores de secrets em Git, issues, logs ou no chat. Se algum requisito estiver ausente, a API retorna erro de configuração em vez de afirmar que enviou o código.

## Login após a redefinição

O Worker salva o novo hash de senha no Durable Object. A autenticação por senha consulta primeiro esse registro e, quando não existe, usa o secret legado `NASH_LOGIN_PASSWORD`. A sessão usa `NASH_SESSION_SECRET`; não o altere durante uma redefinição normal.

O fallback de código Neon Auth permanece separado do fluxo de recuperação de senha.

## Segurança e preservação dos dados

- Código com validade de 10 minutos e uso único.
- Hash do código armazenado, nunca o código em texto puro.
- Limite de tentativas no Durable Object e rate limiting no Worker.
- Senha armazenada com PBKDF2-HMAC-SHA-256 e salt aleatório.
- Destinatário fixo do proprietário; nenhum e-mail arbitrário aceito no pedido.
- Não apagar nem recriar o Durable Object `NASH_MEMORY`.
- Não compartilhar senha, código, API key ou qualquer secret.

## Validação pendente

A interface e as rotas estão conectadas no código, mas a operação ponta a ponta só pode ser confirmada depois que as seis configurações acima estiverem presentes no Preview e o domínio remetente estiver validado no Resend. A presença do botão não comprova entrega de e-mail.
