# NASH FaceID — vídeo estilo @spikeandred com o rosto do dono

Frente B do pipeline de vídeo estilo @spikeandred **dentro do Nash**.
Objetivo: o gerador aceita foto(s) de referência e mantém aquele rosto nos
clipes — como fazem com artistas — seguindo o método NASH ID
(`~/workspace/nash-id/NASH-ID.md`).

> **Status: especificação + artefatos locais validados. Nada aplicado à
> branch, nenhum push/merge/deploy, nenhum segredo criado.**
> O teste ao vivo no Colab está pendente — ver `FACEID-VERIFY.md`.

## A decisão de arquitetura (o ponto honesto)

O FaceID instalado no notebook é **SD 1.5**: o arquivo baixado é
`ip-adapter-faceid_sd15.bin` (célula 4) e os nós são do `ComfyUI_IPAdapter_plus`
(célula 3). **Não existe, no stack instalado, nenhum nó que aplique FaceID
direto no modelo Wan 2.1** (um DiT, com dimensões de cross-attention
diferentes das do SD 1.5). Inventar um `IPAdapterFaceIDOnWan` seria fingir
que o pipeline funciona.

O caminho suportado — e é exatamente o que o NASH ID já prescreve — é em
**duas etapas**:

| Etapa | O que acontece | Ferramenta |
|---|---|---|
| **A — Checkpoint Foto** | As 3 fotos da Trava Tripla (frente + perfil esq. + perfil dir.) condicionam o SD 1.5 via FaceID e geram a foto parada | `faceid-photo-checkpoint.json` |
| **Checkpoint humano** | O dono aprova a foto contra as 3 referências (critérios 1–6 do NASH ID §6). Sem aprovação, não há vídeo | olho humano |
| **B — Vídeo** | O Wan 2.1 anima **a partir da foto aprovada** (I2V), com movimento mínimo | `wan2.1-faceid-video.json` (832×480) ou `wan2.1-faceid-video-9x16.json` (480×832) |

A identidade chega ao vídeo por três âncoras, não por uma só: (1) a foto
aprovada é o `start_image` do `WanImageToVideo`; (2) a mesma foto é o
`ref_pad_image` (o próprio nó diz: ancora a identidade sem prender os
quadros); (3) `CLIPVisionEncode` da foto aprovada alimenta o
`clip_vision_output` do nó.

## Arquivos

```
faceid/
├── README.md                    # este arquivo
├── FACEID-API.md                # desenho da API de upload/validação + contrato do gateway
├── FACEID-VERIFY.md             # passo a passo do teste ao vivo (Colab, navegador)
├── faceid-validate.js           # validação (foto + workflow + payload), sem GPU, sem deps
├── colab_upload_helper.py       # instalador das fotos no Colab (valida, limpa EXIF, copia)
├── run-tests.sh                 # sh run-tests.sh  →  Node + Python
├── workflows/
│   ├── faceid-photo-checkpoint.json      # Etapa A — FaceID SD1.5, Trava Tripla
│   ├── wan2.1-faceid-video.json          # Etapa B — Wan I2V 832×480, 33 frames @16fps ≈ 2 s
│   ├── wan2.1-faceid-video-9x16.json     # Etapa B — variante vertical 480×832 (9:16)
│   ├── wan2.1-faceid-video-vace.json     # Etapa B — variante VACE (primeiro quadro + referência)
│   └── wan2.1-faceid-e2e.json            # A+B num só grafo — SÓ teste de fumaça, sem checkpoint
└── tests/
    ├── faceid-validate.test.js  # 30 testes do módulo JS
    ├── validate-workflows.test.js # 26 testes dos 5 workflows
    └── colab_helper_test.py     # 14 testes do helper Python
```

## Testes (locais, sem GPU)

```sh
cd ~/workspace/nash-video-spike/faceid
sh run-tests.sh
```

Última execução (2026-12-08): **70/70 — 56 Node + 14 Python, 0 falhas.**

O que os testes provam: JSON válido; grafo íntegro (nós conhecidos, links
resolvem, slots dentro do intervalo, sem ciclo); entradas obrigatórias
presentes; payload dentro do limite do gateway (50.000 bytes); Trava Tripla
encadeada; 9:16; VACE; validação de foto (formato por assinatura, tamanho,
dimensões, EXIF/GPS) e da Trava Tripla.

O que os testes **não** provam (só o ao vivo prova): que o FaceID carrega no
ComfyUI do Colab, que o rosto segura na foto, que o vídeo mantém o rosto do
início ao fim. Ver `FACEID-VERIFY.md`.

## Inventário de nós (com prova de origem)

**Do notebook `~/workspace/nash-colab/NASH_Colab.ipynb`:**

- Célula 3 — clona `cubiq/ComfyUI_IPAdapter_plus` e instala `insightface` +
  `onnxruntime`. Comentário da célula: "PuLID NÃO foi instalado de propósito
  — ele é voltado a SDXL; o perfil de imagem do NASH é SD 1.5".
- Célula 4 — baixa: `ip-adapter-faceid_sd15.bin` (96.740.574 B),
  `CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors`,
  `buffalo_l.zip` (InsightFace), `wan2.1_t2v_1.3B_fp16.safetensors`,
  `umt5_xxl_fp8_e4m3fn_scaled.safetensors`, `wan_2.1_vae.safetensors`,
  `wan2.1_vace_1.3B_fp16.safetensors`, `clip_vision_h.safetensors`,
  `RealESRGAN_x4plus.pth`, `DreamShaper8_LCM.safetensors`.
- Célula 9 — workflow de imagem provado: `CheckpointLoaderSimple`,
  `CLIPTextEncode`, `EmptyLatentImage`, `KSampler` (lcm, 4 passos, cfg 1.5),
  `VAEDecode`, `SaveImage`.
- Célula 10 — workflow Wan T2V provado: `UNETLoader`, `CLIPLoader` (type
  `wan`), `VAELoader`, `EmptyHunyuanLatentVideo`, `ModelSamplingSD3`
  (shift 8), `KSampler` (uni_pc, simple, 30 passos, cfg 6), `VAEDecode`,
  `CreateVideo`, `SaveVideo`.
- Célula 11 — `LoadImage`, `UpscaleModelLoader`, `ImageUpscaleWithModel`.
- Célula 6 — gateway: só `POST /prompt`, `GET /system_stats`, `/history/<id>`,
  `/view`; `MAX_REQUEST = 50_000` bytes; **sem rota de upload**.
- Célula 7 — túnel `trycloudflare` p/ `127.0.0.1:8000` (o gateway, não o
  ComfyUI direto). URL e token mudam a cada sessão.

**Do `ComfyUI_IPAdapter_plus` (repo `cubiq`, `main`, `NODE_CLASS_MAPPINGS`):**

- `IPAdapterFaceID` — entradas obrigatórias: `model`, `ipadapter`, `image`,
  `weight`, `weight_faceidv2`, `weight_type`, `combine_embeds`, `start_at`,
  `end_at`, `embeds_scaling`; opcionais: `clip_vision`, `insightface`.
  Retorna `(MODEL, face_image)`.
- `IPAAdapterFaceIDBatch` — mesmo contrato, `unfold_batch=True` (o nome
  registrado tem o erro de digitação `IPAAdapter`, com dois As — usar exato).
- `IPAdapterModelLoader` (`ipadapter_file`), `IPAdapterInsightFaceLoader`
  (`provider`, `model_name` ∈ `buffalo_l`, `antelopev2`),
  `IPAdapterUnifiedLoaderFaceID` (presets `FACEID`, `FACEID PLUS - SD1.5
  only`, `FACEID PLUS V2`, …).
- `PrepImageForClipVision`.

**Do núcleo do ComfyUI (`comfy_extras/nodes_wan.py`, `main`):**

- `WanImageToVideo` — `start_image`, `ref_pad_image`, `clip_vision_output`
  opcionais; `width/height/length/batch_size`; saídas
  `(positive, negative, latent)`.
- `WanVaceToVideo` — `reference_image`, `control_video`, `strength`; saídas
  `(positive, negative, latent, trim_latent)`.
- `WanFirstLastFrameToVideo`, `TrimVideoLatent`.
- `CLIPVisionLoader` / `CLIPVisionEncode` (`nodes.py`, núcleo).

## Dependências explícitas / o que falta

1. **FaceID direto no Wan: NÃO EXISTE neste stack.** Não é bug, é limite do
   desenho: o adaptador é SD 1.5. A Etapa A + I2V é o caminho, não um
   paliativo envergonhado — é o que o NASH ID manda fazer.
2. **`FACEID PLUS V2` e `FACEID PLUS - SD1.5 only`: presets existem no
   loader, mas os arquivos de modelo correspondentes NÃO são baixados pela
   célula 4.** Só `FACEID` (v1) está disponível sem baixar mais nada.
   Se o teste ao vivo mostrar que o v1 não segura o rosto, o próximo passo
   é baixar `ip-adapter-faceid-plusv2_sd15.bin` — não inventar o arquivo.
3. **`IPAAdapterFaceIDBatch` (batch das 3 fotos num só nó) existe, mas o
   workflow usa 3 `IPAdapterFaceID` encadeados** — o encadeamento é
   diretamente suportado pelo código lido (`apply_ipadapter` retorna o
   modelo patchado; encadear é o uso padrão). O batch é a alternativa a
   testar no ao vivo se o encadeamento pesar demais no rosto.
4. **VACE é variante, não caminho principal**: o modelo `wan2.1_vace_1.3B`
   está baixado, o nó existe, mas nunca foi executado. O workflow
   `wan2.1-faceid-video-vace.json` é a aposta documentada caso o I2V
   simples deixe o rosto derivar.
5. **Upload pelo gateway é impossível** (sem rota `/upload`, limite de
   50 KB por request). O upload é manual no Colab + `colab_upload_helper.py`.
   Mudar isso exigiria editar o gateway — fora do escopo desta frente, sem
   aprovação.
6. **Números de VRAM/tempo no T4 são estimativas do teste anterior**, não
   desta frente: o Wan T2V 832×480/33 frames já rodou no Colab em
   2026-12-07 (vídeo validado); o I2V soma `clip_vision_h` + o encode da
   imagem — cabe no mesmo envelope, mas só o ao vivo confirma.

## Como isto se encaixa no NASH ID

| Pilar NASH ID | Implementação aqui |
|---|---|
| Trava Tripla (§3.1) | 3 `IPAdapterFaceID` encadeados: frente (peso 0,8), perfil esq. (0,6), perfil dir. (0,6) |
| Roupa Separada (§3.2) | O prompt da foto descreve roupa/cenário; o rosto vem SÓ das fotos. O prompt do vídeo idem. Nenhum quadro de roupa entra como referência de rosto |
| Movimento Mínimo (§3.3) | Prompt do vídeo: dolly lento, parado, piscar/respirar. Nada de andar p/ a câmera |
| Checkpoint Foto antes do Vídeo (§3.4) | A Etapa B só aceita `NASH_FACEID_CHECKPOINT_approved.png` — arquivo que só existe depois da aprovação humana da Etapa A |

## Regras desta frente

- Nada vai para a branch, main, deploy ou segredo sem aprovação do dono.
- Nenhum número inventado: o que não foi medido aparece como "—" ou como
  estimativa declarada.
- Falha registrada, nunca escondida: se o rosto deformar no ao vivo, o
  registro vai para `FACEID-VERIFY.md` (seção de resultado) e para o
  progresso — não se troca a referência para "ajudar" o gerador.
