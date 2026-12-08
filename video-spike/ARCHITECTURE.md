# NASH Video Spike — Arquitetura do gerador de vídeos estilo @spikeandred

**Status:** plano de arquitetura — somente leitura e planejamento. Nada editado, nada
enviado, nenhum segredo criado, nenhum deploy.
**Data:** 2026-12-07 ~23:00 -03.
**Escopo:** gerador de vídeos verticais curtos estilo @spikeandred DENTRO do Nash,
com montador + rosto de referência (FaceID / NASH ID). Foco do usuário: gerador nos
níveis do Spike com rosto de referência — o rosto do usuário como caso principal
(método NASH ID) e qualquer foto de referência como caso geral.

**Referência estética (verificada 2026-12-07):** Spike é criador no Instagram
(640 mil seguidores), Reels verticais curtos, montagens surreais com visuais de IA,
clipes de 1–3 s, hip-hop, estética street/cinemática.

---

## 1. Base da auditoria

### 1.1 Checkout usado

| Item | Valor |
|---|---|
| Árvore auditada | `~/workspace/nash80s/integration/combined/` (árvore combinada F2 + mounts, sem `.git`) |
| Head que ela representa | `308925c1` — branch `fix/comfyui-first-png-lcm-fast-path-v1` |
| Como sei que representa esse head | `~/workspace/nash90s/PROGRESSO.md` registra: mounts verificados byte a byte idênticos a `combined/` antes do push; commits `151eb4d3` (F2) + `308925c1` (mounts); clone fresco da branch no head `308925c1`: suíte **888/888, 0 falhas**, CI verde |
| Outros checkouts locais (mais antigos, NÃO usados) | `~/workspace/nash-consolidate/personality-fix/` (`960d9879`), `~/workspace/nash-consolidate/allowlist-push/` (`7a76f7c`) |
| Notebook auditado | `~/workspace/nash-colab/NASH_Colab.ipynb` (14 células, regenerado com a correção da célula 10) e `combined/notebooks/NASH_ComfyUI_Colab.ipynb` (versão da branch) |

### 1.2 O que já foi provado ao vivo (não é plano — é evidência)

- **Primeira imagem ComfyUI:** 208.972 bytes, PNG 512×512 validado por magic bytes
  (Colab T4, workflow `sd15-lcm`, 4 passos).
- **Primeiro vídeo Wan 2.1:** MP4 validado (ISO Media), 2.434.092 bytes, **374 s**,
  30/30 passos — `832×480, 33 frames, 16 fps, 30 passos, cfg 6, uni_pc`.
  Ou seja: **~6 min de T4 por clipe de ~2 s**.
- **Upscale 4x:** OK (2048×2048, 2.815.257 bytes).
- **FaceID:** 24 nós carregados (validação por `object_info` na célula 3 do notebook).
- **Geradores unificados ao vivo no preview** (head `7a76f7c`): um prompt, dois botões
  (“Criar imagem” / “Gerar vídeo”); o botão de vídeo fica desabilitado até importar
  um workflow API `.json` em “Mais opções”.

### 1.3 Regras-mãe que este plano respeita

1. **NASH ID** (`~/workspace/nash-id/NASH-ID.md`): identidade se trava com 3 ângulos,
   roupa separada, movimento mínimo, **foto antes do vídeo**. Um `fail` em identidade
   derruba a entrega inteira.
2. **Trava de identidade (PR #239, mergeada na main, commit `90a46ed`)**: o prompt
   travado precisa conter os marcadores exatos (mapa de piercings etc.) ou a etapa
   `travar-identidade` falha de forma não-recuperável.
3. **Protocolo de progresso contínuo:** nada conta como feito sem teste real com
   evidência. Simulação não conta.
4. **Grátis primeiro:** nada pago sem autorização. Colab/Kaggle/Codespace são os
   únicos executores de GPU.

---

## 2. Mapa do que EXISTE hoje (por peça, com arquivo)

### 2.1 Geração de vídeo — existe, mas é “workflow cru”

| Peça | Arquivo | Estado |
|---|---|---|
| Workflow Wan 2.1 T2V 1.3B | `public/workflows/wan2.1-t2v-1.3b-api.json` | **Existe.** 11 nós: `UNETLoader` (wan2.1_t2v_1.3B_fp16), `CLIPLoader` (umt5, type `wan`), `VAELoader` (wan_2.1_vae), `EmptyHunyuanLatentVideo` (**832×480, 33 frames**), `KSampler` (30 passos, cfg 6, `uni_pc`/`simple`), `CreateVideo` (16 fps), `SaveVideo`. Prompt via placeholder `{{NASH_PROMPT}}`. Teste de schema em `tests/comfyui-video-workflow.test.js`. |
| Submissão genérica de workflow | `src/index.js` — `POST /api/comfyui/jobs` (~l.1568) | **Existe.** Aceita workflow arbitrário (≤ 50 KB no JSON, ≤ 48 KB no `submitComfyWorkflow`), exige `approveExecution: true`, sessão válida, mesma origem, rate limit. Devolve `promptId`. |
| Acompanhamento de job | `src/index.js` — `GET /api/comfyui/jobs/:promptId` (~l.1568) + `getComfyHistory()` em `src/comfyui.js` | **Existe.** Lê `history/:promptId`, classifica `pending/completed/failed`, lista até 30 saídas com `mediaKind` (`video`/`audio`/`image`). Corrige o bug da célula 10 do notebook: lê `images` + `gifs` + `videos` + `audio`. |
| Download de saída | `src/index.js` — `GET /api/comfyui/output` (~l.1542) + `getComfyOutput()` em `src/comfyui.js` | **Existe.** Proxy autenticado com validação de nome/subpasta, MIME permitido inclui `video/mp4`, `video/webm`, `video/quicktime`; **limite de 60 MB**; PNG validada por CRC. |
| Ferramentas de vídeo no runtime | `src/tool-runtime.js` — `video.submit` (validação l.108, dispatch l.271), `video.status` (l.110), `video.retrieve` (l.112); `src/tool-registry.js` l.26–28 | **Existem.** `video.submit` exige `workflow` + `confirmed: true`, limite de entrada 52 KB; `video.status`/`video.retrieve` exigem `promptId`. Executor declarado: `comfyui-video-workflow` / `comfyui-video-history` / `comfyui-video-output`. |
| Allowlist do `mission.run` | `src/tool-runtime.js` l.168; `src/command-channel.js` — `MISSION_ALLOWLIST` (l.73), `MUTATING_MISSION_TOOLS`, `CONFIRMATION_REQUIRED_TOOLS` (l.129: `video.submit: "confirmed"`) | **Existe e já inclui vídeo.** `video.submit`, `video.status`, `video.retrieve` estão na allowlist; `video.submit` exige `confirmed` + `humanApprovalRef` (o canal nunca preenche — só repassa aprovação do usuário). `mission.run` já tem checkpoint + resume (`tool-runtime.js` l.504–524: `video.submit` pendente retoma como `video.status`). |
| UI do Studio (vídeo) | `public/App.js` (~l.2547–2720) + `public/index.html` l.439–440 | **Existe, parcial.** Botão “Gerar vídeo” compartilha o prompt da imagem; exige workflow `.json` importado + checkbox `video-approve`; injeta o prompt no workflow (`injectVideoPrompt`); polling até 240 tentativas (~30 min); renderiza `<video>` + botão “Salvar na Biblioteca”. |
| Testes de vídeo | `tests/comfyui-video-workflow.test.js`, `tests/comfyui-video-studio.test.js`, `tests/comfyui-history-video.test.js`, `tests/multimodal-tools.test.js` | **Existem.** Schema do workflow Wan, polling do Studio, histórico com vídeo, validação de `video.submit`. |

### 2.2 Geração de imagem — existe e é o caminho do checkpoint de identidade

| Peça | Arquivo | Estado |
|---|---|---|
| Builder txt2img | `src/comfyui.js` — `buildComfyTxt2ImgWorkflow()` (~l.302) | Perfis `standard` (1024×1024, 20 passos, cfg 7) e `sd15-lcm` (512×512, 4 passos, cfg 1,5, sampler `lcm`). |
| Builder img2img LCM | `src/comfyui.js` — `buildComfyLcmImg2ImgWorkflow()` (~l.328) | SD 1.5 LCM a partir de imagem de referência já no ComfyUI (`LoadImage` + `VAEEncode`, denoise 0,45). É o padrão mais próximo do que o FaceID-still vai precisar. |
| Rota de imagem | `src/index.js` — `POST /api/comfyui/generate` (~l.1457) | Usa `buildComfyTxt2ImgWorkflow` ou img2img-LCM quando há `referenceFilename`; checkpoint fixo `DreamShaper8_LCM.safetensors` no caminho do runner Kaggle. |
| Upload de referência | `src/comfyui.js` — `validateComfyReferenceMultipart()` (~l.22) + `uploadComfyImage()`; `src/index.js` — `POST /api/comfyui/upload-image` (~l.1508) | **Existe, mas travado ao runner Kaggle.** Validação forte: multipart 1 arquivo no campo `image`, PNG/JPEG/WEBP ≤ 12 MB, assinatura de arquivo conferida contra o MIME. **GAP: a rota exige `getActiveComfyRunnerEnv(env)` (Kaggle); sem runner ativo retorna 503 — não há upload para o endpoint ComfyUI estático (Colab).** Ver §3.2. |
| Workflows de imagem | `public/workflows/sdxl-quality-t2i-api.json`, `public/workflows/sdxl-reference-img2img-api.json` | Existem. Nenhum workflow FaceID, nenhum workflow VACE. |

### 2.3 FaceID / identidade — o modelo existe no notebook; o protocolo existe no papel; a fiação NÃO existe no Worker

| Peça | Onde | Estado |
|---|---|---|
| FaceID no Colab | `~/workspace/nash-colab/NASH_Colab.ipynb`, células 2–4 | **Instalado e validado.** `ComfyUI_IPAdapter_plus` (clone), `ip-adapter-faceid_sd15.bin` (96,7 MB), `CLIP-ViT-H-14-laion2B-s32B-b79K` (2,5 GB), `insightface` + `onnxruntime`, `buffalo_l` (~2,9 GB). Célula 3 conta **24 nós FaceID/IPAdapter** via `object_info`. |
| Wan VACE 1.3B no Colab | Notebook, célula 4 (`ENABLE_VACE`) | **Instalado.** `wan2.1_vace_1.3B_fp16.safetensors` (4,3 GB) + `clip_vision_h.safetensors` (1,26 GB). |
| Wan T2V 1.3B no Colab | Notebook, célula 4 (`ENABLE_VIDEO`) | **Instalado.** `wan2.1_t2v_1.3B_fp16.safetensors` (2,8 GB) + `umt5_xxl_fp8_e4m3fn_scaled` + `wan_2.1_vae`. |
| Método NASH ID | `~/workspace/nash-id/NASH-ID.md` (280 linhas) + `~/workspace/nash-phase1/IDENTIDADE.md` | **Especificação pronta e testada 1× no chat** (2 clones SMOKY, foto aprovada → vídeo dolly lento). 4 pilares, 8 critérios de validação (§6), ficha v1. |
| Trava de identidade (código) | `~/workspace/nash-phase1/nash-mission.js` — etapa `travar-identidade` (~l.600), `IDENTITY_CHECKLIST` (8 itens), `checkIdentityPrompt()` | **Existe fora da branch.** Na main via PR #239 (mergeada, commit `90a46ed`). |
| Trava de identidade na branch | `combined/src`, `combined/public` | **AUSENTE — grep por `travar-identidade`, `IDENTITY_CHECKLIST`, `checkIdentityPrompt`, `NASH ID` retorna zero.** Divergência D1 (main andou; consolidação não contém #239/#243/#240). O plano de vídeo NÃO pode assumir a trava; precisa incluí-la no próprio escopo ou aguardar a reconciliação D1. |
| FaceID no Worker / Studio | — | **AUSENTE.** Nenhum builder de workflow FaceID, nenhuma rota, nenhum teste, nenhuma referência a `FaceID`/`VACE` em `src/` ou `tests/` (só `wan2.1` no workflow T2V). |

### 2.4 Áudio / Beats — existe e já é “trap por padrão”

| Peça | Arquivo | Estado |
|---|---|---|
| Engine de padrões | `src/beats/beat-engine.js` | **Existe.** `STYLES = ["trap", "boom-bap", "house", "minimal"]`, `trap` é o padrão; `bpm` (faixa validada), `steps`, `swing`, `seed`, `bars`; `generatePattern()` determinístico por seed; `stepDurationSeconds()` (1 semicolcheia = `60/bpm/4`), `barDurationSeconds()`, duração total do padrão. 26 testes. |
| Renderizador WAV | `src/beats/renderer.js` — `renderPatternWav()` (l.317) | **Existe.** Renderiza o padrão para WAV real (o WAV de demonstração, 352.844 bytes / 4,0 s, foi verificado byte a byte). |
| Rota | `src/index.js` — `POST /api/beats/generate` (~l.2652) | **Existe.** `format: "wav"` devolve `audio/wav`; sem `format` devolve o JSON do padrão. Sessão + mesma origem + rate limit. |
| Ferramenta no runtime | `audio.synthesize` (allowlist, `CONFIRMATION_REQUIRED_TOOLS`) | **Existe.** |
| O que falta para o vídeo | — | **Sincronização com o corte.** O motor sabe a duração exata de cada passo/compasso, mas nada hoje converte BPM em grade de corte, nem mistura WAV com vídeo. |

### 2.5 Compute / executores — existe, mas só despacha imagem

| Peça | Arquivo | Estado |
|---|---|---|
| Plano de compute | `src/compute.js` — `buildComputePlan()`, `probeComputePlan()` (cache 15 s, fingerprint SHA-256) | **Existe.** Executores: `cloudflare-workers-ai`, `comfyui`, `comfyui-secondary`, `google-colab` (`manual_session_only`, nunca despacha). Health check autenticado em `system_stats`. `failoverCapabilities: ["image", "video_workflow"]` quando os dois ComfyUI estão saudáveis. |
| Rota de plano | `src/index.js` — `GET /api/compute/plan` (~l.1224) | Existe. |
| Rota de execução | `src/index.js` — `POST /api/compute/execute` (~l.1139) | **Só imagem.** Rejeita qualquer `taskType !== "image"`. Não há `/api/compute/execute` para vídeo — o vídeo passa por `/api/comfyui/jobs` (workflow cru). |
| Runner Kaggle | `src/comfyui-runner-session.js` (sessão ≤ 6 h, endpoint `*.trycloudflare.com`, token de gateway) | Existe. Sessão efêmera registrada no DO. |
| F3 (Colab → preview) | `~/workspace/nash-colab-link/` (README, SECRETS, WORKFLOW-ADDITION.patch, `nash-preview-final.yml`, 12/12 testes) | **Em andamento em tarefa paralela — NÃO TOCAR.** Falta: sessão nova + 5 segredos (`COMFYUI_BASE_URL`, `COMFYUI_API_TOKEN` etc.) + upload do workflow + disparo manual. Cota liberada 2026-12-07 17:52 -03; sessão nova 20:31–21:11 -03 rodou com túnel vivo. |

### 2.6 Armazenamento — existe no código, quebrado no deploy

| Peça | Arquivo | Estado |
|---|---|---|
| Biblioteca de mídia | `src/assets.js` (`putAsset`/`listAssets`/`readAsset`/`removeAsset`) + `src/index.js` — `/api/assets` (~l.1083) | **Código existe; binding ausente.** Usa `env.NASH_R2`; `wrangler.jsonc` **não declara nenhum binding R2** (só `AI`, `NASH_MEMORY`, `LOGIN_RATE_LIMITER`). Resultado: `/api/assets` retorna 503 “O bucket R2 ainda não está conectado” — fato já registrado no PROGRESSO.md (Fase 5, item 15). Limite 25 MB por asset; tipos permitidos incluem `video/mp4`, `video/webm`, `audio/wav`. |
| Persistência durável | Durable Object `NashMemory` (`src/index.js`, `src/control-plane.js`) | Existe (chats, Nashverse, memória). Não há namespace de “projeto de vídeo” — ver §5.4. |
| Missões / checkpoints | `src/mission-sequencer.js`, `src/tool-runtime.js` (checkpoint + resume), `~/workspace/nash-phase1/nash-mission.js` (localStorage, fora da branch) | O padrão de checkpoint existe no Worker; a missão de vídeo vai reutilizá-lo (§5.4). |

### 2.7 O que NÃO existe em lugar nenhum (lista fechada)

1. **Montador.** Nenhum `ffmpeg`, nenhum `MediaRecorder`, nenhum `VideoEncoder`,
   nenhum concatenador, nenhuma EDL/timeline em `src/`, `public/` ou `tests/`.
   (Busca por `ffmpeg|montag|assemble|VideoEncoder|MediaRecorder` retorna zero fora
   de MIME types.)
2. **Perfil vertical 9:16.** Nenhum workflow, perfil ou constante com `9:16`,
   `480×832` ou `vertical`. Tudo de vídeo hoje é `832×480` paisagem.
3. **Workflow Wan VACE (imagem → vídeo, primeiro/último quadro).** O modelo está
   instalado no Colab; não há workflow JSON nem builder no repo.
4. **Workflow FaceID.** Nenhum builder, nenhuma rota, nenhum teste.
5. **Projeto de vídeo** (vários clipes + áudio + montagem como uma unidade com
   estado). Cada `video.submit` hoje é um job isolado sem memória do anterior.
6. **Pack de estilo** (ex.: “spike”). Não há arquivo de pack, nem no Studio.
7. **Grade de cor / texto na tela / transições.** Nada.
8. **Upload de referência para o endpoint estático (Colab).** Só para o runner Kaggle.
9. **Rota de vídeo no `/api/compute/*`.** Só imagem.
10. **Medida numérica de similaridade facial** (NASH ID §11 item 5 — v2, declarado
    como limitação: hoje o juiz é o olho do dono).

---

## 3. Gargalos medidos (números reais, não estimativas de marketing)

| Medida | Valor | Fonte |
|---|---|---|
| 1 clipe Wan 2.1 (832×480, 33 f, 30 passos) | **374 s (~6,2 min) de T4** | Notebook, célula 10, sessão 2026-12-06 |
| 1 clipe Wan 2.1 (mesma sessão, 2026-12-07 20:31–21:11) | ~6 min (mesma ordem) | Relatório da sessão nova |
| Tamanho de 1 clipe | 2.434.092 bytes (MP4) | `file` + bytes verificados |
| Vertical 480×832 | **mesmo nº de pixels que 832×480** (399.360) → custo esperado ≈ igual | Cálculo direto; confirmar no Lote V0 |
| Vídeo Spike típico (15–20 s, clipes de ~2 s) | **8–10 clipes → ~50–60 min de T4** só de vídeo + stills + montagem | Derivado das medidas acima |
| Foto parada SD 1.5 LCM | 4 passos, 512×512 — segundos a ~1 min (não medido com FaceID; medir no Lote V2) | Perfil `sd15-lcm` |
| Limite de workflow | 48 KB (`MAX_WORKFLOW_BYTES`, `src/comfyui.js`) / 50 KB no JSON da rota | Código |
| Limite de saída ComfyUI | 60 MB (`getComfyOutput`) | Código |
| Limite da Biblioteca (`/api/assets`) | **25 MB por asset** | `src/assets.js` — um vídeo final de 15–20 s em 720p pode passar disso; ver §6 risco R7 |
| Polling do Studio (vídeo) | até 240 tentativas, ~30 min | `public/App.js` |
| Sessão Colab | efêmera; túnel + token mudam a cada sessão; sem garantia de T4 | PROGRESSO.md, bloqueio 5 |

**Consequência direta:** um vídeo Spike custa ~1 h de GPU gratuita. Sem checkpoint
por clipe, uma queda de sessão no clipe 8 joga ~50 min fora. Isso decide a
arquitetura do job (§4, decisão D3).

---

## 4. Decisões de arquitetura

### D1 — A montagem roda no host GPU (Colab), não no Worker nem no iPhone

**Decisão:** o montador é um endpoint novo no gateway do Colab
(`POST /montage`, a definir no notebook — ver §5.5), que recebe a EDL
(grade de cortes + transições + textos + grade de cor) e a trilha, roda
**ffmpeg no próprio host**, e devolve o MP4 final pelo mesmo túnel/token
do ComfyUI. O Worker só orquestra (monta a EDL, envia, acompanha, baixa);
o navegador só exibe e aprova.

**Motivo:**
- O Worker **não pode** rodar ffmpeg: sem binário, CPU limitada por request,
  subrequests limitados, e o output passaria pelo limite de 60 MB de qualquer forma.
- O iPhone 13 Mini **não deve** re-encodar 15–20 s verticais: `MediaRecorder` +
  canvas no Safari é real, mas lento, esquenta, drena bateria e a qualidade de
  re-encode por canvas é inferior; o usuário não tem computador.
- O host **já tem** os clipes no disco, o ffmpeg pré-instalado no Colab, e a GPU
  livre entre clipes. Montar onde os bytes já estão elimina 8–10 downloads/uploads.
- O Codespace `didactic waddle` (CPU) pode testar o endpoint de montagem sem GPU:
  ffmpeg é trabalho de CPU — a montagem em si não precisa de T4.

**Alternativa rejeitada:** montar no navegador (canvas + `MediaRecorder`) como
caminho principal. Mantida apenas como **prévia** opcional (sem re-encode, só
sequência de `<video>` com cortes duros) — nunca como o final.

### D2 — A identidade entra pela foto aprovada (NASH ID Pilar 4), não por FaceID direto no vídeo

**Decisão:** o fluxo de identidade é em duas etapas, sempre nesta ordem:

1. **Foto parada com FaceID (SD 1.5):** as 3 fotos da Trava Tripla sobem para o
   ComfyUI; o builder `buildComfyFaceIdStillWorkflow()` gera a imagem parada
   (foto de frente como FaceID principal; perfis como IPAdapter de apoio — ver
   §5.2); o dono **aprova ou recusa** a foto contra as 3 referências (critérios
   1–6 do NASH ID §6). Foto reprovada = volta ao passo 1, nunca anima.
2. **Vídeo a partir da foto aprovada (Wan VACE I2V):** a foto aprovada vira o
   **primeiro quadro** do workflow VACE; o clipe é uma animação daquela foto com
   **movimento mínimo** (dolly lento, câmera estável — NASH ID Pilar 3).
   Um único still aprovado pode ser o primeiro quadro de **todos** os clipes do
   projeto (cortes duros entre clipes são a estética Spike; ver §6 risco R2).

**Motivo:**
- O FaceID instalado no notebook é **SD 1.5** (`ip-adapter-faceid_sd15.bin`).
  **Não existe** nó IPAdapter/FaceID para Wan 2.1 T2V 1.3B no notebook — injetar
  FaceID direto no T2V exigiria nós comunitários não instalados nem validados.
- O Wan VACE **aceita primeiro/último quadro como condicionamento** — é o caminho
  oficial do modelo para imagem → vídeo, já instalado (4,3 GB) e já validado no
  Colab. A identidade viaja nos pixels do quadro aprovado, não num embedding.
- É exatamente o Pilar 4 do NASH ID, já testado 1× no chat com resultado melhor
  que a referência solta: foto aprovada → vídeo de dolly lento segurou a
  identidade; andar para a câmera deformou.
- A trava de identidade (PR #239) opera no **prompt travado da foto** — onde ela
  já existe e funciona — em vez de tentar travar um prompt de vídeo, onde os
  marcadores de rosto se diluem em 33 frames.

**Alternativa rejeitada (por enquanto):** Wan 2.2 TI2V com IPAdapter, LoRA de
identidade treinado, ou PuLID. Todos fora da v1: LoRA exige treino (NASH ID §9.3
— decisão do dono, custo declarado); PuLID não está instalado; Wan 2.2 não está
no notebook. Reavaliar na v2 (§7).

### D3 — O vídeo é um job durável com checkpoint por clipe (no DO), não uma chamada longa

**Decisão:** um “projeto de vídeo” é uma entidade persistente no Durable Object
`NashMemory` (novo namespace `video-projects`), com estado por clipe:
`pending → submitted (promptId) → completed (output) | failed`, mais a EDL e a
trilha. Cada clipe é um passo com checkpoint, no mesmo padrão do `mission.run`
(checkpoint + resume + evidência). A sessão do Colab pode cair no clipe 8 de 10:
ao retomar, só os clipes faltantes são re-enviados.

**Motivo:**
- Custo de ~1 h de GPU por vídeo (§3) torna o recomeço do zero inaceitável; a
  cota gratuita do Colab já esgotou uma vez (2026-12-06 06:50 UTC) e a sessão é
  efêmera por definição.
- O padrão já existe e já é testado: `mission.run` retoma `video.submit`
  pendente como `video.status` (`src/tool-runtime.js` l.504–524); o DO já persiste
  chats e Nashverse; não inventar um segundo sistema de fila.
- O usuário fecha o navegador e volta depois: o projeto continua existindo no
  servidor (o Studio hoje já faz polling de até 30 min por job isolado; o projeto
  estende isso para horas, com o estado visível ao reabrir).

**Alternativa rejeitada:** orquestrar tudo no navegador com `localStorage`
(como `~/workspace/nash-phase1/nash-mission.js` faz). O iPhone fecha abas, o
`localStorage` é por navegador, e 1 h de polling em segundo plano no Safari não
é confiável.

### D4 — Vertical 9:16 é um perfil de workflow próprio, nunca crop de paisagem

**Decisão:** novos workflows `wan2.1-vace-i2v-vertical-1.3b-api.json` e
`wan2.1-t2v-vertical-1.3b-api.json` com `EmptyHunyuanLatentVideo` **480×832**,
33 frames, 16 fps, 30 passos — gerados nativamente em vertical.

**Motivo:** cortar um clipe 832×480 para 9:16 descarta 42% do quadro, tira o
sujeito do centro e quebra a composição que o modelo gerou; a identidade e o
cenário sofrem juntos. O Wan gera nativamente em qualquer aspecto pelo mesmo
custo (mesmo nº de pixels, §3). O pack “spike” (§5.6) fixa 9:16 como padrão.

---

## 5. Arquitetura proposta — peças e interfaces

### 5.1 Visão geral do fluxo (caso principal: rosto do usuário)

```
1. ENTRADA        dono envia 3 fotos (frente / perfil esq. / perfil dir.)
                  + quadro de roupa (opcional) + pedido + pack "spike"
                  → POST /api/video/reference (validação §5.1.1)
2. TRAVA          builder FaceID gera a FOTO PARADA (SD 1.5)
                  → dono APROVA ou RECUSA (critérios NASH ID 1–6)
                  → prompt travado (trava de identidade, PR #239)
3. CLIPES         para cada cena: Wan VACE I2V a partir da foto aprovada
                  (primeiro quadro), 480×832, 33 f, movimento mínimo
                  → checkpoint por clipe no DO (D3)
4. TRILHA         Beats gera o padrão trap no BPM do projeto
                  → WAV via /api/beats/generate?format=wav
                  → grade de corte = grade de compassos (§5.5)
5. MONTAGEM       EDL (cortes + transições + textos + grade)
                  → POST /montage no gateway do Colab (ffmpeg, D1)
                  → MP4 final 9:16
6. ENTREGA        MP4 no Studio + Biblioteca + registro de evidência
                  (quais clipes, quais prompts, o que passou/falhou)
```

Caso geral (qualquer foto de referência): o passo 1 aceita **1 foto** (modo
“referência solta”, declarado como tal — sem Trava Tripla, sem promessa de
NASH ID). A UI marca a diferença honestamente: com 1 foto, o selo é
“referência única”; com 3, é “NASH ID travado”. Guardrail 4 do NASH ID vale
sempre: só fotos enviadas pelo dono, da pessoa indicada; foto de terceiro sem
consentimento não entra.

#### 5.1.1 Upload e validação da foto de referência

- **Reutilizar** `validateComfyReferenceMultipart()` (`src/comfyui.js` ~l.22):
  1 arquivo, campo `image`, PNG/JPEG/WEBP ≤ 12 MB, assinatura conferida.
- **Novo:** `POST /api/video/reference` aceita **até 3 arquivos** (`front`,
  `profileLeft`, `profileRight`) + `role` (`front` | `profile-left` |
  `profile-right` | `single`) + `projectId`. Cada arquivo passa na mesma validação.
  Resposta: `{ referencePackId, files: [{ role, name, subfolder, size, mime }] }`.
- **Gap a fechar no mesmo lote:** `POST /api/comfyui/upload-image` hoje exige o
  runner Kaggle (`src/index.js` ~l.1508). Generalizar para o **executor ativo**
  (runner Kaggle OU endpoint estático ComfyUI da F3): `getActiveComfyRunnerEnv(env)
  || env` — mesmo padrão já usado por `/api/comfyui/output`. Sem isso, o upload
  de referência não funciona no caminho Colab.
- **Armazenamento do pack:** R2 (`nash-assets/`, `src/assets.js`) como registro
  do dono + upload para o `input/` do ComfyUI para uso imediato. **Depende do
  binding `NASH_R2` em `wrangler.jsonc` (§2.6)** — hoje 503. Alternativa
  provisória honesta: guardar só no ComfyUI (efêmero) e avisar que o pack se
  perde quando a sessão cai; não fingir persistência.
- **Privacidade:** pack pertence ao dono; rota `DELETE /api/video/reference/:id`
  apaga do R2 e do ComfyUI (quando houver endpoint); nunca enviar as fotos a
  outro serviço; nunca incluir foto em log ou evidência pública.

### 5.2 FaceID no pipeline — `buildComfyFaceIdStillWorkflow()`

**Novo builder em `src/comfyui.js`**, ao lado dos dois existentes:

```js
// Assinatura proposta (a confirmar contra os nós instalados no Lote V2):
buildComfyFaceIdStillWorkflow({
  prompt,            // prompt travado (trava de identidade aplicada antes)
  checkpoint,        // DreamShaper8_LCM.safetensors (SD 1.5 LCM, mesmo do First PNG)
  referencePackId,   // 3 arquivos já no input/ do ComfyUI
  profile: "sd15-lcm",
})
// Nós (a validar no Lote V2 contra o object_info do Colab):
//   LoadImage ×3 (front / profile-left / profile-right)
//   CLIPVisionLoader (CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors)
//   IPAdapterFaceIDLoader (ip-adapter-faceid_sd15.bin) — foto de frente, peso 1.0
//   IPAdapter (padrão, não-FaceID) — perfis, peso baixo (estrutura/cabelo lateral)
//   CheckpointLoaderSimple + CLIPTextEncode + KSampler (lcm, 4 passos, cfg 1.5)
//   VAEDecode + SaveImage (prefixo NASH/identity)
```

**Pontos de decisão abertos (resolver no Lote V2, com teste real — não aqui):**
- (a) 3× FaceID empilhado vs. 1× FaceID + 2× IPAdapter padrão. Começar por (b)
  — é o que os nós instalados suportam sem gambiarra — e medir.
- (b) Se o IPAdapter padrão com os perfis piorar o rosto, cair para **só a foto
  de frente** no FaceID e usar os perfis apenas na validação humana (o dono
  compara a foto gerada com as 3). Registrar o resultado, não esconder.
- (c) Tamanho do still: 512×512 (perfil `sd15-lcm`, rápido) para aprovação;
  o VACE aceita o still como primeiro quadro e o re-escala para 480×832.
  Se o upscale do still degradar, gerar o still direto em 480×832 (SD 1.5
  aceita retângulo; medir VRAM/tempo).

**Checkpoint Foto (NASH ID Pilar 4) no Studio:** a foto gerada aparece lado a
lado com as 3 referências + checklist 1–6 com `pass`/`fail` por item
(`IDENTITY_CHECKLIST`, `~/workspace/nash-phase1/nash-mission.js`). O vídeo só
desbloqueia depois de `humanApprovalRef` na foto — o mesmo mecanismo de
confirmação que `video.submit` já exige (`command-channel.js` l.129).

### 5.3 Perfil vertical 9:16

- **Novos arquivos** (espelhar o T2V existente):
  - `public/workflows/wan2.1-t2v-vertical-1.3b-api.json` — T2V puro, 480×832.
  - `public/workflows/wan2.1-vace-i2v-vertical-1.3b-api.json` — VACE I2V,
    primeiro quadro = still aprovado, último quadro opcional (para
    continuidade entre clipes: o último quadro do clipe N pode ser o primeiro
    do clipe N+1 — ver §6 risco R2).
- **Novo perfil** no builder: `buildComfyTxt2ImgWorkflow()` já aceita `profile`;
  estender o vocabulário com `"vertical"` onde fizer sentido, ou criar
  `buildComfyVideoWorkflow({ kind: "t2v"|"vace-i2v", aspect: "9:16"|"16:9",
  firstFrame, lastFrame, prompt, steps, cfg })` em `src/comfyui.js`.
- **Testes:** espelhar `tests/comfyui-video-workflow.test.js` (schema, dimensões,
  links entre nós, placeholder `{{NASH_PROMPT}}`).

### 5.4 Job do montador — o projeto de vídeo

**Novo namespace no DO** (`NashMemory`, via `src/control-plane.js` — verificar a
API atual do DO antes de implementar; se não houver rota genérica, criar):

```
POST /api/video/projects
  { title, stylePackId: "spike", aspect: "9:16", bpm: 140, beatsStyle: "trap",
    clips: [{ id, prompt, motion: "dolly-lento", firstFrame: "still-aprovado",
              lastFrame?: "still-aprovado" }] }
  → { projectId, state: "draft", clips: [{ id, state: "pending" }] }

POST /api/video/projects/:id/clips/:clipId/submit
  → monta o workflow VACE vertical e chama video.submit (mesma allowlist/gates)
  → { clipId, promptId, state: "submitted" }

GET  /api/video/projects/:id
  → { projectId, state, clips: [{ id, promptId, state, outputs }] , audio, edl }

POST /api/video/projects/:id/assemble
  { edl, audioAssetId } → { montageJobId, state: "submitted" }  (ver §5.5)

GET  /api/video/projects/:id/output
  → MP4 final (proxy como /api/comfyui/output, limite 60 MB)
```

**Ferramentas novas no runtime** (espelhar o padrão `video.*`):
- `video.project.create`, `video.project.submit-clip`, `video.project.assemble`
  — entram na allowlist de `mission.run` (`src/tool-runtime.js` l.168 e
  `src/command-channel.js` `MISSION_ALLOWLIST`) como **mutating + confirmation**
  (`video.submit` já é o precedente: `confirmed` + `humanApprovalRef`).
  `video.project.status` / `video.project.get` entram como read-only.
- **Checkpoint por clipe:** reutilizar a semântica de `tool-runtime.js` l.504–524
  (pendente → retoma como `status`); o projeto persiste `promptId` + `outputs`
  por clipe no DO, então re-enviar só o que falta é trivial.
- **Evidência:** cada projeto registra `evidence` (prompts, still aprovado,
  promptIds, durações, falhas) — o mesmo padrão do `mission.run` (§5.1 do
  `mission-sequencer.js`: evidência verificada contra a saída bruta).

### 5.5 Montador — EDL + ffmpeg no gateway do Colab

**EDL (JSON, montado pelo Worker, versionado):**

```json
{
  "version": 1,
  "projectId": "…",
  "output": { "width": 480, "height": 832, "fps": 16, "codec": "libx264",
              "crf": 20, "preset": "medium", "audioCodec": "aac" },
  "audio": { "asset": "beats-trap-140bpm.wav", "startAt": 0, "ducking": false },
  "grade": { "lut": "spike-teal", "grain": 0.06, "contrast": 1.08, "saturation": 1.05 },
  "cuts": [
    { "clip": "clip-01.mp4", "in": 0.0, "out": 2.06, "transition": "hard",
      "text": { "content": "NASH", "at": 0.2, "dur": 1.2,
                "style": "spike-title" } },
    { "clip": "clip-02.mp4", "in": 0.0, "out": 1.93, "transition": "hard" }
  ]
}
```

**Grade de corte a partir do BPM (Beats):** com `bpm = 140`, 1 batida = 0,4286 s;
1 compasso (4 batidas) = 1,714 s; 1 clipe (33 f @ 16 fps) = 2,0625 s ≈ 4,8
batidas. O Worker calcula os pontos de corte com `stepDurationSeconds()` /
`barDurationSeconds()` (`src/beats/beat-engine.js`) e alinha cada `out` ao
múltiplo de batida mais próximo — o corte cai no beat, que é o que faz o Reel
“bater”. A trilha (WAV do Beats, `renderPatternWav()`) tem duração conhecida
(`patternDurationSeconds()`); o projeto só fecha quando `Σ cortes ≤ duração
da trilha` — senão o Worker estende a trilha (mais `bars`) antes de montar.

**Transições v1:** só `hard` (corte seco no beat) — é a estética Spike e é o
que o ffmpeg faz sem filtro complexo. `whip` (zoom rápido) e `glitch` (2 frames
de ruído) entram na v1.1 como filtros `zoompan`/`noise`, medidos um por vez.

**Texto na tela:** `drawtext` do ffmpeg, fonte DejaVu (presente no Colab) —
nunca texto gerado pelo modelo de vídeo (Wan 1.3B escreve texto mal; é risco
conhecido). Estilo `spike-title` no pack (§5.6).

**Grade de cor:** `eq`/`colorbalance` + `noise` (grain) via ffmpeg; LUT externa
só na v1.1 (arquivo `.cube` no pack, a validar).

**Endpoint no gateway (notebook, `build_notebook.py` — novo, a desenhar no
Lote V5):** `POST /montage` (mesma autenticação Bearer do ComfyUI, mesmo
túnel) recebe `{ edl, audioBase64? }`, resolve os clipes por `promptId` no
diretório de output do ComfyUI, roda ffmpeg, grava em `output/montage/` e
responde `{ filename, subfolder, type: "output" }` — reutilizando
`getComfyOutput()`/`getComfyHistory()` para download. A montagem em si é CPU;
testar primeiro no Codespace `didactic waddle` (sem gastar T4).

### 5.6 Trilha de áudio + sincronização (Beats)

- **Já existe:** `generatePattern()` (trap padrão, seed determinístico),
  `renderPatternWav()`, `POST /api/beats/generate?format=wav`.
- **Novo, pequeno:** `buildBeatGrid({ bpm, bars, clipFrames, fps })` em
  `src/beats/` — devolve `{ beatSeconds, barSeconds, clipSeconds, cuts[] }`
  (a grade de corte da §5.5). Teste puro, sem rede (como os 26 testes de Beats).
- **Mix:** o ffmpeg mistura o WAV da trilha com o áudio dos clipes (os clipes Wan
  nascem mudos — `CreateVideo` sem áudio — então v1 é só a trilha; `ducking` e
  voz ficam para v2).
- **Hip-hop completo:** o Beats gera padrão rítmico, não música com melodia/
  voz. Para “trilha hip-hop completa + voiceover” (pedido do usuário, 2026-12-07
  22:52 -03), o pack “spike” v1 usa Beats como base; sample/melodia/voz são v2
  e dependem de decisão de fonte (biblioteca livre vs. upload do usuário).

### 5.7 Pack de estilo “spike”

**Novo arquivo** `public/video-packs/spike.json` (+ teste de schema):

```json
{
  "id": "spike",
  "name": "Spike — street cinemático",
  "aspect": "9:16", "width": 480, "height": 832, "fps": 16, "clipFrames": 33,
  "clipSeconds": 2.0625,
  "bpm": 140, "beatsStyle": "trap",
  "motion": { "allowed": ["dolly-lento"], "forbidden": ["andar", "correr", "girar-cabeca"] },
  "negativePrompt": "low quality, blurry, static image, flicker, deformed, malformed anatomy, watermark, subtitles",
  "transitions": ["hard"],
  "text": { "font": "DejaVu Sans Bold", "size": 64, "color": "white",
            "stroke": "black", "position": "center-lower-third" },
  "grade": { "contrast": 1.08, "saturation": 1.05, "grain": 0.06 },
  "identity": { "method": "nash-id", "angles": 3, "checkpoint": "foto-antes-do-video" }
}
```

O pack é **dados, não código**: novos packs (ex.: outro criador) são novos JSONs,
sem tocar no runtime. O Studio lista os packs; o projeto referencia `stylePackId`.

### 5.8 Studio (UI) — o que muda

- **Aba “Vídeo Spike” no Studio unificado** (ao lado de “Criar imagem” /
  “Gerar vídeo”): (1) upload das 3 fotos + pedido; (2) foto parada com
  aprovação lado a lado; (3) lista de clipes com estado por clipe
  (`pending/submitted/completed/failed`, `promptId` visível — mesmo padrão do
  polling atual); (4) trilha (BPM + estilo + ouvir o WAV); (5) botão
  “Montar vídeo” (exige `approveExecution` + confirmação); (6) player do MP4
  final + “Salvar na Biblioteca”.
- **Regra de honestidade da UI (já vigente):** sem executor, o botão mostra o
  motivo real (“ComfyUI não conectado”, “sessão Colab caída”) — nunca finge
  disponível. O projeto mostra “—” onde não há dado real.
- **iPhone:** upload via `<input type=file accept=image/*>` (3 fotos da galeria);
  prévia do final em `<video playsinline>`; nada de console.

---

## 6. Dependências entre as peças

```
F3 (Colab → preview) ──► TUDO que executa ao vivo
  │   sem endpoint ComfyUI, nenhum lote roda de verdade (só testes unitários)
  │   dono: tarefa paralela — NÃO TOCAR AQUI
  │
  ├─► V0 vertical T2V ──► V3 VACE I2V (mesmo builder, + first frame)
  │        (mede tempo/VRAM vertical)
  │
  ├─► V1 upload triplo ──► V2 still FaceID ──► V3 clipe com rosto
  │   (generaliza upload p/     (precisa do pack     (precisa do still
  │    endpoint estático)        no input/)           aprovado)
  │
  ├─► V4 projeto durável (DO) ──► V6 montagem (precisa de clipes prontos)
  │   (independe de vídeo: dá p/ construir com mocks)
  │
  └─► V5 endpoint /montage no notebook ──► V6
      (precisa de sessão Colab nova p/ testar; dá p/ testar no Codespace CPU)

Beats (existe) ──► grade de corte (V5, puro, sem GPU) ──► V6
R2 binding (wrangler.jsonc) ──► pack persistente + vídeo final na Biblioteca
  (deploy; sem ele, pack vive só na sessão e final baixa via /api/comfyui/output)
Trava de identidade (PR #239, main) ──► V2 (prompt travado da foto)
  (ou incluir a trava no escopo do vídeo, ou aguardar D1)
```

### O que depende da F3 e o que anda sem ela

| Pode andar SEM a F3 (só código + testes) | Depende da F3 (precisa de GPU ao vivo) |
|---|---|
| V0: workflow vertical JSON + teste de schema | V0-real: 1 clipe vertical medido (tempo/VRAM) |
| V1: rota `/api/video/reference` + validação + testes (mock de fetch) | V1-real: upload de 3 fotos reais no Colab |
| V2: builder FaceID + testes de schema dos nós | V2-real: still gerado + aprovado pelo dono |
| V4: projeto no DO + ferramentas `video.project.*` + allowlist + testes | V4-real: projeto de 2 clipes de verdade |
| V5: `buildBeatGrid()` + EDL + teste do `/montage` no Codespace (CPU) | V5-real: `/montage` no Colab (sessão nova) |
| V6: UI do Studio (estados, aprovação, player) | V6-real: vídeo final 15–20 s validado |
| Pack `spike.json` + teste de schema | — |

**Ordem recomendada:** construir tudo que não precisa de GPU primeiro (V0–V5
código), e gastar a sessão de Colab numa única bateria de testes reais
(V0-real → V2-real → V3-real → V6-real), porque cada sessão é efêmera e a cota
é o recurso escasso.

---

## 7. Plano de lotes (pequenos, cada um com teste REAL — nada de simulação)

| Lote | Entrega | Arquivos tocados (previsto) | Teste real (evidência exigida) |
|---|---|---|---|
| **V0** | Perfil vertical T2V | `public/workflows/wan2.1-t2v-vertical-1.3b-api.json` (novo), `tests/comfyui-video-workflow.test.js` | 1 clipe 480×832 no Colab: MP4 validado + **tempo medido** (comparar com os 374 s de 832×480) |
| **V1** | Upload triplo + generalização p/ endpoint estático | `src/index.js` (`POST /api/video/reference`, generalizar `/api/comfyui/upload-image`), `src/comfyui.js` (reutilizar validador), testes | Upload das 3 fotos reais do usuário no Colab; `name` retornado confere com o `input/` |
| **V2** | Still FaceID + checkpoint Foto | `src/comfyui.js` (`buildComfyFaceIdStillWorkflow`), `public/workflows/faceid-still-sd15-api.json`, UI de aprovação, testes | 1 still gerado no Colab; dono aprova contra as 3 fotos com critérios 1–6 (placar registrado) |
| **V3** | Clipe VACE I2V com rosto | `public/workflows/wan2.1-vace-i2v-vertical-1.3b-api.json`, builder, testes | 1 clipe vertical a partir do still aprovado; critérios 7–8 (rosto estável do início ao fim) |
| **V4** | Projeto durável + ferramentas | `src/control-plane.js` / DO (namespace `video-projects`), `src/tool-runtime.js` + `src/tool-registry.js` + `src/command-channel.js` (allowlist), `src/index.js` (`/api/video/projects/*`), testes | Projeto de 2 clipes reais; matar a sessão no meio e retomar — só o clipe faltante re-envia |
| **V5** | Grade de corte + endpoint `/montage` | `src/beats/beat-grid.js` (novo), `~/workspace/nash-colab/build_notebook.py` + `NASH_Colab.ipynb` (endpoint `/montage`), testes | Montagem de 2 clipes pré-renderados no **Codespace (CPU)**; depois no Colab: MP4 com cortes no beat conferido por `ffprobe` |
| **V6** | Montagem completa + pack spike | `public/video-packs/spike.json`, EDL com texto + grade, `src/index.js` (`assemble`), testes | **1 vídeo final 15–20 s, 9:16, com rosto + trilha**, baixado e assistido; registro de evidência completo |
| **V7** | Studio “Vídeo Spike” | `public/App.js`, `public/index.html`, `public/style.css` | Fluxo inteiro no iPhone do usuário: upload → aprovar foto → montar → assistir |

**Fora da v1 (registrado, não prometido):** LoRA de identidade (NASH ID §11.6,
com autorização + custo declarado), medida numérica de similaridade facial
(§11.5), lip sync/fala (§9.3 — fora do escopo), trilha hip-hop completa com
melodia/voz (§5.6), transições `whip`/`glitch`, LUT externa, Wan 2.2/PuLID.

---

## 8. Riscos honestos

| # | Risco | Por que é real | Mitigação neste plano |
|---|---|---|---|
| **R1** | **~1 h de T4 por vídeo de 15–20 s** (8–10 clipes × ~6 min) | Medido: 374 s/clipe. A cota do Colab já esgotou uma vez; sessão efêmera | Checkpoint por clipe (D3); bateria única de testes por sessão; Codespace CPU para tudo que não é geração |
| **R2** | **Rosto deriva entre clipes** — cada clipe VACE é uma nova amostragem; o rosto pode “andar” de clipe a clipe | Wan 1.3B não tem memória de identidade entre jobs; VACE ancora só no primeiro quadro | Um único still aprovado como primeiro quadro de todos os clipes (D2); validar critérios 7–8 por clipe; se derivar, gerar still por clipe a partir do mesmo embedding e validar cada um (custo +tempo, registrado) |
| **R3** | **FaceID empilhado (3 ângulos) pode piorar** — pesos conflitantes, artefato, ou o nó ignorar 2 das 3 imagens | Não testado; o notebook só valida que os nós *existem* (24), não que a combinação funciona | Lote V2 testa (a) 1× FaceID + 2× IPAdapter e (b) só frente; escolhe pelo placar, não pela teoria |
| **R4** | **Movimento além do dolly deforma o rosto** (evidência do NASH ID: andar para a câmera foi o maior deformador) | Medido no chat (tentativa 8.2 vs 8.3) | Pack “spike” só permite `dolly-lento` (D2/D4); movimento maior é v2 com teste de limite (§11.4 do NASH ID) |
| **R5** | **Sessão Colab morre no meio do projeto** (cota, idle, queda de túnel) | Aconteceu: cota esgotada 2026-12-06 06:50 UTC; túnel 20:37 sobreviveu a 2 falhas de célula, mas não é garantido | D3 (retomada por clipe); nunca ligar valores velhos de URL/token (regra do PROGRESSO.md) |
| **R6** | **Wan 1.3B é o modelo pequeno** — movimento limitado, detalhe limitado, texto na tela ruim, 33 frames máx. prático no T4 15 GB | Arquitetura do modelo; 14B não cabe no T4 free com VACE junto | Texto e grade fora do modelo (ffmpeg, §5.5); 33 f/clipe é o formato Spike (1–3 s) por acidente feliz; 14B só se houver outro executor (fora do escopo) |
| **R7** | **Vídeo final pode passar de 25 MB** (limite da Biblioteca) e estourar o `getComfyOutput` se passar de 60 MB | 8 clipes × 2,4 MB ≈ 20 MB brutos; final H.264 720p 20 s ≈ 10–25 MB (limite) | Baixar o final via `/api/comfyui/output` (60 MB) como caminho principal; Biblioteca só se ≤ 25 MB; medir o tamanho real no Lote V6 antes de prometer |
| **R8** | **R2 ausente no `wrangler.jsonc`** — pack e final sem persistência no Worker | Confirmado: `/api/assets` 503 hoje | Lote V1 documenta o provisório (só ComfyUI, efêmero); binding R2 é deploy e precisa de aprovação separada |
| **R9** | **Foto de terceiro / uso indevido de rosto** (“como fazem com artistas”) | FaceID com foto alheia sem consentimento é o uso que o NASH ID proíbe (guardrail 4) | Fluxo trava: só fotos do dono, da pessoa indicada; modo 1-foto marcado como “referência única”, sem selo NASH ID |
| **R10** | **F3 ainda não pousou** — sem endpoint, nada executa; e a branch não contém a trava de identidade (D1) | F3 em tarefa paralela; main × consolidação divergentes | Lotes de código andam sem F3 (§6); o Lote V2 inclui a trava no próprio escopo se D1 não resolver antes |
| **R11** | **Áudio dos clipes é mudo** — Wan `CreateVideo` não gera som; “vídeo com hip-hop” depende 100% da trilha Beats | Arquitetura do workflow | v1 = trilha Beats por cima (mix ffmpeg); voz/melodia são v2, com fonte a decidir |

---

## 9. Arquivos existentes tocados por peça (resumo para o implementador)

| Peça | Criar | Editar |
|---|---|---|
| Vertical 9:16 | `public/workflows/wan2.1-t2v-vertical-1.3b-api.json`, `public/workflows/wan2.1-vace-i2v-vertical-1.3b-api.json` | `tests/comfyui-video-workflow.test.js` |
| Referência tripla | `src/index.js` (rota `/api/video/reference`), testes | `src/index.js` (`/api/comfyui/upload-image` — generalizar executor) |
| FaceID still | `public/workflows/faceid-still-sd15-api.json`, testes | `src/comfyui.js` (builder), `public/App.js` + `index.html` (aprovação) |
| Projeto durável | `src/index.js` (`/api/video/projects/*`), testes | `src/control-plane.js` (namespace DO), `src/tool-runtime.js`, `src/tool-registry.js`, `src/command-channel.js` (allowlist) |
| Montador | `src/beats/beat-grid.js`, `public/video-packs/spike.json`, testes | `~/workspace/nash-colab/build_notebook.py` + `NASH_Colab.ipynb` (endpoint `/montage`), `src/index.js` (`assemble`) |
| Studio | — | `public/App.js`, `public/index.html`, `public/style.css` |
| Deploy (não neste plano) | — | `wrangler.jsonc` (binding `NASH_R2`), 5 segredos F3 (tarefa paralela) |

**Não tocar neste plano:** F3 (`~/workspace/nash-colab-link/`, segredos, workflow
do preview), merges/deploys, `main` (divergência D1 é decisão do dono).

---

## 10. Fontes

- `~/workspace/nash90s/PROGRESSO.md` — estado 70.50%, F3, F5/Cinema, bloqueios.
- `~/workspace/nash-id/NASH-ID.md` — método, pilares, critérios 1–8, evidência §8.
- `~/workspace/nash-phase1/nash-mission.js` + `IDENTIDADE.md` — trava de
  identidade, checklist, etapa `travar-identidade`.
- `~/workspace/nash80s/integration/combined/` (head `308925c1`): `src/comfyui.js`,
  `src/compute.js`, `src/index.js`, `src/tool-runtime.js`, `src/tool-registry.js`,
  `src/command-channel.js`, `src/beats/`, `src/assets.js`, `src/comfyui-runner-session.js`,
  `public/App.js`, `public/index.html`, `public/workflows/`, `wrangler.jsonc`.
- `~/workspace/nash-colab/NASH_Colab.ipynb` — FaceID (24 nós), Wan T2V/VACE,
  célula 10 (vídeo, 374 s).
