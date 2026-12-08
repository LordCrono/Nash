# Montador de vídeo estilo @spikeandred — protótipo (frente C)

Monta Reels verticais 9:16 a partir de clipes curtos + plano JSON, com
cortes na batida, transições, textos na tela e grade de cor pesada.
Protótipo real: roda com `ffmpeg 8.1.2` local, sem rede, sem segredos.

> **Honestidade dos assets:** os clipes de teste são **sintéticos**
> (`testsrc2` + matiz, gerados pelo próprio ffmpeg). Não são geração
> do Nash nem do Wan 2.1 — servem só para provar o montador. Quando o
> Nash gerar clipes reais, basta apontar os `file:` do plano para eles.

## Arquivos

| Arquivo | O quê |
|---|---|
| `assembler.py` | O montador (Python, stdlib apenas) |
| `gen_test_assets.py` | Gera 8 clipes sintéticos 832×480/2 s + trilha de batida 120 BPM |
| `test_assembler.py` | Testes reais (ffprobe + cor por segundo) |
| `plans/test-plan.json` | Plano usado pelos testes (8 clipes, cut/crossfade/dip) |
| `plans/sample-plan.json` | Plano da amostra (cortes em batidas, 3 textos, 2 transições) |
| `sample-spike-15s.mp4` | Amostra real montada (medida abaixo) |
| `test_assets/` | Clipes + trilha sintéticos gerados |

## Como rodar

```bash
# 1. gerar os assets sintéticos de teste
python3 gen_test_assets.py

# 2. montar um vídeo a partir de um plano
python3 assembler.py plans/sample-plan.json -o sample-spike-15s.mp4

# 3. rodar os testes (gera assets, monta, verifica com ffprobe)
python3 test_assembler.py
# resultado esperado: 8/8 passed
```

Pré-requisitos: `ffmpeg`/`ffprobe` 8.x no PATH e a fonte
DejaVu Sans Bold (`/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf`).
Nada mais — sem pip, sem rede.

## Formato do plano (JSON)

```json
{
  "width": 720, "height": 1280, "fps": 30,
  "audio": "../test_assets/beat-120bpm.wav",
  "bpm": 120,
  "grade": {"saturation": 1.4, "contrast": 1.15, "brightness": 0.02,
            "vignette": true},
  "clips": [
    {"file": "../test_assets/clip1.mp4",
     "beats": 4,
     "transition_in": "cut",
     "texts": [{"text": "MADE BY SPIKE", "start": 0.0, "end": 2.0,
                "fontsize": 64, "color": "white", "y": "h-260", "box": true}]}
  ]
}
```

- **Duração do corte** (precedência): `"beats": N` → N × (60/bpm);
  `"duration": X` → X segundos; sem nenhum → clipe inteiro a partir de
  `"start"`. Com `"snap_to_beat": true`, a duração em segundos é
  arredondada para a batida mais próxima da grade (`bpm` ou `"beats"`).
- **`transition_in`**: `"cut"` (corte duro, padrão), `"crossfade"`
  (xfade, sobrepõe e encurta a duração total) ou `"dip"` (dip-to-black
  com fade-out + fade-in). `"transition_duration"` em segundos.
- **Textos**: `drawtext` por clipe, tempo local ao clipe, `x`/`y` aceitam
  expressões do ffmpeg (`(w-text_w)/2`, `h-260`); `"box": true` desenha
  caixa preta semitransparente atrás.
- **Grade**: `eq` (saturação/contraste/brilho) + `vignette`, aplicada a
  cada clipe. **Normalização**: todo clipe é escalado/cortado para
  720×1280, fps fixo, `yuv420p` — clipes Wan 2.1 (832×480 paisagem)
  entram sem adaptação manual.
- **Áudio**: arquivo cortado na duração total do vídeo + fade-out de 1 s
  no fim. Sem `audio`, o MP4 sai sem trilha.

## Evidência real (medida com ffprobe, não inventada)

Amostra `sample-spike-15s.mp4` — comando:
`python3 assembler.py plans/sample-plan.json -o sample-spike-15s.mp4`

- **bytes:** 2.242.200
- **duração:** 14,60 s (30 batidas a 120 BPM − 0,4 s do crossfade)
- **resolução:** 720×1280 (9:16), **fps:** 30, **áudio:** 1 stream AAC
- **cortes:** 8 clipes, 7 transições (5 cut + 1 crossfade + 1 dip),
  cortes em 0 / 2,0 / 4,0 / 6,0 / 8,0 / 9,1 / 11,1 / 12,6 s
- **textos:** "MADE BY SPIKE", "NASH // GAMEVERSE", "SEM LIMITES"
  (conferido visualmente num quadro extraído a t=1,0 s)
- **testes:** `python3 test_assembler.py` → **8/8 passed**
  (duração, 720×1280, fps 30, áudio presente, bytes > 0,
  ≥ 5 cortes duros detectados por mudança de cor média entre segundos,
  8 clipes e transições conforme o plano)

## Limitações honestas — o que o protótipo NÃO faz

- **Não detecta batidas automaticamente.** Recebe `bpm` ou a lista
  `"beats"`; não analisa o áudio (sem onset detection / librosa).
- **Não gera clipes nem música.** Recebe clipes prontos (Wan 2.1 ou
  outros) e um arquivo de áudio pronto; a trilha de teste é síntese
  simples (kick + hat + baixo), não hip-hop real.
- **Transições limitadas.** Só `cut`, `crossfade` (xfade fade) e
  `dip-to-black`. Sem whip-pan, zoom, glitch, flash, speed-ramp ou
  transições com máscara — o vocabulário visual do Spike vai além.
- **Sem legendas automáticas.** Só textos fixos do plano (`drawtext`);
  sem transcrição (whisper), sem karaoke, sem animação de texto.
- **Sem consistência de identidade/estilo entre clipes.** Não há
  FaceID, VACE nem color-match entre clipes — cada clipe entra como
  está, só com a grade global.
- **Sem 9:16 inteligente.** O corte para vertical é centro fixo
  (`scale` + `crop`); não há detecção de rosto/assunto para
  recentralizar o quadro.
- **Áudio básico.** Sem ducking, sem normalização de loudness
  (loudnorm), sem mixagem de voz + música, sem sincronização fina
  além do corte na grade de batidas.
- **Sem preview nem UI.** CLI apenas; a integração com o Studio do
  Nash (botão "Montar vídeo", upload de clipes, escolha de trilha)
  ainda não existe.
- **Performance não medida para clipes reais.** Testado só com
  sintéticos 832×480; clipes Wan 2.1 reais devem funcionar igual
  (mesma normalização), mas isso ainda não foi verificado.
