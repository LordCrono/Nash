# IDENTIDADE — NASH ID v1 (referência de identidade do Nash)

> A identidade é do dono, o método é do Nash.
> Este arquivo é a referência que a missão de imagem usa para travar
> a identidade. Ele descreve o rosto — não o substitui por texto:
> a validação final é sempre visual, contra a foto exata.

## Foto exata (aprovada pelo dono)

- Arquivo local (NÃO vai para o repo — é a imagem do dono, e o
  repo é público):
  `workspace/imagine_media/media-generation-nash-labio-cima-embaixo-0-1fc88576-1217-4cca-aff1-5609f84e3dcb.webp`
  (486.032 bytes, aprovado pelo usuário em 2026-12-06: "Está exata")
- Versão sorrindo, mesma identidade:
  `workspace/imagine_media/media-generation-nash-sorrindo-ref-0-d7f00420-5102-4a65-bc47-25d384dd6e8d.webp`
- Referências originais (3 fotos do dono): frente, perfil esquerdo,
  perfil direito — a Trava Tripla do NASH ID (`~/workspace/nash-id/NASH-ID.md`).

## Mapa exato — o que nunca pode mudar

| Parte | Exato |
|---|---|
| Cabelo | Preto, cacheado, mullet — volume em cima e atrás, laterais curtas, cachos na testa. Nunca liso, nunca "arrumado" |
| Rosto | Formato, queixo, nariz e boca da foto exata. Sem embelezamento, sem simetria de catálogo |
| Bigode | Fino |
| Pintas | Pintinhas no rosto, como na foto exata |
| Corrente | Prateada, fina |
| Sobrancelha | **1 barra curva só na direita, 2 bolinhas na vertical** (uma acima, uma abaixo, bem juntinhas). Nada na esquerda. Não são dois piercings, não é uma bolinha só |
| Septum | Ferradura, 2 bolinhas |
| Lábio superior | 2 studs **ACIMA** do lábio superior, esquerdo e direito |
| Lábio inferior | 2 studs **NA borda** do lábio inferior, esquerdo e direito |
| Abaixo do lábio inferior | Só **1 stud, do lado esquerdo**. Sem centro e sem lado direito |
| Roupa | SMOKY 2 — gótica preta pesada, jaqueta com correntes, botas New Rock |
| Cenário | Estacionamento subterrâneo à noite, neon azul e violeta, fumaça, real, sem exagero |

## Como a missão usa este mapa

`nash-mission.js` (NASH ID v1) carrega o mapa em `NASH_IDENTITY`:

1. `buildIdentityPrompt(pedido)` — o pedido do usuário (máx. 300
   caracteres) + o mapa em inglês, compacto. O gerador sempre
   recebe o pedido travado, nunca o pedido solto.
2. Etapa `travar-identidade` — verificação programática do prompt:
   os 9 marcadores do mapa precisam estar no texto. Faltou um, a
   missão falha antes de qualquer rede, com a lista do que faltou.
3. Evidência — o relatório traz o checklist de 8 itens com o
   veredicto humano **"pendente"**. O motor não enxerga pixels e
   nunca declara que a identidade passou: o dono confere a imagem
   lado a lado com a foto exata e aprova.

## Por que o teste ao vivo falhou (evidência)

Em 2026-12-06, a missão genérica mandou só o texto ("Nash
sorrindo, close-up, cabelo cacheado...") para o Pollinations e
voltou um homem aleatório: cabelo longo liso, boca fechada sem
sorriso, sem septum nem piercings no lábio, peito nu tatuado,
fundo cinza liso, marca d'água pollinations.ai — arquivo
`browser-download-20261206T070725.990091262Z-1-nash-imagem-nash-sorrindo-close-up-cabelo-cacheado-p-311315.png`
(560.514 bytes). A missão concluiu as 5 etapas sem erro: o
problema não foi a execução, foi a ausência de trava de identidade.

## Limite honesto desta trava

- O Pollinations é **só texto**: não aceita foto de referência.
  Esta trava é prompt + checklist — ela reduz muito a chance de
  vir um rosto aleatório, mas não garante a identidade como um
  modelo com a foto na entrada garantiria.
- A trava de verdade é **FaceID + Wan 2.1 no ComfyUI** (Studio),
  onde a foto entra de fato no gerador. Esta trava é o passo
  antes dele: o máximo que o caminho gratuito sem GPU entrega.
- Se a imagem gerada com a trava ainda divergir, a falha é
  registrada (qual item do checklist falhou) e a missão é refeita
  — nunca aprovada por cima.

## Regras

- Nada aqui vai para a branch sem aprovação do dono.
- A foto exata nunca é copiada para o repo.
- Nada pago, nenhuma chave, nenhum segredo.
