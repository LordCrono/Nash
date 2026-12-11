# DissHavoc_rapid — validação (runs separadas)

Este diretório continha DUAS execuções misturadas (tentativas 3 e 4).
Correção de registro de 2026-12-11 02:09 UTC (auditoria CREATIVE
INDUSTRY §8): as runs foram separadas em diretórios próprios. Os
caminhos antigos (`disshavoc-full/DissHavoc_rapid_final.wav`, etc.)
**não existem mais** — os arquivos mudaram para `run-2/`.

## Onde está cada coisa

| O quê | Onde |
|---|---|
| Run 1 (tentativa 3, 01:52 UTC) — reconstrução | `run-1/RECONSTRUCAO-RUN-1.md` |
| Run 2 (tentativa 4, 01:56 UTC) — artefatos completos | `run-2/` |
| Run 2 — final WAV/MP3, mix, bus, beat, stems, work/ | `run-2/DissHavoc_rapid_final.wav` etc. |
| Run 2 — report.json (qc/measurements no topo + verification) | `run-2/report.json` |
| Run 2 — relatório do re-run do QC (APROVADO) | `run-2/RELATORIO.md` |
| Run 2 — veredicto ORIGINAL (BLOQUEADO por F7) | `run-2/RELATORIO-ORIGINAL-BLOQUEADO.md` |
| Run 2 — tolerância de TP (proposta) | `run-2/TOLERANCIA-TP.md` |
| Run 2 — re-verificação independente do QC (2026-12-11) | `run-2/qc-reverification-2026-12-11.json` |

## Veredictos (um por run, sem mistura)

| Run | Tempo | QC | Arquivos |
|---|---|---|---|
| Run 1 (tentativa 3) | 358,48 s (registry) / 359,59 s (README) | APROVADO | PERDIDOS — sobrescritos pela run 2; só a reconstrução sobrevive |
| Run 2 (tentativa 4) | 180,46 s | BLOQUEADO (pipeline) → **APROVADO** (re-run pós-correção F7) | preservados em `run-2/`, SHAs confirmados, re-verificados |

## Regra que esta correção estabelece

**Uma execução = um diretório.** O bundle nunca mais sobrescreve o
de outra execução no mesmo caminho — cada run futura ganha seu próprio
diretório (`run-3/`, `run-4/`, ...) com `report.json` + `RELATORIO.md`
+ `work/` próprios. O veredicto de uma execução nunca é reescrito:
correções posteriores ganham entrada própria no registry e documento
próprio, sem apagar o veredicto original.
