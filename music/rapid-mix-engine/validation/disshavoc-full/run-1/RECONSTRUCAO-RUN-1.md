# Run 1 (tentativa 3) — RECONSTRUÇÃO a partir dos registros sobreviventes

**Status deste documento:** RECONSTRUÇÃO. Os arquivos originais da run 1
foram **sobrescritos pela run 2** (mesmos nomes, mesmo diretório) e **não
existem mais em disco**. Nada aqui é arquivo original da run 1. Todos os
valores abaixo vêm das fontes citadas — nenhum valor foi inventado.
Documento criado na correção de registro de 2026-12-11 02:09 UTC.

## Identificação

| Campo | Valor |
|---|---|
| Execução | Tentativa 3 do rapid pipeline (run 1 da validação DissHavoc_rapid) |
| Data/hora | 2026-12-11 ~01:52 UTC (registro no learning) |
| Material | vocal-mix aprovado + beat oficial LYNX (polaridade corrigida) |
| Perfil / design | approved / full (10 momentos) |
| Tempo total | **358,48 s** (registry.jsonl, entrada 7) — ver nota sobre 359,59 s abaixo |
| Meta 10 min (600 s) | DENTRO (nas duas fontes de tempo) |

## Veredicto original (preservado)

**QC gate: APROVADO** — fonte: `learning/registry.jsonl`, entrada 7,
`"comparison": "QC gate: APROVADO"`, registrada 2026-12-11 01:52 UTC.

## Medições registradas (fontes sobreviventes)

| Medição | Valor registrado | Fonte |
|---|---|---|
| LUFS integrado | −14,03 | registry, entrada 7 |
| True peak | −1,0 dBTP | registry, entrada 7 |
| Pico | −1,0 dBFS | registry, entrada 7 |
| Clipping | 0 | registry, entrada 7 |
| Sub 20–60 Hz | **10,85% — ERRADO** (ver abaixo) | registry, entrada 7 |
| QC F14, banda 20–60 Hz | 52,21% | auditoria §8, fato 4 |
| QC F7, `sub_original_pct` | 0,03% | auditoria §8, fato 4 |
| Tempo total | 358,48 s | registry, entrada 7 |
| Tempo total (outra fonte) | 359,59 s | `validation/README.md` (histórico) |
| QC | ~240 s (lento) | relatório da missão 1, §4 item 6 |

## Arquivos — PERDIDO / SOBRESCRITO

O `report.json` da run 1 (lido pelo auditor PLATAFORMA antes de ser
sobrescrito) afirmava, segundo a auditoria §8, fato 3:

- `final.wav` = **233.519.700 B**
- duração = **882,538 s** (impossível — nenhum material tem 882 s)

Esses valores são os ÚLTIMOS conhecidos do `report.json` da run 1. O
arquivo foi sobrescrito pela run 2 e **não pode ser recuperado**.

| Arquivo (run 1) | Estado |
|---|---|
| `DissHavoc_rapid_final.wav` (192 kHz) | PERDIDO — sobrescrito pela run 2 (44,1 kHz) |
| `DissHavoc_rapid_final.mp3` | PERDIDO — sobrescrito pela run 2 |
| `DissHavoc_rapid_mix-sem-master.wav` | PERDIDO — sobrescrito pela run 2 |
| `DissHavoc_rapid_vocal-bus.wav` | PERDIDO — sobrescrito pela run 2 |
| `DissHavoc_rapid_beat-usado.wav` | PERDIDO — sobrescrito pela run 2 |
| stems/ (11 stems) | PERDIDO — sobrescritos pela run 2 |
| work/ (análises, premaster, beat-na-mix, timings) | PERDIDO — sobrescritos pela run 2 |
| `report.json` | PERDIDO — sobrescrito pela run 2 |
| `RELATORIO.md` | PERDIDO — sobrescrito pela run 2 |
| Tabela completa dos 16 itens do QC | PERDIDA — só o veredicto (APROVADO) e os valores F14/F7 acima sobrevivem |

## O bug da run 1 (192 kHz) — o que aconteceu

O WAV final da run 1 saiu em **192 kHz** em vez de 44,1 kHz: o filtro
`loudnorm` sobe a taxa internamente e o comando não forçava 44,1 kHz
(mesmo bug já encontrado no vocal-chaos). Corrigido com
`aresample=44100` na cadeia do loudnorm — a run 2 já saiu em 44,1 kHz.
Fonte: `validation/README.md` (histórico da tentativa 3) e relatório
da missão 1, §4 item 4.

## Explicação das discrepâncias (análise do código — não é registro original)

Os três números de sub diferentes da run 1 têm a mesma causa raiz (o
bug 192 kHz) combinada com tratamento inconsistente de sample rate
entre os dois caminhos de medição. Verificado por leitura do código
(`engine/rapid_mix.py` e `engine/qc.py`); os arquivos da run 1 não
existem mais, então esta explicação é um mecanismo identificado no
código, não uma re-medição.

1. **10,85% (registry, `measurements.sub_pct`) — ERRADO.**
   `rapid_mix.py` calcula `sub_pct` com `SR = 44100` fixo no código,
   aplicado aos dados do arquivo 192 kHz. O eixo de frequência do FFT
   fica rotulado 4,35× abaixo do real: a banda "20–60 Hz" medida era,
   na verdade, o conteúdo real de ~87–261 Hz. É o valor errado; o
   correto seria ~52,2%. A correção já estava registrada no
   `registry.jsonl`, entrada 9 (01:58 UTC).

2. **52,21% (QC F14, banda 20–60 Hz) — CORRETO.**
   `qc.py` lê a taxa real do arquivo com `soundfile` (`sr` do
   `sf.read`) e usa essa taxa no espectro — a banda 20–60 Hz foi
   medida corretamente mesmo no arquivo 192 kHz. Difere 0,01 pp do
   valor da run 2 (52,22%) — diferença de reamostragem/trim, não de
   conteúdo.

3. **0,03% (QC F7, `sub_original_pct`) — ARTEFATO.**
   `qc.py` calcula o espectro do BEAT usando a variável `sr` lida do
   arquivo FINAL (192 kHz na run 1), e não a taxa própria do beat
   (44,1 kHz). A banda rotulada "20–60 Hz" do beat correspondia ao
   conteúdo real de ~4,6–13,8 Hz — praticamente sem energia, ~0,03%.
   É um bug latente em `qc.py` (o `sr` do final é reutilizado para
   todos os espectros) que só se manifesta quando a taxa do final
   difere da taxa do beat. Não foi corrigido nesta missão de registro
   — registrado aqui como achado para correção futura no engine.

4. **Duração 882,538 s — ARTEFATO do mesmo bug.**
   `rapid_mix.py` calcula `dur_s = len(yf) / SR` com `SR = 44100`
   fixo: 202,708 s × 192.000 amostras/s = 38.919.936 amostras /
   44.100 = **882,54 s**. O valor é matematicamente exato para o bug —
   a duração real do material era 202,708 s. O tamanho 233.519.700 B
   também é consistente com o arquivo 192 kHz real: 202,708 s ×
   192.000 × 3 bytes (24-bit) × 2 canais = 233.519.616 B + 84 B de
   cabeçalho = 233.519.700 B. Ou seja: o tamanho estava certo para um
   arquivo 192 kHz; só a duração estava errada.

5. **Tempo total 358,48 s vs 359,59 s — NÃO RESOLVIDO, imaterial.**
   O registry registra 358,48 s; o `validation/README.md` registra
   359,59 s (diferença de 1,11 s). A causa da diferença não está
   registrada em nenhuma fonte. Ambas as fontes concordam que a meta
   de 600 s foi cumprida com folga — o veredicto de tempo não depende
   de qual dos dois valores é o exato.

## O que a run 1 prova — e o que NÃO prova

**Prova:** o pipeline rodou de ponta a ponta e concluiu dentro da meta
de tempo (358,48 s ou 359,59 s, ambas < 600 s), com QC APROVADO
segundo o registro da época.

**NÃO prova (arquivos perdidos):** nenhuma medição da run 1 pode ser
re-verificada hoje — não há arquivo para re-medir. O veredicto
APROVADO da run 1 depende integralmente do registro no
`registry.jsonl` (entrada 7) e da auditoria §8. A validação
autoritativa é a **run 2** (arquivos preservados em `../run-2/` e
re-verificados em 2026-12-11).

## Fontes

- `learning/registry.jsonl`, entradas 7 (run 1) e 9 (correção do sub).
- `validation/README.md`, seção "Histórico das tentativas" (tentativa 3).
- `RELATORIO-RAPID-MIX-ENGINE.md`, §4 itens 4 e 6, §5.
- `nash-creative-industry/docs/AUDITORIA-GERAL.md`, §8 fatos 3 e 4.
- Código: `engine/rapid_mix.py` (SR fixo, `dur_s`, `sub_pct`),
  `engine/qc.py` (`sr` do final reutilizado nos espectros do beat).
