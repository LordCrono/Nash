# RELATÓRIO — Perfil `approved-v4` (FASE B, FRENTE 1)

**Data:** 2026-12-11 (madrugada, -03) · **Missão:** implementar e validar o perfil
`approved-v4` no Rapid Mix Engine, reproduzindo o padrão oficial DissHavoc v4
(dono, 22:39 -03: "MANTENHA ESSE PADRÃO").
**Custo:** R$ 0 — tudo local e gratuito. **Status:** ✅ IMPLEMENTADO E VALIDADO
tecnicamente — veredicto de escuta do dono pendente.
**Regras respeitadas:** nenhuma session v1–v8 tocada (só leitura); nenhum
merge/deploy; nenhuma imagem/vídeo gerado no Muse; `approved` (v1.0) intacto;
nada da FRENTE 3 (`engine/nl_director.py`) nem da FRENTE 2 (`treat_vocal.py`)
tocado.

---

## 1. O que foi implementado

### 1.1 `engine/presets.py` — perfil `approved-v4` (cadeia completa, não delta)

Novo dict `APPROVED_V4` + ramo em `get_profile("approved-v4")` (deep copy) +
entrada em `list_profiles()`. O `approved` existente **não foi alterado**
(verificado: `tuning` continua `corr 0.7 / filter 0.1`). Status:
`"defined — pending validation"`.

Conteúdo do perfil (fonte: `RELATORIO-v4.md` §5, §6, §8, §11):

| Campo | Valor |
|---|---|
| `dry` | cadeia aprovada v1.0 preservada (vocal-mix já vem tratado) |
| `mid_tune` | x42-autotune via **Mid**, corr **0,95** / filter **0,05**, bias 0,5, tuning 440, escala Am (22) |
| `base_reverb` | send contínuo **−16 dB**, IR sintética estéreo RT60 0,8 s, energia unitária, 3 early reflections |
| `design` | `"v4"` (8 delay throws + 3 reverb throws + automações) |
| `delay_throw_params` | colcheia pontuada @138 BPM (0,326 s), feedback 0,32, 4 ecos, lowpass progressivo, 1º eco −7 dB, fade-out 0,3 s |
| `reverb_throw_params` | nível −14 dB, fade-out 0,2 s, mesma IR da base |
| `volume_automations` | ponte 97,39–111,30 s +0,5 dB; reentrada 111,30–113,30 s +1,0 dB (rampas 0,3 s). **Nenhum drop.** |
| `fresh_air` | HP 10 kHz + tanh drive 2,0, alvo +1,5 dB em 12–16 kHz no premaster (ganho resolvido na v4: 0,10) |
| `beat_deltas` | s4 Ouhboy 808s g 0,16; **s11 Attack Shaker 02 (OPEN HAT)** g 0,09; **s12 Attack Shaker 07 (OPEN HAT)** g 0,14 — **rótulos corrigidos** (v6 §1). s1 (808 CH, closed hi-hat real) e s2 (14in Rim, rim/clap real) **não tocados na v4** — registrado explicitamente |
| `sidechain_duck` | `False` (a mix v4 não usa duck) |
| `balance` | vocal +1,5 dB, beat 0 dB |
| `master` | LUFS −14,0 / TP −1,0, **sem HP 30 Hz**; tolerância de TP aprovada pelo dono 23:15 -03: teto + banda [−1,5, −1,0] dBTP, trim do TP medido, margem 0,05 dB |
| `verification_reference` | caminhos só-leitura de `vocal-mix-v4-tuned.wav` (SHA `e2e7815b…`) e `beat_v4_f32.wav` (SHA `72939688…`) — usados só para verificação, nunca como insumo |

### 1.2 `engine/vocal_design.py` — conjunto V4

- `V4_DELAY_THROWS` (D1–D8, tempos exatos), `V4_REVERB_THROWS` (R1–R3),
  `V4_VOLUME_AUTOMATIONS`, `V4_MOMENTS` (14 entradas: base + 8 + 3 + 2).
- `make_v4_ir()` — a IR da v3/v4, reproduzida de `mix_v4.py` (não de
  `bs.make_ir()`: o builder do vocal-chaos **não** tem early reflections, não
  normaliza a energia e não aplica janela — IR diferente, medida diferente).
  Documentado no código.
- `_v4_delay_throw()` / `_v4_reverb_throw()` — modelo de throw da v4
  (feedback + lowpass progressivo + 1º eco −7 dB), portado de `mix_v4.py`;
  a montagem reutiliza `bs.place`/`bs.fade`/`bs.t2s` onde é a mesma.
- `build_v4_design(vocal_st, bpm)` — aplica D5 (+1,5 dB) + automações,
  reverb de base contínuo, 8 delay + 3 reverb throws; devolve
  `(vocal_bus, fx_bus, timings, audit)` com auditoria por throw e
  correlação do palavrão (110,43–111,30 s).

### 1.3 `engine/rapid_mix.py` — integração no pipeline

- `--design` aceita `v4`; seleção de momentos por perfil (approved-v4 usa
  `V4_MOMENTS`, não `FULL_MOMENTS`).
- **Nova etapa `tune`** (orçamento 120 s): `mid_tune_vocal()` — Auto-Tune via
  Mid portado de `tune_full.py` (Mid=(L+R)/2 → lv2file x42-autotune →
  compensar latência por correlação cruzada → makeup RMS → recombinar com o
  Side original). Se o lv2file faltar ou falhar, o pipeline **para** com o
  bloqueio registrado — nunca entrega uma mix "v4" sem afinar. Verificação
  automática contra a referência da v4 (correlação + diff) e medição de
  afinação 30–90 s (antes/depois) em `work/tune.json`.
- **Fresh air** no premaster antes do loudnorm, ativo quando o perfil pede
  (`apply_fresh_air()`, solver portado de `mix_v4.py`); `beat_in_mix` do QC F6
  é calculado **antes** do air (o air é processo paralelo do premaster, não
  alteração do beat na mix). Medições em `work/fresh_air.json`.
- **Sem duck** quando o perfil pede (`sidechain_duck: False`); sem ganho vocal
  extra no bus v4 (D5 já aplicado no design — sem dupla contagem).
- Estratégia: 5 decisões `BASE-v4-*` acrescentadas (mid-tune, FX, fresh air,
  beat, no-duck). `producer.py` **não** foi tocado.
- `engine/bundle.py`: correção pequena — a tabela de tempos do `RELATORIO.md`
  não listava a nova etapa `tune`; agora lista (orçamento 120 s). O
  `RELATORIO.md` da validação foi re-renderizado a partir do mesmo
  `report.json` com o renderer corrigido (áudio intocado, SHAs inalterados).

### 1.4 Beat — investigação (item 4)

- **O beat v4 é reproduzível dos stems:** `-(render_v2 + 0,16·s4 + 0,09·s11
  + 0,14·s12)` comparado amostra a amostra com `beat_v4_f32.wav`: diferença
  máxima **3e-08** (quantização float32), correlação **1,000000**.
  Evidência: `validation/approved-v4/beat_reproduction.json`.
- O beat da run 2 é exatamente `−render_v2` (diff 0, corr 1,0) — sem deltas.
- **Decisão:** a validação usa `beat_v4_f32.wav` como insumo (copiado para
  `originals/` pelo intake, SHA `72939688…` conferido). Diferença documentada
  vs run 2: o beat da validação carrega os deltas de stems da v4; o da run 2
  não. O engine continua usando o beat como arquivo único — os deltas entram
  pelo arquivo, não por stems separados (limitação do modelo, registrada no
  perfil em `beat_deltas`).

---

## 2. Validação — execução `approved-v4`

**Diretório (novo, uma execução = um diretório):**
`~/workspace/nash-creative-industry/phases/fase-b/validation/approved-v4/`

**Comando:** `rapid_mix.py --vocal validation/disshavoc-full/run-2/originals/vocal-mix.wav --beat sessions/disshavoc-vocal/v4/work/beat_v4_f32.wav --profile approved-v4 --design v4 --bpm 138 --out .../validation/approved-v4 --name DissHavoc_approved-v4`

**Insumos:** vocal-mix tratado (SHA `a3f78d52…`, mesmo da run 2) + beat v4
(SHA `72939688…`). Mesmos insumos da run 2, salvo o beat (decisão do item 4).

### 2.1 Tempos reais por etapa (total **114,49 s — DENTRO da meta de 10 min**)

| Etapa | Tempo (s) | Orçamento (s) |
|---|---|---|
| intake | 1,73 | 60 |
| analyze | 22,56 | 60 |
| strategy | 0,00 | 60 |
| tune | 7,63 | 120 |
| mix | 0,39 | 180 |
| design | 3,55 | 120 |
| master | 58,70 | 120 |
| qc | 19,55 | 60 |
| deliver | 0,38 | 30 |

### 2.2 Medições da final

| Métrica | approved-v4 (engine) | v4 (referência) | run 2 (approved/full) |
|---|---|---|---|
| LUFS integrado | **−14,15** | −14,03 | −14,10 |
| True peak | **−1,05 dBTP** | −1,00 | −1,05 |
| Pico | −1,02 dBFS | −1,63 dBFS | −1,06 dBFS |
| RMS | −14,95 dBFS | −15,09 dBFS | — |
| LRA | **2,50** | 1,60 | 1,80 |
| Sub 20–60 Hz (final) | **56,06%** | 52,19% | 52,22% |
| Crest | 13,92 dB | 13,46 dB | 13,98 dB |
| Clipping | 0 | 0 | 0 |
| Duração | 202,708 s | 202,708 s | 202,708 s |
| Trim de TP | −0,11 dB (TP medido −0,94) | — | −0,07 dB (TP −0,98) |

TP −1,05 está **dentro da banda aprovada pelo dono [−1,5, −1,0]** (0,05 dB
abaixo do teto, direção segura). LUFS −14,15 dentro da tolerância do QC F12
(−14,0 ± 0,5 LU).

### 2.3 QC gate (16 itens): **APROVADO COM RESSALVA** — falha: F3

| Item | Resultado | Valor |
|---|---|---|
| F1 clareza vocal | owner | 2,69% (2–4 kHz) |
| F2 inteligibilidade | owner | — (dono julga) |
| **F3 presença vocal** | **fail** | **−6,11 dB** (limiar: vocal ≥ beat − 6 dB) |
| F4 sibilância | pass | 0,112 (≤ 0,35) |
| F5 lag | pass | 0 amostras |
| F6 preservação do beat | pass | resíduo −325,1 dBFS, corr 1,0 |
| F7 impacto do 808 | pass | beat-na-mix 69,27% vs original 69,25% |
| F8 crest | pass | 13,92 dB |
| F9 correlação | pass | 0,979 |
| F10 clipping | pass | 0 |
| F11 TP | pass | −1,05 dBTP |
| F12 LUFS | pass | −14,15 |
| F13 LRA/crest | pass | LRA 2,5, crest 13,92 |
| F14 espectro | pass | desvio máx 6,35 pp (≤ 10) |
| F15 perda mono | pass | 0,05 dB |
| F16 checkpoint | owner | — (dono julga) |

**F3 — falha explicada, não é defeito da mix:** a métrica é
RMS(vocal_bus) − RMS(beat). A **própria v4 de referência mede −6,11 dB** no
mesmo método (vocal_fx_bus RMS −16,26 − beat_v4 RMS −10,15 = **−6,11 dB**,
idêntico ao valor da validação). O limiar de −6 dB foi calibrado com o beat
sem deltas (run 2: −5,63, pass); o beat v4 é mais alto (808 +2,5 dB de sub,
open hats levantados) e a voz continua em D5 +1,5 dB — a relação cai 0,48 dB.
É a mesma classe de miscalibração já documentada no F7 da run 2. **O limiar
F3 precisa ser recalibrado para o padrão v4 (proposta: −6,5 dB, ou medir a
relação na mix final em vez de bus vs beat) — decisão pendente, não aplicada
por conta própria.**

### 2.4 Fidelidade da camada v4 — reproduzida exatamente

| Verificação | Engine | v4 (RELATORIO-v4.md) |
|---|---|---|
| Mid-tune: lag | **1056 amostras (23,9 ms)** | 1056 amostras (23,9 ms) |
| Mid-tune: makeup | **+0,01 dB** | +0,01 dB |
| Mid-tune: L/R | **0,9652 → 0,9651** | 0,966 → 0,966 |
| Mid-tune: pico / RMS | **0,9091 / −17,90 dBFS** | 0,9091 / −17,90 dBFS |
| Mid-tune: afinação 30–90 s | **33,3 → 23,4 cents; ±50c 68,6→74,7%; ±25c 39,3→52,0%** | idêntico |
| Mid-tune: corr vs `vocal-mix-v4-tuned.wav` | **1,0** (max diff 5,7e-05, RMS diff −94,09 dB) | — (é a referência) |
| Throws D1–D8 (fx vs dry) | −7,7 / −7,1 / −7,5 / −7,6 / −7,3 / −8,8 / −7,3 / −7,3 dB | idêntico (§5.2) |
| Throws R1–R3 | −17,2 / −9,9 / −15,5 dB | idêntico (§5.2) |
| Palavrão 110,43–111,30 s | **corr 1,0**, RMS −25,13 dBFS | corr +1,0000, RMS −25,13 dBFS |
| Fresh air (premaster) | ganho **0,10** → 12–16 kHz **+1,51 dB**, 8–16 kHz +0,87 dB, 5–8 kHz +0,03 dB | ganho 0,10 → +1,44 / +0,83 / +0,03 dB |
| Premaster vs premaster v4 | **corr 0,999999; bandas idênticas** (sub 56,20% vs 56,23%); RMS −7,43 dB = exatamente o ganho global do engine (−7,44 dB) | — |
| Vocal bus vs `vocal_fx_bus_f32.wav` | **corr 1,000000; RMS idêntico −16,26 dBFS; max diff 0,00007** | — |

**Conclusão da fidelidade de mix: o engine reproduz a MIX v4 (premaster)
amostra a amostra.** O que difere é só a master (abaixo).

### 2.5 A diferença restante: a master (compressor) — PROVADA, não assumida

A final do engine difere da final v4 em: sub 56,06% vs 52,19%, LRA 2,50 vs
1,60, e o trecho do palavrão 3,66 dB mais baixo (−25,88 vs −22,22 dBFS).
Hipótese: a master v4 inclui um compressor 2:1 (thr −14 dBFS = 0,2 linear,
atk 10 ms, rel 100 ms, makeup +1 dB = 1,122 linear) antes do loudnorm
(`master_v4.py` stage1); o master do engine é só ganho global + loudnorm
linear, sem compressor (regra documentada do engine).

**Teste (diagnóstico, em /tmp; evidência em
`work/master_comp_diagnostic.json`):** premaster do engine + ganho +7,44 dB
→ `acompressor=threshold=0.2:ratio=2:attack=10:release=100:makeup=1.122` →
loudnorm dual-pass linear. Resultado:

| Métrica | premaster engine + comp v4 | final v4 |
|---|---|---|
| Correlação (mono) | **1,0000** | — |
| LUFS / TP / LRA | **−14,03 / −1,00 / 1,60** | −14,03 / −1,00 / 1,60 |
| RMS | −15,09 dBFS | −15,09 dBFS |
| Sub 20–60 Hz | 52,18% | 52,19% |
| Palavrão 110,43–111,30 s | −22,22 dBFS | −22,22 dBFS |
| Stage 1 (pass 1) | I −11,61 / TP +1,59 / LRA 1,60 / offset 0,09 | I −11,61 / TP +1,52 / LRA 1,60 / offset 0,09 |

**Hipótese provada: o compressor é a ÚNICA diferença restante.** O premaster
do engine + a master v4 reproduz a final v4 com correlação 1,0000.

**O compressor NÃO foi incluído no perfil nesta frente** (fora do escopo dos
itens 1–6; o master loudnorm-only é uma invariante documentada do engine).
Fica como diferença documentada + decisão pendente (ver §4).

### 2.6 Comparação por trecho (final engine vs final v4, RMS)

Janela "cheio" c.48–56: 8–16 kHz −29,09 vs −29,04 dB; 4–8 kHz −31,17 vs
−30,89 dB; sub −18,00 vs −18,27 dB; RMS −14,44 vs −14,59 dB. Gaps de throw:
a maioria dentro de ±0,5 dB; os dois gaps curtos (3,60 s: −1,86 dB; 13,55 s:
−3,41 dB) medem mais baixo no engine — o mesmo fenômeno já anotado na v4
§5.3 (o 1º eco cai depois do fim do gap curto), amplificado pela ausência
do compressor, que na v4 levanta as passagens quietas. Gaps longos e
reentrada: +0,04 a +0,53 dB vs v4.

---

## 3. Arquivos entregues

**Código** (Rapid Mix Engine, `~/workspace/nash-music-studio/rapid-mix-engine/engine/`):
- `presets.py` — perfil `approved-v4` (cadeia completa) + `get_profile()` estendido
- `vocal_design.py` — `V4_MOMENTS`, `make_v4_ir()`, `build_v4_design()`
- `rapid_mix.py` — etapa `tune` (Mid-tuning), fresh air, design `v4`, sem duck
- `bundle.py` — tabela de tempos inclui a etapa `tune`

**Validação** (`~/workspace/nash-creative-industry/phases/fase-b/validation/approved-v4/`):
- `DissHavoc_approved-v4_final.wav` (SHA `a13f0abd…`, 53.636.634 B) +
  `DissHavoc_approved-v4_final.mp3` (SHA `5f4261b0…`, 8.110.542 B)
- `DissHavoc_approved-v4_mix-sem-master.wav`, `DissHavoc_approved-v4_vocal-bus.wav`,
  `DissHavoc_approved-v4_beat-usado.wav` (SHA `72939688…` = beat v4)
- `RELATORIO.md` (re-renderizado após a correção do bundle — mesmos dados),
  `report.json`, `work/` (tune.json, v4_audit.json, fresh_air.json,
  strategy.json, timings.json, premaster_f32.wav, beat_in_mix.wav,
  master_comp_diagnostic.json), `stems/` (01_LEAD, v4_vocal_bus, v4_fx_bus),
  `originals/` (vocal-mix.wav, beat_v4_f32.wav), `beat_reproduction.json`

**Registro:** entrada nova (append-only) no
`rapid-mix-engine/learning/registry.jsonl` — projeto
`DissHavoc_approved-v4 (rapid-mix-engine, perfil approved-v4, design v4)`,
LUFS −14,15 / TP −1,05 / pico −1,02 / clipping 0 / sub 56,06%,
comparação "QC gate: APROVADO COM RESSALVA", **veredicto do dono: pendente**.

---

## 4. O que NÃO foi provado / decisões pendentes

1. **Veredicto de escuta do dono** — hi-hat/open hats, reverb de base, fresh
   air, Auto-Tune marcado, grave. Medição prova o processamento; o ouvido
   dele aprova o resultado. (Pendente desde a v4.)
2. **Compressor da master v4** — provado como única diferença restante
   (§2.5). Decisão pendente: adicionar um estágio opcional de compressor
   (`acompressor` 2:1, thr 0,2, atk 10 ms, rel 100 ms, makeup 1,122) ao
   perfil approved-v4, ou manter o master loudnorm-only do engine. Se
   adicionado, a final do engine deve reproduzir a final v4 com corr ~1,0.
3. **Limiar F3** — a própria v4 mede −6,11 dB no método atual (limiar −6 dB).
   Proposta: recalibrar para −6,5 dB ou medir a relação voz/beat na mix
   final. Não aplicado por conta própria — é mudança de gate, precisa de
   decisão.
4. **Cauda a cappella** — mantida (nada cortado/estendido); decisão do dono
   pendente desde a v2.
5. **Status do perfil** — continua `"defined — pending validation"` até a
   validação passar + escuta do dono. A validação técnica passou com ressalva
   (F3, explicada); a promoção a `"validated"` depende do dono.
6. **Run 2 continua reproduzível?** Não re-executada nesta frente (o escopo
   era não quebrar os perfis existentes; o código dos caminhos
   approved/full não foi alterado — só ramificações novas por perfil/design).
   Recomenda-se um re-run de confirmação da run 2 numa frente de regressão.

---

## 5. Próximos passos (para o coordenador)

1. Apresentar a final `DissHavoc_approved-v4_final.wav` ao dono para escuta
   (é a v4 reproduzida pelo engine, salvo o compressor da master).
2. Decidir: (a) incluir o compressor da master v4 no perfil? (b) recalibrar
   o limiar F3?
3. Se o dono aprovar a escuta + as decisões acima, promover `approved-v4` a
   `"validated"` no `presets.py` e registrar no registry.
4. FRENTE 2 (tratamento vocal) roda depois desta frente — sem dependência
   bloqueante aqui.
