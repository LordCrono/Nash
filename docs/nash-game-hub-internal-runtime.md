# NASH Game Hub — GTA Vice City integrado e saves

## Decisão de produto
O NASH incorpora a experiência web existente de GTA Vice City. Não vamos reimplementar o jogo: vamos compilar e adaptar o runtime web de código aberto, exibi-lo na área de jogo do NASH e aproveitar o sistema de saves que já existe no projeto upstream.

O usuário não instala emulador, aplicativo, extensão ou launcher e não sai do domínio NASH. O runtime é carregado sob demanda ao selecionar Vice City.

## Código aberto e dados protegidos
- Upstream: `joncodeofficial/gta-vice-city-wasm`.
- Revisão fixada no build: `9f47c19862fcd04b0e185649c0122d21944f4bc5`.
- Código do port sob MIT; o build copia o aviso para `UPSTREAM-LICENSE-MIT.txt`.
- A licença MIT não cobre os arquivos originais do GTA. Não incluir, hospedar ou redistribuir `game.tar.gz` ou qualquer dado protegido.
- O jogador precisa fornecer uma cópia legítima compatível, por importação dentro do próprio runtime NASH. Essa é uma importação de dados, não instalação de outro aplicativo.

## Implementação no NASH
- `scripts/build-vice-city.mjs` clona uma revisão fixa do upstream, altera o Vite base para `/games/vice-city/`, adapta os caminhos de `/vcbr/` e `/vcsky/`, compila e copia o resultado para `public/games/vice-city/`.
- O build não inclui o arquivo de dados do jogo.
- O vídeo de introdução recebe `preload="none"` para não pesar o carregamento inicial.
- `public/App.js` abre a rota same-origin em iframe na área do Game Hub; não abre domínio externo para Vice City.
- `wrangler.jsonc` encaminha `/games/vice-city/*` ao Worker para aplicar a política de segurança adequada.
- `src/index.js` permite que o runtime seja incorporado pelo próprio NASH (`frame-ancestors 'self'`) e autoriza compilação WebAssembly (`wasm-unsafe-eval'`) apenas nessa rota.
- O Service Worker raiz do NASH ignora a rota do jogo; o Service Worker do port tem escopo mais específico e traduz os caminhos com prefixo de volta para os diretórios OPFS originais.
- O runtime mantém seus controles touch/teclado/gamepad nativos. Os botões genéricos do NASH continuam desabilitados até existir uma ponte de input real e validada.

## Saves — capacidade upstream reutilizada
O upstream já contém `public/saves.js` e o motor usa IDBFS/IndexedDB:
- 8 slots de saves.
- Importar save de PC (.b ou .zip).
- Exportar backup de slot.
- Excluir com confirmação.
- Validar tamanho/checksum e exibir nome/data.
- O sistema de arquivos do jogo é sincronizado localmente pelo navegador; saves não precisam ser enviados ao servidor NASH.

O NASH mantém os saves na mesma origem e no perfil do navegador. Limpar os dados do site pode apagá-los; exportar backups é a proteção recomendada. Sincronização em nuvem entre PC, Android e iPhone será uma fase separada, opcional, consentida e com resolução de conflitos. Não está implementada nem deve ser anunciada como disponível.

## Testes adicionados
- Workflow dedicado compila a revisão fixada, verifica sintaxe e roda testes de integração estáticos.
- Workflow de Preview compila o runtime antes de publicar e faz smoke test da rota, do Service Worker, da licença e dos headers de CSP.
- A execução real do jogo, criação de save, reinício, restauração e compatibilidade física continuam obrigatórios.

## Critérios de aceite
- [ ] Build do runtime upstream passa no CI.
- [ ] Preview serve `/games/vice-city/` no domínio NASH.
- [ ] CSP permite iframe same-origin e WebAssembly sem abrir permissões amplas.
- [ ] Service Workers não entram em conflito e o OPFS encontra `vcbr/` e `vcsky/` na raiz.
- [ ] Usuário importa os próprios dados legítimos dentro do NASH.
- [ ] O jogo inicia e aceita controles no PC.
- [ ] Saves locais persistem após fechar/reabrir a página.
- [ ] 8 slots, importação e exportação funcionam; backup pode ser restaurado.
- [ ] Android e iPhone são testados fisicamente; suporte não é presumido.
- [ ] Desempenho e memória são medidos em hardware real.

## Limitações conhecidas
- O upstream documenta um arquivo de dados de aproximadamente 668 MB e recomenda navegadores desktop modernos.
- O shell do NASH fica leve ao carregar o motor sob demanda; isso não reduz automaticamente os requisitos do próprio GTA.
- O build integrado e os smoke tests não equivalem a uma sessão de jogo validada.
- Nenhum merge ou deploy de produção foi autorizado nesta etapa.
