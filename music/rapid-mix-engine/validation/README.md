# NASH RAPID MIX ENGINE — validation/

Validações reais do rapid pipeline, de ponta a ponta, com tempo medido
por etapa. Cada subdiretório é uma execução completa (bundle + relatório
+ timings.json + work/).

> ## CORREÇÃO DE REGISTRO (2026-12-11 02:09 UTC)
>
> A auditoria CREATIVE INDUSTRY §8 encontrou `disshavoc-full/` com
> DUAS execuções misturadas no mesmo diretório. As runs foram separadas:
> `disshavoc-full/run-1/` (tentativa 3 — reconstrução; arquivos
> perdidos/sobrescritos) e `disshavoc-full/run-2/` (tentativa 4 —
> artefatos preservados + re-verificação independente). A tabela abaixo
> descreve a **run 2 (tentativa 4, autoritativa)**. O veredicto
> original da run 2 (BLOQUEADO por F7) está preservado em
> `disshavoc-full/run-2/RELATORIO-ORIGINAL-BLOQUEADO.md`. Detalhes da
> correção: adendo no `RELATORIO-RAPID-MIX-ENGINE.md` e entrada 10 no
> `learning/registry.jsonl`.

## Execução autoritativa

| Execução | Material | Perfil | Design | Total | Meta 10 min | QC |
|---|---|---|---|---|---|---|
| `disshavoc-full/run-2/` (tentativa 4) | vocal-mix aprovado + beat oficial LYNX | approved | full (10 momentos) | **180,46 s** | **DENTRO** | **APROVADO, zero falhas** |
| `disshavoc-full/run-1/` (tentativa 3) | mesmo material | approved | full | 358,48 s (registry) / 359,59 s (README) | DENTRO | APROVADO — arquivos perdidos, só reconstrução |

Tempos por etapa (tentativa 4): intake 1,7 s · analyze 38,86 s ·
strategy 0,0 s · mix 4,01 s · design 13,59 s · master 98,03 s ·
qc 23,41 s · deliver 0,86 s.

Medições da final: LUFS −14,10 · TP −1,05 dBTP · pico −1,06 dBFS ·
0 clipping · sub 20–60 Hz 52,22% · LRA 1,80 · crest 13,98 dB ·
202,708 s · WAV PCM 24-bit 44,1 kHz (SHA `fff232c2…`).

## Histórico das tentativas (honesto)

- **Tentativa 1:** falhou na entrega (`SameFileError` — o bundle tentou
  copiar o WAV final sobre ele mesmo). Pipeline rodou até o QC (APROVADO).
  Corrigido em `bundle.py` (pular cópia quando src == dst).
- **Tentativa 2:** morta por OOM no QC (o processo segurava 10 stems
  full-length + arrays do QC ao mesmo tempo). Corrigido: acumulação
  incremental do bus + liberação explícita de arrays + `gc.collect()`.
- **Tentativa 3:** CONCLUÍDA em 359,59 s, QC APROVADO — mas o WAV final
  saiu em **192 kHz** (o loudnorm sobe a taxa internamente e o comando
  não forçava 44,1 kHz). Mesmo bug já encontrado no vocal-chaos.
  Corrigido com `aresample=44100` na cadeia do loudnorm.
- **Tentativa 4 (autoritativa):** CONCLUÍDA em 180,46 s, WAV 44,1 kHz
  correto. O QC inicialmente marcou BLOQUEADO por F7 miscalibrado
  (comparava o sub da final com o beat — a voz dilui o share do sub).
  F7 corrigido (compara beat-na-mix vs beat original: 65,35% vs 65,32%)
  e o QC foi re-executado nos mesmos arquivos: **APROVADO**.

## Regras da validação

- Material real, nunca sintético para validar o motor.
- Tempo medido por etapa com `time.perf_counter()` (processamento ativo),
  nunca estimado.
- A meta de 10 min é operacional: se o total passar, o relatório diz
  quanto levou e o que impede — sem inventar atalho.
- O QC gate (16 itens) precisa passar; se bloquear, a execução é
  registrada como BLOQUEADA, não como sucesso.
- O veredicto de escuta do dono é sempre "pendente" até ele ouvir —
  o motor não aprova sozinho o que só escuta aprova.
