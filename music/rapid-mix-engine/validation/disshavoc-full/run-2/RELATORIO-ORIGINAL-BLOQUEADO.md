# Run 2 (tentativa 4) — VEREDICTO ORIGINAL: QC BLOQUEADO

**Status deste documento:** PRESERVAÇÃO DO VEREDICTO ORIGINAL.
O QC do pipeline da run 2 marcou **BLOQUEADO** antes da correção do F7.
O `report.json` e o `RELATORIO.md` originais dessa execução (com o
BLOQUEADO) foram **sobrescritos às 01:57–01:58 UTC** pelo re-run do QC
após a correção — por isso este documento é uma RECONSTRUÇÃO a partir
das fontes sobreviventes, e não o arquivo original. O veredicto
BLOQUEADO não foi apagado: ele está registrado aqui, com o veredicto
original intacto, e também no `learning/registry.jsonl` (entrada 8).
Documento criado na correção de registro de 2026-12-11 02:09 UTC.

## Identificação

| Campo | Valor |
|---|---|
| Execução | Tentativa 4 do rapid pipeline (run 2 da validação DissHavoc_rapid) |
| Data/hora | 2026-12-11 ~01:56 UTC (registro no learning) |
| Material | vocal-mix aprovado + beat oficial LYNX (polaridade corrigida) |
| Perfil / design | approved / full (10 momentos) |
| Tempo total | **180,46 s** (`work/timings.json`) — 179,6 s no registry (arredondamento) |
| Meta 10 min (600 s) | DENTRO |

## Veredicto original (intacto)

**QC gate: BLOQUEADO** — fonte: `learning/registry.jsonl`, entrada 8,
`"comparison": "QC gate: BLOQUEADO"`, registrada 2026-12-11 01:56 UTC.
Confirmado pela auditoria §8 ("QC gate: BLOQUEADO") e pelo relatório
da missão 1, §4 item 5.

## O item que bloqueou: F7 (impacto do 808)

O bloqueio foi causado pelo **F7 miscalibrado** (código antigo do
`qc.py`, anterior à correção de 2026-12-11):

- O F7 antigo comparava o **sub da FINAL** com o sub do **beat
  original**: final 52,22% vs beat 65,32% — queda de 13,1 pontos
  percentuais.
- Essa queda **não é perda do 808**: é a diluição do share do sub pela
  voz (a voz adiciona energia nas bandas médias e o share do sub cai
  por construção). Prova: a v4 aprovada pelo dono ("TÁ MUITO
  MELHORRRRRRRRRR") tem o mesmo padrão — 52,19% na final vs 65,32%
  no beat — e o 808 está intacto.
- O F7 antigo media, portanto, diluição vocal e a tratava como perda
  de 808. O bloqueio era um **falso positivo de calibração**, não uma
  falha real do áudio.

Fonte: relatório da missão 1, §4 item 5; auditoria §8, fato 2;
`registry.jsonl`, entrada 9.

## Medições da run 2 (as mesmas antes e depois do bloqueio)

As medições do áudio não mudaram com a correção do F7 — só a
calibração do gate mudou. Os arquivos medidos são os mesmos (SHAs
verificados nesta correção, ver `report.json`):

| Medição | Valor |
|---|---|
| LUFS integrado | −14,10 |
| True peak | −1,05 dBTP |
| Pico | −1,06 dBFS |
| Clipping | 0 |
| Sub 20–60 Hz (final) | 52,22% |
| LRA | 1,80 |
| Crest | 13,98 dB |
| Duração | 202,708 s |

## O que aconteceu depois (não apaga este veredicto)

1. **01:57–01:58 UTC** — o F7 foi corrigido em `engine/qc.py`
   (comparação correta: beat-na-mix vs beat original, sem vocal:
   65,35% vs 65,32%, diferença de 0,03 pp; limiar: queda < 1 pp) e o
   QC foi **re-executado nos mesmos arquivos** (sem re-renderizar):
   **APROVADO, zero falhas**. O `report.json` e o `RELATORIO.md`
   atuais em `run-2/` são os do re-run — ver `RELATORIO.md` e
   `report.json` (chaves `report.qc` / `report.measurements`, e
   `qc` / `measurements` no topo, completadas nesta correção).
2. **01:58 UTC** — a correção foi registrada no `learning/registry.jsonl`,
   entrada 9 ("CORREÇÃO DE REGISTRO — F7 do QC + sub_pct da tentativa 3").
3. **2026-12-11 02:09 UTC** — esta correção de registro adicionou a
   entrada 10 ao registry (re-run completo, com SHAs e re-verificação
   independente) e o arquivo `qc-reverification-2026-12-11.json`
   (re-verificação independente do gate: **APROVADO** — 13 pass +
   3 owner, 0 skip, 0 fail).

## O que está PERDIDO deste veredicto original

- A tabela completa dos 16 itens do QC **da execução do pipeline**
  (com o F7 antigo marcando fail): o `report.json` e o `RELATORIO.md`
  dessa execução foram sobrescritos pelo re-run. Sobrevivem: o
  veredicto (BLOQUEADO, registry entrada 8), as medições (idênticas às
  do re-run, pois os arquivos são os mesmos) e a causa do bloqueio
  (F7, documentada acima).
- O limiar exato do F7 antigo e o valor exato que ele registrou: não
  constam em nenhuma fonte sobrevivente — **não foram inventados
  aqui**. O código antigo do `qc.py` foi editado no lugar (a correção
  está no arquivo atual, com comentário datado de 2026-12-11).

## Fontes

- `learning/registry.jsonl`, entradas 8 (BLOQUEADO) e 9 (correção F7).
- `RELATORIO-RAPID-MIX-ENGINE.md`, §4 item 5 e §5.
- `nash-creative-industry/docs/AUDITORIA-GERAL.md`, §8 fatos 2 e 5.
- `validation/README.md`, "Tentativa 4 (autoritativa)".
- Código: `engine/qc.py` (F7 corrigido, com comentário datado).
