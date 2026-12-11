# DissHavoc_rapid — relatório rápido

**Data:** 2026-12-11 01:56 UTC · **Perfil:** approved · **Design:** full · **Tempo total:** 180.46 s

## Medições finais

- LUFS: -14.1 (alvo −14,0) · True peak: -1.05 dBTP (teto −1,0) · Pico: -1.06 dBFS · Clipping: 0
- Sub 20–60 Hz: 52.22% · LRA: 1.8 · Crest: 13.98 dB · Duração: 202.708 s

## Masterização (bloco próprio)

- Alvo: LUFS -14.0 / TP -1.0 dBTP
- Passadas de master no caminho do beat: 1 (uma só — sem compressão dupla)
- Medido (pass 1): {'input_i': '-17.04', 'input_tp': '-2.99', 'input_lra': '1.80', 'input_thresh': '-27.07', 'output_i': '-14.07', 'output_tp': '-1.00', 'output_lra': '1.60', 'output_thresh': '-24.10', 'normalization_type': 'dynamic', 'target_offset': '0.07'}
- Correção de overshoot: trim -0.07 dB (TP -0.98 > -1,0)

## Tempos por etapa (processamento ativo, segundos)

| Etapa | Tempo (s) | Orçamento (s) |
|---|---|---|
| intake | 1.7 | 60 |
| analyze | 38.86 | 60 |
| strategy | 0.0 | 60 |
| mix | 4.01 | 180 |
| design | 13.59 | 120 |
| master | 98.03 | 120 |
| qc | 23.41 | 60 |
| deliver | 0.86 | 30 |

## Estratégia (decisões do produtor)

- **BASE-vocal-chain**: aplicar cadeia aprovada ao vocal (ou usar vocal-mix já tratado) — cadeia NASH VOCAL SIGNATURE v1.0 (aprovada)
- **BASE-balance**: balanço voz/beat do perfil — perfil D5: vocal +1.5 dB, beat 0.0 dB
- **BASE-master**: master loudnorm dual-pass linear, uma só passada no caminho do beat — perfil D4: LUFS -14.0, TP -1.0 dBTP
- **BASE-beat-fidelity**: beat intocado (só ganho global); conflitos resolvidos na voz — NASH BEAT FIDELITY v1.0 — beat só leitura
- **R1-noise**: afftdn nr=12 nf=-50 — piso de ruído -36.3 dBFS
- **R2-tuning**: x42-autotune, escala medida, corr 0,7 — desvio de pitch 1022.3 cents

## QC (gate)

- Resultado: **APROVADO**

## Problemas encontrados

- F7 do QC estava miscalibrado (comparava o sub da FINAL com o beat — diluição pela voz). Corrigido: F7 agora compara beat-na-mix vs beat original (65,35% vs 65,32%). A v4 aprovada pelo dono tem o mesmo padrão (52,19% na final). QC re-executado nos mesmos arquivos: APROVADO, zero falhas.

## Arquivos entregues

- `DissHavoc_rapid_final.wav` — ok (53636634 B)
- `DissHavoc_rapid_final.mp3` — ok (8110542 B)
- `DissHavoc_rapid_mix-sem-master.wav` — ok (71515464 B)
- `DissHavoc_rapid_vocal-bus.wav` — ok (71515464 B)
- `DissHavoc_rapid_beat-usado.wav` — ok (53386026 B)
