# MOSH — RELATÓRIO DE ANÁLISE

**Data:** 2026-12-11 · **Projeto:** "Mosh" (Smoky) · **Gênero (dono):** Rock/Trap
**Método:** só medição real — ffmpeg/ffprobe, Python (numpy/scipy/librosa), pyflp, LYNX. Nada de ouvido simulado, nenhum número inventado.
**Custo:** R$ 0 · **Merge/deploy/produção:** nenhum nesta etapa · **Originais:** intactos (SHAs re-verificados após o trabalho)

**Equipe:** coordenador (síntese) + 2 analistas em paralelo — áudio (master + vocais) e projeto FL + render LYNX.
**Arquivos de trabalho:** `work/audio_analysis.json` + `work/audio_analysis.md` · `work/flp_analysis.json` (449 KB) + `work/flp_analysis.md` · `work/arrangement.json` · `work/lynx-mosh-beat.wav` (+ `.mp3`) · `work/lynx_test/` (11 stems) · scripts em `work/`.

---

## 0. Arquivos verificados

| Arquivo | Tamanho | Duração | SHA-256 |
|---|---|---|---|
| `Smoky - Mosh - FULL MIX - MASTER -.wav` | 39.351.896 B | 223,08 s | `9f3d8b62…03a46d2d` ✓ |
| `vocal/Smoky - Mosh VOCAL1.wav` | 39.274.724 B | 222,64 s | `46f7215f…4bbb` ✓ |
| `vocal/Smoky - Mosh VOCAL2.wav` | 39.274.724 B | 222,64 s | `b4262361…d0b3` ✓ |
| `vocal/Smoky - Mosh VOCAL3.wav` | 39.274.724 B | 222,64 s | `b82eafbc…9ef` ✓ |
| `beat/2. Smoky - RockTRAP.flp` | 199.289 B | — | `ae4443aa…53e24b` ✓ |

Todos os áudios PCM 16-bit, 44,1 kHz, estéreo. O master veio do e-mail do dono (craftg131@gmail.com, 2026-12-10 23:46 -03, "MOSH MIX MASTER SMOKY") via Google Drive. Os vocais vieram de `Smoky_-_Mosh.rar`; o beat de `2._Smoky_-_RockTRAP.zip` (6 samples, todos encontrados pelo LYNX, `missing_samples=0`).

---

## 1. MASTER — loudness, clipping, espectro, estrutura

### 1.1 Loudness e clipping

| Métrica | Master Mosh | Alvo DissHavoc (D4) |
|---|---|---|
| LUFS integrado | **−15,90** | −14,0 |
| True peak | **+0,23 dBTP** | ≤ −1,0 |
| LRA | 12,10 | 1,60 (v4–v8) |
| Clipping | **20 amostras full-scale (mono) / 141 (ambos os canais)** | 0 |

- LUFS −15,9 está 1,9 dB abaixo do alvo −14,0 — é um master mais quieto, não um erro em si.
- **True peak +0,23 dBTP: ACIMA de 0.** O master de referência tem overshoot intersample — viola o teto DissHavoc por 1,23 dB.
- Pico 0,99997 linear (−0,0003 dBFS) em 46,30 s; 31 amostras ≥ −0,1 dBFS; 332 ≥ −1 dBFS. (O primeiro script reportou "0 clipping" por um bug de unidade — float 0–1 comparado com 32767; o valor correto é este, re-medido.)
- RMS global −19,06 dBFS · correlação estéreo L/R 0,8755 (estéreo real, não dual-mono).

### 1.2 Perfil espectral (% de energia / dBFS por banda)

| Banda | Energia | dBFS |
|---|---|---|
| 20–60 Hz (sub/808) | 25,03% | −25,08 |
| 60–250 Hz (graves/corpo) | 22,77% | −25,49 |
| 250–2k Hz (médios) | 44,86% | −22,54 |
| 2–4k Hz (presença/guitarra/voz) | **4,20%** | −32,83 |
| 4–8k Hz (brilho/ataque) | 2,66% | −34,81 |
| 8–16k Hz (ar) | **0,43%** | −42,70 |

Leitura: o sub existe (25% da energia abaixo de 60 Hz — o 808 está lá), mas os médios dominam (44,9%) e o topo é magro: só 0,43% acima de 8 kHz e 4,2% em 2–4 kHz. Para Rock/Trap, isso é o ponto central — ver §5.

### 1.3 Estrutura (RMS por janela de 10 s)

0–10 s −32,9 · 10–20 −32,2 · 20–30 −31,0 · 30–40 −26,8 · **40–170 s ≈ −17,1 a −17,9 (platô alto e estável)** · 170–180 −20,6 · 180–190 −21,3 · 190–200 −22,0 · 200–210 −22,8 · 210–220 −18,7.

| Seção | Tempo aprox. | Evidência |
|---|---|---|
| Intro (beat, sem voz) | 0–35 s | RMS −35→−29; voz só entra em 35,59 s |
| Build/transição | 35–40 s | RMS sobe −25,2 → −18,4 |
| Parte principal (versos + refrãos/drops) | 40–170 s | Platô −17,1/−17,9, picos em 0 dBFS; sem divisão verso/refrão visível só no RMS |
| Breakdown/ponte | 170–210 s | RMS −19→−28, com dois buracos em 190–195 s (−27,9) e 205–210 s (−27,8) |
| Outro/final | 210–223 s | Volta a −18,2; voz até 221,15 s; cauda até 222,99 s |

O platô 40–170 s é uniformemente alto (picos de 0 dBFS em 40–50, 65–70, 145–150, 165–170 s). **Não há um drop isolado mais alto que o resto** — o master do dono é "tudo no talo" do começo ao fim da parte principal. As micro-quedas no platô (55–60 s −18,5; 80–85 s −18,8; 120–125 s −18,6) são prováveis viradas/breaks curtos, não seções novas. Rótulos de seção são interpretação do RMS, não detecção automática de estrutura.

### 1.4 Os 0,44 s finais

**Silêncio (cauda de fade).** Última amostra não-zero do master: **222,9867 s** (silêncio final de só 0,096 s). RMS dos últimos 0,44 s: **−120,95 dBFS** (pico −96,33 dBFS — resíduo de 1 LSB). O penúltimo segundo mede −32,09 dBFS — o som acaba por volta de 222,0 s e o resto é fade/silêncio. **Os 0,44 s a mais do master são só cauda de fade/silêncio: não há beat sozinho nem reverb audível no fim.** Na DissHavoc a cauda era o delay; aqui não há cauda de efeito audível — é um dos pontos a criar na v1.

### 1.5 BPM

Estimativa no master (librosa.beat.beat_track): **117,45 BPM**. Confirmado pelo .flp: **118,0 BPM** (ver §3). Semicolcheia a 118 BPM ≈ **127 ms** (delay das camadas); colcheia ≈ 254 ms.

---

## 2. VOCAIS — os 3 takes

### 2.1 Medições por faixa (idênticas nos 3, salvo indicação)

| Métrica | VOCAL1 | VOCAL2 | VOCAL3 |
|---|---|---|---|
| Pico | −4,41 dBFS | −4,41 dBFS | −4,41 dBFS |
| RMS global | −34,32 dBFS | −34,58 dBFS | −34,27 dBFS |
| RMS só trechos com voz (>-50 dBFS) | −30,40 dBFS | −30,65 dBFS | −30,30 dBFS |
| Clipping | 0 | 0 | 0 |
| Correlação L/R | 0,9801 | 0,9789 | 0,9803 |
| Dual-mono? | Não | Não | Não |
| 1ª amostra não-zero / 1ª palavra audível | 35,593 s / **35,60 s** | iguais | iguais |
| Última palavra audível / última amostra | **221,15 s** / 222,6332 s | iguais | iguais |
| Ruído — janela não-silenciosa mais quieta | −89,21 dBFS | −89,21 dBFS | −89,21 dBFS |
| Ruído — percentil 1 das janelas audíveis | −78,25 dBFS | −77,88 dBFS | −78,14 dBFS |
| Intro 0,2–1,0 s | silêncio digital | silêncio digital | silêncio digital |

**Ruído: essencialmente zero.** A intro é silêncio digital puro. Nos gaps entre frases o chão fica em −78 a −89 dBFS — **17 a 28 dB mais limpo que o vocal1 cru da DissHavoc (−61,5 dBFS)**. Não há problema de chiado para resolver. O `afftdn nr=12` do padrão terá quase nada para tirar — aplicar por conformidade/leveza, sem esperar ganho grande, e sem subir para `nr=20`.

### 2.2 Afinação (método DissHavoc — librosa.yin, escala Am)

| Vocal | Mediana \|desvio\| | Média | % dentro de ±25c | % dentro de ±50c | Quadros vozeados |
|---|---|---|---|---|---|
| VOCAL1 | **44,1 cents** | 46,7 | 28,6% | 57,6% | 5.461 |
| VOCAL2 | **43,3 cents** | 46,1 | 28,1% | 57,6% | 5.481 |
| VOCAL3 | **46,1 cents** | 48,1 | 26,5% | 54,8% | 5.445 |

Mediana de f0 ≈ 174–180 Hz (≈ F3). **Praticamente o mesmo ponto de partida do vocal1 cru da DissHavoc (46,0 cents)** — o mesmo tratamento (x42-autotune corr 0,7) deve levar a ~32 cents. Correção metodológica: os números pyin iniciais (20/30/30 cents, "100% dentro de ±50c") foram descartados — o desvio para o semitom mais próximo é truncado em 50 cents por definição, então "100% dentro de ±50c" não diz nada. Os valores válidos são os do yin + escala Am. **A escala do Mosh deve ser estimada antes do autotune — não assumir Am** (mediana f0 ~175 Hz ≈ F3; medir a distribuição de classes de pitch).

### 2.3 Takes diferentes ou camadas?

**Takes diferentes da mesma performance — com uma ressalva grande.**

- Correlação cruzada (mono, lag 0): v1–v2 **0,6404** · v1–v3 **0,6168** · v2–v3 **0,6309**. Correlação de envelope (janelas 100 ms): **0,96–0,97** — mesma letra, mesmo tempo, mesmas entradas/pausas.
- Diferença amostra a amostra: RMS da diferença −35,9/−35,5/−35,7 dBFS — quase tão alta quanto o próprio sinal (−34,3 dBFS). **Não são cópias** (cópia daria diferença ≈ −90 dBFS) nem o mesmo take com EQ (isso manteria correlação > 0,95).
- Correlação por janela de 5 s: janelas 45–170 s têm correlação **< 0,3** entre os takes — no corpo da música cada take é uma performance distinta. Só as janelas 35, 210 e 215 s têm correlação > 0,9.
- **A ressalva — conteúdo idêntico no início e no fim:** os 3 arquivos têm **exatamente as mesmas amostras** na entrada (~35,6–40 s) e no outro (~210–222,6 s): mesmos picos (−4,41 dBFS em 35,7 s e 211,42/212,26 s), mesma 1ª/última amostra não-zero, e o sinal de diferença estéreo (side) é **bit-idêntico nos 3 arquivos** (correlação 1,0; diferença máxima −96,33 dBFS = 1 LSB). E o side só existe nessas janelas: RMS do side 35–40 s = −43,5 dBFS e 210–220 s = −44,2 dBFS, mas **−140 dBFS em 100–110 s** (ausente) e silêncio digital em 0–35 s. O side **não** correlaciona com o master (0,055) — não é bleed do beat final — e não é cópia atrasada do mid (melhor lag 1,6 ms, coef −0,30).
- **Interpretação honesta:** no corpo (40–210 s) são 3 takes independentes; na entrada e no outro há **uma mesma camada estéreo colada nos 3 arquivos** (provável clip/intro/outro compartilhado no projeto, ou uma dobra/shout estéreo impressa nos 3 stems). O mecanismo exato não é identificável só pelo áudio — a produção precisa confirmar no .flp o que é essa camada antes de tratar. Para a cadeia padrão isso não bloqueia nada: a cadeia extrai o mono (canal 0) e o side é descartado, como no padrão.

### 2.4 Alinhamento vocal vs master

Cross-correlação (mono, lag ±1 s): soma dos vocais vs master → **lag +0,0152 s (+15,2 ms, 672 amostras), coef 0,159**; por vocal: v1 +15,2 ms / 0,107 · v2 +15,4 ms / 0,195 · v3 +15,2 ms / 0,117. O coeficiente é baixo porque o master é dominado pelo beat — a voz é minoria da energia do mix, então a correlação é ruidosa. **A voz entra no tempo do beat, sem flam audível esperado.** Não há desalinhamento a corrigir na v1 — e, pelo padrão, nenhum time-stretch e nenhum deslocamento: se a cadeia introduzir latência (afftdn + autotune ≈ 49 ms na DissHavoc), ela deve ser medida e compensada para lag 0.

### 2.5 Comparação com o padrão DissHavoc (NASH VOCAL SIGNATURE)

Referência (vocal tratado DissHavoc): ruído vocal1 −61,5→−69,1 dBFS · afinação mediana 46,0→32,5 cents (Am) · reverb só lead (aecho 60|120 ms, wet 0,15) · delay 217 ms só camadas (semicolcheia a 138 BPM) · vocal-mix LUFS −14,0 / TP −1,0 · final LUFS −13,9 / TP −1,8 / 0 clipping.

| Item | DissHavoc (cru → tratado) | Mosh (cru, medido) | O que o Mosh precisa |
|---|---|---|---|
| Ruído | −61,5 dBFS → −69,1 | **−78 a −89 dBFS nos gaps; intro em silêncio digital** | **Quase nada.** O vocal mais limpo já medido aqui. `afftdn nr=12 nf=-50` por conformidade. |
| Afinação (Am) | 46,0 → 32,5 cents | **44,1 / 43,3 / 46,1 cents** | **O mesmo tratamento.** x42-autotune corr 0,7, escala a estimar. Meta esperada: ~32 cents. |
| Presença/EQ | HP 80 Hz, −3 dB @300, −2 dB @900, +4 dB @5 kHz, de-esser −5 dB @6,5 kHz | Médios do vocal: 60–250 Hz = 43% da energia; 2–4 kHz = 11–12%; 4–8 kHz = 2,4–2,9%; 8–16 kHz = 0,03–0,07% | **Aplicar a cadeia seca do padrão.** O vocal é grave/médio-pesado e pobre em ar (>8 kHz quase zero) — o +4 dB @5 kHz e o corte de 300 Hz são os que mais vão ajudar a voz a cortar no meio do beat pesado. |
| Reverb/delay | Reverb só lead; delay 217 ms só camadas | **Nenhum efeito audível medido** (cauda final é silêncio; sem cauda de delay no fim) | **Criar os momentos.** Delay das camadas = semicolcheia no BPM confirmado (~127 ms a 118 BPM). Reverb só no lead. **Throws de fim de frase com MAIS frequência** (efeito favorito do dono). |
| Nível voz/beat | Vocal-mix +1,5 dB sobre o beat | Master de referência: LUFS −15,9, TP +0,23, 20 amostras em full-scale | **Refazer o master do zero na v1:** loudnorm dual-pass LUFS −14,0 / TP −1,0, 0 clipping. O master dele serve de referência de balanço, não de alvo técnico. |
| Latência | 2157 amostras → 0 após compensação | A medir na sessão, por faixa | Medir por correlação cruzada contra o original e compensar para lag 0 (obrigatório). |

---

## 3. O PROJETO .flp — `2. Smoky - RockTRAP.flp`

Parse com pyflp 2.2.1 + shim Python 3.12 (mesma técnica do HACK ORI). O parse direto do arranjo falha (`PlaylistEvent` de 16.400 B não é múltiplo do struct esperado); usou-se o decodificador manual de 80 B/evento (evento 233), validado contra o LYNX (fim das notas 204,41 s vs `song_seconds=204,534` — diferença de 0,12 s).

- **FL Studio 25.1.5.4976** · criado em 2026-08-04 · tempo de trabalho 5:23:21 · título e gênero vazios
- **BPM 118,0 · PPQ 96** · 1 compasso (4/4) = 384 ticks = 2,034 s · 1 beat = 0,508 s
- **12 canais, 11 patterns, 205 clips de pattern na playlist, 100,5 compassos**
- **Fim das notas: 38.592 ticks = 204,41 s**
- Todos os canais `enabled=True`; todos os teclados com `root_note=60` (C5 na convenção FL) e `pitch_shift=0`.

### 3.1 Canais

| # | Canal | Tipo / plugin | Sample / preset | Vol | Eventos | Span |
|---|---|---|---|---|---|---|
| 0 | Sampler | Sampler | — (vazio) | 10000 | 0 | — |
| 1 | Grv Clap 02 | Sampler | `Grv Clap 02.wav` | 10000 | 81 | 41,69–204,41 s |
| 2 | FL Studio Mobile | Instrument | MiniSynth **Fifth** | 10000 | 80 | 8,14–201,36 s |
| 3 | FL Studio Mobile #2 | Instrument | MiniSynth **Underbit** | 10000 | 64 | 43,78–202,52 s |
| 4 | FL Slayer | Instrument | FL Slayer (guitarra) | 8000 | 225 | 0,00–170,85 s |
| 5 | FL Slayer #2 | Instrument | FL Slayer (guitarra) | 6400 | 56 | 8,14–154,57 s |
| 6 | default | Instrument | **FL Keys / mda Piano** | 10000 | 240 | 24,92–186,86 s |
| 7 | 808 CH | Sampler | `808 CH.wav` | 10000 | 564 | 40,68–204,15 s |
| 8 | Smigen Boom SFX | Sampler | `Smigen Boom SFX.wav` | 10000 | 12 | 41,69–196,27 s |
| 9 | Importer Crash SFX | Sampler | `Importer Crash SFX .wav` | 10000 | 25 | 8,14–203,39 s |
| 10 | Grv Hit Metal | Sampler | `Grv Hit Metal.wav` | 10000 | 48 | 41,19–201,10 s |
| 11 | Ouhboy 808s @novinyarp | Sampler | `Ouhboy 808s @novinyarp.wav` | 12800 | 65 | 40,68–203,90 s |

**Detalhe que muda tudo — o "808 CH" NÃO é o 808 grave:** `808 CH.wav` tem 0,10 s — é um **hat/tick**. O 808 grave de verdade é o **Ouhboy** (CH11). Mesmo padrão de rótulo do DissHavoc (lá o stem 1 "808 CH" também era o hi-hat).

### 3.2 Patterns (nomes de nota na convenção FL, C5 = MIDI 60)

| Pattern | Nome | Notas | Conteúdo |
|---|---|---|---|
| 1 | Grv Clap 02 | 4 | C5 ×4 — 1 hit por compasso, tick 192 (tempo 2) |
| 2 | FL Studio Mobile | 4 | B3 ×2, F#4, G4 (pos. 0/336/768/1104) |
| 3 | FL Studio Mobile #2 | 4 | C4, D4 ×2, E4 (notas curtas 11–29 ticks) |
| 4 | FL Slayer | 15 | riff agudo A4–E7 (F#6/G6 ×2), durações 48–192 ticks |
| 5 | FL Slayer #2 | 4 | F#3 ×2, F#5, G5 — notas longas 293–478 ticks (1,55–2,53 s) |
| 6 | default (FL Keys) | 18 | D6/E6/E7 ×4, E5/F#5/F#6 — notas curtas 21–96 ticks |
| 7 | 808 CH (hat) | 28 | C5 ×28, colcheias (48 ticks), velocidades 55–100 |
| 8 | Smigen Boom SFX | 1 | C3, tick 192 |
| 9 | Importer Crash SFX | 1 | C5, tick 0 |
| 10 | Grv Hit Metal | 4 | C5 ×4 (ticks 96/336/864/1104) |
| 11 | Ouhboy 808s | 5 | F#5 ×5, 96 ticks (0,51 s) cada, vel 76 |

### 3.3 O 808 (grave) — CH11 Ouhboy, tempos em segundos (BPM 118)

- **65 notas**, todas **F#5 (MIDI 66, +6 st acima do root C5=60)**, 0,51 s cada, **velocidade fixa 76**.
- Primeiras notas: 40,68 s · 45,25 s · 48,81 s · 53,39 s · 56,95 s · 61,02 s · 61,78 s · 62,54 s · 63,56 s · 65,08 s … (lista completa em `work/flp_analysis.json`, `elements.bass_808_real.notes`).
- Densidade por bloco de 25 s: 25–50 s: 3 · 50–75 s: 12 · 75–100 s: 9 · 100–125 s: 9 · 125–150 s: 12 · 150–175 s: 12 · 175–200 s: 7 · 200–205 s: 1.
- **5 notas por 4 compassos — 808 esparso, de impacto, não melódico.** O groove vem do hat (CH7).

### 3.4 O hat (CH7 "808 CH") — 564 hits, C5

- **28 hits por 4 compassos**, espaçamento de 48 ticks (colcheia, 0,25 s), com acentos: velocidades no ciclo `100, 59, 100, 83, 55, 100, 76…`.
- Primeiros hits: 40,68 s · 40,93 s · 41,19 s · 41,44 s · 41,95 s · 42,20 s · 42,46 s · 42,71 s · 42,97 s · 43,22 s …
- Densidade: ~86–87 hits/bloco de 50 s a 200 s (groove constante no drop).

### 3.5 Estrutura (blocos de 4 compassos = 8,13 s)

| Trecho | Patterns ativos |
|---|---|
| 0,0–8,1 s | só Slayer (guitarra) |
| 8,1–24,4 s | Mobile + Slayer #2 + Crash |
| 24,4–40,7 s | + Slayer + FL Keys |
| **40,7 s — DROP** | **entra tudo: clap + hat + 808 + boom + hit metal** |
| 40,7–56,9 s | drop completo (9 patterns) |
| 56,9–73,2 s | drop, sem SFX de boom/metal |
| 73,2–89,5 s | drop, sem Slayer/Keys |
| 89,5–105,8 s | drop, sem Keys/Boom/Metal |
| 105,8–122,0 s | drop completo (11 patterns) |
| 122,0–138,3 s | drop sem Mobile #2 / SFX |
| 138,3–154,6 s | drop sem Slayer principal |
| 154,6–170,8 s | drop sem Slayer #2 / SFX |
| 170,8–187,1 s | drop sem Slayer (só Keys + base) |
| 187,1–203,4 s | base + SFX, sem guitarras/Keys |
| 203,4–204,5 s | final truncado (clap + hat + crash + 808) |

**Intro longa (0–40,7 s, 5 blocos) só com guitarras/pluck/piano — build rock sem bateria.** O drop entra aos 40,68 s. Seções se repetem em pares de blocos com pouca variação.

### 3.6 Mixer (nomes via pyflp; efeitos via import report do LYNX)

Inserts: MASTER · 1 CLAP · 2 PLUCK · 3 PLUCK 2 · 4 GUITARRA · 5 GUITARRA 2 · 6 PIANO · 7 HIHAT · 8 SFX · 9 FX · 10 PERC · 11 808 · 12 (sem nome).
Master: **Fruity Soft Clipper + Maximus + Fruity Limiter**. Inserts 2–6: Parametric EQ 2 + Reeverb 2. Insert 8: Parametric EQ. Insert 9: Reeverb 2. Insert 11: Parametric EQ. Inserts 1, 7, 10: sem efeitos (dry).
⚠️ Roteamento canal→insert **não é extraível do .flp** via pyflp 2.2.1 (`ch.insert=None` em todos os canais). A atribuição foi confirmada empiricamente pelos stems (§4.2).

---

## 4. RENDER LYNX — base do beat da v1

Comando (mesmo do HACK ORI): `LYNX --safe-mode --export "2. Smoky - RockTRAP.flp" render_lynx.wav`
LYNX SHARE 0.1.34-beta, ~37 s de render (+ ~52 s p/ stems, ~40 s p/ MP3).

- **Resultado: OK** · `missing_samples=0` (os 6 samples resolvidos pela pasta do projeto, apesar dos caminhos absolutos `C:\Users\Robert\...` no .flp) · `song_seconds=204,534` · pico estéreo 0,325 (−9,76 dBFS) · **0 clipping**
- **Formato:** PCM 24-bit, 44,1 kHz, estéreo, **206,37 s** (204,53 s de música + cauda) · MP3 320 kbps, 206,42 s
- **Loudness (ffmpeg loudnorm): −24,54 LUFS, TP −9,20 dBTP, LRA 7,70** — 8,6 LUFS abaixo do master; p/ o alvo −14 LUFS da v1, +10,5 dB de ganho (trivial)
- **Nenhum bloco de 10 s em silêncio** (RMS −36,4 a −21,6 dBFS) — diferente do DISSHAVOC (que renderizou mudo por tracks mutadas), aqui **tudo toca**. Intro 0–40 s bem quieta (−36,4 a −32,0 dBFS) porque só há guitarras/pluck; drop 40–200 s em −23,9 a −21,6 dBFS.
- Arquivos: `work/lynx-mosh-beat.wav` (SHA `4d1b5d28…`, 54.606.460 B) + `work/lynx-mosh-beat.mp3` (SHA `2703e3cb…`, 8.256.783 B) + `work/LYNX-MOSH-import-report.txt`

### 4.1 Conversões do LYNX (honesto: timbres substituídos)

| Item | Status |
|---|---|
| FL Slayer ×2 | **convertido** p/ set próprio do LYNX — *picks, chords e glide tables originais NÃO reproduzidos* (FL Studio ausente neste computador) |
| FL Studio Mobile ×2 (MiniSynth Fifth / Underbit) | **não reproduzido** — tocado com preset genérico de synth do LYNX |
| FL Keys ×1 (mda Piano) | **não reproduzido** — preset genérico do LYNX |
| Samples (clap, hat, 808, SFX) | reproduzidos (Sampler Near-exact) |
| Mixer e efeitos (Soft Clipper, Maximus, Limiter, PEQ 2, Reeverb 2) | importados |

**Conteúdo embutido que NÃO renderiza como instrumento:** o estado do FL Studio Mobile carrega referências à biblioteca de fábrica (kick `FL Grv Kick 28`, OH `FL Club OH 2`, shakers, cabasa, snares, clap, tom; DirectWave `Picked Bass`; `Full Strings Long`; `Bass Electro 1 TE`) — **nenhum pattern dispara essas amostras**; elas estão no arquivo como dados do plugin. O render não as contém como bateria.

### 4.2 Stems (11, `LYNX --safe-mode --stems`)

Roteamento confirmado por correlação envelope × densidade de eventos + espectro:

| Stem | Insert / canal | Pico | RMS | Ativo | Assinatura espectral | Corr. envelope |
|---|---|---|---|---|---|---|
| stem - 1 | CLAP / CH1 | 0,735 | −31,57 | 10,6% | 70% 1–4 kHz | **0,91** |
| stem - 2 | PLUCK / CH2 Fifth | 0,091 | −36,86 | 20,3% | 61% 60–250 Hz | 0,53 |
| stem - 3 | PLUCK 2 / CH3 Underbit | 0,063 | −46,90 | 4,7% | 52% 60–250 Hz | **0,75** |
| stem - 4 | GUITARRA / CH4 Slayer | 0,183 | −30,16 | 51,9% | 42% 250–1k / 32% 1–4k | 0,45 |
| stem - 5 | GUITARRA 2 / CH5 Slayer #2 | 0,121 | −32,10 | 54,3% | 41% 60–250 / 37% 250–1k | 0,24 |
| stem - 6 | PIANO / CH6 Keys | 0,035 | −39,46 | 31,3% | 71% 250–1k | **0,73** |
| stem - 7 | HIHAT / CH7 hat | 0,107 | −45,45 | 12,5% | **93% 4–16 kHz** | **0,93** |
| stem - 8 | SFX (?) — **não resolvido** | **0,978** | −19,89 | 49,1% | 13% sub / 44% 60–250 / 42% 250–1k | 0,24 |
| stem - 9 | FX (?) / CH9 Crash | 0,484 | −27,06 | 39,1% | 57% 4–16k / 41% 1–4k | 0,39 |
| stem - 10 | PERC (?) / CH10 Hit Metal | 0,271 | −31,43 | 33,9% | **97% 1–4 kHz** | 0,55 |
| stem - 11 | 808 / CH11 Ouhboy | 0,682 | **−16,74** | 32,1% | **64% sub 20–60 Hz** | 0,36 |

- **Nenhum stem clipa** (estéreo, 0 amostras em full-scale). Stem - 8 é o mais quente (pico 0,978) e o único sem atribuição segura: tem energia nos tempos do Boom (CH8) e do Crash (CH9), 48% ativo — possivelmente insert de SFX com sends ou artefato do export de stems. **O mix final não clipa e contém o conteúdo**; o stem - 8 fica como ressalva, não como bloqueio.
- Stem - 9 tem RMS quase constante (−26,8 dBFS em todos os blocos de 10 s) — comportamento de wash/send (reverb), não de crash isolado.
- Todos os 11 canais com eventos renderizam som. Stems guardados em `work/lynx_test/stem - *.wav` p/ reuso na v1.

---

## 5. BEAT (render) vs MASTER

Master: 223,08 s, PCM 16-bit · **−15,90 LUFS, TP +0,23 dBTP, LRA 12,10** · pico estéreo **1,0000 nos dois canais, 141 amostras em full-scale — o master clipa**.

### 5.1 Alinhamento e polaridade

- Busca de lag (xcorr, mono 8 kHz, primeiros 120 s): melhor lag **−265 amostras @8 kHz = −33 ms** (o render ocorre ~33 ms depois do conteúdo correspondente no master; `pdc_trim` do LYNX é só 264 amostras @44,1 kHz = 6 ms — o restante do offset vem do master).
- **Polaridade NÃO invertida** (diferente do HACK ORI): correlação do sub (≤60 Hz) no melhor lag = **+0,65**; em lag 0 = −0,40 apenas pelo desalinhamento de 33 ms.
- Correlação global (banda cheia, melhor lag): **+0,24**; em lag 0: −0,09. Por seção de 25 s: 0 s: −0,00 · 25 s: 0,22 · 50 s: 0,28 · 75 s: 0,25 · 100 s: 0,25 · 125 s: 0,28 · 150 s: 0,29 · 175 s: 0,21.
- Leitura: o beat **está** no master (sub +0,65 é a evidência forte), mas a correlação global é modesta porque os timbres foram substituídos no render + o master tem mix/master próprios + vocais por cima.

### 5.2 Espectro (bandas, % de energia, mono 44,1 kHz)

| Banda | Render | Master |
|---|---|---|
| 20–60 Hz (sub) | **42,3%** | 21,3% |
| 60–120 Hz | 18,6% | 10,3% |
| 120–250 Hz | 14,3% | 10,9% |
| 250–500 Hz | 5,8% | **26,3%** (voz) |
| 500–1000 Hz | 8,8% | 15,9% (voz) |
| 1–2 kHz | 2,2% | 7,7% |
| 2–4 kHz | 4,6% | 4,2% |
| 4–8 kHz | 1,3% | 3,0% |
| 8–16 kHz | 2,2% | 0,4% |

O render é **mais grave e mais brilhante** que o master: sub dominante (42% vs 21% — o master dilui o sub com voz e médios) e mais agudos (2,2% vs 0,4% em 8–16 kHz — mesmo padrão do HACK ORI: os substitutos do LYNX têm mais harmônicos agudos que os originais).

### 5.3 Master = render + vocais? (residual)

Ganho de melhor ajuste render→master: **0,557 (−5,08 dB)**. Residual (master − 0,557×render) ≈ master em quase todos os blocos (residual − master ≈ −0,3 dB nas seções altas): o render explica só ~6% da variância do master (R² ≈ 0,06 com corr 0,24). Isso é esperado — timbres diferentes + voz + masterização própria — mas significa que **o master não é "o render + voz" em sentido literal: é o beat do FL (com timbres e mix originais) + voz**.

### 5.4 Vocais: qual take está no master?

VOCAL1/2/3 correlacionam **0,61–0,63 entre si** a lag 0. Contra o residual do master (40–100 s, melhor lag +15 ms):

| Vocal | Corr. vs residual |
|---|---|
| VOCAL1 | 0,135 |
| **VOCAL2** | **0,287** |
| VOCAL3 | 0,152 |

**VOCAL2 é o melhor candidato** ao vocal do master, mas 0,29 é modesto: o vocal do master é processado/mixado de forma diferente (ou é um comp). Na produção da v1 será preciso alinhamento fino (o vocal do arquivo está ~15 ms deslocado do master).

### 5.5 Intro e outro — o que NÃO está no .flp

- **Intro (0–40 s): NÃO casa com o render** (melhor corr 0,027 em busca por offset). Master intro: 41,5% 60–250 Hz / 42,9% 250–1k / 15,5% 1–4k / ~0% sub. Render intro: 0,1% sub / 20,3% 60–250 / 37,4% 250–1k / **42,3% 1–4k**. A intro do master é mais grave e menos brilhante — timbres originais (FL Keys/Slayer/Mobile) + mix própria, ou elementos que não estão neste .flp.
- **Outro (205–223 s): NÃO existe no .flp.** O beat termina aos 204,5 s (render: 206,4 s com cauda); o master segue por ~18 s. Melhor corr com qualquer trecho do render: **0,04**. Espectro do outro: **63,0% sub 20–60 Hz** / 24,8% 60–250 Hz — sub pesado + vocais (voz −23 dB vs master −15,65 dB em 210–220 s, ou seja, há ~7 dB de algo além da voz). **O outro existe só no master.**
- Estrutura de nível do master (RMS/10 s): intro 0–30 s quieta (−30 a −28 dB) · 40–170 s alta (−14 a −15 dB) · ponte 170–200 s (−17,5 a −19,7 dB) · **210–220 s volta a −15,65 dB** (outro forte) · 220–223 s −22,77 dB.

---

## 6. ROCK/TRAP — o quanto o som entrega a mistura

**Veredicto: a mistura está na estrutura, não só nos timbres.**

**O que entrega:**
- **Peso de trap existe:** 25% da energia em 20–60 Hz (808/sub) + 22,8% em 60–250 Hz — quase metade da energia é grave. O 808 está presente e pesado. No render, o sub é ainda mais dominante (42,3%).
- **Energia constante e alta:** platô de −17 dBFS por 130 s seguidos, com dois buracos de quebra (190–195 s e 205–210 s) que funcionam como respiro antes do final — estrutura de trap/rock com dinâmica de seção.
- **Voz presente no registro certo:** mediana de f0 ~175 Hz, com 11–12% da energia vocal em 2–4 kHz — a voz tem corpo para gritar por cima do beat.
- **O arranjo é a mistura:** intro rock de 40,7 s (só guitarras/pluck/piano, sem bateria — build clássico) → **drop trap aos 40,68 s** (808 + hat + clap entram juntos) → guitarras mantidas sobre o grave em quase toda a música. 118 BPM é rápido p/ trap clássico (130–150 c/ half-time 65–75), mas o grave/hat funcionam em meio-tempo implícito (~59 BPM), e 118 BPM é o andamento de crossover rock/trap e de mosh (energia hardcore/punk). Funciona p/ o propósito.

**O que falta para pesar como rock e bater como trap:**
- **Agressividade de rock mora em 2–4 kHz (guitarra, ataque, mordida) — e ali só há 4,2% da energia do master.** Os médios (250–2k, 44,9%) dominam, mas a faixa de presença está 10 dB abaixo dos médios (−32,8 vs −22,5 dBFS). Se a guitarra existe no .flp (o beat se chama "RockTRAP" e há sample "Grv Hit Metal"), ela está enterrada no mix de referência. **Na v1: dar palco à guitarra/distortion em 2–4 kHz** — é o que separa "trap com grave" de "rock/trap".
- **Ar e brilho quase zerados:** 0,43% acima de 8 kHz (−42,7 dBFS). Rock vive de prato, chiado de amp e ataque; trap vive de hi-hat brilhante. O topo magro deixa o som abafado/escuro. **Na v1: verificar os hi-hats/open hats no .flp** (na DissHavoc os stems 11/12 eram open hats e o 1 era o hi-hat — conferir os rótulos antes de mexer) e devolver brilho sem subir o ruído.
- **Master no talo sem dinâmica de drop:** TP +0,23 dBTP e 141 amostras em full-scale — o master de referência está clipando no teto. Rock/Trap precisa de punch (transiente), não de parede: o loudnorm dual-pass da v1 (−14,0 / TP −1,0) recupera headroom para o 808 e a bateria baterem.
- **Sem cauda/efeito no fim:** a música termina em silêncio seco. O dono ama throws de delay no fim das frases — a v1 deve fechar com a cauda de delay/reverb que a referência não tem.
- **808 esparso:** 5 notas/4 compassos, velocidade fixa 76 — o impacto depende mais do hat e das guitarras do que de um 808 melódico. E a **repetição é alta** (blocos de 2×4 compassos quase idênticos por 160 s).
- **Referências de gênero (régua, não modelo a copiar):** no trap metal / rage (a fusão guitarra + 808 de City Morgue, Scarlxrd, ou o trap-rock de "ROCKSTAR"), o 808 costuma ser mais presente/melódico e a guitarra mais distorcida; aqui a guitarra do Slayer é limpa/modelada e o 808 é pontual. Na v1, isso pode ser compensado com saturação/drive na guitarra e reforço do 808 nos drops — sem tocar no .flp, só na mix.

---

## 7. DIAGNÓSTICO PRONTO PARA A PRODUÇÃO (v1) — por vocal

**Lead vs camadas — veredicto com evidência:** nenhum take se destaca em nível (RMS −34,32/−34,58/−34,27; pico idêntico −4,41, mas o pico pertence à camada estéreo compartilhada da entrada/outro, não ao take), em ruído (−78,25/−77,88/−78,14 dBFS — empate técnico) ou em afinação (44,1/43,3/46,1 cents — empate técnico). **Não há um lead óbvio pelos números.**

**Recomendação do coordenador (juntando as duas frentes): VOCAL2 como lead da v1** — é o melhor candidato ao vocal que está no master de referência (corr 0,287 vs residual, contra 0,135/0,152 dos outros), com alinhamento fino de ~15 ms. VOCAL1 e VOCAL3 como camadas (pans −0,25/+0,25, alvo RMS −22 dBFS; lead alvo RMS −18 dBFS, como no padrão). **A escolha final é pela escuta do dono** (checkpoint final, como no FaceID) — o match de 0,29 é modesto, não uma certeza.

| Vocal | Ruído a remover | Afinação a corrigir | Reverb/delay | Presença/EQ | Papel sugerido |
|---|---|---|---|---|---|
| VOCAL1 | ~0 dB (gaps −78 dBFS; afftdn nr=12 por conformidade) | 44,1 → ~32 cents (x42 corr 0,7) | **Delay** (camada): semicolcheia ~127 ms, feedback 0,30, wet 0,12 | Cadeia seca padrão; +4 dB @5 kHz | Camada (pan −0,25) |
| VOCAL2 | ~0 dB (gaps −78 dBFS) | 43,3 → ~32 cents (x42 corr 0,7) | **Reverb só aqui** (lead): aecho 60\|120 ms, wet 0,15 | Cadeia seca padrão | **Lead (sugestão)** |
| VOCAL3 | ~0 dB (gaps −78 dBFS) | 46,1 → ~32 cents (x42 corr 0,7) | **Delay** (camada): mesmo tempo do v1 | Cadeia seca padrão | Camada (pan +0,25) |

**Cadeia seca do padrão (por faixa):** mono (canal 0) → afftdn nr=12 nf=-50 → x42-autotune corr 0,7 (escala a estimar — não assumir Am) → HP 80 Hz → EQ −3 dB @300 Hz → −2 dB @900 Hz → compressor 4:1 thr −18 dB makeup +3 dB → de-esser −5 dB @6,5 kHz → presença +4 dB @5 kHz → medir latência e compensar para lag 0 → estéreo por duplicação.

---

## 8. RECOMENDAÇÕES — o que fazer a seguir (por prioridade)

### P1 — Produção v1 do Mosh (o mesmo trabalho da DissHavoc)
1. Tratar os 3 vocais com a cadeia NASH VOCAL SIGNATURE (§7): estimar a escala antes do autotune; medir latência por faixa e compensar para lag 0; lead VOCAL2, camadas V1/V3.
2. Mix a partir do render LYNX (`work/lynx-mosh-beat.wav` + 11 stems): beat a 0 dB, vocal-mix +1,5 dB; 808 valorizado (stem-11 é o stem mais alto em RMS, −16,74, 64% sub — reforçar nos drops via ganho do stem, sem tocar no .flp).
3. Master novo do zero: loudnorm dual-pass **LUFS −14,0 / TP −1,0 dBTP, 0 clipping** (o master de referência é −15,9 / +0,23 com clipping — serve de referência de balanço, não de alvo técnico).
4. Não censurar nada; não mexer no tempo nem na entrada da voz (35,60 s); duração final = duração exata do original em amostras (a cauda de delay pode estender o fim, como na DissHavoc).

### P2 — Dar palco à guitarra (a identidade Rock/Trap)
5. Subir a guitarra (stems 4/5) na faixa 2–4 kHz — é o que separa "trap com grave" de "rock/trap". Saturação/drive leve na guitarra para agressividade, sem tocar no .flp.
6. Devolver brilho: conferir os rótulos dos hats antes de mexer (lição v4/v5 da DissHavoc — "808 CH" aqui também é hat, não 808); stem-7 (hat) tem 93% da energia em 4–16 kHz.

### P3 — Efeitos (o dono ama)
7. **Throws de fim de frase com MAIS frequência** (efeito favorito do dono) — mapear os fins de frase e aplicar throws ao longo da música; travadinhas com moderação; efeitos criativos a critério da produção ("vamos brincar" / "me surpreenda").
8. Criar a cauda final que a referência não tem: fechar com delay/reverb (o pitch-echo do "vingar" na DissHavoc v6 foi o final elogiado — algo equivalente aqui).

### P4 — Decisões pendentes para a v1 (dono)
9. **Intro/outro:** reproduzir do master ou usar o arranjo do .flp? O outro (205–223 s, ~18 s, 63% sub) **não existe no .flp** — só existe no master. A intro do master também não casa com o render (corr 0,027).
10. **Timbres LYNX aceitos ou export do FL pelo dono p/ fidelidade total?** Slayer ×2 convertido, Mobile ×2 e FL Keys ×1 com presets genéricos — só o FL Studio com os plugins dá o timbre exato.
11. **Vocal base:** VOCAL2 com alinhamento fino de ~15 ms? (match 0,29 — modesto; ouvido do dono decide.)

---

## 9. LIMITAÇÕES E INCERTEZAS (honestidade)

1. **Timbres substituídos no render** (import report): Slayer ×2 convertido (picks/chords/glide não reproduzidos); FL Studio Mobile ×2 e FL Keys ×1 não reproduzidos (preset genérico LYNX). Só o FL Studio com os plugins dá o timbre exato.
2. **Amostras embutidas no Mobile não disparam** (kick/OH/shakers/snares/tom, Picked Bass, Full Strings, Bass Electro 1 TE) — dados do plugin, não instrumentos.
3. **Roteamento canal→insert não extraível do .flp** (pyflp retorna `None`); confirmado via stems, exceto o **stem - 8 (não resolvido)** — conteúdo misto Boom+Crash, pico 0,978, 49% ativo. O mix final não clipa e contém o conteúdo.
4. **pyflp não parseia playlist/arranjo nem volumes do mixer** (PlaylistEvent FL 25; `KeyError 'params'`); usou-se decodificador manual validado contra o LYNX (204,41 s vs 204,53 s).
5. **Correlação global render↔master modesta (+0,24)** — timbres + mix + voz diluem; o sub (+0,65) é a evidência de identidade.
6. **Master de referência clipa** (141 amostras em full-scale, TP +0,23 dBTP); render não clipa.
7. **Intro e outro do master não estão neste .flp** — a v1 precisa decidir (P4.9).
8. **VOCAL2 é o melhor candidato (0,29), não uma certeza** — alinhamento fino de ~15 ms necessário.
9. **Seções (intro/verso/refrão/drop):** inferidas de RMS por janela + arranjo do .flp. Sem escuta, verso vs refrão não se separam só por RMS.
10. **BPM 117,45 (librosa):** estimativa; confirmado 118,0 pelo .flp.
11. **"100% dentro de ±50 cents" (pyin):** artefato da métrica (desvio p/ semitom mais próximo é ≤50c por definição). Os valores válidos são os do yin + escala Am (§2.2).
12. **Camada estéreo compartilhada (entrada/outro):** fato medido (side bit-idêntico, só na entrada/outro); o mecanismo (clip compartilhado? dobra estéreo? render do FL?) só o .flp responde — e o .flp não explica sozinho; a produção deve confirmar antes de tratar (a cadeia mono não é bloqueada).
13. **Avaliação Rock/Trap:** por medição espectral e estrutural, não por escuta. O ouvido do dono é o checkpoint final.
14. **Ferramentas:** librosa 1.0.1 + soundfile instalados via pip `--user` (user-site fora do `sys.path` padrão; foi preciso `PYTHONPATH`). Nada pago, nada instalado fora do ambiente do usuário.

---

## 10. BASE PARA A v1 (o que a produção reutiliza)

- **Beat base:** `work/lynx-mosh-beat.wav` (SHA `4d1b5d28…`, 206,37 s, pico 0,325, sem clipping) + MP3 p/ escuta.
- **Stems:** `work/lynx_test/stem - 1..11.wav` (por insert, roteamento medido no §4.2) — permitem remixar o beat por elemento (808, hat, clap, guitarras, plucks, piano, SFX).
- **Import report:** `work/LYNX-MOSH-import-report.txt` (conversões, mixer, `song_seconds=204,534`).
- **Dump completo:** `work/flp_analysis.json` (canais, patterns, 205 clips, todas as notas com tempos em segundos) + `work/arrangement.json` + `work/audio_analysis.json`.
- **Vocais:** `vocal/` (originais intactos) — a v1 trata cópias.
- **Master de referência:** `Smoky - Mosh - FULL MIX - MASTER -.wav` — referência de balanço, não de alvo técnico.
