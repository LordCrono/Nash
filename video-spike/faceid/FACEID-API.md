# FACEID-API — upload e validação da foto de referência

Documento de interface da frente FaceID (vídeo estilo @spikeandred dentro do
Nash). Define: como a foto de referência chega ao Colab, o que é validado,
como ela vira condicionamento no ComfyUI, e como o NASH ID se encaixa.
Nada aqui executa nada — é o contrato que o app Nash e o operador do Colab
seguem.

Fontes: `~/workspace/nash-colab/NASH_Colab.ipynb` (células citadas),
`~/workspace/nash-id/NASH-ID.md`, `ComfyUI_IPAdapter_plus`
(`NODE_CLASS_MAPPINGS`, `cubiq/main`), núcleo do ComfyUI
(`comfy_extras/nodes_wan.py`, `nodes.py`).

## 1. Visão geral — o fluxo em 6 passos

```
1. USUÁRIO (iPhone)                2. NASH APP (navegador)
   3 fotos (frente, esq., dir.)  →   faceid-validate.js valida tudo
                                      ANTES de qualquer upload
        │
        ▼
3. COLAB (navegador, aba do notebook)
   upload manual das 3 fotos p/ /content/ (painel Files)
   + colab_upload_helper.py: valida de novo, tira EXIF, instala
        │
        ▼
4. ETAPA A — foto checkpoint          5. APROVAÇÃO HUMANA
   POST /prompt faceid-photo-          dono compara a foto com as
   checkpoint.json → PNG               3 referências (critérios 1–6)
        │                              → instala como ..._approved.png
        ▼
6. ETAPA B — vídeo
   POST /prompt wan2.1-faceid-video.json (ou -9x16 / -vace)
   → GET /history → GET /view → MP4
```

**Por que o passo 3 é manual:** o gateway do notebook (célula 6) só expõe
`POST /prompt`, `GET /system_stats`, `GET /history/<id>` e `GET /view`, com
`MAX_REQUEST = 50_000` bytes. **Não há rota `/upload`**, e 50 KB não cabem
uma foto. A foto só entra no ComfyUI como arquivo em
`/content/ComfyUI/input/`, referenciada pelo nome num nó `LoadImage`.
Mudar o gateway para aceitar upload é trabalho futuro, fora desta frente.

## 2. Endpoints (gateway — célula 6 do notebook)

Base: a URL pública do túnel (`https://<id>.trycloudflare.com`, célula 7) +
`Authorization: Bearer <token>`. **URL e token mudam a cada sessão do Colab**
(célula 13) e o token vive em `/content/nash_gateway_token.txt` — nunca vai
para código, chat ou frontend.

| Método + rota | Para quê | Limites / notas |
|---|---|---|
| `GET /system_stats` | Saúde do ComfyUI atrás do gateway | 200 = vivo |
| `POST /prompt` | Enviar um workflow (Etapa A ou B) | Corpo JSON `{"prompt": {...}}` ≤ **50.000 bytes**; resposta `{"prompt_id": ...}` |
| `GET /history/<prompt_id>` | Saber se terminou; ler `outputs` | `prompt_id` casa com `^[a-f0-9-]{16,80}$` |
| `GET /view?filename=…&subfolder=…&type=output` | Baixar o PNG/MP4 gerado | `filename` casa com `SAFE_NAME`; `type` ∈ `output`, `temp` |
| qualquer outra rota | — | **404 `{"error":"Route not allowed"}`** — inclui `/upload`, `/object_info`, `/queue` |

Sem token ou com token errado: `401 {"error":"Unauthorized"}`.
Corpo > 50.000 bytes: `413 {"error":"Request too large"}`.
Falha no workflow (nó ausente, modelo ausente, erro de execução): o
`/history/<id>` traz `"status": {"status_str": "error"}` — ver o log em
`/content/comfyui.log`.

> **`/object_info` NÃO passa pelo gateway.** A checagem de nós instalados
> (passo 0 do `FACEID-VERIFY.md`) é feita **dentro do Colab**, numa célula,
> contra `http://127.0.0.1:8188/object_info` — a célula 8 do notebook já faz
> isso e lista os nós `FaceID`/`IPAdapter` carregados.

## 3. Upload da foto de referência

### 3.1 Nomes canônicos (o que os workflows esperam)

| Papel (NASH ID) | Nome no `ComfyUI/input/` | Origem |
|---|---|---|
| Frente | `faceid_front.jpg` | foto do usuário |
| Perfil esquerdo | `faceid_left.jpg` | foto do usuário |
| Perfil direito | `faceid_right.jpg` | foto do usuário |
| Foto aprovada | `NASH_FACEID_CHECKPOINT_approved.png` | saída da Etapa A, após aprovação |

Os nomes casam com o `SAFE_NAME` do gateway
(`/^[A-Za-z0-9._-]{1,240}$/`) — sem espaço, acento ou barra.

### 3.2 Como a foto chega lá (operador, no Colab)

1. No Colab, painel **Files** → subir as 3 fotos para `/content/`
   (arrastar da máquina; ou `!wget <url>` se as fotos já estiverem
   hospedadas).
2. Numa célula, rodar:
   ```python
   !python3 colab_upload_helper.py --front frente.jpg --left esquerda.jpg --right direita.jpg
   ```
   (o arquivo `colab_upload_helper.py` desta frente precisa estar em
   `/content/` — subir junto com as fotos.)
3. O helper valida (mesmas regras do §4), normaliza a orientação EXIF,
   **remove todo o EXIF** (foto de celular carrega GPS) e copia para
   `/content/ComfyUI/input/` com os nomes canônicos. Se qualquer foto
   falhar, **nada é instalado** e o erro lista tudo o que falhou.
4. Depois da aprovação da Etapa A, instalar a foto aprovada:
   ```python
   !python3 colab_upload_helper.py --approved NASH_FACEID_CHECKPOINT_00001_.png
   ```
   O nome real do PNG sai do `GET /view` da Etapa A (o `SaveImage` numera
   com sufixo); o helper só aceita PNG e copia para o nome canônico.

### 3.3 Validação no app Nash (antes do upload) — `faceid-validate.js`

O app valida no navegador, sem GPU, antes de pedir o upload:

```js
const { validateTripleLock, buildPromptPayload } = require('./faceid-validate.js');
const check = validateTripleLock({ front, left, right }); // metadados do File + bytes
if (!check.ok) { /* mostrar check.errors, não subir nada */ }
```

Cada foto é descrita por `{ filename, sizeBytes, mimeType, width, height, buffer? }`
(`width`/`height` após decodificar a imagem no navegador; `buffer` opcional —
sem ele, tipo real e EXIF não são conferidos e isso vira aviso).

## 4. Regras de validação (iguais no JS e no Python)

| Regra | Limite | Severidade |
|---|---|---|
| Formato (assinatura dos bytes) | JPEG, PNG ou WebP | erro |
| Extensão bate com o conteúdo | `.jpg/.jpeg` ↔ JPEG etc. | erro |
| Tipo MIME | `image/jpeg`, `image/png`, `image/webp` | erro |
| Tamanho do arquivo | ≤ **10 MB** | erro |
| Dimensões | lado ≥ **512 px** | erro |
| Proporção largura/altura | **0,4 – 2,5** | erro |
| Nome do arquivo | só `A-Z a-z 0-9 . _ -` | erro |
| EXIF com GPS | — | **erro** (privacidade: remover antes de enviar) |
| EXIF `orientation` ≠ 1 | — | aviso (normalizar antes do upload) |
| 3 fotos presentes (Trava Tripla) | frente + esq. + dir. | erro se faltar alguma |
| 3 fotos diferentes | nomes e (tamanho, dimensões) distintos | erro se repetidas |
| As 3 fotos são da mesma pessoa? | — | **não validável por máquina** — conferência humana (NASH ID, Passo 1) |

## 5. Como a foto vira condicionamento

### 5.1 Etapa A — FaceID no SD 1.5 (`faceid-photo-checkpoint.json`)

```
LoadImage faceid_front.jpg ─┐
LoadImage faceid_left.jpg  ─┤
LoadImage faceid_right.jpg ─┘
IPAdapterModelLoader (ip-adapter-faceid_sd15.bin)
IPAdapterInsightFaceLoader (buffalo_l, CUDA)
CLIPVisionLoader (CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors)
        │
        ▼
IPAdapterFaceID #8  (frente, peso 0,8)  ── modelo DreamShaper8_LCM
        │  (saída MODEL alimenta o próximo)
        ▼
IPAdapterFaceID #9  (perfil esq., peso 0,6)
        │
        ▼
IPAdapterFaceID #10 (perfil dir., peso 0,6)
        │
        ▼
KSampler (lcm, 4 passos, cfg 1,5) → VAEDecode → SaveImage NASH_FACEID_CHECKPOINT
```

Detalhes que importam:

- **Por que 3 nós encadeados e não 1:** cada `IPAdapterFaceID` retorna o
  modelo patchado; encadear é o uso padrão do nó (`apply_ipadapter` clona
  o modelo e acumula o patch). A alternativa `IPAAdapterFaceIDBatch`
  (batch das 3 fotos num só nó) existe no `NODE_CLASS_MAPPINGS`, mas o
  encadeamento é o comportamento lido no código-fonte — o batch fica como
  variante a testar no ao vivo.
- **Por que pesos 0,8 / 0,6 / 0,6:** a frente trava a identidade; os perfis
  complementam sem dominar. São valores iniciais — o teste ao vivo calibra.
- **O prompt NÃO descreve o rosto** (NASH ID §4): texto só descreve roupa
  e cenário. Rosto só se trava com foto.
- **Os nós que aplicam FaceID recebem `clip_vision` e `insightface`
  explícitos** (entradas opcionais do nó) em vez do `IPAdapterUnifiedLoaderFaceID`,
  para que cada arquivo carregado seja exatamente o que a célula 4 baixou.
  O loader unificado fica como alternativa documentada (presets `FACEID`,
  `FACEID PLUS - SD1.5 only`, `FACEID PLUS V2` — mas só o preset `FACEID`
  tem o arquivo presente; ver §7).

### 5.2 Etapa B — Wan 2.1 I2V (`wan2.1-faceid-video.json`)

```
LoadImage NASH_FACEID_CHECKPOINT_approved.png ──┬── start_image
                                                ├── ref_pad_image
                                                └── CLIPVisionEncode (clip_vision_h)
UNETLoader wan2.1_t2v_1.3B_fp16 + CLIPLoader umt5 (type wan)
+ VAELoader wan_2.1_vae
        │
        ▼
WanImageToVideo (832×480, 33 frames, batch 1)
        │
        ▼
ModelSamplingSD3 (shift 8) → KSampler (uni_pc, simple, 30 passos, cfg 6)
→ VAEDecode → CreateVideo (16 fps) → SaveVideo video/NASH_FACEID
```

A identidade chega ao vídeo por 3 âncoras: `start_image` (o quadro inicial
**é** a foto aprovada), `ref_pad_image` (a mesma foto preenche os quadros de
padding — o tooltip do nó: "anchoring identity without pinning frames") e
`clip_vision_output` (a semântica da foto aprovada). Parâmetros de amostragem
idênticos aos da célula 10, que já gerou vídeo Wan válido no Colab.

Variante vertical: `wan2.1-faceid-video-9x16.json` — mesmo grafo, `480×832`
(9:16 aproximado, divisível por 16 como o nó exige; a foto quadrada é
recortada ao centro pelo nó).

Variante VACE: `wan2.1-faceid-video-vace.json` — `UNETLoader
wan2.1_vace_1.3B_fp16` + `WanVaceToVideo` com `reference_image` = foto
aprovada + `TrimVideoLatent` (`trim_amount: 1` — a referência ocupa 1 quadro
latente no início, descartado após amostrar). Não é o caminho principal:
nunca foi executado; é o plano B se o I2V simples deixar o rosto derivar.

### 5.3 E2E (`wan2.1-faceid-e2e.json`) — só teste de fumaça

Foto + vídeo num só grafo (a imagem decodificada da Etapa A alimenta direto
o `WanImageToVideo`). **Pula o checkpoint humano — proibido para entrega
real.** Serve para provar que o grafo combinado executa de ponta a ponta
numa sessão onde o operador já viu a foto sair certa.

## 6. Montagem do payload — `buildPromptPayload`

```js
const { payload, bytes } = buildPromptPayload(workflow, {
  text: { '11': 'novo prompt da foto', '6': 'novo prompt do vídeo' },
  seed: { '14': 1234, '3': 5678 },
  image: { '5': 'faceid_front.jpg' },
});
fetch(BASE_URL + '/prompt', {
  method: 'POST',
  headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
  body: payload,
});
```

- Clona o workflow, aplica os overrides, revalida o grafo e **rejeita se o
  corpo passar de 50.000 bytes** (limite real do gateway, célula 6).
- Seeds fixos nos arquivos (`20261207` foto, `20261208` vídeo) para
  reprodutibilidade; o operador muda o seed por take via override.
- `Content-Type: application/json` é obrigatório: o gateway só aceita corpo
  JSON com `{"prompt": {...}}` (célula 6).

## 7. Dependências e o que NÃO está disponível

| Item | Estado |
|---|---|
| FaceID v1 (`ip-adapter-faceid_sd15.bin` + CLIP-ViT-H + `buffalo_l`) | Baixado pela célula 4 — disponível |
| `IPAdapterFaceID`, `IPAdapterModelLoader`, `IPAdapterInsightFaceLoader`, `CLIPVisionLoader`, `CLIPVisionEncode` | Nós existem — usados nos workflows |
| `IPAAdapterFaceIDBatch` | Nó existe (nome com o typo `IPAAdapter`) — alternativa não usada no workflow principal |
| `IPAdapterUnifiedLoaderFaceID` (presets) | Nó existe — alternativa não usada; preset `FACEID PLUS V2` e `FACEID PLUS - SD1.5 only` **não têm o arquivo de modelo baixado** |
| FaceID aplicado direto ao modelo Wan | **NÃO EXISTE** neste stack — o adaptador é SD 1.5; não inventar o nó |
| PuLID | Não instalado de propósito (célula 3: voltado a SDXL) |
| Upload via gateway (`/upload`) | **Não existe** — rota retorna 404; upload é manual no Colab |
| `/object_info` via gateway | **Não existe** — checagem de nós é feita dentro do Colab |
| `WanFirstLastFrameToVideo` | Nó existe no núcleo — não usado aqui (o checkpoint usa 1 quadro, não 2) |
| LoRA de identidade / treino | Fora do escopo da v1 (NASH ID §9.3) |

## 8. Erros — o que cada falha significa

| Sintoma | Causa provável | Ação |
|---|---|---|
| `401 Unauthorized` | Token errado ou sessão nova (token muda por sessão) | Copiar o token novo de `/content/nash_gateway_token.txt` |
| `413 Request too large` | Payload > 50.000 bytes | Não embutir imagem em base64; usar `LoadImage` por nome |
| `404 Route not allowed` | Rota fora da allowlist (ex.: `/upload`, `/object_info`) | Usar só as rotas do §2; upload é manual |
| `history.status_str == "error"` | Falha de execução (nó/modelo ausente, VRAM, prompt inválido) | Ler o fim de `/content/comfyui.log`; conferir passo 0 do `FACEID-VERIFY.md` |
| `LoadImage` não acha o arquivo | Foto não instalada em `ComfyUI/input/` ou nome diferente | Rodar o helper (§3.2) e conferir o nome canônico |
| Foto aprovada com rosto errado | FaceID não segurou (peso, foto ruim, ângulo faltando) | Refazer a Etapa A (máx. 3 tentativas); não animar foto reprovada |
| Vídeo com rosto derivando | I2V perdeu a identidade no movimento | Tentar a variante VACE; reduzir movimento; registrar a falha |
