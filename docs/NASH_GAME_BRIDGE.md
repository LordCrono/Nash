# NASH GAME BRIDGE — fase 1

## Objetivo

Criar uma entrada única no NASH para jogos licenciados executados por streaming, sem instalar o jogo no celular ou no notebook. Nesta fase, o NASH abre os serviços em novas abas e mantém sua própria interface disponível. O jogo continua executando no serviço de nuvem autorizado.

## Evidências verificadas

### Skate 3 / Xbox Cloud Gaming

- A página oficial brasileira lista Skate 3 como jogável na nuvem com Xbox Game Pass Ultimate e informa que a compra/licença do jogo é obrigatória: https://www.xbox.com/pt-BR/play/games/skate-3/BNKDKQXMXRR2
- Teste de navegador: a página abre diretamente, mas o navegador bloqueou sua incorporação em iframe a partir de uma origem externa.
- Decisão: abrir a página oficial do Xbox em uma nova aba. Não tentar remover ou contornar a proteção de enquadramento.

### GTA V / Boosteroid

- O catálogo independente Cloudbase lista GTA V no Boosteroid e informa suporte a cópias de PC em lojas compatíveis: https://cloudbase.gg/g/grand-theft-auto-v/
- A pesquisa de catálogo Cloudplay atualizada em setembro de 2026 também lista GTA V no Boosteroid e informa que o usuário precisa possuir a cópia de PC: https://cloudplay.now/guides/gta-5-geforce-now
- O Boosteroid informa suporte a navegador e servidores no Brasil: https://boosteroid.com/blog/2025/01/31/boosteroid-launches-innovative-game-streaming-servers-in-brazil/
- Os requisitos oficiais para Android incluem Chrome atualizado, WebRTC, decodificação H.264 por hardware e pelo menos 2 GB de RAM. A conexão mínima indicada para Full HD 60 fps é 14 Mbps; 24 Mbps é recomendado: https://help.boosteroid.com/pt/content/estes-sao-requisitos-gerais-para-seu-ambiente-digital e https://help.boosteroid.com/en/content/internet-connection-requirements
- O Boosteroid recomenda reduzir outros aplicativos e abas abertas durante a sessão para preservar desempenho: https://help.boosteroid.com/pt/content/estes-sao-requisitos-gerais-para-seu-ambiente-digital
- Teste no Preview real do NASH, commit `565f0d1`: a página e o botão funcionaram; o iframe foi criado e carregou o domínio do Boosteroid, mas o conteúdo retornou `ERR_TOO_MANY_REDIRECTS`. Não houve mensagem de CSP, frame-ancestors ou CORS. A hipótese mais provável é conflito de cookies/sessão em contexto incorporado, mas a causa interna do provedor não foi confirmada.
- Teste direto: `https://cloud.boosteroid.com/auth/start` abriu a tela de login quando visitado como página própria do navegador.
- Preview atualizado do NASH, commit `0bcba5b`: o link abriu a tela “Ready to play?” do Boosteroid em nova aba; a página do NASH permaneceu aberta.
- Decisão: abrir o fluxo de autenticação do Boosteroid em uma nova aba. Não fazer proxy de autenticação, não copiar cookies e não contornar o mecanismo de sessão.
- Preview branch-stable atual: https://feat-nash-game-bridge-launcher-nash.craftg131.workers.dev/game-bridge.html. O teste de navegador confirmou os requisitos Android e de banda, ausência de iframe, abertura dos dois provedores em abas separadas e permanência da página NASH.
- O service worker servido pelo Preview confirma `nash-shell-v19` e o módulo `game-bridge.js?v=nash-game-bridge-3`. Nenhuma conta foi autenticada nem partida paga iniciada.

## Implementação atual

- Rota visitante: `/game-bridge.html`, sem login do NASH e sem carregar `App.js`, chat, memória ou APIs privadas.
- GTA V: link para `https://cloud.boosteroid.com/auth/start`, com requisitos de assinatura Boosteroid e cópia de PC compatível.
- Skate 3: link de nível superior para a página oficial do Xbox Cloud, com requisitos de Game Pass Ultimate e compra/licença do jogo.
- Os dois links usam nova aba e `rel="noopener noreferrer"`; o NASH não entrega controle da própria janela ao provedor.
- O módulo local apenas atualiza o status de abertura; não lê credenciais, não faz chamadas de API e não recebe o stream.
- Service worker atualizado para cache v18, incluindo a rota e o módulo do Game Bridge.
- A política CSP geral do NASH permanece restritiva. Não existe exceção de frame para Xbox ou Boosteroid.

## Requisitos de acesso conhecidos

| Jogo | Serviço | Requisito conhecido |
|---|---|---|
| GTA V | Boosteroid | Assinatura Boosteroid + cópia de PC do jogo em loja compatível |
| Skate 3 | Xbox Cloud Gaming | Xbox Game Pass Ultimate + compra/licença de Skate 3 |

A disponibilidade e o catálogo podem mudar. Verificar a página do jogo e a região antes de qualquer compra ou assinatura.

## Por que Colab e o Worker não podem ser o host gratuito do jogo

- O Colab gratuito proíbe controle remoto/área de trabalho remota e o uso do runtime para contornar a interface de notebook e servir uma interface web. Também prioriza computação interativa e encerra runtimes; portanto, não é um host permitido ou confiável para uma sessão de jogo por streaming: https://research.google.com/colaboratory/intl/pt-BR/faq.html
- Shadow PC tem um cliente de streaming no navegador, mas a lista oficial de países disponíveis inclui EUA, Canadá e países europeus; Brasil não está na lista oficial: https://support.shadow.tech/hc/en-us/articles/33563634214161-Frequently-Asked-Questions-FAQ
- Cloudflare Workers é um runtime serverless de orquestração, com 128 MB de memória e limites de CPU por requisição (10 ms no plano Free; até 5 minutos no Paid). Não é uma máquina Windows/GPU para renderizar jogos 3D: https://developers.cloudflare.com/workers/platform/limits/

Assim, Colab gratuito não é uma alternativa permitida para esse uso; Shadow não é uma opção oficialmente disponível no Brasil; e o Worker deve continuar como camada de autenticação, sinalização e controle, não como host de jogo.

## O que falta para jogar realmente dentro do NASH

Os serviços testados não permitem uma sessão incorporada funcional na origem do NASH. Para cumprir literalmente o requisito “o jogo roda dentro do NASH”, existem duas rotas técnicas legítimas:

1. Um provedor que ofereça SDK/API oficial de incorporação e suporte a sessão autenticada em contexto de terceiros.
2. Um runtime de nuvem controlado pelo NASH: máquina com GPU, jogo executado sob licença do usuário, codificação de vídeo, transporte WebRTC, canal de comandos para teclado/gamepad e persistência segura da sessão.

O Cloudflare Worker atual serve a aplicação e APIs; não fornece GPU para executar GTA V ou Skate 3. Uma máquina de jogos na nuvem tem custo recorrente ou precisa de um host autorizado fornecido pelo usuário. Google Colab não é um substituto confiável para sessões de jogo persistentes.

## Critério de conclusão

O lançador de navegador só será considerado validado quando os links externos abrirem os clientes oficiais. A execução “dentro do NASH” é uma etapa separada e só será considerada concluída após uma sessão real com vídeo, áudio, controles e progresso retomável dentro de um runtime autorizado. A tela de login de um provedor não comprova que o jogo está rodando.
