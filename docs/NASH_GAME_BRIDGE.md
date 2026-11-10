# NASH GAME BRIDGE — fase 1

## Objetivo

Oferecer uma entrada única no NASH para jogos licenciados executados por streaming, sem exigir que o usuário instale o jogo no celular ou no notebook fraco. O jogo continua executando no serviço de nuvem autorizado; o NASH não distribui arquivos protegidos nem tenta substituir o runtime do provedor.

## Evidências atuais

### Skate 3 / Xbox Cloud Gaming

- A página oficial brasileira do Xbox lista Skate 3 como jogável na nuvem com Xbox Game Pass Ultimate e informa que a compra/licença do jogo é obrigatória: https://www.xbox.com/pt-BR/play/games/skate-3/BNKDKQXMXRR2
- O Xbox Cloud Gaming oferece execução em navegadores compatíveis, incluindo dispositivos móveis: https://www.xbox.com/pt-BR/cloud-gaming
- Teste de navegador: a página do Skate 3 abriu diretamente, mas o navegador bloqueou sua incorporação em iframe a partir de uma origem externa. Não foi identificado um SDK público de incorporação que permita ao NASH hospedar a sessão.
- Decisão: abrir a página oficial do Xbox em uma nova aba. Não tentar remover ou contornar a proteção de enquadramento.

### GTA V / Boosteroid

- O catálogo independente Cloudbase lista GTA V no Boosteroid e informa suporte a cópias de PC das lojas Steam, Epic Games, Rockstar e Microsoft Store: https://cloudbase.gg/g/grand-theft-auto-v/
- A pesquisa de catálogo Cloudplay atualizada em setembro de 2026 também lista GTA V no Boosteroid e explica que o usuário precisa possuir a cópia de PC: https://cloudplay.now/guides/gta-5-geforce-now
- O Boosteroid informa que o serviço funciona em navegador e possui servidores locais no Brasil: https://boosteroid.com/blog/2025/01/31/boosteroid-launches-innovative-game-streaming-servers-in-brazil/
- Teste de navegador isolado: a tela de login/início do cliente web em https://cloud.boosteroid.com/ apareceu dentro de um iframe hospedado em uma página de teste externa. Isso confirma apenas que o provedor não bloqueou aquele carregamento; ainda não comprova a incorporação na origem real do NASH, autenticação, lançamento do GTA V, controles, áudio, vídeo ou saves.
- Uma segunda tentativa com atributos sandbox não pôde ser inspecionada de forma conclusiva pelo ambiente de automação. O comportamento com sandbox será validado no Preview do NASH.
- Decisão: carregar o cliente Boosteroid sob demanda, somente depois do clique do usuário, dentro de um iframe restrito ao domínio https://cloud.boosteroid.com/. Manter a abertura externa como fallback.

## Implementação nesta fase

- Rota visitante: `/game-bridge.html`, sem login do NASH e sem carregar `App.js`, chat, memória ou APIs privadas.
- GTA V: o botão solicita o carregamento do cliente web Boosteroid dentro do NASH. A autenticação é feita diretamente no provedor.
- Skate 3: link de nível superior para a página oficial Xbox Cloud, porque o iframe foi bloqueado.
- CSP: somente a rota `/game-bridge.html` recebe `frame-src https://cloud.boosteroid.com`. A política geral do NASH continua sem permitir frames externos.
- Permissions-Policy: concede gamepad, fullscreen, autoplay, pointer lock e encrypted media ao domínio Boosteroid apenas nesta rota. Câmera, microfone e geolocalização continuam bloqueados.
- O botão “Encerrar cliente” navega o iframe para `about:blank`, encerrando o quadro incorporado.
- O NASH não captura credenciais, não lê tokens de sessão, não faz proxy do stream e não sincroniza saves.

## Requisitos de acesso conhecidos

| Jogo | Serviço | Requisito conhecido |
|---|---|---|
| GTA V | Boosteroid | Assinatura Boosteroid + cópia de PC do jogo em loja compatível |
| Skate 3 | Xbox Cloud Gaming | Xbox Game Pass Ultimate + compra/licença de Skate 3 |

A disponibilidade e o catálogo podem mudar. Verificar a página do jogo e a região antes de qualquer compra ou assinatura.

## Portões de validação pendentes

1. Implantar o Preview isolado e confirmar que a CSP da rota permite apenas o frame Boosteroid.
2. Abrir `/game-bridge.html` no domínio real do Preview e confirmar que a tela inicial do Boosteroid aparece dentro do NASH.
3. Validar o login pelo próprio usuário, sem compartilhar senha no chat. Se cookies ou autenticação forem bloqueados em contexto incorporado, usar a abertura externa.
4. Entrar na conta do Boosteroid e confirmar que GTA V aparece no catálogo para a conta/região e para a loja vinculada.
5. Iniciar uma sessão real e testar vídeo, áudio, tela cheia, gamepad/teclado, estabilidade e encerramento.
6. Salvar progresso no jogo, sair, entrar novamente e confirmar a retomada pela conta do provedor.
7. Para Skate 3, confirmar que o link de nível superior abre o jogo na conta Xbox com a licença e assinatura exigidas.

## Critério de conclusão

A integração não será marcada como concluída apenas porque o iframe carrega. É necessário comprovar uma sessão de jogo real com controles, áudio/vídeo e persistência de progresso. O NASH não deve declarar que executa o jogo se apenas exibiu a tela de login do provedor.
