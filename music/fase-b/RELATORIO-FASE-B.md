# FASE B — NASH AUDIO ENGINE — RELATÓRIO FINAL

**Missão-mãe:** CREATIVE INDUSTRY ENGINE Ω · **Fase:** B (NASH Audio Engine)
**Ordenada pelo dono:** "Continua no nash", chat principal, 2026-12-11 02:08 -03
**Coordenador:** FASE B (subagente, depth 1)
**Período de execução:** 2026-12-11 02:08 – ~02:40 -03
**Custo:** R$ 0 · **Merge/deploy:** nenhum · **Sessions v1–v8:** só leitura
**Diretório:** `~/workspace/nash-creative-industry/phases/fase-b/`

> **Veredicto em uma frase:** as três frentes ordenadas (B1 perfil approved-v4, B2 vocal cru no pipeline, B3 NL Music Director) foram implementadas e validadas com medições reais — mas o critério formal de conclusão da FASE B no plano **não** foi atingido (ver §5).

---

## 1. O que foi entregue

### FRENTE 1 — Perfil `approved-v4` (B1)

| Item | Arquivo |
|---|---|
| Perfil `approved-v4` (cadeia completa, não delta) | `rapid-mix-engine/engine/presets.py` |
| Momentos V4 (base + 8 delay + 3 reverb + 2 automações) | `rapid-mix-engine/engine/vocal_design.py` (`V4_MOMENTS`, `make_v4_ir()`, `build_v4_design()`) |
| Etapa `tune` (Auto-Tune via Mid, corr 0,95/filter 0,05) + fresh air + design `v4` | `rapid-mix-engine/engine/rapid_mix.py` |
| Validação | `phases/fase-b/validation/approved-v4/` |
| Relatório da frente | `phases/fase-b/RELATORIO-APPROVED-V4.md` (297 linhas) |

- `approved` (v1.0) intacto; `approved-v4` com status `defined — pending validation`.
- Rótulos de stems **corrigidos** (v6): s11/s12 = OPEN HAT; s1 (hi-hat) e s2 (clap) não tocados na v4 — registrado explicitamente no perfil.
- A IR e o modelo de throw são os da v4 (os builders do vocal-chaos são diferentes — documentado no código, não escondido).

### FRENTE 2 — Vocal cru no pipeline (B2)

| Item | Arquivo |
|---|---|
| Passo de tratamento genérico (1 vocal) | `rapid-mix-engine/engine/raw_vocal.py` (340 linhas) |
| Integração (`--raw-vocal`, etapa `treat` entre intake e analyze) | `rapid-mix-engine/engine/rapid_mix.py` |
| Validação | `phases/fase-b/validation/raw-vocal/` (+ `comparison.json`, `compare_raw_vocal.py`, `skip-test-v4/`) |
| Relatório da frente | `phases/fase-b/RELATORIO-VOCAL-CRU.md` (349 linhas) |

- Decisão de coexistência com o `tune`: com `--raw-vocal`, o tratamento aplica a afinação do perfil **uma única vez** e a etapa `tune` é **pulada** com registro (`tune.json` com `skipped: true`). Justificativa medida: o vocal cru é dual-mono (L/R = 1,0), então o mono É o Mid — Mid-tune por cima seria afinação dupla.
- Bug encontrado e corrigido no caminho: o bloco `deliver` da Frente 1 assumia `tune_info` com `lag_samples` e quebrava com `KeyError` quando o tune é pulado — corrigido com guarda `not skipped`.

### FRENTE 3 — NL Music Director (B3)

| Item | Arquivo |
|---|---|
| Tradutor pt-BR → parâmetros | `rapid-mix-engine/engine/nl_director.py` (543 linhas) |
| Validação + docs | `phases/fase-b/nl-director/` (`VALIDACAO-NL-DIRECTOR.md`, `RELATORIO-NL-DIRECTOR.md`, `validacao-7-comandos.json`) |

- 14 intenções ativas, cada uma com fonte no comando real do dono; 4 hipóteses marcadas "não validada" e fora do mapeamento ativo.
- Integração documentada como especificação (flag `--command`, precedência) — `rapid_mix.py` não foi tocado pela Frente 3.

### Registro de aprendizado

`rapid-mix-engine/learning/registry.jsonl`: 11 → **17 entradas** (12 = NL Director; 13 = approved-v4; 14–16 = execuções automáticas da Frente 2; 17 = entrada dedicada FRENTE 2).

---

## 2. Validações com medições reais

### B1 — approved-v4 (vocal-mix tratado + beat v4, design v4)

| Métrica | approved-v4 | v4 | run 2 |
|---|---|---|---|
| Tempo total | **114,49 s** (dentro da meta de 10 min) | — | 180,46 s |
| LUFS | −14,15 | −14,03 | −14,10 |
| TP | −1,05 dBTP (dentro da banda aprovada [−1,5, −1,0]) | −1,00 | −1,05 |
| LRA / Sub / Crest | 2,50 / 56,06% / 13,92 dB | 1,60 / 52,19% / 13,46 dB | 1,80 / 52,22% / 13,98 dB |
| Clipping | 0 | 0 | 0 |
| **QC gate** | **APROVADO COM RESSALVA** (só F3, −6,11 dB) | — | APROVADO |

- **A mix v4 é reproduzida amostra a amostra**: premaster corr 0,999999; vocal bus corr 1,000000; Mid-tuning idêntico à v4 (lag 1056 amostras, makeup +0,01 dB, afinação 33,3→23,4 cents, corr 1,0 vs a referência); throws auditados com os valores exatos do §5.2; palavrão corr 1,0; fresh air ganho 0,10 → +1,51 dB em 12–16 kHz.
- **Beat reproduzível dos stems**: `-(render + 0,16·s4 + 0,09·s11 + 0,14·s12)` = `beat_v4_f32.wav` (diff máx 3e-08, corr 1,0).
- **A única diferença restante é o compressor da master v4** (2:1, thr 0,2, atk 10 ms, rel 100 ms, makeup 1,122 — ausente no master loudnorm-only do engine). Prova: premaster do engine + comp v4 → final com corr 1,0000 vs final v4, LUFS −14,03 / TP −1,00 / LRA 1,60, sub 52,18% — todos idênticos à v4. O compressor **não** foi incluído (fora do escopo; invariante do engine) — decisão pendente.
- **F3 (−6,11 dB) é miscalibração de limiar, não defeito da mix**: a própria v4 mede −6,11 dB no mesmo método; o limiar −6 dB foi calibrado com o beat sem deltas. Proposta de recalibração registrada, não aplicada por conta própria.

### B2 — vocal cru (vocal1 cru + beat LYNX, perfil approved, design full)

| Métrica | Valor |
|---|---|
| Tempo total | **102,35 s** (treat: 9,11 s; o tratamento em si: 3,44 s) |
| Vocal tratado vs tratado de referência (FASE 1) | **amostra a amostra idêntico**: corr mono 1,0; max\|diff\| 0,0; RMS diff −400 dBFS; 8.929.451 amostras exatas; SHA difere só pelo chunk `LIST/INFO` do cabeçalho WAV |
| Lag | medido 2157 → **0 amostras** após compensação (recheck independente: 0) |
| Ruído intro | −61,5 → **−69,1 dBFS** (idêntico à FASE 1) |
| Afinação 30–90 s | 46,0 → **32,5 cents** (±50c 53,7% → 70,2%) — idêntico à FASE 1 |
| Final | LUFS **−14,03** / TP **−1,24 dBTP** / pico −2,35 dBFS / clipping 0 / sub 61,25% |
| **QC gate** | **APROVADO COM RESSALVA** (só F3, −11,85 dB — limiar calibrado para vocal-mix de 3 vozes; a validação usa só o vocal1) |
| Beat | F6 resíduo −331,1 dBFS, corr 1,0; F7 sub beat-na-mix 65,34% vs original 65,32% |

- **Prova do pulo do tune** (`skip-test-v4/`): approved-v4 + `--raw-vocal` — treat aplicou corr 0,95/filter 0,05 uma vez (pitch 46,0 → 25,3 cents, lag 2157 → 0), `tune.json` com `skipped: true`, pipeline completo em 114,8 s (LUFS −14,00 / TP −1,53 — 0,03 dB abaixo da banda aprovada, artefato do teste de ramo, registrado).
- **Regressão — caminho existente intacto**: run 2 re-executada com os insumos exatos (vocal-mix + beat LYNX + v1/v2/v3 tratados): **final.wav e final.mp3 BIT-IDÊNTICOS à run 2** (SHA `fff232c2…` / `eb717b20…`), LUFS −14,10 / TP −1,05, QC APROVADO.

### B3 — NL Music Director (7 comandos reais do dono)

| | Comandos |
|---|---|
| ✅ match (4) | C1 (autorização p/ mixar o beat), C3 (Auto-Tune corr 0,95/filter 0,05 — exato v4 §8), C6 (aprovar e pausar a v8), C7 (comando canônico completo) |
| ⚠️ partial (3) | C2, C4, C5 |
| ❌ miss (0) | — |
| Não coberto (0) | — |

- Partials: **C2** — "mais efeitos/reverb" ambíguo (base ou throws; a v4 fez os dois); **C4** — "travadinha do Derek" sem builder provado, mapeada para stutter genérico (M7) com ressalva; **C5** — open hat × hi-hat com deltas opostos + delegação aberta (só liga design=full, nada inventado).
- A validação pegou 4 erros reais, todos corrigidos: (1) intensidade global invertia deltas em C5 (hi-hat −1,0 dB / open hat +1,0 dB — o contrário do pedido; correção: intensidade por cláusula; agora hi-hat/clap +1,0 dB, open hat −3,0 dB, throws +2); (2) padrões com hífen não casavam após normalização; (3) `partial_approval` sobrescrevia `approve_and_pause` em C6; (4) "voz seca" é armadilha — vai para `uncovered` pedindo esclarecimento.

---

## 3. O que NÃO foi provado

- **Escuta do dono**: nenhum dos três produtos (final approved-v4, final raw-vocal, saídas do NL Director) tem veredicto de escuta. O perfil `approved-v4` continua `defined — pending validation` até o dono ouvir a final.
- **Coro completo a partir dos 3 vocais crus**: a validação B2 usou só o vocal1 — o F3 fica comparável à run 2 só com o coro completo (próxima frente natural).
- **Vocal cru não dual-mono e escala diferente de Am**: não testados.
- **Perfis artísticos**: os 8 deltas continuam sem validação por escuta (o NL Director os referencia, não os valida).

---

## 4. Decisões pendentes do dono

1. **Escuta das finais** (`DissHavoc_approved-v4_final.wav`, `DissHavoc_raw-vocal_final.wav`) — único veredicto que falta para promover o perfil a `validated`.
2. **Compressor da master v4 no perfil?** Incluir o comp 2:1 no master do engine (quebra o invariante loudnorm-only) ou manter a diferença documentada?
3. **Recalibrar o limiar F3?** A v4 e a validação raw-vocal medem abaixo de −6 dB por construção (beat com deltas / voz única) — o limiar foi calibrado para outro caso.
4. **D-INST** (pedalboard / pyrubberband / onnxruntime + Demucs) — continua pendente; sem ele, as vias sem instalação são o teto.

---

## 5. Critério de conclusão da FASE B (plano) — NÃO atingido

O plano exige: *"uma música completa (vocal cru + beat) executada pelo orquestrador de ponta a ponta, com relatório, tempo medido, QC 16/16 e veredicto de escuta do dono."*

| Exigência | Estado |
|---|---|
| Música completa (vocal cru + beat) | ✅ executada pelo pipeline (B2, 102,35 s) |
| Executada pelo orquestrador | ❌ **não** — as validações rodaram o pipeline direto, não o `creative_orchestrator` (B4, não era escopo desta fase) |
| QC 16/16 | ❌ — B1: 15/16 (F3, miscalibração documentada); B2: 15/16 (F3, limiar para 3 vozes) |
| Veredicto de escuta do dono | ❌ pendente |

**Itens do plano não feitos nesta fase:** B4 (motor de decisão plugado ao orquestrador como etapa declarada do DAG), B5 (D-INST — decisão do dono), B6 (projeto editável p/ vocal — `.mmp` ou fallback documentado). A FASE B está **parcialmente concluída**: B1/B2/B3 entregues e validados; B4/B5/B6 + critério formal ficam para a continuação.

---

## 6. Arquivos (todos em `~/workspace/nash-creative-industry/phases/fase-b/`)

| Arquivo | Conteúdo |
|---|---|
| `RELATORIO-FASE-B.md` | Este relatório |
| `RELATORIO-APPROVED-V4.md` | Relatório da Frente 1 (297 linhas) |
| `RELATORIO-VOCAL-CRU.md` | Relatório da Frente 2 (349 linhas) |
| `validation/approved-v4/` | Validação B1 (final WAV/MP3, stems, report.json, RELATORIO.md) |
| `validation/raw-vocal/` | Validação B2 (final WAV/MP3, vocal-tratado, comparison.json, skip-test-v4/) |
| `nl-director/` | Validação B3 (VALIDACAO-NL-DIRECTOR.md, RELATORIO-NL-DIRECTOR.md, validacao-7-comandos.json) |

**Código no engine** (`rapid-mix-engine/engine/`): `presets.py` (approved-v4), `vocal_design.py` (V4_MOMENTS), `rapid_mix.py` (etapas `tune` + `treat`, flag `--raw-vocal`), `raw_vocal.py` (novo, 340 linhas), `nl_director.py` (novo, 543 linhas), `bundle.py` (tabela de tempos com `tune`/`treat`).

**Integridade:** nenhum original modificado; sessions v1–v8 só leitura; nada de merge/deploy/pago. A run 2 continua reproduzível e foi re-executada bit-idêntica após as mudanças.
