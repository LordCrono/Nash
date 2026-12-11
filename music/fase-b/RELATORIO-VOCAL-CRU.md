# RELATÓRIO — Tratamento de vocal cru no pipeline (FASE B, FRENTE 2)

**Data:** 2026-12-11 (madrugada, -03) · **Missão:** integrar o tratamento de
vocal cru ao Rapid Mix Engine (Creative Industry Engine Ω, NASH AUDIO
ENGINE), como etapa entre intake e mix, reutilizando a cadeia aprovada da
FASE 1. **Custo:** R$ 0 — tudo local e gratuito.
**Status:** ✅ IMPLEMENTADO E VALIDADO tecnicamente — veredicto de escuta do
dono pendente.
**Regras respeitadas:** nenhuma session v1–v8 tocada (só leitura); nada da
FRENTE 3 (`engine/nl_director.py`) tocado; nenhum merge/deploy; nenhuma
imagem/vídeo gerado no Muse; `approved` (v1.0) intacto; caminho
`--vocal` com vocal-mix já tratado continua funcionando (provado por
regressão bit-idêntica, §4).

---

## 1. O que foi implementado

### 1.1 `engine/raw_vocal.py` — módulo novo (282 linhas)

Adaptação das funções reutilizáveis de
`sessions/disshavoc-vocal/work/treat_vocal.py` (FASE 1) para **UM vocal
genérico**, com parâmetros vindos do perfil — o `main()` da FASE 1 (3
faixas hardcoded + mix do vocal + final) **não** foi copiado.

| Função | Origem | Adaptação |
|---|---|---|
| `mono_wav()` | treat_vocal.py | idêntica |
| `denoise()` (afftdn) | treat_vocal.py (inline) | parametrizada: `nr`/`nf` do perfil (`noise`) |
| `tune_lv2file()` | treat_vocal.py | parametrizada: corr/filter/bias/tuning/scale; erro levanta `RuntimeError` (pipeline para, nunca finge que afinou) |
| `dry_chain()` + `dry_chain_filter()` | treat_vocal.py | filtro montado do dict `dry` do perfil; para o `approved` reproduz **caractere a caractere** o comando da FASE 1 (verificado, §2.1) |
| `measure_lag_samples()` | treat_vocal.py | idêntica |
| `compensate_latency()` | treat_vocal.py | idêntica |
| `stereoize()` | treat_vocal.py | idêntica |
| `gap_rms_dbfs()` | treat_vocal.py | idêntica |
| `resolve_tuning_params()` | nova | resolve corr/filter/bias/tuning/scale do perfil (§1.3) |
| `treat_raw_vocal()` | nova (orquestradora) | mono → denoise → tune → dry → lag → compensação → estéreo; mede tempos por passo, gap, pitch 30–90 s antes/depois, duração exata, L/R; devolve `(treated_path, info)` |

### 1.2 `engine/rapid_mix.py` — integração no pipeline

- **Nova flag `--raw-vocal`**: ativa a etapa `treat` entre intake e
  analyze (o vocal tratado passa a ser a entrada do resto do pipeline;
  a análise mede o vocal **tratado**, que é o que a mix realmente usa).
- **Nova etapa `treat`** (orçamento 180 s): `rv.treat_raw_vocal()`,
  com `treat.json` em `work/` e o vocal tratado no bundle como
  `{nome}_vocal-tratado.wav`. Se o tratamento falhar (lv2file ausente,
  ffmpeg com erro, SR ≠ 44100), o pipeline **para** com o bloqueio
  registrado — nunca entrega mix dizendo que tratou sem ter tratado.
- **Decisões de estratégia** `RAW-VOCAL-treat` e `RAW-VOCAL-tune-skip`
  registradas no `strategy.json` e no relatório.
- **QC**: o `lag_samples` do gate passa a ser o lag medido após
  compensação (esperado 0), em vez do 0 fixo anterior.
- `measurements` e `report` ganham `raw_vocal_treatment` / `raw_vocal`.
- `engine/bundle.py`: a tabela de tempos do `RELATORIO.md` passa a
  listar a etapa `treat` (mesmo padrão da correção da Frente 1 para a
  etapa `tune`).

### 1.3 Resolução dos parâmetros de afinação por perfil

| Perfil | Origem dos params | corr / filter aplicados no treat |
|---|---|---|
| `approved` (v1.0) | `tuning` | **0,7 / 0,1** (iguais aos da FASE 1) |
| `approved-v4` | `mid_tune` (não tem `tuning`) | **0,95 / 0,05** (os do Mid-tune) |
| Artísticos (ex.: melodic-trap) | `tuning` (delta sobre o approved) | corr do delta (ex.: 0,85) / 0,1 |

A escala do `approved` é `"measured"` no perfil — resolve para **Am (22)**,
a escala medida na FASE 1 (confiança 0,619; mediana ~214 Hz ≈ A3),
registrada em `scale_note`. A escala `"Am (22)"` do `mid_tune` resolve
para 22. Nunca há duas chamadas ao lv2file por vocal.

---

## 2. Decisão de coexistência com a etapa `tune` (documentada)

**Decisão: quando `--raw-vocal` é usado, o tratamento aplica a afinação
do perfil E a etapa `tune` é pulada (com registro no relatório).**

Justificativa técnica, com medição:

1. A etapa `tune` da Frente 1 aplica Auto-Tune via **Mid** no vocal de
   entrada quando o perfil pede (approved-v4: corr 0,95/filter 0,05).
2. O vocal cru da DissHavoc é **dual-mono** (L==R — verificado:
   `lr_corr_raw = 1,0` no `treat.json`). Para material dual-mono,
   **o mono É o Mid**: afinar o mono no tratamento = afinar o Mid.
   Aplicar o Mid-tune por cima seria **afinação dupla** — o mesmo
   processador, duas vezes, sobre o mesmo sinal.
3. Por isso o `rapid_mix.py` pula o tune quando `--raw-vocal` está
   ativo: `tune.json` registra `{"skipped": true, "reason": "...",
   "tuning_applied_in": "treat"}` e o log registra
   `tune: PULADO — vocal já afinado no tratamento (afinação única, sem
   dupla)`. A afinação acontece **uma única vez**, no tratamento, com os
   parâmetros do perfil.
4. **Limitação documentada:** se um vocal cru futuro **não** for
   dual-mono (`lr_corr_raw < 0,99`), o fato é registrado como aviso em
   `treat.json["warnings"]` — a extração de mono segue o procedimento
   da FASE 1, mas a imagem estéreo original se perde. Não ocorreu nesta
   validação (L/R = 1,0).

**Prova do pulo (teste de branch, §3.3):** approved-v4 + `--raw-vocal`
executa o treat com corr 0,95/filter 0,05 **uma vez** e registra o tune
como pulado; o pipeline completa (114,8 s).

---

## 3. Validação — execução `raw-vocal`

**Diretório (novo, uma execução = um diretório):**
`~/workspace/nash-creative-industry/phases/fase-b/validation/raw-vocal/`

**Comando:**
`rapid_mix.py --vocal sessions/disshavoc-vocal/original/"Smoky - DISSHAVOC vocal1.wav" --beat validation/disshavoc-full/run-2/originals/DissHavoc_BEAT-OFICIAL_LYNX-corrigido.wav --profile approved --design full --bpm 138 --raw-vocal --out .../validation/raw-vocal --name DissHavoc_raw-vocal`

**Insumos:** vocal1 cru (SHA `ceb7730b…`, o mesmo da FASE 1) + beat
oficial da run 2 (SHA `d26cac5c…`). Perfil `approved` v1.0 (corr 0,7 /
filter 0,1 — os mesmos da FASE 1).

### 3.1 Tempos reais por etapa (total **102,35 s — DENTRO da meta de 10 min**)

| Etapa | Tempo (s) | Orçamento (s) |
|---|---|---|
| intake | 0,56 | 60 |
| **treat** | **9,11** | 180 |
| analyze | 22,62 | 60 |
| strategy | 0,00 | 60 |
| tune | — (approved não tem mid_tune) | 120 |
| mix | 0,46 | 180 |
| design | 5,59 | 120 |
| master | 38,76 | 120 |
| qc | 24,08 | 60 |
| deliver | ~1,17 | 30 |

Detalhe da etapa `treat` (só o tratamento, sem I/O do pipeline):
mono 0,16 s · denoise 1,44 s · tune 1,07 s · dry 0,50 s ·
latência 0,13 s · estéreo 0,14 s — **total 3,44 s** por vocal.

### 3.2 Vocal tratado vs vocal1 tratado de referência (FASE 1)

**O vocal tratado pelo pipeline é AMOSTRA A AMOSTRA IDÊNTICO ao vocal1
tratado de referência da FASE 1** (evidência em `comparison.json`,
gerada por `compare_raw_vocal.py`):

| Métrica | Pipeline (treat) | Referência FASE 1 |
|---|---|---|
| Correlação mono | **1,0** | — |
| Diferença máxima \|amostra\| | **0,0** | — |
| RMS da diferença | **−400 dBFS** (zero) | — |
| Duração | **8.929.451 amostras exatas** (202,482 s) | 8.929.451 |
| Lag medido | **2157 amostras (48,9 ms)** | 2157 |
| Lag após compensação | **0 amostras** (rechecagem independente: 0) | 0 |
| Ruído intro (0,2–1,0 s) | **−61,5 → −69,1 dBFS** | −61,5 → −69,1 |
| Afinação 30–90 s (mediana \|desvio\|) | **46,0 → 32,5 cents** | 46,0 → 32,5 |
| Afinação ±50c | 53,7% → **70,2%** | 70,2% |
| Afinação ±25c | 27,3% → **38,5%** | (não registrado na FASE 1) |
| Loudnorm (I / TP / LRA) | **−20,52 / −5,69 / 5,80** | −20,52 / −5,69 / 5,80 |
| L/R do cru | **1,0 (dual-mono)** | — |
| Avisos do treat | **nenhum** | — |

O SHA dos arquivos difere **só pelo cabeçalho**: o arquivo do pipeline
carrega um chunk `LIST/INFO` (`Lavf62.12.102`, 34 bytes) que o da FASE 1
não tem; o chunk `data` (as amostras) é byte-idêntico — verificado por
comparação direta de amostras (max|diff| 0,0) e pelo deslocamento de 34
bytes no cabeçalho.

### 3.3 Teste do pulo do tune (approved-v4 + `--raw-vocal`)

**Diretório:** `validation/raw-vocal/skip-test-v4/` (+ log
`skip-test-v4.log`). Escopo do teste: **só o ramo do pulo** — não é uma
reprodução da v4 (usa o beat LYNX e só o vocal1, não o beat v4 nem o
vocal-mix).

| Verificação | Resultado |
|---|---|
| `tune.json` | `{"skipped": true, "tuning_applied_in": "treat"}` |
| Afinação aplicada | **uma única vez**, no treat: corr **0,95** / filter **0,05** (origem `mid_tune`) |
| Lag | 2157 → **0 amostras** |
| Afinação 30–90 s | 46,0 → **25,3 cents**; ±50c 53,7% → **74,7%** (correção mais forte que o approved, como esperado de corr 0,95) |
| Ruído intro | −61,5 → −69,1 dBFS |
| Pipeline completo | **114,8 s**, LUFS **−14,00** / TP **−1,53**, QC APROVADO COM RESSALVA (F3) |

Observação honesta: o TP −1,53 fica 0,03 dB abaixo da banda aprovada
pelo dono [−1,5, −1,0] (a tolerância sinaliza master "excessivamente
conservador" abaixo de −1,5). É um artefato deste teste de ramo (uma voz
só + beat LYNX, sem o beat v4) — não é defeito do tratamento; o QC F11
passou (TP ≤ −1,0).

### 3.4 Medições da final (raw-vocal, perfil approved, design full)

| Métrica | raw-vocal | run 2 (referência de pipeline) |
|---|---|---|
| LUFS integrado | **−14,03** | −14,10 |
| True peak | **−1,24 dBTP** | −1,05 |
| Pico | −2,35 dBFS | −1,06 dBFS |
| RMS | −14,18 dBFS | — |
| LRA | 2,90 | 1,80 |
| Sub 20–60 Hz (final) | 61,25% | 52,22% |
| Crest | 11,83 dB | 13,98 dB |
| Clipping | 0 | 0 |
| Duração | 202,482 s | 202,708 s |
| Trim de TP | nenhuma (TP −1,24 ≤ −1,0) | −0,07 dB |

**A final difere da run 2 por construção, não por defeito:** a run 2 usa
o **vocal-mix (3 vozes: lead + 2 camadas)**; esta validação usa **só o
vocal1 cru tratado** (uma voz). A comparação válida é a do vocal tratado
(§3.2 — idêntico). A final de uma voz só é mais quieta no pico (−2,35
vs −1,06 dBFS), tem menos LRA e mais sub relativo (o beat pesa mais na
mistura). Correlação mono final vs final da run 2: 0,9421.

### 3.5 QC gate (16 itens): **APROVADO COM RESSALVA** — falha: F3

| Item | Resultado | Valor |
|---|---|---|
| F1 clareza vocal | owner | 1,22% (2–4 kHz) |
| F2 inteligibilidade | owner | — (dono julga) |
| **F3 presença vocal** | **fail** | **−11,85 dB** (limiar: vocal ≥ beat − 6 dB) |
| F4 sibilância | pass | 0,105 (≤ 0,35) |
| F5 lag | pass | 0 amostras |
| F6 preservação do beat | pass | resíduo −331,1 dBFS, corr 1,0 |
| F7 impacto do 808 | pass | beat-na-mix 65,34% vs original 65,32% |
| F8 crest | pass | 11,83 dB |
| F9 correlação | pass | 0,9792 |
| F10 clipping | pass | 0 |
| F11 TP | pass | −1,24 dBTP |
| F12 LUFS | pass | −14,03 |
| F13 LRA/crest | pass | LRA 2,9, crest 11,83 |
| F14 espectro | pass | desvio máx 6,95 pp (≤ 10) |
| F15 perda mono | pass | 0,05 dB |
| F16 checkpoint | owner | — (dono julga) |

**F3 — falha explicada, não é defeito do tratamento:** a métrica é
RMS(vocal_bus) − RMS(beat) e o limiar foi calibrado para o vocal-mix de
3 vozes. Uma voz só tem o bus ~6 dB mais quieto que o coro — a mesma
classe de miscalibração já documentada no F3 da approved-v4 (§2.3 do
relatório da Frente 1) e no F7 da run 2. O vocal tratado é idêntico à
referência (§3.2); o que falta para o F3 passar é o coro completo, não
um tratamento melhor. Próximo passo natural: tratar os 3 vocais crus e
mixar o coro (§6).

---

## 4. Regressão — o caminho existente continua funcionando

**Re-executada a run 2 com os insumos exatos** (vocal-mix SHA
`a3f78d52…` + beat LYNX SHA `d26cac5c…` + `--v1/--v2/--v3` com os 3
vocais tratados, perfil `approved`, design `full`, BPM 138):
diretório `rapid-mix-engine/validation/disshavoc-full/run-2-rerun/`.

| Arquivo | run 2 | rerun | Veredicto |
|---|---|---|---|
| `DissHavoc_rapid_final.wav` | `fff232c2…` | `fff232c2…` | **SHA idêntico (bit-idêntico)** |
| `DissHavoc_rapid_final.mp3` | `eb717b20…` | `eb717b20…` | **SHA idêntico (bit-idêntico)** |
| `DissHavoc_rapid_mix-sem-master.wav` | `a51c4cde…` | `fdc58b1f…` | amostras idênticas (max\|diff\| 0,0); SHA difere só pelo chunk PEAK do libsndfile (timestamp) |
| `DissHavoc_rapid_vocal-bus.wav` | `695e2f21…` | `339e5884…` | idem (amostras idênticas) |
| LUFS / TP / pico / clip / sub | −14,10 / −1,05 / −1,06 / 0 / 52,22% | **idênticos** | — |
| QC gate | APROVADO | **APROVADO** | — |
| Tempo | 180,46 s | 89,04 s | dentro da meta |

**Dois tropeços honestos no caminho, ambos documentados (não escondidos):**

1. **Primeira regressão sem `--v1/--v2/--v3` divergiu** (vocal-bus corr
   0,992, RMS diff −35 dB). Investigação: análise e estratégia
   idênticas; os stems puros em numpy (throws, verbs, stutter, lead)
   bit-idênticos; só os 5 stems via `ffmpeg_seg` (phone M3, high M4,
   wash M5, low M8, tail M10) diferiam. Causa: **erro de comando meu** —
   a run 2 usa `--v1/--v2/--v3` com os 3 tratados como fonte dos
   doubles; sem eles, o fallback usa o vocal-mix. Não é não-determinismo
   (dois `build_design` seguidos no código atual são bit-idênticos) nem
   mudança de código. Refeita com os insumos exatos: bit-idêntica.
2. **Reinício do serviço** no meio da primeira tentativa em cadeia
   (regressão + teste de pulo): a regressão ficou sem QC/deliver.
   Re-executada sozinha, completa.

---

## 5. Arquivos entregues

**Código** (Rapid Mix Engine,
`~/workspace/nash-music-studio/rapid-mix-engine/engine/`):
- `raw_vocal.py` — módulo novo de tratamento de vocal cru (282 linhas)
- `rapid_mix.py` — flag `--raw-vocal`, etapa `treat`, pulo do `tune`
  com registro, QC com lag medido, bundle com vocal tratado
- `bundle.py` — tabela de tempos inclui a etapa `treat`

**Validação** (`~/workspace/nash-creative-industry/phases/fase-b/validation/raw-vocal/`):
- `DissHavoc_raw-vocal_final.wav` (SHA `a80ce077…`) +
  `DissHavoc_raw-vocal_final.mp3` + `DissHavoc_raw-vocal_mix-sem-master.wav`
  + `DissHavoc_raw-vocal_vocal-bus.wav` + `DissHavoc_raw-vocal_beat-usado.wav`
  + **`DissHavoc_raw-vocal_vocal-tratado.wav`** (SHA `8293ec53…` — áudio
  idêntico ao tratado de referência)
- `RELATORIO.md`, `report.json`, `comparison.json`,
  `compare_raw_vocal.py`, `work/` (treat.json, analysis_*.json,
  strategy.json, timings.json, premaster_f32.wav, beat_in_mix.wav),
  `stems/`, `originals/` (vocal1 cru + beat LYNX)
- `skip-test-v4/` — execução approved-v4 + `--raw-vocal` (prova do pulo
  do tune) + `skip-test-v4.log`

**Regressão** (`rapid-mix-engine/validation/disshavoc-full/run-2-rerun/`):
final bit-idêntica à run 2 (SHA `fff232c2…`).

**Registro:** registry `rapid-mix-engine/learning/registry.jsonl` — 17
entradas (13 anteriores + 3 registros automáticos das execuções desta
frente + **1 entrada dedicada FRENTE 2** com a comparação contra a
referência e o veredicto do dono: **pendente**).

**Correção de bug encontrada por esta frente:** o bloco `deliver` da
Frente 1 assumia `tune_info` com `lag_samples` e quebrava com
`KeyError` quando o tune é pulado (descoberto no teste de pulo, que
morreu no `deliver` depois do master). Corrigido com guarda
`not tune_info.get("skipped")` em `rapid_mix.py` — e a primeira
tentativa do teste de pulo falhou antes por `/tmp` cheio (tmpfs 512 MB,
100%), causa ambiental, não do código; re-executado no workspace.

---

## 6. O que NÃO foi provado / decisões pendentes

1. **Veredicto de escuta do dono** — a final de uma voz só e o vocal
   tratado precisam do ouvido dele. Medição prova o processamento
   (idêntico à referência); a escuta aprova o resultado.
2. **Coro completo a partir de vocais crus** — esta frente trata UM
   vocal por execução. O passo natural seguinte é tratar os 3 vocais
   crus (vocal1/2/3) e mixar o coro (lead + camadas, ganhos por alvo
   RMS, reverb só no lead, delay só nas camadas, como na FASE 1) — aí o
   F3 passa a ser comparável ao da run 2 e a final equivale ao
   vocal-mix. Não implementado aqui: fora do escopo (um vocal).
3. **F3 com uma voz só** — falha explicada (§3.5), não recalibrada por
   conta própria: mudança de gate precisa de decisão (mesma pendência
   da Frente 1 para o padrão v4).
4. **Vocal cru não dual-mono** — o aviso existe no código, mas nenhum
   caso real foi testado; o comportamento com estéreo verdadeiro é
   desconhecido (a extração de mono é o procedimento da FASE 1).
5. **Escala diferente de Am** — o tratamento assume a escala medida na
   FASE 1 (Am 22). Uma produção em outro tom precisaria medir a escala
   antes (o analyzer mede o tom; ligar os dois é trabalho futuro).
6. **TP −1,53 no teste de pulo** — 0,03 dB abaixo da banda aprovada
   [−1,5, −1,0] (§3.3); artefato do teste de ramo, registrado.

---

## 7. Próximos passos (para o coordenador)

1. Apresentar a final `DissHavoc_raw-vocal_final.wav` (e o vocal
   tratado) ao dono para escuta.
2. Decidir: implementar o tratamento multi-vocal (3 crus → coro) como
   próxima frente, para a final crua equivaler à run 2 em F3 e balanço.
3. Decidir: recalibrar o limiar F3 (proposta da Frente 1: −6,5 dB) ou
   manter.
4. FRENTE 3 (NL Director) e FASE B seguem sem dependência bloqueante
   aqui — o `treat` está disponível para qualquer perfil via
   `--raw-vocal`.
