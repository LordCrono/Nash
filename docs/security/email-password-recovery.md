# Recuperação de senha por e-mail

O fluxo de recuperação do proprietário usa um código aleatório de 8 dígitos, válido por 10 minutos, com no máximo 5 tentativas e uso único. O código é armazenado apenas como hash no Durable Object; a senha nova é derivada com PBKDF2-SHA-256. A redefinição não altera registros de conversas, memória, arquivos ou tarefas.

## Configuração do ambiente

O Worker precisa receber estes valores como secrets/variáveis de ambiente, tanto no Preview quanto em produção:

- `RESEND_API_KEY`: chave de API do Resend, armazenada como secret.
- `NASH_OWNER_EMAIL`: endereço verificado do proprietário que receberá os códigos.
- `NASH_FROM_EMAIL`: remetente autorizado/verificado no domínio configurado no Resend.
- `NASH_SESSION_SECRET`: segredo de sessão já existente (mínimo de 32 caracteres).

O envio é feito pela API HTTPS do Resend. O domínio do remetente deve estar verificado no Resend antes de testar o envio. Não colocar chaves, códigos ou senhas no repositório, no frontend ou em logs.

## Rotas

- `POST /api/password/recovery/request`: gera e envia o código ao endereço de proprietário configurado no servidor.
- `POST /api/password/recover`: valida o código, troca a senha e cria uma sessão autenticada.

A solicitação não recebe endereço de e-mail do navegador: o destino é sempre `NASH_OWNER_EMAIL`, configurado no servidor. A API valida origem, aplica rate limit, limita tentativas no Durable Object e nunca retorna o código ao cliente.

## Estado de implantação

O código-fonte e a interface podem ser preparados sem alterar o Preview publicado. O fluxo só funciona depois que os três valores do serviço de e-mail e o endereço do proprietário forem provisionados no ambiente Worker correto. A configuração de Preview e produção é separada. Não fazer deploy de produção como parte deste procedimento.
