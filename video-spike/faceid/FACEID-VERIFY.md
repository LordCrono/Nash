# FACEID-VERIFY — teste ao vivo no Colab (passo a passo)

Roteiro do teste que falta: executar o pipeline FaceID de ponta a ponta no
Colab, com GPU real, e provar (ou refutar) que o rosto se mantém nos clipes.
**Este teste exige navegador** (aba do Colab + upload das fotos) — fora do
alcance desta frente, que só validou tudo localmente sem GPU.

Pré-requisitos: conta Google com acesso ao Colab gratuito, as 3 fotos de
referência do dono (frente, perfil esquerdo, perfil direito — as mesmas do
NASH ID), e os arquivos desta frente copiados para a máquina que vai operar
o Colab (workflows + `colab_upload_helper.py`).

Tempo estimado: **40–60 minutos** (estimativa a partir da sessão anterior:
o Wan T2V levou ~6 min por clipe no T4; a Etapa A leva 1–2 min). Não é
promessa — a GPU gratuita varia.

## Passo 0 — Subir o ambiente e conferir os nós (obrigatório)

1. Abrir `~/workspace/nash-colab/NASH_Colab.ipynb` no Colab, runtime **GPU (T4)**.
2. Rodar as células **1 a 8** em ordem (Run all). Ao fim da célula 8, copiar:
   - `COMFYUI_BASE_URL` (ex.: `https://<id>.trycloudflare.com`)
   - `COMFYUI_API_TOKEN` (o token impresso pela célula 6)
   - Confirmar na saída da célula 8 que os modelos estão listados e que
     aparece a linha `Nós FaceID/IPAdapter carregados: ...` com nomes
     `FaceID`/`IPAdapter` — se aparecer `NENHUM`, parar aqui: rodar a
     célula 3 de novo e reiniciar o runtime.
3. Numa célula nova, conferir **todos** os nós que os workflows usam
   (o gateway não expõe `/object_info` — a checagem é local, no Colab):

   ```python
   import requests
   info = requests.get("http://127.0.0.1:8188/object_info", timeout=60).json()
   precisam = ["CheckpointLoaderSimple","CLIPTextEncode","EmptyLatentImage","KSampler",
     "VAEDecode","SaveImage","UNETLoader","CLIPLoader","VAELoader","LoadImage",
     "ModelSamplingSD3","CreateVideo","SaveVideo","CLIPVisionLoader","CLIPVisionEncode",
     "IPAdapterModelLoader","IPAdapterInsightFaceLoader","IPAdapterFaceID",
     "WanImageToVideo","WanVaceToVideo","TrimVideoLatent"]
   faltam = [n for n in precisam if n not in info]
   print("FALTAM:", faltam if faltam else "nenhum — pode continuar")
   ```

   **Critério de passagem do passo 0:** `FALTAM: nenhum`. Se faltar
   `WanImageToVideo`, `WanVaceToVideo` ou `TrimVideoLatent`, o ComfyUI do
   Colab está desatualizado (nós Wan do núcleo) — atualizar o clone do
   ComfyUI e reiniciar. Se faltar `IPAdapterFaceID`, a célula 3 falhou —
   ver `/content/comfyui.log`.

## Passo 1 — Instalar as 3 fotos

1. Subir `colab_upload_helper.py` para `/content/` (painel Files).
2. Subir as 3 fotos de referência para `/content/` (painel Files).
3. Rodar:

   ```python
   !python3 colab_upload_helper.py --front frente.jpg --left esquerda.jpg --right direita.jpg
   ```

   (trocar pelos nomes reais dos arquivos subidos.)
4. **Critério de passagem:** saída `OK front -> .../faceid_front.jpg`,
   `OK left -> .../faceid_left.jpg`, `OK right -> .../faceid_right.jpg`,
   sem `ERRO`. Se houver erro (GPS no EXIF, foto pequena, nome inválido),
   corrigir a foto e repetir — **não contornar a validação**.

## Passo 2 — Etapa A: gerar a foto checkpoint

Enviar o workflow da Etapa A (o JSON está em
`workflows/faceid-photo-checkpoint.json` — colar o conteúdo num `POST`
via célula, ou subir o arquivo e ler com `json.load`):

```python
import json, time, requests
from pathlib import Path
url = Path("/content/nash_public_url.txt").read_text().strip()
token = Path("/content/nash_gateway_token.txt").read_text().strip()
H = {"Authorization": "Bearer " + token}
wf = json.load(open("/content/faceid-photo-checkpoint.json"))
sub = requests.post(url + "/prompt", headers=H, json={"prompt": wf}, timeout=60)
sub.raise_for_status()
pid = sub.json()["prompt_id"]
print("prompt_id:", pid)
for _ in range(120):  # até 4 min
    item = requests.get(url + "/history/" + pid, headers=H, timeout=20).json().get(pid, {})
    if item.get("status", {}).get("status_str") == "error":
        raise RuntimeError("Etapa A falhou — ver /content/comfyui.log")
    outs = item.get("outputs", {})
    if outs:
        info = next(v["images"][0] for v in outs.values() if v.get("images"))
        break
    time.sleep(2)
img = requests.get(url + "/view", headers=H,
                   params={"filename": info["filename"], "subfolder": info.get("subfolder", ""),
                           "type": info.get("type", "output")}, timeout=60)
Path("/content/NASH_FACEID_CHECKPOINT_candidato.png").write_bytes(img.content)
print("foto salva:", len(img.content), "bytes")
```

**Observar:** `prompt_id` retornado (200), nenhum `status_str == "error"`,
PNG válido (começa com `\x89PNG`). Tempo esperado: 1–2 min.

## Passo 3 — Checkpoint humano (NASH ID, Pilar 4)

1. Baixar `/content/NASH_FACEID_CHECKPOINT_candidato.png` e abrir **lado a
   lado com as 3 fotos de referência**.
2. Julgar com os critérios 1–6 do NASH ID §6:
   1. rosto igual nos 3 ângulos (quem conhece a pessoa reconhece);
   2. cabelo preservado (volume, cachos, corte);
   3. piercings no lugar (todos os visíveis nas referências, na mesma posição);
   4. sem embelezamento (sem simetria perfeita, sem "modelo de catálogo");
   5. sem exagero (roupa/cenário/luz dentro do pedido);
   6. dois clones, um rosto (se houver dois clones — nesta v1, um clone só).
3. **Passou:** instalar como foto aprovada e seguir para o passo 4.
   **Falhou:** registrar o que falhou (qual marcador mudou), voltar ao
   passo 2 com outro seed (máx. **3 tentativas**). Na 3ª falha, parar e
   tentar: peso da frente 0,8 → 1,0; ou trocar a foto de perfil mais fraca.
   **Nunca animar uma foto reprovada** — o vídeo piora, nunca conserta.

```python
!python3 colab_upload_helper.py --approved NASH_FACEID_CHECKPOINT_candidato.png
# esperado: OK approved -> /content/ComfyUI/input/NASH_FACEID_CHECKPOINT_approved.png
```

## Passo 4 — Etapa B: gerar o clipe (paisagem)

Mesmo envio do passo 2, com `workflows/wan2.1-faceid-video.json`, mas o
polling vai até **30 minutos** (a célula 10 do notebook usa o mesmo limite
para o Wan):

```python
# igual ao passo 2, trocando o arquivo e o limite do loop para range(900)
# e aceitando "videos" ou "images" em outputs (a célula 10 aceita os dois).
```

**Observar:** o vídeo volta como MP4/WebM/MOV válido (cabeçalho `ftyp` ou
`\x1aE\xdf\xa3`), com 33 frames a 16 fps (≈ 2 s). Baixar para
`/content/NASH_FACEID_clipe1.mp4` e assistir inteiro.

## Passo 5 — Medir a consistência do rosto (número + olho)

A validação é visual e humana (NASH ID §9.1) — mas um número ao lado do
olho impede autoengano. Medir com o próprio InsightFace `buffalo_l`, que
já está no Colab (não baixa nada novo — aponta para a cópia do notebook):

```python
import cv2, numpy as np, insightface
app = insightface.app.FaceAnalysis(name="buffalo_l",
    root="/content/ComfyUI/models/insightface",
    providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
app.prepare(ctx_id=0, det_size=(640, 640))
def emb_bgr(img):
    faces = app.get(img)
    assert faces, "nenhum rosto detectado"
    return max(faces, key=lambda f: f.bbox[2] * f.bbox[3]).normed_embedding
ref = emb_bgr(cv2.imread("/content/faceid_front.jpg"))  # foto de frente original
cap = cv2.VideoCapture("/content/NASH_FACEID_clipe1.mp4")
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
for i in [0, 8, 16, 24, n - 1]:
    cap.set(cv2.CAP_PROP_POS_FRAMES, i)
    ok, frame = cap.read()
    cos = float(ref @ emb_bgr(frame))
    print(f"frame {i:2d}: cos = {cos:.3f}")
```

**Como ler o número (proposta inicial, a calibrar na primeira execução —
não é um corte provado):** embeddings ArcFace (`w600k_r50`) da mesma pessoa
costumam ficar em **0,30–0,60** e de pessoas diferentes abaixo de **0,20**.
Proposta de aceite: **cos ≥ 0,35 em todos os quadros amostrados**.
Se o número e o olho discordarem, **o olho do dono vence** e a divergência
é registrada — o número é companhia, não juiz.

**Critério de aceite do clipe (visual, NASH ID §6, itens 7–8):**
- 7. rosto estável do início ao fim (o rosto do quadro 1 é o do último);
- 8. sem troca de identidade no movimento (piscar/respirar não mudam o rosto).

## Passo 6 — Repetir: 3 clipes seguidos (a prova de consistência)

Repetir os passos 4–5 **duas vezes mais, com seeds diferentes**
(mudar o `seed` do nó `3` no workflow — ex.: `20261209`, `20261210`).
São **3 clipes consecutivos** com a mesma foto aprovada.

**Critério de aceite da frente:** os 3 clipes passam nos itens 7–8
visualmente **e** têm cos ≥ 0,35 em todos os quadros amostrados.
- 3/3 → FaceID + Wan seguram o rosto: frente aprovada.
- 2/3 → instável: registrar qual clipe falhou e como (deriva progressiva?
  troca súbita? em qual quadro?), tentar a variante VACE (passo 7) antes
  de declarar falha.
- 1/3 ou 0/3 → frente reprovada: o I2V simples não segura a identidade
  com estes parâmetros. Registrar e parar — não insistir trocando a
  referência.

## Passo 7 — Variante vertical 9:16

Um clipe com `workflows/wan2.1-faceid-video-9x16.json` (480×832), mesmo
roteiro dos passos 4–5 (seed novo). Critério: mesmo aceite do passo 6
(itens 7–8 + cos ≥ 0,35). A foto aprovada é quadrada — o nó recorta ao
centro; se o rosto sair cortado, a foto do checkpoint precisa ser refeita
em retrato (fora do escopo deste teste — registrar).

## Passo 8 (opcional) — Variante VACE

Só se o I2V simples falhar no passo 6: um clipe com
`workflows/wan2.1-faceid-video-vace.json`, mesmo roteiro. Observar em
especial se o primeiro quadro sai com artefato (o `trim_amount: 1`
descarta o quadro da referência — se o vídeo começar com 1 quadro
estranho, o trim está errado; registrar).

## Escada de falhas (o que fazer quando algo quebra)

| Sintoma | Ação |
|---|---|
| Passo 0: falta nó Wan | Atualizar o clone do ComfyUI, reiniciar runtime, repetir |
| Passo 0: falta `IPAdapterFaceID` | Rodar a célula 3 de novo; ver `/content/comfyui.log` |
| Passo 2: `status_str == "error"` | Fim do `/content/comfyui.log`; erro típico: `LoadImage` não achou `faceid_*.jpg` (repetir passo 1) ou VRAM (fechar outras sessões) |
| Passo 3: foto reprovada 3× | Ajustar pesos (frente 1,0) ou trocar a foto de perfil mais fraca; se persistir, registrar como limite do FaceID v1 |
| Passo 5: cos < 0,35 mas o olho aprova | Registrar os números e confiar no olho; o corte 0,35 é proposta, não lei |
| Passo 5: cos cai ao longo do clipe | Deriva progressiva — tentar VACE (passo 8) e/ou reduzir `length` para 17 frames |
| Sessão cai no meio (Colab gratuito) | Refazer do passo 0 — URL e token mudam; nada persiste entre sessões |
| Quota de GPU esgotada | Parar e remarcar — não usar outra conta para contornar (o FAQ do Colab proíbe) |

## Evidência a registrar (preencher ao executar)

```markdown
## Resultado do teste ao vivo — FaceID (data: ____/____/________)
- Sessão Colab: GPU ______, célula 8 OK? ( ) sim ( ) não
- Passo 0 — nós: faltam? ______
- Passo 1 — helper: OK? ( ) sim ( ) não — saída: ______
- Etapa A — prompt_id: ______ | tentativas: ___ | seed final: ______
- Checkpoint (critérios 1–6): ( ) aprovado ( ) reprovado — o que falhou: ______
- Clipe 1 — seed ______ | arquivo ______ bytes | cos frames: ___ ___ ___ ___ ___ | visual 7–8: ( ) ok ( ) fail
- Clipe 2 — seed ______ | arquivo ______ bytes | cos frames: ___ ___ ___ ___ ___ | visual 7–8: ( ) ok ( ) fail
- Clipe 3 — seed ______ | arquivo ______ bytes | cos frames: ___ ___ ___ ___ ___ | visual 7–8: ( ) ok ( ) fail
- 9:16 — seed ______ | arquivo ______ bytes | cos: ___ ___ ___ ___ ___ | visual: ( ) ok ( ) fail
- VACE (se rodado) — seed ______ | resultado: ______
- VEREDITO: ( ) aprovado 3/3 ( ) instável 2/3 ( ) reprovado
- Observações: ______
```

Sem este registro preenchido, o teste não conta como feito — vira só uma
tentativa que deu certo uma vez (NASH ID §5, Passo 7).
