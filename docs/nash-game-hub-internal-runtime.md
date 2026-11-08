# NASH Game Hub — GTA Vice City integrado com gerenciamento de saves

## Visão do produto
O NASH incorpora a experiência de jogo que hoje existe no navegador, usando o código aberto do runtime como base. O jogador entra no NASH, abre a página interna do jogo e joga na área do Game Hub. Não instala emulador, aplicativo, extensão ou launcher e não precisa sair para outro domínio.

Não é necessário reconstruir o jogo do zero. O trabalho é integrar e adaptar o runtime web, a interface, os controles e o gerenciamento de dados.

## Limite de direitos autorais
O código do port `joncodeofficial/gta-vice-city-wasm` está sob licença MIT (manter aviso e atribuição). A licença não concede direitos sobre os arquivos originais de GTA Vice City. O NASH não deve hospedar, empacotar ou redistribuir esses arquivos sem autorização. Os dados do jogo devem ser fornecidos pelo próprio usuário por uma fonte legítima, conforme permitido.

A meta de “sem instalação” significa sem instalar outro programa. Pode continuar existindo uma configuração/importação única dos dados do jogo, se necessária; ela deve acontecer dentro do NASH, com instruções e progresso claros.

## Runtime interno
- Fixar commit upstream e manter licença/atribuição.
- Adaptar build para same-origin em `/games/vice-city/`, com carregamento sob demanda.
- Adaptar caminhos absolutos `/vcbr/` e `/vcsky/` para o prefixo do jogo.
- Isolar e testar o Service Worker do jogo em conjunto com o Service Worker raiz do NASH.
- Corrigir paths de HTML/CSS/assets e worker para `BASE_URL=/games/vice-city/`.
- O runtime deve preencher a área de jogo do NASH; não abrir domínio externo.
- Controles nativos do port devem ser preservados inicialmente. Controles NASH adicionais só depois de uma ponte de eventos testada.

## Sistema de saves — descoberta importante
O upstream já possui uma implementação de gerenciamento de saves em `public/saves.js`:
- O motor monta IDBFS no diretório `/vc-assets/local/userfiles` e sincroniza com IndexedDB.
- O gerenciador atual reconhece 8 slots de save.
- Já oferece importação de arquivo de save, exportação, remoção, validação e leitura dos nomes/datas.
- A estrutura de persistência usa IndexedDB/IDBFS; não depende de um servidor remoto para o save local.

### O que o NASH deve acrescentar
1. Integrar o gerenciador de saves na interface NASH, sem duplicar a lógica do motor.
2. Exibir os slots com nome, data/hora e estado (ocupado/vazio).
3. Ações claras: continuar, importar, exportar backup e apagar com confirmação.
4. Preservar os saves no mesmo perfil/origem do navegador e informar que limpar dados do site pode apagá-los.
5. Criar exportação/importação de backup para o usuário transportar o progresso entre PC, Android e iPhone.
6. Só depois, avaliar sincronização opcional entre dispositivos via conta NASH, com consentimento explícito, proteção adequada e sem enviar arquivos do jogo. A sincronização deve tratar conflitos e nunca sobrescrever o save mais recente sem confirmação.
7. Não anunciar salvamento em nuvem ou multiplataforma até implementar e testar.

## Privacidade e armazenamento
- Saves locais permanecem no dispositivo, sob o armazenamento do navegador.
- O NASH não envia save ou arquivos do jogo ao backend por padrão.
- Backup/exportação é uma ação explícita do usuário.
- Cloud sync, se implementado, será opcional, separado e com consentimento.
- Nunca apagar saves ao atualizar o shell ou o runtime.

## Critérios de aceite
- [ ] Jogo abre dentro do NASH, no mesmo domínio.
- [ ] Nenhum app/emulador/extensão/launcher adicional é exigido.
- [ ] Runtime é carregado sob demanda.
- [ ] O usuário pode importar legalmente os dados necessários dentro da interface NASH.
- [ ] O jogo consegue criar e carregar save local após reiniciar a página.
- [ ] Os 8 slots são exibidos corretamente e ações import/export/remove funcionam.
- [ ] Backup exportado pode ser importado novamente e validado.
- [ ] Atualizar NASH não apaga saves.
- [ ] PC, Android e iPhone são testados fisicamente; compatibilidade não é presumida.
- [ ] CI, build e Preview são aprovados antes de merge/deploy de produção.

## Bloqueios técnicos já identificados
- O upstream usa Service Worker e OPFS para arquivos do jogo.
- A página e o Service Worker usam caminhos absolutos `/vcbr/` e `/vcsky/`, que precisam ser adaptados para subrota.
- O NASH já possui Service Worker próprio; o escopo e o comportamento de ambos precisam ser testados.
- O port recomenda navegadores desktop; Android/iPhone precisam de teste real.
- O shell NASH pode ser leve por carregar runtime sob demanda, mas isso não reduz automaticamente o tamanho nem a exigência de memória do próprio jogo.

## Regra de honestidade
Diferenciar: código integrado, build aprovado, Preview validado, save local validado, backup restaurado e teste físico por dispositivo. Não afirmar que o usuário já pode jogar até o fluxo completo estar demonstrado.
