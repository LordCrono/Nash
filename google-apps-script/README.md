# NASH — serviço gratuito de e-mail para recuperação

Este Apps Script é apenas o **transportador de e-mail**. Ele não autentica usuários nem redefine senhas. O Worker NASH ainda precisa gerar, armazenar com segurança, expirar e validar o código antes de permitir qualquer redefinição.

## Configuração (uma única vez)

1. Entre em https://script.google.com/ com a conta Google que receberá os códigos.
2. Crie um projeto e substitua o conteúdo de `Code.gs` por este arquivo.
3. Em **Configurações do projeto → Propriedades do script**, adicione:
   - `NASH_MAILER_SECRET`: segredo aleatório com pelo menos 32 caracteres. Gere e guarde você mesmo; não o envie no chat.
   - `NASH_RECOVERY_EMAIL`: seu endereço de recuperação.
4. Clique em **Implantar → Nova implantação → Aplicativo da Web**.
5. **Executar como:** Eu. **Quem pode acessar:** Qualquer pessoa. O endpoint precisa ser público para o Worker chamá-lo; cada POST é autenticado pelo segredo acima.
6. Autorize o envio de e-mail e conclua a implantação.
7. Guarde a URL terminada em `/exec`. Ela será configurada no Worker como `NASH_RECOVERY_EMAIL_URL`; o segredo será configurado como `NASH_RECOVERY_EMAIL_SECRET`. Não cole nenhum dos dois no código público.

## Contrato HTTP

POST JSON: `{"secret":"...","code":"123456"}`

Resposta de sucesso: `{"ok":true}`. O destinatário não é aceito no corpo: é fixado na propriedade `NASH_RECOVERY_EMAIL`. Há limite local de 3 envios por janela de 10 minutos.

## Segurança e limites

- O código recebido deve ser gerado e validado pelo Worker, ser de uso único e expirar em 15 minutos.
- O Worker também precisa aplicar rate limit por IP/conta e respostas genéricas contra enumeração.
- Nunca registre o segredo ou o código nos logs.
- O Apps Script usa a cota gratuita da conta Google; cotas podem mudar. Este script não contorna limites do Google.
- Não use este transportador como prova de que o fluxo de recuperação completo está pronto. Faça primeiro um teste controlado de entrega e, depois, testes de expiração, reutilização e tentativas inválidas.
