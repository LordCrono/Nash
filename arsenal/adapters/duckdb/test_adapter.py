"""Testes do adaptador DuckDB NASH Ω. Executável: python3 test_adapter.py

Contagem PASS/FAIL impressa; exit code 0 só se tudo passar.
Somente dados sintéticos determinísticos; conferências vs Python puro.
"""

from __future__ import annotations

import csv
import io
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import duckdb  # noqa: E402

from adapter import (  # noqa: E402
    PINNED_DUCKDB_VERSION,
    DuckDBSession,
    InvalidCSVError,
    PathOutsideTempError,
    QueryTimeoutError,
    RowLimitExceededError,
    SessionClosedError,
    UnsafeSQLError,
    get_contract,
)

RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, fn) -> None:
    started = time.monotonic()
    try:
        detail = fn() or ""
        RESULTS.append((name, True, f"{detail} ({time.monotonic()-started:.2f}s)"))
    except Exception as exc:  # noqa: BLE001
        RESULTS.append((name, False, f"{type(exc).__name__}: {exc}"))


def expect_raises(exc_type, fn, label: str) -> None:
    try:
        fn()
    except exc_type:
        return
    except Exception as exc:  # noqa: BLE001
        raise AssertionError(
            f"{label}: esperava {exc_type.__name__}, veio {type(exc).__name__}: {exc}"
        ) from exc
    raise AssertionError(f"{label}: esperava {exc_type.__name__}, nada foi levantado")


# ------------------------------------------------------------ dataset sintético
GENEROS = ["trap", "boom_bap", "drill"]
ARTISTAS = [
    {"artista_id": i, "nome": f"artista_{i:02d}", "genero": GENEROS[i % 3]}
    for i in range(1, 11)
]
FAIXAS = [
    {
        "faixa_id": i,
        "artista_id": (i % 10) + 1,
        "titulo": f"faixa_{i:03d}",
        "plays": (i * 37) % 1000,
        "duracao_s": 120 + (i * 13) % 180,
    }
    for i in range(1, 201)
]


def faixas_csv_text() -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(FAIXAS[0].keys()))
    writer.writeheader()
    writer.writerows(FAIXAS)
    return buf.getvalue()


# ------------------------------------------------------------ testes
def t_versao() -> str:
    assert duckdb.__version__ == PINNED_DUCKDB_VERSION, duckdb.__version__
    contract_file = Path(__file__).parent / "contract.json"
    assert json.loads(contract_file.read_text(encoding="utf-8")) == get_contract()
    assert get_contract()["cost_brl"] == 0
    assert "NÃO substitui Supabase" in get_contract()["scope"]
    return f"duckdb=={duckdb.__version__}, contract.json == contrato do adapter"


def t_funcional() -> str:
    with DuckDBSession() as s:
        csv_path = s.temp_dir / "faixas.csv"
        csv_path.write_text(faixas_csv_text(), encoding="utf-8")
        n_csv = s.import_csv("faixas", csv_path)
        n_rec = s.import_records("artistas", ARTISTAS)
        assert (n_csv, n_rec) == (200, 10), (n_csv, n_rec)

        # GROUP BY via SQL vs Python puro
        esperado: dict[int, int] = defaultdict(int)
        for f in FAIXAS:
            esperado[f["artista_id"]] += f["plays"]
        obtido = {
            r["artista_id"]: r["total"]
            for r in s.query(
                "SELECT artista_id, SUM(plays) AS total FROM faixas "
                "GROUP BY artista_id"
            )
        }
        assert obtido == dict(esperado), (obtido, dict(esperado))

        # group_by() da API vs Python puro
        contagem: dict[int, int] = defaultdict(int)
        for f in FAIXAS:
            contagem[f["artista_id"]] += 1
        via_api = {
            r["artista_id"]: r["valor"]
            for r in s.group_by("faixas", ["artista_id"], agg="count")
        }
        assert via_api == dict(contagem)

        # filtro parametrizado vs Python puro
        alvo = [f for f in FAIXAS if f["plays"] >= 990]
        via_sql = s.query(
            "SELECT faixa_id FROM faixas WHERE plays >= ? ORDER BY faixa_id",
            params=[990],
        )
        assert [r["faixa_id"] for r in via_sql] == [f["faixa_id"] for f in alvo]
        via_filter = s.filter_rows("artistas", {"genero": "trap"})
        assert {r["nome"] for r in via_filter} == {
            a["nome"] for a in ARTISTAS if a["genero"] == "trap"
        }

        # JOIN + agregação por gênero vs Python puro
        genero_de = {a["artista_id"]: a["genero"] for a in ARTISTAS}
        plays_genero: dict[str, int] = defaultdict(int)
        for f in FAIXAS:
            plays_genero[genero_de[f["artista_id"]]] += f["plays"]
        join_rows = s.query(
            "SELECT a.genero AS genero, SUM(f.plays) AS total "
            "FROM faixas f JOIN artistas a ON a.artista_id = f.artista_id "
            "GROUP BY a.genero"
        )
        assert {r["genero"]: r["total"] for r in join_rows} == dict(plays_genero)

        # WITH ... SELECT aceito; export CSV/JSON conferidos
        top = s.query(
            "WITH t AS (SELECT artista_id, SUM(plays) AS total FROM faixas "
            "GROUP BY artista_id) SELECT * FROM t ORDER BY total DESC LIMIT 3"
        )
        assert len(top) == 3 and top[0]["total"] == max(esperado.values())
        p_json = s.export_result(top, "json", "top.json")
        assert json.loads(p_json.read_text(encoding="utf-8"))[0]["total"] == top[0]["total"]
        p_csv = s.export_result(
            "SELECT genero, COUNT(*) AS n FROM artistas GROUP BY genero ORDER BY genero",
            "csv", "generos.csv",
        )
        linhas = list(csv.DictReader(io.StringIO(p_csv.read_text(encoding="utf-8"))))
        assert sum(int(r["n"]) for r in linhas) == 10
    return "CSV 200 + records 10; GROUP BY/filtro/JOIN/WITH/export == Python puro"


def t_csv_invalido() -> str:
    with DuckDBSession() as s:
        expect_raises(
            InvalidCSVError,
            lambda: s.import_csv("x", s.temp_dir / "nao_existe.csv"),
            "arquivo ausente",
        )
        ruim = s.temp_dir / "ruim.csv"
        ruim.write_text("a,b\n1,2,3\n", encoding="utf-8")
        expect_raises(InvalidCSVError, lambda: s.import_csv("x", ruim), "linha ragged")
        sem_header = s.temp_dir / "vazio.csv"
        sem_header.write_text("", encoding="utf-8")
        expect_raises(
            InvalidCSVError, lambda: s.import_csv("x", sem_header), "sem cabeçalho"
        )
        dup = s.temp_dir / "dup.csv"
        dup.write_text("a,a\n1,2\n", encoding="utf-8")
        expect_raises(InvalidCSVError, lambda: s.import_csv("x", dup), "coluna duplicada")
        # sessão segue utilizável depois dos erros
        assert s.query("SELECT 1 AS um") == [{"um": 1}]
    return "ausente/ragged/sem-cabeçalho/duplicada -> InvalidCSVError; sessão viva"


def t_limites() -> str:
    with DuckDBSession(memory_limit_mb=128, threads=1, max_result_rows=5) as s:
        cfg = s.settings()
        assert cfg["threads"] == 1, cfg
        assert "MiB" in str(cfg["memory_limit"]), cfg
        # 128MB reportado pelo motor como ~122.1 MiB
        mib = float(str(cfg["memory_limit"]).split()[0])
        assert 100 < mib < 128, cfg
        s.import_records("nums", [{"n": i} for i in range(50)])
        expect_raises(
            RowLimitExceededError,
            lambda: s.query("SELECT n FROM nums"),
            "resultado acima do limite",
        )
        assert len(s.query("SELECT n FROM nums LIMIT 5")) == 5
        assert len(s.query("SELECT n FROM nums", max_rows=50)) == 50
    return f"threads=1, memory_limit={cfg['memory_limit']}, limite de linhas aplicado"


def t_timeout() -> str:
    with DuckDBSession() as s:
        started = time.monotonic()
        expect_raises(
            QueryTimeoutError,
            lambda: s.query(
                "SELECT COUNT(*) AS c FROM range(100000) a, range(100000) b "
                "WHERE a.range < b.range",
                timeout_s=0.5,
            ),
            "query longa",
        )
        elapsed = time.monotonic() - started
        assert elapsed < 5, f"interrupt demorou {elapsed:.2f}s"
        # recuperação na MESMA sessão após timeout
        assert s.query("SELECT 42 AS resposta") == [{"resposta": 42}]
    return f"query longa interrompida em {elapsed:.2f}s; sessão recuperada"


def t_recuperacao() -> str:
    # erro de SQL não mata a sessão; nova sessão após erro também funciona
    with DuckDBSession() as s:
        try:
            s.query("SELECT * FROM tabela_que_nao_existe")
            raise AssertionError("deveria ter falhado")
        except Exception as exc:  # QueryExecutionError tipado
            assert type(exc).__name__ == "QueryExecutionError", exc
        assert s.query("SELECT 7 AS sete") == [{"sete": 7}]
    with DuckDBSession() as s2:
        s2.import_records("t", [{"v": 3}])
        assert s2.query("SELECT v FROM t") == [{"v": 3}]
    return "erro tipado sem matar sessão; nova sessão funcional"


def t_seguranca() -> str:
    with DuckDBSession() as s:
        s.import_records("t", [{"v": 1}])
        cfg = s.settings()
        assert cfg["enable_external_access"] is False, cfg
        assert cfg["autoload_known_extensions"] is False, cfg
        assert cfg["autoinstall_known_extensions"] is False, cfg
        for sql in [
            "DROP TABLE t",
            "DELETE FROM t",
            "INSERT INTO t VALUES (2)",
            "UPDATE t SET v = 2",
            "CREATE TABLE u (v INTEGER)",
            "ATTACH '/tmp/fora.duckdb' AS fora",
            "COPY t TO '/tmp/fora.csv'",
            "PRAGMA database_list",
            "INSTALL httpfs",
            "SELECT * FROM read_csv('/etc/hosts')",
            "SELECT * FROM read_parquet('/tmp/x.parquet')",
            "SELECT v FROM t; DROP TABLE t",
            "WITH x AS (SELECT 1 AS v) DELETE FROM t",
        ]:
            expect_raises(UnsafeSQLError, lambda sql=sql: s.query(sql), sql)
        # tabela intacta e consulta legítima segue funcionando
        assert s.query("SELECT v FROM t") == [{"v": 1}]
        # path fora do diretório temporário recusado (import e export)
        expect_raises(
            PathOutsideTempError,
            lambda: s.import_csv("x", "/etc/hosts"),
            "import fora do temp",
        )
        expect_raises(
            PathOutsideTempError,
            lambda: s.export_result([{"v": 1}], "csv", "../fora.csv"),
            "export fora do temp",
        )
        expect_raises(
            PathOutsideTempError,
            lambda: s.export_result([{"v": 1}], "json", "/tmp/fora.json"),
            "export absoluto fora do temp",
        )
    return "external_access/autoload/autoinstall=false; 13 SQLs destrutivos/externos e 3 paths recusados"


def t_cleanup() -> str:
    s = DuckDBSession()
    temp_dir = s.temp_dir
    with s:
        s.import_records("t", [{"v": i} for i in range(100)])
        assert temp_dir.exists() and any(temp_dir.iterdir())
    assert not temp_dir.exists(), "temp dir deveria ter sido removido"
    s.close()  # idempotente
    expect_raises(SessionClosedError, lambda: s.query("SELECT 1"), "uso após fechar")

    # cleanup também após exceção dentro do bloco
    s2 = DuckDBSession()
    temp2 = s2.temp_dir
    try:
        with s2:
            s2.import_records("t", [{"v": 1}])
            raise RuntimeError("erro proposital")
    except RuntimeError:
        pass
    assert not temp2.exists(), "temp dir deveria sumir mesmo após exceção"
    return "temp removido no fechamento normal e após exceção; close idempotente"


def main() -> int:
    check("versao_e_contrato", t_versao)
    check("funcional_csv_records_groupby_filtro_join_export", t_funcional)
    check("csv_invalido_tratado", t_csv_invalido)
    check("limites_memoria_threads_linhas", t_limites)
    check("timeout_interrupt", t_timeout)
    check("recuperacao_apos_erro", t_recuperacao)
    check("seguranca_externo_destrutivo_path", t_seguranca)
    check("cleanup_inclusive_apos_excecao", t_cleanup)
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    for name, ok, detail in RESULTS:
        print(f"{'PASS' if ok else 'FAIL'}  {name}  — {detail}")
    print(f"\n{passed}/{len(RESULTS)} PASS, {len(RESULTS)-passed} FAIL")
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
