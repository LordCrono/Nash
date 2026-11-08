# NASH Browser Gaming — arquitetura inicial

Status: proposta técnica / não implementada. Escopo: criar uma área de jogos dentro da PWA do NASH e investigar a compatibilidade do Black Myth: Wukong original. Este documento não afirma que o jogo já executa no navegador.

## Objetivo do produto

O usuário abre NASH > Jogos > Wukong e joga pessoalmente em uma área de visualização integrada, usando controles de toque, teclado ou gamepad conforme o dispositivo. A sessão deve poder ser encerrada e retomada sem perder progresso, desde que o runtime e o jogo ofereçam um mecanismo legítimo de salvamento recuperável.

## Decisão de arquitetura

Separar quatro responsabilidades:

1. **Game Library / UI** — catálogo, tela de jogo, estados, controles de interface e instruções.
2. **Game Runtime Adapter** — conecta a UI a um runtime compatível. A UI não deve presumir que uma página web consegue executar um binário Windows/Unreal.
3. **Stream Transport** — entrega vídeo/áudio e encaminha input autorizado. Para uma experiência dentro da PWA, o transporte precisa ser suportado por navegador (por exemplo, WebRTC com mídia e canal de dados) e por um host que permita esse uso. O protocolo Moonlight nativo não é um cliente web; Sunshine + Moonlight continua sendo alternativa de aplicativos nativos, não prova de streaming dentro da PWA.
4. **Save Manager** — faz backup/restauração dos arquivos de save por mecanismos suportados pelo jogo/runtime, com validação, versões, checksum e confirmação do usuário. Não inventar nem alterar formatos protegidos.

## Alvo Wukong

Black Myth: Wukong é um jogo Windows/Unreal Engine 5 com requisitos gráficos elevados. Uma versão de navegador não pode ser presumida a partir da existência de outros jogos portados para WebAssembly/WebGPU. Um port completo exigiria código-fonte/licenças e adaptação substancial da engine e de dependências; não se deve copiar ou redistribuir código, assets ou executáveis protegidos.

A rota prioritária de investigação é executar uma cópia legitimamente adquirida em um host Windows/Linux compatível (conforme suporte real do jogo) e transmitir a sessão por um transporte web autorizado. A viabilidade do host precisa ser comprovada separadamente. Google Colab gratuito não deve ser tratado como VM gamer, Windows persistente ou endpoint de desktop remoto; respeitar os termos do serviço.

## Persistência

- Identificar o local de save documentado/observável em uma instalação autorizada.
- Fazer backup somente após encerramento seguro do jogo ou checkpoint consistente.
- Armazenar cópias versionadas em armazenamento persistente autorizado.
- Validar tamanho, checksum e metadados antes de restaurar.
- Nunca sobrescrever o único save válido; manter rollback.
- Diferenciar save local, sincronização oficial de nuvem e backup NASH.
- Não prometer cross-platform save se o jogo não suportar compatibilidade entre plataformas/versões.

## Estados de produto

- `unconfigured`: nenhum runtime configurado.
- `host_check_required`: host/runtime precisa ser validado.
- `host_ready_user_confirmed`: usuário confirmou pré-requisitos; ainda não é telemetria.
- `connecting`: handshake em andamento.
- `streaming`: vídeo e input foram comprovados em sessão real.
- `paused`: jogo pausado; não implica save confirmado.
- `save_backup_pending`: backup solicitado, ainda não confirmado.
- `save_backed_up`: backup validado por checksum.
- `disconnected`: conexão encerrada.
- `unsupported`: runtime ou dispositivo não compatível.

## Segurança e limites

- Não contornar DRM, licenças, anti-cheat, proteções de cópia ou termos de provedores.
- Não aceitar executáveis de origem desconhecida nem pedir credenciais de loja ao NASH.
- Não expor painel administrativo do host à internet.
- Autenticar sessões, limitar tamanho/frequência de comandos e permitir desconexão imediata.
- Input é sempre iniciado pelo usuário; não implementar botting ou gameplay autônomo.
- Segredos e tokens nunca devem ser gravados em logs ou armazenamento do browser.

## Plano incremental

### Etapa 1 — UI sem runtime
- Criar entrada Jogos e página Wukong.
- Exibir claramente o estado não configurado e os requisitos.
- Adicionar checklist, área de visualização vazia e painel de status.
- Não exibir botões de jogar funcionais antes de existir runtime real.

### Etapa 2 — contrato de runtime
- Definir endpoints autenticados de health, session, stream negotiation, input e save operations.
- Validar schemas, autorização, limites, cancelamento e timeout.
- Criar adaptador fake apenas para testes de UI, sempre identificado como simulação.

### Etapa 3 — prova de streaming web
- Selecionar um host autorizado e compatível com o uso.
- Testar vídeo/áudio WebRTC em navegador Android, iOS e desktop.
- Testar input com usuário presente, latência e reconexão.
- Não usar Colab gratuito como desktop remoto; selecionar outro host se os termos ou a compatibilidade impedirem.

### Etapa 4 — Save Manager
- Primeiro comprovar backup/restauração em ambiente de teste com arquivos de save de propriedade do usuário.
- Testar cópia, checksum, versionamento, rollback e recuperação após reinício do host.
- Só então integrar o caminho real de save do jogo.

### Etapa 5 — compatibilidade Wukong
- Validar execução local do jogo original em host compatível.
- Validar stream web e controles em sessão real.
- Validar backup e restauração sem perda de progresso.
- Declarar suporte apenas após testes reproduzíveis nos dispositivos-alvo.

## Critérios de aceite

- [ ] A aba Jogos abre na PWA e funciona em telas pequenas.
- [ ] Estados simulados são claramente identificados e nunca apresentados como sessão real.
- [ ] Um runtime real autentica e negocia sessão.
- [ ] Vídeo/áudio e input funcionam dentro do navegador sem cliente nativo obrigatório.
- [ ] O usuário pode desconectar com segurança.
- [ ] Backup e restauração são testados com checksums e rollback.
- [ ] A execução do Wukong original é demonstrada em host compatível e licenciado.
- [ ] Android, iOS e desktop são testados separadamente.
- [ ] Nenhuma regra do Colab ou de outro provedor é contornada.

## Situação atual

A PR #116 contém sinalização experimental e documentação Sunshine/Moonlight, mas não contém streaming de vídeo, input real ou runtime do jogo. O companion local é relay de mensagens e não executa Wukong. A implementação desta arquitetura começa pela UI/contrato e não deve ser confundida com jogabilidade concluída.


## Atualização — Save Manager local no Companion (2026-11-08)

Implementado no branch:
- `companion/wukong-local/save-manager.mjs`: snapshots versionados de uma pasta de saves explicitamente configurada; manifesto com SHA-256 por arquivo; limites de 2.000 arquivos e 512 MiB; rejeição de symlinks, caminhos inseguros, arquivos especiais, snapshots adulterados e diretórios de backup sobrepostos.
- Restauração cria automaticamente um snapshot do estado atual antes de substituir os arquivos. Se a troca da pasta falhar, tenta reverter a movimentação.
- `companion/wukong-local/server.mjs`: endpoints locais `GET /save/status`, `GET /save/list`, `POST /save/snapshot` e `POST /save/restore`; operações exigem Origin exata configurada e pedidos POST JSON estritos.
- Configuração por `NASH_WUKONG_SAVE_ROOT` e `NASH_WUKONG_BACKUP_ROOT`. Sem ambas as pastas configuradas, endpoints falham fechados com 503.
- Testes adicionados em `tests/wukong-save-manager.test.js` e `tests/wukong-save-companion.test.js`.

Limites: ainda não identificamos automaticamente o diretório real de save do Wukong, não conectamos o painel web a esses endpoints e não executamos os testes Node/Windows nesta sessão. O módulo trabalha somente sobre uma pasta que o proprietário configurar; não acessa a memória do jogo, não altera executáveis e não contorna sincronização/DRM. O backup não substitui a sincronização oficial do jogo.


## Atualização — NASH Game Hub (2026-11-08)

Foi adicionada uma primeira biblioteca de jogos web à seção Jogar:
- **GTA: Vice City WASM** — https://joncodeofficial.github.io/gta-vice-city-wasm/ . O projeto requer que o usuário importe uma cópia legítima, informa controles touch e saves no armazenamento do navegador; o código-fonte do port está sob MIT, mas isso não licencia os dados do jogo.
- **GTA2 Browser** — https://m1stermo.github.io/gta2/ . O mantenedor informa usar a versão oficial freeware de 2004 e declara que os arquivos do jogo não podem ser redistribuídos livremente. Desktop é o alvo inicial; Safari e celulares não foram testados pelo mantenedor.
- **Skate 3 browser fan project** — https://skate.aaddpp.lol/ . Projeto comunitário não oficial. A documentação pública pede cópia legal do usuário e navegador com WebGPU; suporte móvel/controles touch não está confirmado. O projeto Rust/Bevy associado é GPL-3.0-only, sem licença sobre dados/ativos da EA.

A UI usa uma allowlist fixa de URLs e origens. Para GTA Vice City, a UI abre o runtime na própria origem do projeto e não cria iframe, pois o port depende de OPFS e Service Worker dessa origem. GTA2 e Skate 3 ainda podem ser carregados em iframe, com abertura externa como alternativa. O frame não recebe permissões de câmera/microfone. A aplicação não injeta scripts em páginas externas nem tenta contornar CSP/X-Frame-Options.

### Protocolo de controles touch

Foi criado um contrato `nash-game-bridge-v1`. Um jogo só ativa os botões de toque depois de enviar, a partir do próprio iframe e da origem exata allowlisted, uma mensagem `{"protocol":"nash-game-bridge-v1","type":"ready","version":1,"capabilities":{"touchInput":true}}`. Os comandos `input` incluem ação, estado pressionado/liberado, sequência e timestamp. Eventos usam Pointer Events e enviam `postMessage` apenas à origem do jogo selecionado. Os controles permanecem desabilitados até um adaptador real confirmar suporte. Isso é intencional: o navegador não permite que o NASH injete teclas arbitrárias em um iframe cross-origin.

### Limites de teste

- A biblioteca, allowlist, iframe, fallback em nova aba e contrato de input foram adicionados ao código.
- Ainda não há prova de que os sites externos permitam incorporação por iframe. Se bloquearem, usar o link de nova aba.
- O GTA Vice City informa suporte touch dentro do próprio projeto; ainda precisa ser testado em Android e iPhone reais.
- GTA2 informa Safari/celulares não testados.
- Skate 3 exige WebGPU segundo o projeto e não tem suporte touch confirmado.
- Nenhum jogo externo foi copiado para o repositório NASH; nenhum dado protegido foi hospedado.
- O NASH ainda não sincroniza automaticamente saves desses projetos. O GTA Vice City mantém saves locais no seu próprio armazenamento e oferece importação/exportação.
- O adaptador touch ainda não foi implementado dentro de nenhum desses projetos. Portanto os botões do NASH ficam corretamente desabilitados.
- Testes estáticos adicionados em `tests/nash-game-hub.test.js`; execução de CI e testes em dispositivos físicos continuam pendentes.


## Atualização — Vice City native runtime (2026-11-08)

- A lógica de seleção fica no `public/App.js`; o adaptador JS separado foi removido por ser redundante.
- A ação de abertura deixa explícito que a página original é o ambiente recomendado para importar `game.tar.gz`, usar OPFS/Service Worker e aproveitar os controles touch/teclado fornecidos pelo próprio port.
- O adaptador mantém os botões genéricos do NASH desabilitados. Não injeta teclas, não simula eventos e não tenta controlar um iframe cross-origin.
- O jogo continua exigindo arquivos legítimos fornecidos pelo usuário; os arquivos permanecem no armazenamento local do navegador na origem do projeto, não no backend do NASH.
- A UI do Game Hub foi compactada para reduzir altura, superfícies e efeitos visuais. O shell não carrega o iframe do Vice City nem mantém um segundo runtime em memória; o jogo é aberto em sua origem própria.
- Testes estáticos cobrem a inclusão do adaptador e a ausência de injeção de input; execução do CI e testes físicos Android/iOS continuam necessários.


### Otimização e correção de interface

- O GTA Vice City não recebe mais `src` no iframe do NASH; a seleção usa `about:blank` e oferece link direto para o runtime original. Isso evita tentar inicializar o mesmo jogo em duas origens e evita uma cópia de interface/runtime na memória.
- O JavaScript adaptador separado foi removido; a seleção e o estado ficam centralizados em `App.js`.
- O Service Worker foi atualizado para `nash-shell-v43`; o CSS do Game Hub usa cache key `nash-game-hub-2`.
- O layout agora usa cartões compactos, superfícies simples, menos efeitos e controles touch genéricos ocultos para Vice City. Os controles nativos do port são a rota atual.
- Limite importante: isso otimiza o shell do NASH, não reduz o tamanho do pacote WASM nem os requisitos de memória do próprio GTA. A otimização do motor/pacote exige auditar e possivelmente compilar o projeto externo; ainda não foi feita.
- O runtime externo não foi corrigido por esta alteração e o novo fluxo ainda não foi publicado nem testado em dispositivo real. É necessário capturar a mensagem exata de erro para diagnosticar falhas de importação, WebAssembly, memória ou armazenamento.

- Antes de abrir Vice City, o NASH verifica HTTPS, WebAssembly, OPFS, Service Worker e estima o espaço livre do navegador; o resultado aparece no status do Game Hub. Isso detecta pré-requisitos ausentes, mas não prova que o motor iniciou.
- Ao selecionar Vice City, o painel recolhe os módulos Wukong que não se aplicam àquele runtime e renomeia o cabeçalho para NASH GAME HUB. Ao fechar a seleção, o painel Wukong original é restaurado.


## Atualização posterior — runtime interno do Vice City

A seção antiga que descrevia abertura do Vice City em origem externa foi superada pela implementação na branch `feat/vice-city-native-runtime`.

- O runtime web é compilado a partir do upstream MIT fixado em `9f47c19862fcd04b0e185649c0122d21944f4bc5`.
- O bundle é preparado para a rota same-origin `/games/vice-city/` e carregado na área do Game Hub.
- O Service Worker raiz do NASH ignora essa rota; o Service Worker do jogo usa escopo mais específico e remove o prefixo da URL ao consultar OPFS.
- O Worker NASH aplica uma CSP específica para permitir que o runtime seja incorporado pelo próprio NASH e compile WebAssembly.
- O vídeo de introdução usa preload none.
- O código MIT e sua atribuição são mantidos; os dados proprietários do GTA nunca entram no build.
- O upstream já tem 8 slots de save, importação/exportação e persistência local IndexedDB/IDBFS.

**Estado de validação:** implementação e pipeline estão na branch/PR; os workflows do GitHub estão falhando antes de iniciar qualquer step (runner_id 0, steps vazios e logs indisponíveis). Portanto o build, o Preview e uma sessão real ainda não têm evidência de aprovação. Android/iPhone também exigem teste físico.
