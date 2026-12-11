# NASH Music — trabalho musical validado (versionado em 2026-12-11)

Registro versionado do trabalho musical do NASH: **código, perfis, relatórios
de validação e checksums**. Os arquivos de áudio **não** entram no repo
(WAVs de 54–59 MB); a identidade exata de cada áudio aprovado/validado está
provada em [`CHECKSUMS.txt`](CHECKSUMS.txt) (SHA-256 + tamanho).

Estados reais em 2026-12-11 — nada aqui é declarado além do comprovado:

| Frente | Estado | Evidência neste diretório |
|---|---|---|
| **Rapid Mix Engine** | ✅ Validado — run-2: LUFS −14,10 / TP −1,05, QC aprovado | `rapid-mix-engine/` (código `engine/*.py`, perfis, aprendizado, referências, validações run-1/run-2/rerun) |
| **DissHavoc v8** | ✅ Aprovada por ora pelo dono (v6 mantida como fallback) | `disshavoc/RELATORIO-v8.md`, `disshavoc/RELATORIO.md`, checksums v8 + v6 |
| **Mosh v5** | ⏳ Aguardando veredicto do dono (não aprovada) | `mosh/RELATORIO-v5.md`, `mosh/report.json`, `mosh/RELATORIO-MOSH.md`, checksums v5 |
| **FASE B** (creative industry) | ⚠️ Parcial — B1 approved-v4, B2 vocal cru, B3 NL Director; critério formal **não** atingido | `fase-b/` (relatórios + `nl-director/`) |

Notas honestas:

- Mosh: existe uma v6 posterior (tentativa de remoção da tag do produtor)
  que **não** satisfez o ouvido do dono em 2026-12-11; o trabalho no Mosh
  está pausado aguardando vocais limpos reenviados pelo dono. Por isso a
  versão registrada aqui é a v5, sem declaração de aprovação.
- Nenhum timbre, arranjo ou versão aprovada foi alterado neste versionamento
  — é só registro (código/relatórios/checksums) do que já existia fora do repo.
- Origem dos arquivos: workspace local do NASH
  (`nash-music-studio/`, `nash-creative-industry/`), copiados sem edição.
