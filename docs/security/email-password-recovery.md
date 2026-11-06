# Acesso do proprietário ao NASH por código de e-mail

O Preview do NASH usa Neon Managed Auth (Better Auth) para autenticar o proprietário sem senha administrativa local e sem depender de um provedor Resend configurado no Worker.

## Identidade e restrição de acesso

- O único endereço autorizado para solicitar OTP é o e-mail do proprietário já cadastrado no Neon Auth.
- A criação pública de contas permanece desabilitada.
- O Worker aceita somente JWTs EdDSA cuja assinatura seja válida no JWKS do projeto Neon.
- O emissor é validado contra a origem HTTPS do Neon Auth (não o caminho completo `/neondb/auth`); a audiência aceita a origem configurada ou o valor vazio emitido pelo serviço, além de validar validade e o identificador imutável do proprietário.
- As rotas de autenticação são limitadas a envio de OTP, verificação de OTP, obtenção de JWT e encerramento de sessão.
- O proxy encaminha cookies do Neon Auth em uma sessão same-origin, removendo o atributo Domain do host de autenticação para que o navegador os associe ao domínio do NASH.

## Fluxo de acesso

1. O proprietário informa o e-mail cadastrado.
2. O NASH solicita um OTP de entrada ao Neon Auth.
3. O proprietário informa o código recebido por e-mail.
4. O Neon Auth valida o código e emite uma sessão.
5. O navegador obtém um JWT curto por `/api/auth/token` e o envia como Bearer nas chamadas protegidas.
6. O Worker valida localmente o JWT usando o JWKS Ed25519 do Neon Auth.

Os códigos e sessões são gerenciados pelo Neon Auth. O NASH não armazena OTP em seu próprio banco nem envia códigos diretamente ao navegador. O teste administrativo de envio de e-mail não é suportado pelo provedor SMTP compartilhado; isso não substitui o teste real do endpoint OTP de entrada, que permanece obrigatório no Preview.

## Preservação e compatibilidade

- A migração de autenticação não apaga conversas, memória, arquivos ou tarefas no Durable Object.
- O antigo login por senha e a recuperação via Resend permanecem desativados quando `NASH_SESSION_SECRET` não está configurado.
- O logout encerra a sessão Neon Auth e limpa o token mantido em memória pelo navegador.
- JWTs já emitidos podem permanecer válidos até sua expiração curta; logout limpa a sessão do navegador, mas não revoga instantaneamente um JWT já copiado.

## Validação obrigatória antes de considerar concluído

- CI executou os testes em runner real.
- O Preview carrega o formulário de OTP.
- O Neon Auth envia o código ao endereço autorizado.
- O código correto autentica o proprietário; código incorreto/expirado é recusado.
- O token do proprietário é aceito pelo Worker.
- Um token de outro usuário, token adulterado ou requisição sem autenticação é recusado.
- O logout encerra a sessão e a memória/conversas permanecem intactas.

Não inserir senhas, OTPs ou chaves privadas no repositório, no frontend ou em logs.
