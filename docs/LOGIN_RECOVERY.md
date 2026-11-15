# Recuperação de acesso ao NASH

## Modelo de autenticação atual

O Worker autentica o usuário comparando a senha enviada em `POST /api/login` com o secret `NASH_LOGIN_PASSWORD`. A sessão é assinada separadamente com `NASH_SESSION_SECRET`.

Não existe, neste momento, provedor de e-mail verificado, cadastro de identidade ou canal independente de recuperação. Portanto, um formulário público que aceitasse apenas um e-mail ou uma nova senha permitiria tomada de conta e não deve ser implementado.

## Procedimento seguro para o proprietário

1. Acesse o painel oficial: https://dash.cloudflare.com/
2. Abra **Workers & Pages**.
3. Selecione o Worker e o ambiente exatos que servem a URL do NASH que você utiliza (Preview e produção podem ter secrets separados).
4. Abra **Settings → Variables and Secrets**.
5. Atualize o secret **`NASH_LOGIN_PASSWORD`** para uma senha nova e forte, com pelo menos 12 caracteres.
6. Salve a alteração e publique a nova versão caso o painel solicite.
7. Volte ao NASH e entre usando a nova senha.

## O que não alterar

- **Não altere `NASH_SESSION_SECRET`** como parte da troca normal da senha. Ele assina as sessões e sua rotação pode encerrar sessões ativas.
- Não apague nem recrie o Durable Object `NASH_MEMORY`.
- Não compartilhe o valor de nenhum secret no chat, em issues, commits ou logs.

A senha de login é uma configuração separada do armazenamento de conversas e memória. Atualizar `NASH_LOGIN_PASSWORD` não exige apagar os dados persistentes.

## Limitação conhecida e evolução segura

A tela de login apresenta este procedimento porque é o único caminho de recuperação atualmente sustentado pela arquitetura e pelo controle de identidade existente. Uma recuperação realmente autônoma exigirá primeiro configurar e verificar um canal independente do proprietário (por exemplo, e-mail verificado) ou um código de recuperação de alta entropia, armazenado como secret e provisionado fora do próprio fluxo de login. Só então deverá ser adicionada uma rota de redefinição com rate limiting, expiração, uso único, proteção contra enumeração e invalidação de sessões.

Até essa infraestrutura existir, o NASH não deve fingir que enviou um e-mail, gerar um link de reset não verificado ou aceitar uma nova senha sem comprovar a posse da conta.


## Login na versão unificada

A interface unificada apresenta a senha do proprietário como método principal e mantém o código de e-mail do Neon Auth como alternativa. O login por senha usa `POST /api/login`, valida a senha no armazenamento protegido ou no secret `NASH_LOGIN_PASSWORD`, e exige `NASH_SESSION_SECRET` e `LOGIN_RATE_LIMITER`. Esses secrets e bindings precisam existir no ambiente Preview que serve a URL testada; eles não são copiados automaticamente de outra branch ou deployment.

O fallback por e-mail usa o Neon Auth já configurado para o proprietário. A saída encerra tanto a sessão local do Worker quanto a sessão Neon. Nenhuma senha ou token deve ser commitado no repositório.
