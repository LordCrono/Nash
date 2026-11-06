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

O projeto foi provisionado sem secrets no Worker. A URL pública do endpoint de autenticação é uma configuração de serviço, não uma credencial. Nenhuma senha, token de sessão ou chave de API está no repositório.

## Política de acesso

- Email/password está habilitado no provedor, mas novos cadastros estão desabilitados.
- O usuário proprietário `craftg131@gmail.com` foi criado no diretório do Neon Auth.
- O envio e a verificação de OTP usam os endpoints gerenciados `/email-otp/send-verification-otp` e `/email-otp/check-verification-otp`, com o propósito `sign-in`.
- O endereço do proprietário é fixado no servidor; o navegador não escolhe o destinatário.
- O Preview está na lista de origens confiáveis.
- A expiração de código é controlada pelo provedor. O NASH também impede reutilização de um mesmo código verificado para criar várias sessões.

## Sessões do NASH

O NASH emite um token aleatório opaco após o Neon Auth confirmar o OTP. O hash do token é armazenado no Durable Object `NASH_MEMORY`; o cookie `nash_session` é `HttpOnly`, `Secure` e `SameSite=Strict`. As rotas privadas validam o token consultando o Durable Object. O logout revoga o token armazenado. Nenhuma chave de assinatura precisa ser adicionada manualmente ao Worker.

## Validação pendente

- Publicar o Preview desta branch e validar as rotas de OTP.
- Confirmar a entrega real do código ao endereço proprietário.
- Confirmar autenticação com código, persistência da sessão após reload e logout.
- Confirmar que rotas privadas negam acesso sem sessão.
- Validar que memória, chats e arquivos existentes continuam acessíveis.

Não considerar o acesso recuperado até concluir os testes acima. Não fazer merge nem deploy de produção durante esta migração.
