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
- O motor e o harness local têm testes isolados, mas ainda não houve validação E2E em Preview, navegador desktop ou dispositivo físico.
- Até a comprovação em browser real (teclado, touch, gamepad, fullscreen e reload dos saves), o catálogo mantém o status **experimental**, não “jogável”.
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
- Curadoria do NASH: Street Session (jogo original) + GeneralsX Web (port comunitário experimental).
- Não representa redistribuição de arquivos comerciais nem inclui os dados protegidos dos jogos.

### OpenGames Browser Pack — 6 jogos
- Fonte oficial: https://opengames-dev.github.io/
- Títulos: Labyrinth, Snake, Memory, Whac-A-Mole, Flap e Blocks.
- A página oficial declara que código, desenhos e sons são compartilhados sob MIT; os jogos são gratuitos, sem conta e sem serviços externos.
- O NASH mantém um link para a fonte original. A incorporação individual de cada título continua condicionada a testes de gameplay, input, áudio e fullscreen no Preview.

### Retro Homebrew — catálogo externo
- Fonte: https://fredygames.com/pt-br/platforms/browser/
- A página consultada em 2026-11-10 lista 561 jogos de navegador em HTML5, JavaScript e WebGL e informa que os títulos são publicados sob licenças livres.
- A licença deve ser conferida individualmente antes de incorporar qualquer jogo. O NASH não copia nem hospeda os arquivos.

### 7 HTML5 Games — Full Source Code Bundle
- Fonte do criador: https://chiarly6.itch.io/html5-games-source-code-bundle
- Títulos: Star Forge, Neon Dash, Sky Stack, Color Sort, Swarm Survivor, Putt Party e Trap Step Classic.
- A página declara sete jogos completos em JavaScript + Canvas 2D. A licença permite usar cada jogo em um projeto próprio, gratuito ou comercial, mas proíbe revender ou compartilhar o código-fonte.
- O NASH mantém apenas o link externo; não inclui o bundle nem publica cópias dos arquivos.

### Neon Arcade Mega Pack — 14 jogos
- Fonte do criador: https://cjlucky2026.itch.io/neon-arcade-mega-pack-14-browser-games
- Títulos: Neon Breaker, Zombie Gunner, Warzone Ops: 3D Tactical Battle, Slingshot Siege, Merge Watermelon, Journey to the West: Adventure Island, Pixel Pal, Rift Kings, Cute Pet Paradise, Star Drift, Sushi Slash, Crystal Siege: Neon Tower Defense, Neon Pinball e Vine Rush: Jungle Run.
- O download offline é pago. O autor também informa que os jogos podem ser jogados gratuitamente no próprio site. O NASH não baixa, copia nem hospeda o ZIP.

### Complete Collection — 12 Games
- Fonte do criador: https://cyberlab.itch.io/complete-collection
- Títulos anunciados: Sector-9, Nexus Defense, Hush, Descent, Night Shift, Route 9, Foglight, Static, Chess, Solitaire, 3D Checkers e Breaker.
- A página anuncia um bundle comercial. Não foi localizada permissão de redistribuição ou incorporação em plataformas de terceiros; por isso, o NASH mantém somente o link externo.

### Referência removida — antigo Arcade Starter Kit de NullKornett
- O endereço antigo https://nullkornett.itch.io/arcade-starter-kit agora apresenta “Hacking Terminal Kit”, um asset pack para Godot 4, e não os três jogos de navegador anteriormente anunciados.
- O novo kit informa que o export web não foi testado. Ele não é listado como pack de jogos jogáveis no NASH.

## Arquitetura implementada

- Rota visitante /games-catalog.html; não carrega App.js, chat, memória nem APIs privadas.
- Busca local por título, gênero, desenvolvedor, requisitos e tags.
- Filtros: tudo, jogáveis, packs, cloud e em teste.
- Cards separados por jogo e pack.
- Ação de execução apenas quando o método correspondente existe.
- Runtime GeneralsX carregado sob demanda; about:blank por padrão.
- O iframe usa sandbox sem permissão de navegação do topo e recebe somente as permissões necessárias para fullscreen, gamepad, pointer lock, autoplay, encrypted media e WebGPU.
- CSP da rota permite apenas o domínio generals.wasm.ltd como frame externo; Xbox e Boosteroid não são liberados para incorporação.
- Service worker nash-shell-v21 inclui rota, JS e CSS do catálogo.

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
