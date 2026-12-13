# Adaptador DuckDB — NASH Ω (Top 5, PR #253)

Motor analítico **local e efêmero**. **Não substitui Supabase, Durable
Objects nem a memória operacional da NASH** — declarado também no contrato
(`adapter.py: CONTRACT["scope"]` e `contract.json`). R$ 0, só dados
sintéticos locais, rede apenas no `pip install`.

## Entrega (neste diretório)

| Arquivo | Conteúdo |
|---|---|
| `adapter.py` | Contrato uniforme + `DuckDBSession` (context manager) |
| `contract.json` | Contrato serializado (gerado de `adapter.get_contract()`) |
| `requirements.txt` | `duckdb==2.0.1` exato |
| `test_adapter.py` | 8 testes, contagem PASS/FAIL, exit code |
| `run_job.py` | Job efêmero faixas/artistas → `job_result.json` |
| `job_result.json` | Resultado da execução do job (tempos + conferências) |
| `.venv/` | Venv próprio do diretório |

## Contrato (resumo)

- `TOOL_ID = "nash.duckdb"`, adapter `1.0.0`, DuckDB fixado `2.0.1`
  (divergência de versão → `VersionMismatchError` na abertura da sessão).
- Capacidades: banco temporário isolado, importar CSV e `list[dict]`,
  SQL somente leitura analítica, `group_by`/`filter_rows`, JOIN via SQL,
  exportar CSV/JSON, timeout com `interrupt()`, cleanup garantido.
- Limites padrão: memória 256MB, 2 threads, 10.000 linhas de resultado,
  200.000 linhas de importação, timeout 10s/consulta — todos configuráveis
  por sessão e declarados no contrato.
- Segurança: `enable_external_access=false`,
  `autoload_known_extensions=false`, `autoinstall_known_extensions=false`;
  consulta só aceita `SELECT`/`WITH…SELECT` (instrução única); DDL/DML e
  funções de arquivo/rede recusados; paths de import/export fora do
  diretório temporário da sessão recusados.
- Erros tipados: `VersionMismatchError`, `InvalidInputError`,
  `InvalidCSVError`, `UnsafeSQLError`, `PathOutsideTempError`,
  `RowLimitExceededError`, `QueryTimeoutError`, `QueryExecutionError`,
  `SessionClosedError`.
- Custo: R$ 0.

### Decisões de implementação (com evidência)

1. **CSV lido pelo Python**, não pelo DuckDB: com
   `enable_external_access=false` o motor recusa `read_csv` até de arquivo
   local (`PermissionException`, provado). O adaptador parseia com `csv`,
   infere tipos por coluna e insere em transação.
2. **Inserção sempre em transação**, via **appender**: `executemany` sem
   transação trava (>90s, achado do contexto); com transação mediu 4,0s
   para 5.000 linhas no job, contra 0,013s do appender (probe isolado) e
   importação total do job em 0,089s depois da troca.
3. **Timeout via timer + `con.interrupt()`**: query longa interrompida em
   0,50s com `QueryTimeoutError`; a mesma sessão responde em seguida.
4. **Export só dentro do temp da sessão**: o chamador lê o conteúdo antes
   de fechar (o job grava bytes + sha256 em `job_result.json`).

## Comandos executados

```bash
cd ~/workspace/nash-arsenal-top5/work/duckdb
python3 -m venv .venv
.venv/bin/python -m pip install 'duckdb==2.0.1'   # ok, 3,4s (cache)
.venv/bin/python test_adapter.py                  # 8/8 PASS, exit 0
.venv/bin/python run_job.py                       # exit 0, job_result.json
```

Python 3.12.3 · `pip freeze` no venv: somente `duckdb==2.0.1`.

## Testes — 8/8 PASS, 0 FAIL, 0 NOT RUN

Executados 4 vezes no total (3× seguidas estáveis após os ajustes abaixo;
última rodada completa em ~0,9s de parede).

| Teste | Resultado | Evidência |
|---|---|---|
| `versao_e_contrato` | PASS | `duckdb==2.0.1`; `contract.json` == contrato do adapter; custo 0; escopo declarado |
| `funcional_csv_records_groupby_filtro_join_export` | PASS | CSV 200 linhas + records 10; GROUP BY, `group_by()`, filtro parametrizado, `filter_rows`, JOIN por gênero, `WITH…SELECT`, export CSV/JSON — tudo conferido vs cálculo independente em Python puro |
| `csv_invalido_tratado` | PASS | ausente, linha ragged, sem cabeçalho, coluna duplicada → `InvalidCSVError`; sessão segue viva |
| `limites_memoria_threads_linhas` | PASS | `threads=1` e `memory_limit=122.0 MiB` (pedido 128MB) lidos do motor; resultado acima de 5 linhas → `RowLimitExceededError` (sem truncar) |
| `timeout_interrupt` | PASS | cross join 100k×100k interrompido em 0,50s → `QueryTimeoutError`; sessão recuperada (`SELECT 42`) |
| `recuperacao_apos_erro` | PASS | tabela inexistente → `QueryExecutionError` sem matar a sessão; nova sessão funcional |
| `seguranca_externo_destrutivo_path` | PASS | 3 flags de segurança `false` lidas do motor; 13 SQLs recusados (DROP/DELETE/INSERT/UPDATE/CREATE/ATTACH/COPY/PRAGMA/INSTALL/`read_csv`/`read_parquet`/multi-instrução/`WITH…DELETE`) → `UnsafeSQLError`, tabela intacta; 3 paths fora do temp → `PathOutsideTempError` |
| `cleanup_inclusive_apos_excecao` | PASS | temp removido no fechamento normal e após `RuntimeError` no bloco; `close()` idempotente; uso após fechar → `SessionClosedError`; nenhum `/tmp/nash-duckdb-*` restante |

### Falhas encontradas e corrigidas durante o desenvolvimento

1. `Path.read_text(newline="")` não existe no Python 3.12 → 2 FAIL;
   corrigido para `read_bytes().decode("utf-8")`.
2. Query de timeout original (`range(100M) ⋈ range(100)`) terminou antes
   do interrupt numa rodada (otimização do motor) → trocada por cross join
   100k×100k com `a.range < b.range`, interrompida em 0,50s de forma estável.

## Job real efêmero (`run_job.py`, executado, exit 0)

Dataset sintético determinístico: 50 artistas, 5.000 faixas (faixas via
CSV, artistas via `list[dict]`). 7/7 conferências `true` em
`job_result.json`, incluindo conferência vs Python puro de cada consulta e
cleanup do temp.

| Etapa | Tempo |
|---|---|
| Importação (5.000 CSV + 50 records) | 0,089s |
| Q1 top 10 artistas por plays (JOIN+GROUP BY) | 0,049s |
| Q2 plays/duração média por gênero | 0,008s |
| Q3 filtro ano=2025 & plays>90k | 0,006s |
| Q4 `group_by` API (plays por ano) | 0,003s |
| Export CSV+JSON | 0,006s |
| **Total** | **0,22s** |

Top 1: `artista_04` (phonk), 5.117.600 plays, 100 faixas.
Settings efetivos: `memory_limit=244.1 MiB` (pedido 256MB), `threads=2`,
3 flags de segurança `False`.

## Limitações

- **Efêmero por desenho**: nada persiste entre sessões; não é banco
  operacional (ver escopo). Quem precisa do export deve lê-lo antes de
  fechar a sessão.
- **Import/export de arquivo só dentro do temp da sessão** — o chamador
  escreve o CSV lá dentro e lê o export de lá. É o preço da regra
  "path fora do temp recusado".
- **Tipos importados**: `int/float/bool/str/None` apenas; coluna mista
  não-numérica vira `VARCHAR` (valores convertidos com `str()`); datas
  entram como texto. CSV: inferência int→float→texto por coluna, vazio→NULL.
- **Validação de SQL é por allowlist sintática** (primeira palavra +
  blocklist de palavras-chave/funções após remover literais/comentários),
  não um parser completo — combinada às flags do motor
  (`enable_external_access=false`), que são a barreira dura.
- **`memory_limit` reportado pelo motor é menor que o pedido**
  (256MB → 244,1 MiB; 128MB → 122,0 MiB): comportamento do DuckDB.
- **Timeout depende de `interrupt()`**: provado em query de CPU longa;
  uma operação que não ceda ao interrupt estouraria o timeout declarado.
- Sem concorrência entre sessões testada; cada sessão é um processo/
  conexão com temp próprio.
- Não testado: datasets grandes (>200k linhas é recusado por limite),
  Parquet/JSON de entrada, extensões (desligadas por segurança).
