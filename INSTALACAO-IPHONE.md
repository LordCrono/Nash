# Instalar o NASH no iPhone (PWA)

**Versão atual:** 2.0.0 — [Release v2.0.0](https://github.com/LordCrono/Nash/releases/tag/v2.0.0)
**Endereço oficial:** https://lordcrono.github.io/Nash/

O NASH é um aplicativo web instalável (PWA). Não precisa de App Store, TestFlight, conta ou senha nesta fase.

## Instalar (Safari)

1. Abra o **Safari** no iPhone.
2. Acesse **https://lordcrono.github.io/Nash/**
3. Confirme que o topo mostra **“NASH CORE · VERSÃO 2.0.0”**.
4. Toque em **Compartilhar** (quadrado com seta para cima).
5. Role a lista e toque em **“Adicionar à Tela de Início”**.
6. Confirme o nome **NASH** e toque em **Adicionar**.
7. Abra o NASH pelo ícone criado na Tela de Início. Ele deve abrir em tela cheia, sem a barra do Safari, com a splash screen escura do NASH.

## Conferir a versão instalada

1. Dentro do NASH, toque no botão **“v2.0.0”** na barra superior.
2. A **Central de Atualizações** mostra a versão instalada, a versão mais recente e o estado da verificação.
3. Se estiver tudo certo, o estado é **“Você está na versão mais recente”**.

## Quando houver uma versão nova

1. Ao abrir o NASH, um banner avisa **“Atualização disponível”** quando a Central detecta uma versão nova compatível em `updates.json`.
2. Toque em **Ver** para abrir a Central e ler as novidades.
3. Toque em **ATUALIZAR NASH** para ativar a nova versão. Nada é ativado sem esse toque.
4. O app recarrega e a Central só confirma **“Atualizado para vX.Y.Z”** depois de verificar a versão efetivamente carregada.
5. Se tocar em **“Deixar para depois”**, o app continua funcionando na versão instalada.

## Se algo não aparecer

- **Não há “Adicionar à Tela de Início”:** confirme que está no Safari (não em outro navegador) e que a página oficial terminou de carregar; depois abra Compartilhar de novo.
- **Abriu dentro do Safari, com barra:** feche essa aba e abra pelo ícone da Tela de Início. Se o ícone não existir, repita a instalação.
- **A Central mostra erro ou “Sem conexão”:** o app continua na versão instalada. Verifique a internet e tente verificar de novo mais tarde; nenhuma chave ou dado é apagado por essa falha.
- **A versão mostrada não é a esperada:** anote exatamente o que a Central mostra (versão instalada, versão mais recente e mensagem) antes de reinstalar — isso é a evidência para corrigir cache ou publicação.

## Estado de validação (honesto)

- **Implementado:** PWA instalável, detecção de nova versão e Central de Atualizações v1 (PR #245).
- **Disponível para instalação:** sim, no endereço oficial acima, a partir da tag/Release `v2.0.0`.
- **Instalado/testado/validado no iPhone real:** depende da validação do dono no aparelho (Fase 4). Este documento não declara essa validação como feita.
