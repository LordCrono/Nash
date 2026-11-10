# NASH GAME LAB — catálogo e packs

## Objetivo

Criar um catálogo único de jogos no NASH, com packs temáticos, busca, filtros e um player de navegador. A experiência é mobile-first e não exige instalar jogos no aparelho.

## Packs da primeira fase

### Browser Starter Pack

1. Street Session — jogo original do NASH, servido em `/arcade.html`.
2. Labyrinth — OpenGames, MIT.
3. Snake — OpenGames, MIT.
4. Memory — OpenGames, MIT.
5. Whac-A-Mole — OpenGames, MIT.
6. Flap — OpenGames, MIT.
7. Blocks — OpenGames, MIT.

Os seis jogos OpenGames são executados a partir do site do autor dentro de um iframe sob demanda. O teste de navegador confirmou que Snake renderiza dentro do iframe. Os demais links e interfaces foram verificados no catálogo do projeto, mas precisam de validação individual de jogabilidade no Preview do NASH.

Fonte e licença: https://opengames-dev.github.io/ e https://opengames-dev.github.io/source.html. O projeto informa que o código, desenhos e sons são MIT. A licença MIT permite redistribuição e modificação, desde que o aviso de copyright e a permissão sejam mantidos. Nesta primeira fase, o NASH não copia o código: carrega o jogo no domínio original.

### Retro Homebrew

Link externo para a coleção de navegador do FredyGames: https://fredygames.com/pt-br/platforms/browser/

O catálogo informa 85 jogos de navegador publicados pelos autores sob licenças livres e lista licenças por jogo. O NASH apenas encaminha o usuário ao catálogo original; não baixa nem redistribui ROMs ou jogos de terceiros nesta fase.

### Cloud Streaming

- GTA V — acesso via Game Bridge / Boosteroid; exige assinatura e cópia de PC compatível.
- Skate 3 — acesso via Game Bridge / Xbox Cloud Gaming; exige a assinatura e a licença indicadas pelo serviço.

Esses jogos não fazem parte de um pack de ROMs nem são executados pelo Worker. O NASH abre o serviço autorizado.

## Arquitetura

- Rota visitante: `/game-catalog.html`, sem carregar `App.js`, chat, memória ou APIs privadas.
- Dados do catálogo: lista estática em `public/game-catalog.js`, com ID, nome, gênero, plataforma, pack, tipo de execução, origem e licença.
- Busca por título/descrição/origem e filtro por gênero.
- Packs filtráveis: todos, Browser Starter e Cloud Streaming. Retro Homebrew abre a coleção externa.
- Player: carrega somente após o clique; o iframe começa em `about:blank` e é encerrado ao fechar a sessão.
- Segurança: somente a rota `/game-catalog.html` recebe uma CSP específica que permite frame de `https://opengames-dev.github.io`. As demais rotas continuam com a CSP padrão restritiva.
- O iframe é sandboxed, sem acesso a câmera, microfone ou geolocalização; gamepad, fullscreen e pointer lock são liberados para o jogo incorporado.
- PWA: a página e seus arquivos são pré-cacheados. O conteúdo externo dos jogos requer internet.

## Regras de licenciamento

- Não incluir ROMs comerciais, BIOS, ISOs, arquivos de jogos protegidos, cracks ou dumps não autorizados.
- Não presumir que "abandonware" significa domínio público.
- Para hospedar um jogo no próprio NASH, verificar a licença de código, arte, música, fontes e demais assets separadamente.
- Manter arquivo de licença, autoria, URL original e modificações por jogo.
- Se a licença ou permissão não for clara, listar apenas como link externo ou não incluir.
- Jogos comerciais ficam em serviços oficiais e exigem a licença/assinatura do usuário.

## Validação pendente

1. Executar o teste completo do Node em CI funcional; o job atual falhou antes dos steps e não produziu logs.
2. A CSP do catálogo e a incorporação dos jogos foram validadas no Preview; manter a permissão de iframe restrita ao domínio OpenGames e somente à rota do catálogo.
3. Os seis jogos foram abertos individualmente dentro do player do NASH e tiveram suas interfaces visuais confirmadas. Ainda faltam testes de jogabilidade com toque, teclado, gamepad, áudio e tela cheia.
4. O fechamento do player foi testado; busca, filtros e packs também passaram na inspeção de navegador.
5. Testar o cache PWA em instalação/atualização e confirmar o comportamento offline, deixando claro que os jogos externos exigem conexão.
6. Confirmar que os saves de cada jogo pertencem ao provedor; não declarar sincronização de saves pelo NASH.

## Critério de conclusão

O catálogo só será marcado como pronto após o Preview responder corretamente, os testes passarem e cada jogo listado como "jogável dentro do NASH" tiver sido testado individualmente. O catálogo pode mostrar títulos externos, mas deve identificar claramente quando um jogo abre fora do NASH.
