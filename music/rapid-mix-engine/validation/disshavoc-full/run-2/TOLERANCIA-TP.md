# Tolerância de True Peak (TP) — run 2 da validação DissHavoc_rapid

Documento da correção de registro de 2026-12-11 02:09 UTC (auditoria
CREATIVE INDUSTRY §8, fato 5). Explica o desvio TP −1,05 vs alvo D4
−1,0 e a discrepância trim/pass-1 — o que foi medido, por qual método
— e propõe a tolerância que passa a valer. **A tolerância final é
decisão do dono; a proposta abaixo é explícita, não uma imposição.**

## O que foi medido, por qual método

Cadeia do master na run 2 (`engine/rapid_mix.py`, etapa de master):

| Passo | Método | Valor |
|---|---|---|
| 1. Medição do premaster (pass 1 do loudnorm) | `loudnorm_measure(premaster)` — ffmpeg loudnorm, `print_format=json` | input TP −2,99 · **output TP −1,00** (estimativa interna do loudnorm) · target_offset 0,07 |
| 2. Renderização do final | filtro loudnorm `I=-14:TP=-1.0:LRA=11:measured_*=...:linear=true,aresample=44100` | — |
| 3. Medição do final renderizado (pré-trim) | `loudnorm_measure(final_wav)` — ffmpeg loudnorm, medição independente do arquivo | **TP −0,98 dBTP** |
| 4. Trim de correção | `trim = -1,0 - tp - 0,05` = −1,0 − (−0,98) − 0,05 = **−0,07 dB** (código, `rapid_mix.py`) | aplicado por `volume=-0.07dB`, arquivo substituído |
| 5. Re-medição do final (pós-trim) | `loudnorm_measure(final_wav)` novamente | **TP −1,05 dBTP** |
| 6. Confirmação independente (esta correção, 2026-12-11 02:08 UTC) | ffmpeg loudnorm no `DissHavoc_rapid_final.wav` atual (SHA `fff232c2…`) + ffprobe | input TP **−1,05** · LUFS −14,10 · LRA 1,80 — idêntico ao passo 5 |

Aritmética de conferência: −0,98 (pré-trim medido) − 0,07 (trim) =
**−1,05** (final medido). Consistente — não há discrepância
inexplicada entre o trim e o TP final.

## A discrepância trim / pass-1 (0,02 dB) — explicada

O relatório diz "trim −0,07 dB (TP −0,98 > −1,0)" enquanto o
`loudnorm_pass1.output_tp` é −1,00. São **duas coisas diferentes**:

- **`output_tp = −1,00`** é a ESTIMATIVA interna do loudnorm: o que o
  filtro prevê que será o TP de saída, calculada a partir das
  estatísticas do premaster. Não é uma medição do arquivo renderizado.
- **`TP = −0,98`** é a MEDIÇÃO independente do arquivo final
  renderizado, feita com o loudnorm em modo de medição.

A diferença de **0,02 dB** é a variância entre a estimativa do
loudnorm e a medição do arquivo real — o loudnorm foi 0,02 dB
otimista. O trim foi calculado corretamente a partir do valor MEDIDO
(−0,98), e não da estimativa (−1,00). Se o trim tivesse usado a
estimativa, o final teria ficado em ~−1,03 em vez de −1,05 — ainda
conforme, mas com menos margem. **Regra que passa a valer: o trim é
sempre calculado do TP medido no arquivo renderizado; o `output_tp`
do pass 1 é apenas informativo.**

## O "desvio de 0,05 dB" — esclarecimento

O TP final é **−1,05 dBTP**; o alvo D4 é **−1,0 dBTP**. A diferença é
de 0,05 dB — mas na direção SEGURA:

- O D4 define o TP como **teto** (o QC F11 tem limiar `tp <= -1,0`):
  o pico verdadeiro deve estar **pelo menos** 1,0 dB abaixo do fundo
  de escala. −1,05 está 0,05 dB **abaixo** do teto — ou seja, 0,05 dB
  de headroom EXTRA. Não é overshoot acima do teto; é margem a mais.
- O F11 da run 2 marca **pass** com valor −1,05 (limiar `<= -1,0`).
  A re-verificação independente (2026-12-11) confirma: F11 pass,
  −1,05.
- A auditoria §8 escreveu "TP −1,05 dBTP acima do teto D4 (−1,0)
  por 0,05 dB". Lido como violação, isso está errado: −1,05 é
  numericamente inferior a −1,0 e, para um teto, inferior é conforme.
  O que existe é um desvio de 0,05 dB em relação ao VALOR-ALVO
  −1,0 — e esse desvio é conservador (mais headroom), não arriscado.
  O trim incluiu deliberadamente uma margem de segurança de 0,05 dB
  (`trim = -1,0 - tp - 0,05`), então o final em −1,05 é o resultado
  ESPERADO do código, não um acidente.

## Proposta de tolerância (para decisão do dono)

1. **TP é teto, não alvo exato.** Conforme: `TP <= -1,0 dBTP`.
   Não-conforme: `TP > -1,0 dBTP` (overshoot — falha eliminatória
   F11, como já está no código).
2. **Banda aceitável proposta: `[-1,5 , -1,0] dBTP`.**
   Até 0,5 dB de headroom extra é aceitável (mesma ordem da
   tolerância do F12 para loudness, ±0,5 LU). Abaixo de −1,5 dBTP,
   o master está excessivamente conservador e deve ser sinalizado
   (não necessariamente reprovado — a perda de loudness aparece no
   F12 de qualquer forma).
3. **Método de medição:** o TP do gate é sempre o medido no arquivo
   final renderizado (loudnorm em modo de medição, como o QC F11 já
   faz). O `output_tp` do pass 1 do loudnorm é estimativa e NÃO
   vale como medição do final.
4. **Trim:** calculado do TP medido (`trim = -1,0 - tp_medido -
   0,05`), com a margem de segurança de 0,05 dB mantida.
5. **Registro:** todo relatório de master deve registrar os três
   valores — estimativa do pass 1, medição pré-trim e medição
   pós-trim — para que a cadeia seja auditável (foi o que faltou
   documentar na run 2).

## Decisão do dono — APROVADA 2026-12-10 23:15 -03 (chat principal)

O dono aprovou a proposta: **teto + banda [−1,5, −1,0] dBTP**, trim sempre calculado do TP medido, margem de segurança de 0,05 dB mantida. Esta tolerância passa a valer como padrão do Rapid Mix Engine e do padrão D4 a partir desta data. O estado vigente anterior (F11 `tp <= -1,0`, teto, sem banda inferior documentada) está substituído por esta decisão.

## Fontes

- `run-2/report.json`: `master.loudnorm_pass1` (output_tp −1,00),
  `master.overshoot_fix` ("trim -0.07 dB (TP -0.98 > -1,0)"),
  `measurements.tp` (−1,05), `qc.items.F11` (pass, −1,05).
- `run-2/qc-reverification-2026-12-11.json`: F11 pass, −1,05
  (re-verificação independente, 2026-12-11 02:08 UTC).
- Código: `engine/rapid_mix.py` (linhas ~320–335: trim e re-medição),
  `engine/qc.py` (F11: `pass if tp <= -1.0`).
- Padrão D4: `nash-music-studio/standards/` — LUFS −14,0, TP −1,0 dBTP.
