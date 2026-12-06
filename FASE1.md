# NASH — FASE 1: Funcional (Missão 1: primeira imagem real)

> Menos demonstração, mais execução. A Fase 1 não adiciona dez
> recursos — ela faz o NASH entregar o primeiro resultado real:
> uma imagem de verdade, produzida por uma missão, com checkpoint,
> recuperação de erro e prova de execução.

## O que a Fase 1 entrega

1. **Motor de missões** (`nash-mission.js`): uma missão tem etapas,
   cada etapa concluída vira checkpoint em `localStorage` na hora.
   Fechar o navegador e voltar depois continua de onde parou, sem
   repetir as etapas prontas.
2. **Primeira missão real — Gerar imagem**: usa a API gratuita do
   Pollinations (modelo `flux`, 1024×1024, sem chave, sem cadastro,
   sem pagamento). Não depende do roteador de chat: funciona mesmo
   sem nenhuma IA conectada.
3. **Placar NASH REALITY CHECK**: só números de testes reais.
   Campo sem dado mostra "—", nunca um número inventado.
4. **Registro de habilidades** (Skill Store, mínimo): uma habilidade
   só é "funcional" depois de um teste real que passou, com a
   referência da missão que provou.
5. **Guarda de custo zero**: qualquer missão ou etapa que peça
   pagamento, cartão ou chave paga é recusada antes de qualquer
   chamada de rede.

## O motor de missões — como funciona

Uma missão é uma definição: `{ id, kind, title, asked, cost: "free",
toolsUsed, steps[] }`. Cada etapa é `{ id, label, run(ctx),
stale?(ctx) }`.

- **Checkpoint**: depois de cada etapa concluída (ou falha), o
  registro inteiro é salvo em `localStorage` (`nash:missions`).
- **Retomada**: `resumeMission(id)` pula as etapas com status `ok`.
  Uma etapa pode declarar `stale(ctx)` — ela roda de novo quando o
  contexto se perdeu (ex.: os bytes da imagem sumiram após
  recarregar a página; aí só a etapa de baixar roda de novo).
- **Recuperação**: erro recuperável (rede caiu, timeout, HTTP 408,
  429 ou 5xx) tenta **uma vez** com espera de 1,5s. Erro 4xx (exceto
  429), validação e resposta não-imagem falham na hora, sem retry.
- **Nunca repetir**: uma missão em execução não pode ser iniciada
  duas vezes ao mesmo tempo.
- **Evidência**: o relatório final contém o pedido, as ferramentas,
  cada etapa com passou/falhou e o erro exato, os arquivos realmente
  produzidos (nome, tamanho, tipo), o tempo total e a próxima etapa.
  Uma missão sem arquivo não é "concluída" — é "falhou".

## A missão Gerar imagem — o fluxo real

1. **Validar o pedido** — prompt com 3 a 500 caracteres.
2. **Pedir a imagem** — `GET https://image.pollinations.ai/prompt/{prompt}?width=1024&height=1024&model=flux&nologo=true&seed={seed}`,
   timeout de 60s.
3. **Verificar se é uma imagem real** — a resposta precisa ter
   `content-type: image/*`, bytes > 0 e magic bytes de PNG, JPEG ou
   WebP. Qualquer outra coisa é falha, com o erro exato.
4. **Produzir o arquivo** — o arquivo é criado com o formato real
   detectado (veja o ponto do PNG abaixo). Em navegador, tenta ainda
   re-codificar para PNG de verdade via canvas; se falhar, entrega o
   arquivo original com o formato real registrado.
5. **Escrever o relatório de evidência** — e marcar a habilidade
   `gerar-imagem` como funcional, com a referência da missão.

### Sobre o PNG — honestidade de formato

Verificado em 2026-12-05 com uma chamada real: o Pollinations com
`model=flux` devolve **JPEG** (`content-type: image/jpeg`, magic
bytes `FF D8 FF`, 512×512 testado com 24.496 bytes). Não existe
parâmetro de formato documentado no endpoint gratuito.

Por isso a missão **nunca finge que um JPEG é PNG**:

- o arquivo baixado usa a extensão do formato real (`.jpg`, `.png`
  ou `.webp`) e a evidência registra o tipo verdadeiro;
- no navegador, a etapa 4 tenta converter para PNG de verdade
  (canvas → `toBlob("image/png")`). Se a conversão funcionar, o
  arquivo entregue é um PNG real; se falhar (CORS, sem canvas), o
  arquivo original é entregue e a evidência diz o formato real.

## Trava de identidade (NASH ID v1)

> Adicionada 2026-12-06, local, sem deploy. Motivo: o teste ao vivo
> no site mandou só o texto para o Pollinations e voltou um homem
> aleatório (cabelo longo liso, sem sorriso, sem piercings, peito nu
> tatuado, fundo cinza — 560.514 bytes). A missão concluiu as 5
> etapas sem erro: faltava a trava de identidade, não a execução.

- **Referência:** `IDENTIDADE.md` — mapa exato (sobrancelha: 1 barra
  curva só na direita; septum; lábio superior 2 acima; lábio
  inferior 2 na borda; abaixo do inferior só 1, do lado esquerdo,
  sem centro; cabelo cacheado mullet; SMOKY 2). A foto exata NÃO
  vai para o repo — só o mapa.
- **Missão nova:** `gerar-imagem-identidade` (`buildIdentityImageMission`
  / `startIdentityImageMission` em `nash-mission.js`). O pedido do
  usuário (máx. 300 caracteres) sempre carrega o mapa em inglês;
  a etapa `travar-identidade` falha antes de qualquer rede se algum
  dos 9 marcadores faltar no prompt. A missão genérica não muda.
- **Cartão novo na UI:** "Nash — retrato com identidade travada"
  (pré-preenche o pedido do Nash sorrindo). A evidência traz o
  checklist de 8 itens com o veredicto humano **"pendente"**.
- **Limite honesto:** o Pollinations é só texto — não aceita foto
  de referência. Esta trava é prompt + checklist; a trava de
  verdade é FaceID + Wan 2.1 no ComfyUI (Studio). O motor nunca
  declara que a identidade passou sozinho.

## Limites conhecidos do caminho gratuito

- O Pollinations é gratuito e sem chave, mas é um serviço de
  terceiros: pode ficar lento, limitar por IP ou sair do ar. A
  missão trata isso como falha com o erro exato, não como sucesso.
- Não há controle de estilo fino (seed é aleatória por missão;
  a mesma seed + mesmo prompt tende a repetir a imagem).
- Imagens geradas são 1024×1024 por padrão. Outros tamanhos exigem
  mudar `width`/`height` na definição da missão.
- O arquivo vive como Blob só enquanto a página está aberta. Depois
  de recarregar, a prévia e o download usam a URL do gerador (que
  está no registro da missão) — a imagem pode ser baixada de novo.

## O que NÃO foi construído (de propósito)

- **Vídeo, música, pesquisa, código e arquivos**: aparecem na tela
  de Missões como "em breve", com o motivo de cada um. Não são
  botões que fingem funcionar.
- **ComfyUI**: precisa de uma GPU — um PC com placa ou o PC
  gratuito na nuvem (Oracle Always Free / Codespaces / Colab).
  O gerador gratuito da Fase 1 existe justamente para entregar a
  primeira imagem real **antes** do PC gratuito ficar pronto.
  Quando o PC existir, a missão "Gerar imagem" ganha um segundo
  motor (ComfyUI local) sem mudar a interface de missões.
- **Sincronização entre dispositivos**: missões e habilidades vivem
  no `localStorage` deste navegador. Sincronizar é Fase 3.

## Arquivos desta fase

| Arquivo | O quê |
|---|---|
| `nash-mission.js` | Motor de missões, missão Gerar imagem, missão com identidade travada (NASH ID v1), registro de habilidades, placar, guarda custo zero |
| `IDENTIDADE.md` | Referência de identidade: mapa exato de piercings, cabelo, roupa e cenário; limite honesto da trava |
| `index.html` | Seção "Missões" + placar + painel da missão; carrega `nash-mission.js` |
| `App.js` | Liga a UI ao motor (placar, progresso, retomada, prévia, download, evidência) |
| `style.css` | Estilos da seção de missões |
| `sw.js` | `SHELL_VERSION` 3 → 4; `nash-mission.js` entra no shell do PWA |
| `FASE1.md` | Este documento |

Arquivos copiados sem mudança da main (base pós-PR #237):
`nash-router.js`, `nash-agent.js`, `manifest.json`,
`nash-config.example.js`.

## Testes

`node /tmp/nash-phase1-test.js` — fetch simulado, sem rede real,
sem chaves: **30 PASS, 0 FAIL**.

- (a) Missão completa com PNG simulado: evidência lista o arquivo
  real (nome, 1234 bytes, `image/png`); habilidade marcada funcional.
- (a2) JPEG devolvido: arquivo `.jpg` honesto, nunca PNG falso.
- (b) HTTP 500: retenta 1 vez, falha com "HTTP 500", etapa 1
  preservada, nenhum arquivo inventado.
- (c) Missão interrompida na verificação e retomada após "reload"
  (módulo recarregado, mesmo localStorage): validação pulada,
  download refeito, conclusão com evidência completa.
- (d) Placar: tudo "—" sem dados; contagens reais após teste.
- (e) Guarda custo zero: missão/etapa paga recusada antes de
  qualquer rede; nenhum padrão de chave no código.
- (f) Prompt vazio falha sem rede.

Verificação extra com rede real (2026-12-05): `GET` no Pollinations
devolveu HTTP 200, `image/jpeg`, 24.496 bytes, magic bytes JPEG
válidos — o caminho gratuito funciona de verdade.

Um FAIL apareceu durante o desenvolvimento e foi corrigido no motor:
`markSkillTested` não encontrava a habilidade num armazenamento
novo porque as sementes ainda não existiam — agora ele garante as
sementes antes de marcar.

## Próximo passo exato (deploy + primeiro PNG real)

1. Subir como nas PRs anteriores, a partir da main: branch
   `nash-phase1`, snapshot push dos arquivos alterados/criados
   (todos texto: `nash-mission.js`, `App.js`, `index.html`,
   `style.css`, `sw.js`, `FASE1.md`), abrir a PR e fundir.
   Não há arquivo de workflow neste deploy.
2. Depois do Pages publicar, abrir o Nash numa aba nova, rolar até
   "Missões", clicar em "Gerar imagem", escrever o prompt e gerar.
   A prova é a imagem na tela + o botão de download + o relatório
   de evidência — e o placar sai do "—" pela primeira vez.
3. Só depois disso, decidir a Missão 2 (a recomendação é o motor
   ComfyUI, quando o PC gratuito estiver pronto).
