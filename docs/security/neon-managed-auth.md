# Autenticação gerenciada do NASH

## Provisionamento

- Provedor: Neon Managed Better Auth.
- Projeto: `nash-auth`.
- Project ID: `steep-surf-99869192`.
- Branch: `main` (`br-wispy-sun-benhlvus`).
- Região: `aws-us-east-2`.
- Plano observado na conta: `free_v3`.
- Compute limitado a 0.25 CU máximo.
- Banco: `neondb`.
- Origem confiável do Preview atual: `https://fix-nash-password-recovery-route-wiring-v2-nash.craftg131.workers.dev`.

O projeto foi provisionado sem configurar variáveis secretas no Worker. A URL pública do endpoint de autenticação está em `src/neon-auth.js`; ela não é uma credencial. Nenhuma senha, token de sessão ou chave de API é armazenada no repositório.

## Política de acesso

- Email/password está habilitado no provedor, mas novos cadastros estão desabilitados.
- Magic link está habilitado com validade de 10 minutos e sem cadastro por link.
- O usuário proprietário `craftg131@gmail.com` foi criado no diretório do Neon Auth.
- O acesso por código OTP está sendo integrado ao frontend por meio dos endpoints gerenciados `/email-otp/send-verification-otp` e `/sign-in/email-otp`.
- O domínio do Preview foi adicionado à lista de origens confiáveis.
- A redefinição de senha revoga sessões anteriores.

## Integração no Worker

O Worker expõe o provedor em mesma origem sob `/api/auth/*`. O proxy encaminha cookies de sessão, remove o atributo Domain do cookie do host Neon e mantém `HttpOnly` e `Secure`, para que a sessão fique vinculada ao domínio do app. As rotas protegidas consultam `/get-session` no provedor gerenciado em vez de depender de `NASH_SESSION_SECRET`.

## Validação pendente

- Publicar o Preview desta branch e validar a rota proxy.
- Confirmar entrega real do OTP ao endereço proprietário.
- Confirmar autenticação com código, persistência da sessão após reload e logout.
- Confirmar que rotas privadas negam acesso sem sessão.
- Validar que memória, chats e arquivos existentes continuam acessíveis.

Não considerar o acesso recuperado até concluir os testes acima. Não fazer merge nem deploy de produção durante esta migração.
