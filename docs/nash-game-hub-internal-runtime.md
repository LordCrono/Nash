# NASH Game Hub — runtime interno sem instalação (decisão arquitetural)

## Requisito de produto
O usuário abre o NASH, escolhe um jogo e joga dentro da própria experiência NASH. Não deve instalar emulador, aplicativo adicional, extensão ou launcher, nem ser redirecionado para outro site para executar o jogo. O runtime deve ser carregado sob demanda para preservar memória e tempo de abertura do NASH.

## Caminho técnico para GTA Vice City
O port `joncodeofficial/gta-vice-city-wasm` tem código-fonte MIT e motor WebAssembly. O próprio README confirma que não exige instalar um aplicativo, mas exige importar uma vez `game.tar.gz` (~668 MB), que é armazenado no OPFS local. A licença MIT não inclui os dados originais de GTA Vice City; não hospedar nem distribuir esses dados no NASH.

### Integração proposta
1. Fixar uma versão/commit do port e incluir atribuição + licença MIT.
2. Construir o port como parte do pipeline do NASH e publicar o bundle em uma rota same-origin, por exemplo `/games/vice-city/`.
3. Carregar a rota somente após o usuário escolher o jogo; não inicializar WASM, worker ou arquivos grandes no shell inicial.
4. Fazer o runtime ocupar a área de jogo do NASH, sem abrir domínio externo. O teclado/gamepad e os controles touch devem pertencer ao runtime; a ponte de controles NASH só será ativada após adapter real.
5. Manter dados do usuário no OPFS do próprio dispositivo, sem upload para servidores NASH.
6. Exibir progresso, erro recuperável, requisito de armazenamento e botão de retomar. Não fazer download/importação silenciosa de arquivos de jogo.

## Bloqueios técnicos encontrados na auditoria
- O Service Worker do port registra `sw.js` usando `import.meta.env.BASE_URL`, o que permite escopo sob `/games/vice-city/`.
- Porém, `src/main.js` verifica os arquivos do jogo usando caminhos absolutos `/vcbr/...` e `/vcsky/...`, e `public/sw.js` intercepta caminhos absolutos `/vcbr/` e `/vcsky/`. Isso precisa ser adaptado para um prefixo de rota antes de servir o jogo em subdiretório.
- O Service Worker raiz do NASH também intercepta recursos same-origin. É necessário validar precedência do Service Worker mais específico e evitar colisões com os caminhos de assets do shell.
- O port usa caminhos absolutos em HTML/CSS e precisa ser auditado para garantir compatibilidade com `BASE_URL=/games/vice-city/`.
- O arquivo `game.tar.gz` não pode ser empacotado no build nem disponibilizado pelo NASH. Sem uma licença de distribuição adequada, o usuário precisa fornecer sua própria cópia legítima uma vez. Isso não é instalação de aplicativo, mas é importação inicial dos dados do jogo.

## Critérios de aceite
- [ ] Selecionar Vice City mantém o usuário no domínio NASH.
- [ ] Nenhum site externo abre para iniciar o jogo.
- [ ] Nenhum aplicativo, emulador, extensão ou launcher é instalado.
- [ ] Bundle WASM/JS só carrega após seleção do jogo.
- [ ] Importação dos dados legítimos acontece dentro do NASH, uma única vez por dispositivo/origem, com progresso e persistência OPFS.
- [ ] Nenhum dado protegido é enviado ao backend ou incluído no repositório.
- [ ] Teclado/gamepad no PC e controles touch no Android/iPhone, após testes físicos.
- [ ] Fechar jogo libera iframe/worker/memória que puderem ser liberados; abrir novamente restaura estado local.
- [ ] CI valida build e testes; Preview é testado antes de qualquer merge/deploy de produção.

## Regra de honestidade
O port declara requisitos mínimos de navegador desktop e ainda não foi validado em Android/iPhone. Não prometer compatibilidade móvel nem desempenho leve até medir bundle, memória, tempo de carregamento e FPS em dispositivos reais. O Game Hub pode ficar leve carregando o runtime sob demanda; isso não torna automaticamente leve o próprio jogo.
