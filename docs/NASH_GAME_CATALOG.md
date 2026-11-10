# NASH GAME CATALOG

## Objetivo

Manter um catálogo único de jogos individuais, projetos de desenvolvedores independentes, ports comunitários, kits multi-jogos e serviços de cloud gaming. A ficha de cada item deve informar origem, modo de execução, requisitos e estado real da validação.

## Regras do catálogo

- **Jogável no NASH:** executa em rota própria do NASH e passou pelos testes correspondentes.
- **Port web experimental:** o código roda no navegador, mas pode depender de arquivos originais do usuário e ainda pode ter limitações de áudio, multiplayer ou saves.
- **Cloud gaming:** o jogo é executado por serviço licenciado de terceiros. O NASH apenas abre o provedor; não recebe credenciais nem afirma controlar a transmissão.
- **Pack externo:** coleção de um terceiro. Só poderá ser hospedada, copiada ou incorporada depois da confirmação da licença e das permissões de redistribuição/embedding.
- **Planejado:** item de interesse que ainda não possui runtime conectado. Não deve ter botão de jogar que simule execução.

## Títulos iniciais

### Street Session

- Jogo original do NASH.
- Abre na rota /arcade.html.
- Já possui controles de teclado/toque, pausa e checkpoint local.
- A persistência atual é local ao navegador/aparelho; não há sincronização de nuvem.

### GeneralsX Web — Zero Hour

- Port comunitário em WebAssembly, baseado no projeto GeneralsX.
- Página do runtime: https://generals.wasm.ltd/
- Código do port: https://github.com/meerzulee/GeneralsXWeb
- A página de runtime foi testada dentro de um iframe no navegador e a tela inicial apareceu sem bloqueio de frame. Uma segunda prova repetiu o teste com sandbox e permissões de WebGPU/gamepad; a tela inicial continuou carregando.
- **Limite da validação:** somente a tela inicial e os controles da página foram observados. Uma partida completa, carregamento de arquivos do jogo, áudio, controles e saves ainda não foram validados.
- O projeto informa que exige os arquivos originais de uma cópia legítima do jogo; os arquivos protegidos não são incluídos nem distribuídos.
- O port é experimental. A documentação do projeto relata limitações em áudio, multiplayer e salvamentos.
- O catálogo carrega o runtime apenas depois de um clique, em iframe cross-origin. A CSP do Worker permite https://generals.wasm.ltd somente na rota /games-catalog.html; a política global permanece restritiva.

### GTA V e Skate 3

- Continuam no NASH GAME BRIDGE.
- GTA V: serviço Boosteroid, com cópia de PC compatível e assinatura exigidas.
- Skate 3: Xbox Cloud Gaming; abre em página própria porque o Xbox bloqueou iframe nos testes.
- O NASH não hospeda os jogos, não captura credenciais e não sincroniza os saves dos provedores.

### Black Myth: Wukong

- Mantido como alvo prioritário da arquitetura de navegador/controle, conforme o planejamento anterior.
- Ainda não há runtime autorizado conectado ao NASH.
- A ficha é de planejamento; não existe ação de jogar até a execução ser validada.

## Packs e coleções

### NASH Browser Pack 01

- Coleção de curadoria NASH.
- Street Session (jogável) + GeneralsX Web (experimental).
- Não representa redistribuição de arquivos dos terceiros.

### Arcade Starter Kit — 3 HTML5 Games

- Página do criador: https://nullkornett.itch.io/arcade-starter-kit
- Títulos: Dash Runner, Neon Arena e Brick Storm.
- A página informa demos jogáveis no navegador e kit-fonte comercial separado.
- A página informa licença MIT para o código e sons royalty-free, mas proíbe revender ou redistribuir o kit como está.
- O NASH lista o pack como referência externa; não copia nem hospeda os arquivos.

### Complete Collection — 12 Games

- Página do criador: https://cyberlab.itch.io/complete-collection
- Títulos anunciados: Sector-9, Nexus Defense, Hush, Descent, Night Shift, Route 9, Foglight, Static, Chess, Solitaire, 3D Checkers e Breaker.
- A página anuncia um pack comercial para download, com jogos offline em uma aba de navegador.
- A licença de hospedagem e incorporação no NASH não foi confirmada. Por isso, o pack permanece como link externo, não integrado.

## Arquitetura implementada

- Rota visitante /games-catalog.html; não carrega App.js, chat, memória nem APIs privadas.
- Busca local por título, gênero, desenvolvedor, requisitos e tags.
- Filtros: tudo, jogáveis, packs, cloud e em teste.
- Cards separados por jogo e pack.
- Ação de execução apenas quando o método correspondente existe.
- Runtime GeneralsX carregado sob demanda; about:blank por padrão.
- O iframe usa sandbox sem permissão de navegação do topo e recebe somente as permissões necessárias para fullscreen, gamepad, pointer lock, autoplay, encrypted media e WebGPU.
- CSP da rota permite apenas o domínio generals.wasm.ltd como frame externo; Xbox e Boosteroid não são liberados para incorporação.
- Service worker nash-shell-v20 inclui rota, JS e CSS do catálogo.

## Critérios para adicionar novos jogos/packs

1. Identificar desenvolvedor, URL oficial, origem e versão.
2. Verificar a licença do código, assets e direito de hospedagem/incorporação. Código aberto não significa que os assets do jogo sejam livres.
3. Preferir HTML5, WebAssembly, WebGL/WebGPU e jogos com controles touch + teclado/gamepad.
4. Verificar se o jogo roda sem instalar software no aparelho e se o runtime suporta navegador móvel.
5. Isolar jogos de terceiros em iframe cross-origin ou em runtime separado; não executar scripts de terceiros na origem privada do NASH.
6. Testar carregamento, gameplay real, áudio, input, fullscreen, consumo de memória, saves, retomada e comportamento offline.
7. Mostrar claramente se o item é jogável, experimental, externo, cloud ou planejado.
8. Não declarar um jogo como pronto apenas porque a página ou o menu inicial carregou.

## Próximas validações

- Abrir o Preview real do NASH em Android e desktop.
- Confirmar CSP e Permissions-Policy da rota de catálogo.
- Pressionar Play no runtime GeneralsX e observar o fluxo de seleção dos arquivos originais sem transferi-los ao NASH.
- Confirmar se o runtime permite carregar os arquivos do usuário dentro do iframe e se o jogo inicia.
- Testar áudio, teclado, gamepad, fullscreen, saves e retomada; registrar limitações antes de mudar o status para jogável.
- Avaliar novas coleções indie somente após a revisão da licença e dos requisitos técnicos.
