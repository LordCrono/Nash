# DissHavoc v8 — RELATÓRIO

**Data:** 2026-12-11 (madrugada, -03) · **Base:** v7 (teste) reconstruída com os
**vocais CORRETOS** + throws de textura subidos para −7 dB + mais efeitos no
trecho Hellboy/mamãe + efeitos/automações extras por liberdade criativa do dono
(áudio 00:01 -03: "me surpreenda").
**v1–v7 e os vocais antigos NÃO foram tocados** (SHAs conferidos antes e depois,
§9 — todos iguais).

## 0. Resumo executivo

| Item | v7 | v8 | Δ |
|---|---|---|---|
| Vocal | errado (v1–v7) | **CORRETO (original-ori)** | take diferente, mesmo alinhamento |
| Throws de textura | 14 a −10 dB | **14 a −7 dB** | +3 dB nos ecos (prova no §3.1) |
| Throws de delay | 29 | **32** | +3 (D25/D26/D27) |
| Throws de reverb | 5 | **6** | +1 (R6 "mamãe" #2) |
| Stutters | 5 | **6** | +1 (ST6 "medinho" #1) |
| Efeitos vocais novos | — | **+1 adlib grave dobrado** | "ridículo" #2, −7 st |
| Automações novas | — | **+1 lift vocal, +1 dropout de beat** | Hellboy/mamãe #1 +0,5 dB; respiro 152,57–153,00 |
| Momentos de efeito | 41 | **46** | +5 (sem empilhar — §3.3) |
| LUFS / TP | −14,02 / −1,05 | **−14,02 / −1,11** | conforme D4 |
| Clipping | 0 | **0** | — |
| Sub 20–60 Hz | 40,33% | **40,21%** | — |
| Palavrão (110,43–111,30 s) | intacto | **intacto (corr +0,9933 vs fonte)** | sem censura |
| Compasso 4 sem 808 | sim | **sim (atenuação +32,60 dB)** | — |
| Duração | 204,50 s | **204,50 s** | cauda mantida |

**Arquivos:** `sessions/disshavoc-vocal/v8/DissHavoc_final_v8.wav` (24-bit,
54.110.802 bytes, SHA-256 `45340780…`) + `DissHavoc_final_v8.mp3` (320k,
8.182.640 bytes, SHA-256 `746fa0d3…`).

## 1. Vocais CORRETOS vs ERRADOS — medido, não adivinhado

### 1.1 Extração e verificação

RAR `~/workspace/user/files/Smoky_-_DISSHAVOC_VOCAL_ORI.rar` (33.601.072 bytes,
SHA-256 `de2a428df9937584a23e3111e8a3b04924330ac07f27d28c0e1e5d34e4a69b6b` —
confere com o informado) extraído com `unrar` para
`sessions/disshavoc-vocal/original-ori/` + `NOTA.txt` (corretos vs errados).
3 WAVs PCM 16-bit, 44,1 kHz, estéreo, dual-mono (L==R, max|diff| = 0).

| Faixa | SHA-256 (16 primeiros) | Duração | Δ duração |
|---|---|---|---|
| vocal1 CORRETO | `8b7b84ac783b63cc…` | 202,437 s | −0,045 s |
| vocal2 CORRETO | `5cfdb2e2a316dbc6…` | 202,468 s | −0,023 s |
| vocal3 CORRETO | `35e3053fd52c73d2…` | 202,464 s | −0,023 s |
| vocal1 errado | `ceb7730be17a1aec…` | 202,482 s | — |
| vocal2 errado | `a0a1b3ceb1d8ea49…` | 202,491 s | — |
| vocal3 errado | `c49f13bf4bae8205…` | 202,486 s | — |

SHAs todos diferentes dos antigos — arquivos realmente diferentes, como o dono
disse. **Ressalva:** o vocal2 correto tem **4 amostras em full-scale (0 dBFS)**
no arquivo bruto — pré-existente na gravação, não é clipping introduzido aqui;
a cadeia (compressor + loudnorm) o absorve: 0 amostras clipadas no vocal-mix e
na final.

### 1.2 Alinhamento — a primeira palavra cai no mesmo tempo

| Medida | vocal1 | vocal2 | vocal3 |
|---|---|---|---|
| Onset 1ª palavra (grade 10 ms) — errado | 1,16 s | 1,17 s | 1,18 s |
| Onset 1ª palavra (grade 10 ms) — correto | 1,16 s | 1,17 s | 1,18 s |
| Xcorr 30–40 s (lag / corr) | −74 amp (−1,7 ms) / +0,5287 | −73 (−1,7 ms) / +0,4899 | −74 (−1,7 ms) / +0,4979 |
| Xcorr 100–110 s | −75 (−1,7 ms) / +0,5371 | −77 (−1,7 ms) / +0,5611 | −73 (−1,7 ms) / +0,4696 |
| Xcorr 190–200 s | −77 (−1,7 ms) / +0,5418 | −79 (−1,8 ms) / +0,5677 | −76 (−1,7 ms) / +0,5216 |

Leitura: o onset da primeira palavra é **idêntico** (grade de 10 ms) e o
xcorr mostra um deslocamento **sistemático e constante de −1,7 ms** (novo
adiantado) nas 3 faixas × 3 janelas — diferença de corte/trim, não deriva
(o lag não cresce ao longo da música). A correlação entre os takes é só
+0,47…+0,57: **não é o mesmo take** — é outra performance da mesma letra, com
nuances próprias de timing e dinâmica. O RMS do novo é +0,44/+0,45/+0,44 dB
mais alto e os picos maiores (0,6160/1,0000/0,6090 vs 0,5226/0,8759/0,5138).

**Re-alinhamento aplicado:** +75 amostras (+1,7 ms) de atraso no
vocal-mix-ori-tuned (§2.2), restaurando o mesmo alinhamento com o beat que a
v7 tinha. Conferido depois: xcorr vocal-mix-ori-tuned vs vocal-mix-v4-tuned
lag 1 amostra (30–40 s) e 0 amostras (190–200 s); onset da 1ª palavra no
vocal-mix-ori-tuned **1,15 s** e no vocal_bus v8 **1,15 s** (v7: 1,15 s).
A janela 100–110 s mede lag +206 amostras (+4,7 ms) — nuance de timing do
novo take nessa janela (correlação entre takes ~0,5), não deriva global:
as outras duas janelas estão em 0–1 amostra e o onset está exato.

## 2. Tratamento dos vocais corretos — cadeia replicada

Cadeia NASH VOCAL SIGNATURE replicada exatamente (`v8/work/treat_ori.py`,
mesmos parâmetros de `treat_vocal.py`): mono > afftdn nr=12 nf=-50 >
x42-autotune Am corr 0,7 / filter 0,1 / bias 0,5 / 440 Hz > cadeia seca
(HP 80 Hz, −3 dB @300, −2 dB @900, comp 4:1 thr −18 dB makeup +3 dB,
de-esser −5 dB @6,5 kHz, presença +4 dB @5 kHz) > compensação de latência >
estéreo. Mix: lead RMS −18 / camadas RMS −22 dBFS, pan 0 / −0,25 / +0,25,
reverb só no lead (aecho 60|120 ms, wet 0,15), delay 217 ms só nas camadas
(fb 0,30, wet 0,12) > loudnorm −14/−1.

| Faixa | Latência medida → após comp. | Ruído intro (0,2–1,0 s) | Afinação mediana 30–90 s | LUFS | Pico |
|---|---|---|---|---|---|
| vocal1 lead | 2157 amp (48,9 ms) → 0 | −61,1 → **−68,2 dBFS** | 46,0 → **32,5 cents** | −23,3 | −5,31 dBFS |
| vocal2 layer | 2158 amp (48,9 ms) → 0 | −56,2 → **−58,7 dBFS** | 48,1 → **33,1 cents** | −20,1 | −1,14 dBFS |
| vocal3 layer | 2158 amp (48,9 ms) → 0 | −61,2 → **−68,3 dBFS** | 43,2 → **29,7 cents** | −22,7 | −4,73 dBFS |

A latência de 48,9 ms é a mesma da cadeia original (~49 ms: afftdn + autotune)
e foi compensada a zero nas 3 faixas. O vocal2 tem menos redução de ruído
(−2,5 dB vs −7,1/−7,1) porque o ruído bruto dele já era mais alto — é o take
mais quente (e o que tem as 4 amostras em full-scale). Ganhos da mix:
vocal1 +6,18 dB, vocal2 −1,01 dB, vocal3 +1,62 dB.

**vocal-mix-ori.wav** (`v8/work/`, SHA `614a7d00…`, 35.753.710 bytes):
LUFS −14,00 / TP −1,00 dBTP / pico −1,00 dBFS / 0 clipping / 202,685 s.

### 2.1 Re-afinação Mid — receita v4 exata

`v8/work/tune_ori.py` = `tune_full.py` adaptado: Mid=(L+R)/2 > lv2file
fat1 corr **0,95** / filter **0,05** / bias 0,5 / Am / 440 Hz > compensar
latência > makeup RMS > recombinar com o Side original > shift +75 amostras
(§1.2). Resultados — praticamente idênticos aos da v4:

| Medida (30–90 s) | v4 (vocal errado) | v8 (vocal correto) |
|---|---|---|
| Lag do lv2file | 1056 amp (23,9 ms) | **1056 amp (23,9 ms)** |
| Makeup RMS | +0,01 dB | **+0,01 dB** |
| Afinação mediana | 33,3 → 23,4 cents | **33,5 → 23,1 cents** |
| Dentro de ±50 cents | 68,6% → 74,7% | **68,5% → 75,4%** |
| Dentro de ±25 cents | 39,3% → 52,0% | **38,7% → 52,7%** |
| Correlação L/R | 0,966 → 0,966 | **0,9648 → 0,9648** |
| Pico / RMS | 0,9091 / −17,90 dBFS | **0,9179 / −17,89 dBFS** |
| Clipping | 0 | **0** |

**vocal-mix-ori-tuned.wav** (`v8/work/`, SHA `3d667f68…`, 35.753.676 bytes,
202,685 s): LUFS −14,00 / TP −0,71 dBTP. O TP subiu de −1,00 para −0,71 na
re-afinação (efeito do retune, como na v4) — a master da mix resolve (§7);
a final está conforme D4. Este é o arquivo que alimenta a mix v8 (o mesmo
papel do `vocal-mix-v4-tuned.wav` na v7). O vocal-mix tratado antigo
(`treated/vocal-mix.wav`) e o afinado v4 **não foram tocados**.

## 3. Efeitos — o que mudou

### 3.1 Throws de textura −10 dB → −7 dB (briefing a)

Os 14 throws de textura (D10, D11, D13, D14, D15 da v6 + D16–D24 da v7)
subiram de −10 dB para −7 dB no 1º eco (mesma receita: dotted-8th 0,326 s,
4 ecos, fb 0,32, pan alternado). Os throws de impacto (−7 dB, v5 + D9/D12
longos) não mudaram. Prova no fx_bus (auditoria de pico, janela 1,4 s após
o fim da frase — pico do eco relativo à frase seca):

| Throw | v7 | v8 | | Throw | v7 | v8 |
|---|---|---|---|---|---|---|
| D16 5,69 | −10,3 | **−7,8** | | D22 103,36 | −9,0 | **−6,2** |
| D17 41,94 | −8,8 | **−8,1** | | D23 139,34 | −9,5 | **−7,6** |
| D18 63,84 | −11,1 | **−8,4** | | D24 164,62 | −10,2 | **−7,9** |
| D19 67,20 | −10,5 | **−8,1** | | D10 57,92 | −10,3 | **−6,8** |
| D20 73,22 | −11,6 | **−7,5** | | D11 70,06 | −10,4 | **−7,7** |
| D21 89,32 | −11,9 | **−8,8** | | D13 134,30 | −9,4 | **−7,8** |
| | | | | D14 169,42 | −9,5 | **−7,7** |
| | | | | D15 189,66 | −10,0 | **−7,9** |

Faixa v7: −8,8…−11,9 dB → **v8: −6,2…−8,8 dB** — o nível subiu em todos
(média +2,6 dB; menor ganho D17 +0,7 dB, maior D20 +4,1 dB). A variação
residual vem do lowpass progressivo e do conteúdo de cada frase, igual na v7
(os valores da v7 acima são do `mix_v7.log`, por throw — o relatório v7
listava os mesmos 9 valores fora de ordem).

### 3.2 Efeitos novos no trecho Hellboy/mamãe + "roupa emprestada" (briefing b)

Localizações (Whisper, `transcript_v7.json`): "roupa emprestada" #1
44,14–45,14 s; #2 141,42–142,54 s; "Hellboy Little" #1 66,74–67,20 s;
"medinho" #1 67,92–68,58 s; "mamãe" #1 69,36–70,06 s; "mamãe" #2
166,20–167,06 s; "void" #1 73,08–73,22 s.

| # | Tempo | Palavra / frase | Técnica | Parâmetros | Auditoria fx_bus |
|---|---|---|---|---|---|
| D25 | 45,14 s | "roupa emprestada" #1 | delay throw | 4 ecos, fb 0,32, 1º eco −7 dB, pan E | eco −8,4 dB rel. |
| D26 | 142,54 s | "roupa emprestada" #2 | delay throw | 4 ecos, fb 0,32, 1º eco −7 dB, pan D | eco −7,7 dB rel. |
| ST6 | 68,62 / 68,73 s | "medinho" #1 | stutter | fatia "-nho" 68,47–68,58 s; reps +0,85 pan D / +0,60 pan E, fade-out até 68,81 (antes de "chamou" 68,82) | rep1 +1,2 dB / rep2 −1,1 dB vs fatia |
| R6 | 167,06 s | "mamãe" #2 | reverb throw | IR RT60 0,8 s, −13 dB, cauda 1,60 s | eco −12,2 dB rel. |

Espaçamento (regra ≥ 1,7 s entre throws vizinhos, sem empilhar na mesma
palavra): D25–D17 = 3,20 s; D25–D9 = 3,96 s; D26–D23 = 3,20 s;
D26–R4 = 7,26 s; R6–D24 = 2,44 s; R6–D14 = 2,36 s. O ST6 é stutter, não
throw — cai 1,42 s depois do D19, mas o 4º eco do D19 já está em −27 dB
quando o ST6 entra (68,51 → 68,62), e é outra palavra, outra técnica.

### 3.3 Efeitos/automações EXTRAS — liberdade criativa do dono (áudio 00:01 -03)

Além do briefing, por conta própria, com a moderação como guarda de gosto
(1 técnica por ponto, sem empilhar na mesma palavra, níveis medidos):

| # | Tempo | O quê | Parâmetros | Medição |
|---|---|---|---|---|
| D27 | 158,38 s | delay throw no "túmulo" (157,92–158,38) — fecha a rima cúmulo/ridículo/túmulo | 4 ecos, fb 0,32, 1º eco −7 dB, pan E | eco −7,5 dB rel. |
| X2 | 156,54 s | ADLIB grave dobrado no "ridículo" #2 — contraponto grave do chipmunk (+7 st no "sangue") | fatia 156,14–156,50 s (0,36 s) → −7 st (0,54 s), −16 dB, pan centro, sobre "eu" | pico do adlib 0,0994 (−20,0 dBFS) |
| X3 | 63,84–70,06 s | LIFT vocal na linha Hellboy/mamãe #1 (+0,5 dB, rampas 0,5 s) | automação de volume no vocal_bus | RMS da linha +0,52 dB medido |
| X4 | 152,57–153,00 s | BEAT DROPOUT — respiro de 1 tempo antes do refrão final | beat mutado 0,43 s, fades 10 ms; só voz + swell2 no ar | RMS do beat na janela −240,00 dBFS (silêncio digital); na final −18,96 dBFS (v7: −18,25) |

O dropout cobre o passo 60 do padrão 21 — é o último 808 do padrão antes do
refrão, removido de propósito (o "respiro"). Por isso a auditoria do
compasso 4 na final exclui o padrão 21 (§6); o corte em si não mudou.

**"void" #2 (170,64 s) continua sem efeito próprio** — decisão de moderação,
como na v7: o D14 está a 1,22 s (< 1,7 s) e o TAPE-STOP ("bonde", 174,27 s)
já é o efeito criativo dessa frase. A linha ganhou o R6 no "mamãe" #2
(167,06 s) e o D24 no "Hellboy Little" #2 (164,62 s, agora a −7 dB).

Contagem final: **32 delay throws + 6 reverb throws + 6 stutters** + 5
efeitos vocais (chipmunk, grave dobrado, RADIO, TAPE-STOP, pitch-echo) +
2 swells + LP + 2 automações novas = **46 momentos de efeito em 204 s**.

## 4. Mapa de efeitos por frase (atualizado da v7)

Só o que mudou vs a v7 está marcado; o resto é idêntico (v7 §2).

| # | Fim (s) | Última palavra | Efeito | Origem |
|---|---|---|---|---|
| 1 | 5,69 | "espera mesmo" | D16 delay **−7 dB** | v7 → v8 |
| 2 | 13,30 | "contra mim" | D3 delay (13,55) | v5 |
| 3 | 20,36 | "malandro" | D5 delay (20,55) | v5 |
| 4 | 25,24 | "armando" | D6 delay (24,85) | v5 |
| 5 | 31,62 | "fudido" #1 | ST1 stutter | v5 |
| 6 | 38,16 | "sangue" | ADLIB chipmunk (38,20) | v6 |
| 7 | 41,94 | "sua" #1 | D17 delay **−7 dB** | v7 → v8 |
| — | 45,14 | "roupa emprestada" #1 | **D25 delay −7 dB** | **NOVO v8** |
| 8 | 49,10 | "grana" | D9 delay LONGO (6 ecos) | v6 |
| 9 | 57,92 | "cúmulo" | D10 delay **−7 dB** | v6 → v8 |
| 10 | 63,84 | "vivem" | D18 delay **−7 dB** | v7 → v8 |
| 11 | 70,06 | "mamãe" | D11 delay **−7 dB** | v6 → v8 |
| — | 67,20 | "Hellboy Little" #1 | D19 delay **−7 dB** | v7 → v8 |
| — | 68,62 | "medinho" #1 | **ST6 stutter** | **NOVO v8** |
| 12 | 75,62 | "eu" | D20 delay **−7 dB** no "void" (73,22) | v7 → v8 |
| 14 | 89,32 | "sentir" | D21 delay **−7 dB** | v7 → v8 |
| 15 | 96,40 | "quando" #1 | D12 delay LONGO (6 ecos) | v6 |
| 16 | 103,36 | "quando" #2 | D22 delay **−7 dB** | v7 → v8 |
| 17 | 108,48 | "só" | RADIO telefone (108,48) | v6 |
| 18 | 113,24 | "não" | R3 reverb (114,50) + swell | v5 |
| 19 | 121,48 | "tá" | D8 delay (122,25) | v5 |
| 20 | 128,32 | (dentro de "fudido" #2) | ST4 stutter (129,05/129,14) | v6 |
| 21 | 134,30 | "playbombar" | D13 delay **−7 dB** | v6 → v8 |
| 22 | 140,10 | "foi" | D23 delay **−7 dB** no "sua" #2 (139,34) | v7 → v8 |
| — | 142,54 | "roupa emprestada" #2 | **D26 delay −7 dB** | **NOVO v8** |
| 23 | 149,80 | "quando" #3 | R4 reverb LONGO (RT60 1,2 s) | v6 |
| — | 152,57 | (fim do padrão 21) | **X4 beat dropout** | **NOVO v8** |
| 24 | 156,50 | "ridículo" | ST5 stutter no "cúmulo" (155,31/155,42) + **X2 grave dobrado (156,54)** | v6 + **v8** |
| — | 158,38 | "túmulo" | **D27 delay −7 dB** | **NOVO v8** |
| 26 | 169,42 | "nada" | D14 delay **−7 dB** | v6 → v8 |
| — | 164,62 | "Hellboy Little" #2 | D24 delay **−7 dB** | v7 → v8 |
| — | 167,06 | "mamãe" #2 | **R6 reverb −13 dB** | **NOVO v8** |
| 27 | 175,00 | "perdeu" | TAPE-STOP no "bonde" (174,27–174,52) | v6 |
| 29 | 189,66 | "arrepender" | D15 delay **−7 dB** | v6 → v8 |
| 30 | 196,64 | "arrepender" | R5 reverb | v6 |
| 31 | 202,02 | "vingar" | PITCH-ECHO (4 reps, −3 st cada) | v6 |

## 5. Diagnóstico e balanço — beat idêntico, salvo o dropout

- **Beat v8 vs v7:** correlação **+0,999911**, max|diff| 0,3584 — diferença
  **só em 152,56–153,01 s** (o dropout). Mesmos ganhos: 808 stem 4 +0,16;
  hi-hat stem 1 +0,22; clap/rim stem 2 +0,18 + punch; shaker02 stem 11
  +0,05 sem punch; shaker07 stem 12 −0,05. Balanço por banda v7 → v8 na
  final: 8–16 kHz −0,03 dB, 4–8 kHz +0,03 dB, 2–4 kHz +0,01 dB (janela
  cheia); música toda: −0,03 / +0,05 / −0,00 dB — o beat não mudou.
- **Fresh air:** +1,49 dB em 12–16 kHz (ganho 0,10, igual à v7).
- **Cauda a cappella mantida** (201,76–204,50 s): final v8 pico 0,4413,
  RMS −24,84 dBFS (v7: 0,4783 / −25,07) + pitch-echo final (reps −23,30 /
  −25,71 / −28,10 / −30,39 dBFS; v7: −23,67 / −26,13 / −28,24 / −30,75 —
  o take novo é um pouco mais quente).

## 6. Fidelidade e auditorias

- **Palavrão 110,43–111,30 s:** intacto. vocal_bus RMS −25,08 dBFS,
  correlação **+0,9933** vs o vocal-mix-ori-tuned (+1,5 dB, +0,5 dB ponte)
  — o 0,9933 (e não 1,0000) vem da cauda do crossfade do RADIO, como na v7
  (+0,9915). Na final: RMS −22,28 dBFS (v7: −22,32); corr v7/v8 na janela
  +0,8862 — limitada pelo take diferente (xcorr entre takes ~0,5, §1.2),
  não por corte: o RMS está a 0,04 dB da v7.
- **"Fudido" #1 (30,96–31,48 s) e #2 (127,76–129,02 s):** correlação
  +1,0000 no vocal_bus vs o vocal-mix-ori-tuned (palavras intactas, stutters
  só depois). Na final vs v7: corr +0,7523 / +0,6825 (take diferente),
  RMS −15,43 (v7: −15,50) / −15,89 (v7: −16,00) — preservadas.
- **Compasso 4 (beat):** sub 20–60 Hz tratado −41,54 dBFS vs sem corte
  −8,93 dBFS = atenuação **+32,60 dB** (igual à v7). Na final (padrão 21
  excluído — dropout): tratado −44,83 dBFS (v7: −44,76).
- **PizziBass intacto:** 60–250 Hz nas janelas c4: final v8 −28,94 dBFS
  (v7: −28,87); no beat, −31,15 dBFS (igual à v7). Nada subtraído.
- **Sub:** 40,21% da energia em 20–60 Hz (v7: 40,33%) — o 808 segue
  valorizado.
- **Lift Hellboy/mamãe #1:** +0,52 dB medido no vocal_bus (alvo +0,5 dB).
- **ST6:** rep1 +1,2 dB / rep2 −1,1 dB vs a fatia (ver ressalva §9.3).

## 7. Master e QC

Cadeia idêntica à v7/v6/v5: compressor 2:1 (thr −14 dBFS, atk 10 ms, rel
100 ms, makeup +1 dB) + loudnorm dual-pass linear (LUFS −14,0) +
aresample 44100. **Uma mudança documentada:** o alvo de TP do loudnorm
foi de −1,0 para **−1,15 dBTP** (margem de segurança). Motivo medido: com
o alvo −1,0 a 1ª corrida da v8 mediu **TP −0,98 dBTP no WAV — 0,02 dB
ACIMA do teto D4** (o take correto é mais quente: RMS +0,44 dB, picos
maiores, e os throws estão +3 dB). Com o alvo −1,15, a final mede TP
−1,11 dBTP — dentro da banda aprovada [−1,5, −1,0], com margem. LUFS
não se moveu (−14,02). Passada 1: input_I −11,84, input_TP +1,49 dBTP,
input_LRA 1,70, offset 0,04.

| Medida | WAV final v8 | MP3 320k v8 | Alvo D4 |
|---|---|---|---|
| LUFS integrado | **−14,02** | −14,02 | −14,0 |
| True peak | **−1,11 dBTP** | −1,13 dBTP | teto −1,0 (banda [−1,5, −1,0]) |
| LRA | 1,60 | 1,60 | — |
| Pico | −1,21 dBFS | — | < 0 |
| Amostras ≥ 1,0 | **0** | — | 0 clipping |

Verificação independente (loudnorm + ffprobe) confirma os valores do master.
Formatos: WAV PCM 24-bit 44,1 kHz estéreo, 204,50 s; MP3 320 kbps CBR,
204,50 s.

## 8. A/B v7 → v8 — o bug da v7 está corrigido

`AB_v7_v8.wav` (24-bit, 38,20 s, SHA `32d427d4…`) + `AB_v7_v8.mp3` (320k,
SHA `6919fbf3…`) — 3 pares (v7 → 0,6 s silêncio → v8 → 0,8 s silêncio):
Hellboy/mamãe #1 (63,0–71,5 s: D18, D19, ST6, D11), "roupa emprestada" #2
(140,0–144,0 s: D26), "mamãe" #2 (163,5–168,0 s: D24, R6).

**O bug:** o AB da v7 saiu com LUFS −62,42 (inaudível) porque o script
escreveu int32 com valores escalados para 24-bit (×8388607) — ~48 dB abaixo
do fundo de escala. A v8 foi feita do jeito certo: float64 → float32 WAV →
loudnorm dual-pass para −14 LUFS / TP −1,15 → 24-bit + MP3, com o LUFS
**medido e conferido antes de entregar** (assert no script).

| Medida | AB WAV | AB MP3 |
|---|---|---|
| LUFS integrado | **−14,00** | −14,01 |
| True peak | **−1,29 dBTP** | −1,33 dBTP |
| LRA | 1,70 | 1,70 |
| Duração | 38,20 s | 38,20 s |

Volume normal — dá para ouvir.

## 9. Ressalvas honestas

1. **Os throws na final continuam sutis no RMS de 0,5 s** — igual à v7
   (§8): a janela inclui o beat e a frase seguinte, que começam
   imediatamente. v7 → v8 nessa janela: novos throws −0,00 / −0,02 /
   −0,18 dB; R6 −0,03 dB; throws subidos −0,10…+0,11 dB (um outlier:
   "quando" #2 +0,59 dB — a janela 103,36–103,86 pega o início da frase
   seguinte, que no take novo entra mais forte). A prova de que os throws
   subiram está no **fx_bus** (§3.1: −6,2…−8,8 dB rel. vs −8,8…−11,9 na
   v7) — e no ouvido do dono no A/B, que agora está com volume normal.
2. **O vocal novo é outro take** (corr +0,47…+0,57 vs o errado, §1.2).
   Por isso as correlações final v7/v8 nas janelas de palavra ficam em
   +0,68…+0,89 em vez de +1,0 — é a performance diferente, não um corte:
   os RMS das janelas estão a ≤ 0,11 dB da v7 e as auditorias contra a
   própria fonte dão +1,0000 (fudido) e +0,9933 (palavrão).
3. **ST6 rep1 mede +1,2 dB acima da fatia** (o esperado pelo ganho 0,85
   seria −1,4 dB). Causa provável: os tempos do Whisper são do vocal
   errado — no take novo a cauda do "medinho" se estende para dentro da
   janela da rep1 (68,62–68,73), somando à repetição. O stutter existe,
   está no tempo e não clipa; o valor é a soma rep + cauda do take novo.
4. **"void" #2 continua sem efeito próprio** (§3.3) — moderação, não falha.
5. **TP do alvo do master mudou** (−1,0 → −1,15, §7) — decisão medida
   para garantir o teto D4 com o take mais quente; o LUFS ficou em −14,02.
6. **SHAs de v1–v7 e dos vocais antigos inalterados** (ver §10). Nada em
   v1–v7 foi escrito — todos os mtimes são anteriores à criação da pasta v8.

## 10. Arquivos

```
sessions/disshavoc-vocal/v8/
  DissHavoc_final_v8.wav          24-bit, 204,50 s, 54.110.802 bytes, SHA 453407806f2dc35b…
  DissHavoc_final_v8.mp3          320k, 204,50 s, 8.182.640 bytes, SHA 746fa0d3c9270a61f…
  AB_v7_v8.wav                    24-bit, 38,20 s, 10.107.822 bytes, SHA 32d427d4cf033e46…
  AB_v7_v8.mp3                    320k, 38,20 s, 1.530.819 bytes, SHA 6919fbf34c97cd09…
  RELATORIO-v8.md                 este relatório
  work/
    treat_ori.py / treat_ori.json / treat_ori.log
                                  tratamento dos vocais corretos (cadeia NASH VOCAL SIGNATURE)
    tune_ori.py / tune_ori.log    re-afinacao Mid v4 (corr 0,95/filter 0,05) + shift +75 amostras
    vocal-mix-ori.wav             vocal-mix dos corretos (LUFS -14,00 / TP -1,00), SHA 614a7d00…
    vocal-mix-ori-tuned.wav       vocal-mix re-afinado + alinhado (LUFS -14,00 / TP -0,71), SHA 3d667f68…
    vocal-mix-ori.mp3             MP3 do vocal-mix-ori, SHA 7ecbe0bc…
    treated-ori/                  3 faixas tratadas dos vocais corretos
    mix_v8.py / mix_v8.json / mix_v8.log
                                  mix (copia da v7 + vocais corretos + throws -7 dB + novos)
    master_v8.py / master_v8.json master (alvo TP -1,15, §7)
    mix_premaster_v8_f32.wav      pre-master float32
    beat_v8_f32.wav               beat v8 (= v7 + dropout 152,57-153,00)
    vocal_bus_v8_f32.wav          vocal seco + stutters + radio + tape-stop + adlibs
    vocal_fx_bus_v8_f32.wav       vocal + todos os FX (p/ A/B)
    stage1_v8.wav                 pos-compressor (intermediario do master)
    ab_v8.py / ab_v8.json         gerador do A/B (loudnorm conferido)
    verify_v8.py / verify_v8.log / verify_v8.json
                                  verificacao independente (v8 vs v7)
    sha_antes_v8.txt              SHAs de v1-v7 + vocais antigos antes da tarefa
```

SHAs (finais, conferidos após o trabalho — v1–v7 iguais aos do início da tarefa):

| Versão | WAV SHA-256 (16 primeiros) | MP3 SHA-256 (16 primeiros) |
|---|---|---|
| v1 | `528d141a903d3a3b…` | `28e22b98a150233a…` |
| v2 | `8ac7d03adab052c7…` | `6c055c62dad45f6a…` |
| v3 | `e451448a6b10c4f8…` | `1c99b8b7dccc6e1c…` |
| v4 | `21a9ff5a64e226dc…` | `f2fc2e97cbef97b4…` |
| v5 | `e1f75d96ecc8dce6…` | `3f502de5cf893ec8…` |
| v6 | `e779944a0a9f0290…` | `4674be79878d35bd…` |
| v7 | `9950a6dd4c071d2f…` | `09b0671e0cb03a47…` |
| **v8** | **`453407806f2dc35b…`** | **`746fa0d3c9270a61f…`** |

## 11. O que o dono decide

1. **Ouvir o A/B e dar o veredicto** — principalmente: (a) os throws a −7 dB
   aparecem agora? (b) o trecho Hellboy/mamãe ganhou o destaque pedido?
   (c) o ST6 no "medinho", o grave dobrado no "ridículo", o lift e o
   respiro antes do refrão final funcionam ou algum exagera? Cada efeito
   novo é independente (parâmetro único no `mix_v8.py`) e pode ser
   removido/atenuado sem tocar no resto.
2. **Se a v8 passar:** ela vira a versão corrente (vocal correto + efeitos
   mais aparentes); se não, a v7 continua valendo como teste e a v6 como
   versão segura aprovada.
3. **Cauda a cappella** (pendente desde a v1): manter como outro de voz,
   estender o beat ou cortar — o dono ainda não decidiu.
