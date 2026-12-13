"""Adaptador DuckDB da NASH Ω — motor analítico local, efêmero e isolado.

Contrato uniforme (ver CONTRACT / contract.json):
- TOOL_ID fixo, versão do DuckDB fixada (duckdb==2.0.1), custo R$ 0.
- Cada sessão cria um banco temporário isolado (diretório temporário próprio)
  e o remove ao encerrar — inclusive em caso de exceção (context manager).
- Importação: CSV (arquivo dentro do diretório temporário da sessão) e
  dados estruturados (list[dict]). Inserção sempre dentro de transação
  (executemany sem transação trava — achado registrado no contexto).
- Consulta: somente leitura analítica (SELECT / WITH ... SELECT).
  DDL/DML destrutivo e acesso externo são recusados na API de consulta.
- Segurança do motor: enable_external_access=false,
  autoload_known_extensions=false, autoinstall_known_extensions=false.
  Por isso CSV é lido pelo Python e inserido via transação — o DuckDB
  nunca lê arquivos por conta própria.
- Limites: memória, threads, linhas de resultado e timeout por consulta
  (timeout via interrupt() do DuckDB, disparado por timer).

ESCOPO (declaração do contrato): DuckDB aqui é motor analítico local e
efêmero. NÃO substitui Supabase, Durable Objects nem a memória
operacional da NASH — não é banco operacional, não persiste entre
sessões e não guarda estado do produto.
"""

from __future__ import annotations

import csv
import json
import re
import shutil
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Iterable, Optional, Sequence

import duckdb

TOOL_ID = "nash.duckdb"
ADAPTER_VERSION = "1.0.0"
PINNED_DUCKDB_VERSION = "2.0.1"

DEFAULT_MEMORY_LIMIT_MB = 256
DEFAULT_THREADS = 2
DEFAULT_MAX_RESULT_ROWS = 10_000
DEFAULT_MAX_IMPORT_ROWS = 200_000
DEFAULT_TIMEOUT_S = 10.0

CONTRACT: dict[str, Any] = {
    "tool_id": TOOL_ID,
    "adapter_version": ADAPTER_VERSION,
    "engine": "duckdb",
    "engine_version_pinned": PINNED_DUCKDB_VERSION,
    "cost_brl": 0,
    "scope": (
        "Motor analítico local e efêmero sobre dados sintéticos/locais. "
        "NÃO substitui Supabase, Durable Objects nem a memória operacional "
        "da NASH; não persiste entre sessões."
    ),
    "capabilities": [
        "criar_banco_temporario_isolado",
        "importar_csv",
        "importar_registros_list_dict",
        "sql_somente_leitura_analitica",
        "agrupar_group_by",
        "filtrar",
        "join_via_sql_somente_leitura",
        "exportar_csv",
        "exportar_json",
        "timeout_com_interrupt",
        "cleanup_garantido_context_manager",
    ],
    "dependencies": [f"duckdb=={PINNED_DUCKDB_VERSION}"],
    "hardware": {
        "cpu": "threads limitadas por configuração (padrão 2)",
        "ram": "memory_limit do DuckDB (padrão 256MB)",
        "disco": "somente diretório temporário da sessão, removido ao fechar",
        "rede": "nenhuma (enable_external_access=false)",
        "gpu": "não usa",
    },
    "limits": {
        "memory_limit_mb_default": DEFAULT_MEMORY_LIMIT_MB,
        "threads_default": DEFAULT_THREADS,
        "max_result_rows_default": DEFAULT_MAX_RESULT_ROWS,
        "max_import_rows_default": DEFAULT_MAX_IMPORT_ROWS,
        "timeout_s_default": DEFAULT_TIMEOUT_S,
    },
    "security": {
        "enable_external_access": False,
        "autoload_known_extensions": False,
        "autoinstall_known_extensions": False,
        "consulta_somente_leitura": True,
        "ddl_dml_destrutivo_na_consulta": "recusado",
        "paths_fora_do_diretorio_temporario": "recusados",
        "insercao_sempre_em_transacao": True,
    },
    "input": {
        "csv": "arquivo .csv dentro do diretório temporário da sessão",
        "records": "list[dict] com valores int/float/bool/str/None",
        "sql": "SELECT ou WITH ... SELECT, uma única instrução, parâmetros opcionais",
    },
    "output": {
        "query": "list[dict]",
        "export": "arquivo CSV/JSON dentro do diretório temporário da sessão",
    },
    "errors": [
        "VersionMismatchError",
        "InvalidInputError",
        "InvalidCSVError",
        "UnsafeSQLError",
        "PathOutsideTempError",
        "RowLimitExceededError",
        "QueryTimeoutError",
        "QueryExecutionError",
        "SessionClosedError",
    ],
}


def get_contract() -> dict[str, Any]:
    """Contrato serializável do adaptador (mesmo conteúdo de contract.json)."""
    return json.loads(json.dumps(CONTRACT))


# ---------------------------------------------------------------- erros tipados
class DuckDBAdapterError(Exception):
    """Base de todos os erros tipados do adaptador."""


class VersionMismatchError(DuckDBAdapterError):
    pass


class InvalidInputError(DuckDBAdapterError):
    pass


class InvalidCSVError(DuckDBAdapterError):
    pass


class UnsafeSQLError(DuckDBAdapterError):
    pass


class PathOutsideTempError(DuckDBAdapterError):
    pass


class RowLimitExceededError(DuckDBAdapterError):
    pass


class QueryTimeoutError(DuckDBAdapterError):
    pass


class QueryExecutionError(DuckDBAdapterError):
    pass


class SessionClosedError(DuckDBAdapterError):
    pass


# ---------------------------------------------------------------- validação SQL
_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

_BLOCKED_KEYWORDS = {
    "insert", "update", "delete", "drop", "create", "alter", "attach",
    "detach", "copy", "pragma", "set", "install", "load", "call",
    "export", "import", "replace", "truncate", "vacuum", "checkpoint",
    "merge", "grant", "revoke", "begin", "commit", "rollback",
    "transaction", "use", "reset",
}
_BLOCKED_FUNCTIONS = {
    "read_csv", "read_csv_auto", "read_parquet", "read_json",
    "read_json_auto", "read_file", "read_text", "read_blob", "st_read",
    "parquet_scan", "csv_scan", "json_scan", "http_get", "http_post",
    "glob", "sqlite_scan", "postgres_scan", "mysql_scan",
}


def _strip_literals_and_comments(sql: str) -> str:
    sql = re.sub(r"--[^\n]*", " ", sql)
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    sql = re.sub(r"'(?:[^']|'')*'", "''", sql)
    sql = re.sub(r'"(?:[^"]|"")*"', '""', sql)
    return sql


def validate_readonly_sql(sql: str) -> str:
    """Aceita só SELECT / WITH...SELECT, instrução única. Retorna SQL limpo."""
    if not isinstance(sql, str) or not sql.strip():
        raise UnsafeSQLError("SQL vazio ou não textual")
    cleaned = sql.strip()
    if cleaned.endswith(";"):
        cleaned = cleaned[:-1].strip()
    scan = _strip_literals_and_comments(cleaned)
    if ";" in scan:
        raise UnsafeSQLError("múltiplas instruções recusadas")
    words = re.findall(r"[A-Za-z_][A-Za-z0-9_]*", scan.lower())
    if not words or words[0] not in ("select", "with"):
        raise UnsafeSQLError(
            f"somente SELECT/WITH é aceito na consulta (começa com: "
            f"{words[0] if words else '∅'})"
        )
    blocked = [w for w in words if w in _BLOCKED_KEYWORDS]
    if blocked:
        raise UnsafeSQLError(f"palavra-chave recusada na consulta: {blocked[0]}")
    blocked_fn = [w for w in words if w in _BLOCKED_FUNCTIONS]
    if blocked_fn:
        raise UnsafeSQLError(f"função de acesso externo recusada: {blocked_fn[0]}")
    return cleaned


def _validate_identifier(name: str, what: str = "identificador") -> str:
    if not isinstance(name, str) or not _IDENT_RE.match(name):
        raise InvalidInputError(f"{what} inválido: {name!r}")
    return name


def _infer_column_type(values: Iterable[Any]) -> str:
    kinds = set()
    for v in values:
        if v is None:
            continue
        if isinstance(v, bool):
            kinds.add("bool")
        elif isinstance(v, int):
            kinds.add("int")
        elif isinstance(v, float):
            kinds.add("float")
        elif isinstance(v, str):
            kinds.add("str")
        else:
            raise InvalidInputError(f"tipo não suportado na importação: {type(v).__name__}")
    if not kinds:
        return "VARCHAR"
    if kinds == {"bool"}:
        return "BOOLEAN"
    if kinds == {"int"}:
        return "BIGINT"
    if kinds <= {"int", "float"}:
        return "DOUBLE"
    return "VARCHAR"


def _coerce(value: Any, sql_type: str) -> Any:
    if value is None:
        return None
    if sql_type == "VARCHAR" and not isinstance(value, str):
        return str(value)
    if sql_type == "DOUBLE" and isinstance(value, int) and not isinstance(value, bool):
        return float(value)
    return value


# ---------------------------------------------------------------- sessão
class DuckDBSession:
    """Sessão analítica efêmera: banco temporário isolado + cleanup garantido.

    Uso:
        with DuckDBSession() as s:
            s.import_records("faixas", [...])
            rows = s.query("SELECT ... GROUP BY ...")
    Ao sair do bloco (mesmo com exceção) a conexão fecha e o diretório
    temporário inteiro é removido.
    """

    def __init__(
        self,
        memory_limit_mb: int = DEFAULT_MEMORY_LIMIT_MB,
        threads: int = DEFAULT_THREADS,
        max_result_rows: int = DEFAULT_MAX_RESULT_ROWS,
        max_import_rows: int = DEFAULT_MAX_IMPORT_ROWS,
        default_timeout_s: float = DEFAULT_TIMEOUT_S,
    ) -> None:
        if duckdb.__version__ != PINNED_DUCKDB_VERSION:
            raise VersionMismatchError(
                f"duckdb {duckdb.__version__} != fixado {PINNED_DUCKDB_VERSION}"
            )
        if memory_limit_mb <= 0 or threads <= 0 or max_result_rows <= 0:
            raise InvalidInputError("limites de memória/threads/linhas devem ser > 0")
        self.memory_limit_mb = memory_limit_mb
        self.threads = threads
        self.max_result_rows = max_result_rows
        self.max_import_rows = max_import_rows
        self.default_timeout_s = default_timeout_s
        self._temp_dir = Path(tempfile.mkdtemp(prefix="nash-duckdb-"))
        self._closed = False
        try:
            self._con = duckdb.connect(
                str(self._temp_dir / "session.duckdb"),
                config={
                    "enable_external_access": False,
                    "autoload_known_extensions": False,
                    "autoinstall_known_extensions": False,
                    "memory_limit": f"{memory_limit_mb}MB",
                    "threads": threads,
                },
            )
        except Exception:
            shutil.rmtree(self._temp_dir, ignore_errors=True)
            raise

    # -- ciclo de vida ------------------------------------------------------
    @property
    def temp_dir(self) -> Path:
        return self._temp_dir

    @property
    def closed(self) -> bool:
        return self._closed

    def __enter__(self) -> "DuckDBSession":
        self._ensure_open()
        return self

    def __exit__(self, exc_type, exc, tb) -> bool:
        self.close()
        return False  # nunca suprime a exceção do bloco

    def close(self) -> None:
        """Fecha a conexão e remove o diretório temporário. Idempotente."""
        if self._closed:
            return
        self._closed = True
        try:
            self._con.close()
        finally:
            shutil.rmtree(self._temp_dir, ignore_errors=True)

    def _ensure_open(self) -> None:
        if self._closed:
            raise SessionClosedError("sessão já encerrada")

    def _resolve_inside_temp(self, path: str | Path) -> Path:
        resolved = Path(path).expanduser().resolve()
        base = self._temp_dir.resolve()
        if resolved != base and base not in resolved.parents:
            raise PathOutsideTempError(
                f"path fora do diretório temporário da sessão recusado: {path}"
            )
        return resolved

    def settings(self) -> dict[str, Any]:
        """Configuração efetiva do motor (prova de limites/segurança)."""
        self._ensure_open()
        out = {}
        for name in (
            "enable_external_access",
            "autoload_known_extensions",
            "autoinstall_known_extensions",
            "memory_limit",
            "threads",
        ):
            out[name] = self._con.execute(
                f"SELECT current_setting('{name}')"
            ).fetchone()[0]
        out["duckdb_version"] = duckdb.__version__
        return out

    # -- importação ---------------------------------------------------------
    def import_records(
        self,
        table: str,
        records: Sequence[dict[str, Any]],
        columns: Optional[Sequence[str]] = None,
    ) -> int:
        """Importa list[dict] para `table` (substitui se existir).

        Inserção sempre dentro de transação (executemany sem transação
        trava — achado do contexto). Retorna nº de linhas importadas.
        """
        self._ensure_open()
        _validate_identifier(table, "nome de tabela")
        records = list(records)
        if len(records) > self.max_import_rows:
            raise RowLimitExceededError(
                f"importação de {len(records)} linhas > limite {self.max_import_rows}"
            )
        if columns is None:
            if not records:
                raise InvalidInputError(
                    "records vazio sem columns: impossível inferir esquema"
                )
            columns = list(records[0].keys())
        columns = [_validate_identifier(c, "nome de coluna") for c in columns]
        if not columns:
            raise InvalidInputError("nenhuma coluna para importar")
        for r in records:
            if not isinstance(r, dict):
                raise InvalidInputError("records deve ser list[dict]")
            extra = set(r) - set(columns)
            if extra:
                raise InvalidInputError(f"colunas inesperadas no registro: {sorted(extra)}")
        types = {
            c: _infer_column_type(r.get(c) for r in records) for c in columns
        }
        rows = [
            tuple(_coerce(r.get(c), types[c]) for c in columns) for r in records
        ]
        col_defs = ", ".join(f'"{c}" {types[c]}' for c in columns)
        try:
            self._con.execute("BEGIN TRANSACTION")
            self._con.execute(f'DROP TABLE IF EXISTS "{table}"')
            self._con.execute(f'CREATE TABLE "{table}" ({col_defs})')
            if rows:
                # Appender dentro da transação: executemany sem transação
                # trava (>90s, achado do contexto) e mesmo com transação é
                # ~300x mais lento (medido: 5.000 linhas, 4,0s vs 0,013s).
                with self._con.appender(table) as appender:
                    for row in rows:
                        appender.append_row(*row)
            self._con.execute("COMMIT")
        except DuckDBAdapterError:
            self._rollback_quietly()
            raise
        except Exception as exc:
            self._rollback_quietly()
            raise QueryExecutionError(f"falha na importação: {exc}") from exc
        return len(rows)

    def _rollback_quietly(self) -> None:
        try:
            self._con.execute("ROLLBACK")
        except Exception:
            pass

    def import_csv(self, table: str, path: str | Path) -> int:
        """Importa CSV de dentro do diretório temporário da sessão.

        Lido pelo Python (o DuckDB está com acesso externo desligado) e
        inserido em transação. Tipos inferidos por coluna: int → BIGINT,
        float → DOUBLE, resto → VARCHAR; vazio → NULL.
        """
        self._ensure_open()
        resolved = self._resolve_inside_temp(path)
        if not resolved.is_file():
            raise InvalidCSVError(f"arquivo CSV não encontrado: {path}")
        try:
            text = resolved.read_bytes().decode("utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            raise InvalidCSVError(f"CSV ilegível: {exc}") from exc
        reader = csv.DictReader(text.splitlines())
        if not reader.fieldnames or any(
            not (h and h.strip()) for h in reader.fieldnames
        ):
            raise InvalidCSVError("CSV sem cabeçalho válido")
        header = [h.strip() for h in reader.fieldnames]
        if len(set(header)) != len(header):
            raise InvalidCSVError("CSV com colunas duplicadas no cabeçalho")
        raw_rows: list[dict[str, Optional[str]]] = []
        for i, row in enumerate(reader, start=2):
            if None in row or any(v is None for v in row.values()):
                raise InvalidCSVError(f"linha {i} com nº de campos divergente")
            raw_rows.append({h.strip(): row[h] for h in reader.fieldnames})
        if len(raw_rows) > self.max_import_rows:
            raise RowLimitExceededError(
                f"CSV com {len(raw_rows)} linhas > limite {self.max_import_rows}"
            )

        def parse_column(values: list[Optional[str]]) -> list[Any]:
            non_empty = [v for v in values if v not in (None, "")]
            def all_parse(fn) -> bool:
                try:
                    for v in non_empty:
                        fn(v)  # type: ignore[arg-type]
                    return True
                except (ValueError, TypeError):
                    return False
            if non_empty and all_parse(int):
                return [None if v in (None, "") else int(v) for v in values]  # type: ignore[arg-type]
            if non_empty and all_parse(float):
                return [None if v in (None, "") else float(v) for v in values]  # type: ignore[arg-type]
            return [None if v == "" else v for v in values]

        parsed = {
            h: parse_column([r[h] for r in raw_rows]) for h in header
        }
        records = [
            {h: parsed[h][i] for h in header} for i in range(len(raw_rows))
        ]
        return self.import_records(table, records, columns=header)

    # -- consulta -----------------------------------------------------------
    def query(
        self,
        sql: str,
        params: Optional[Sequence[Any]] = None,
        timeout_s: Optional[float] = None,
        max_rows: Optional[int] = None,
    ) -> list[dict[str, Any]]:
        """SQL somente leitura analítica. Retorna list[dict].

        Timeout: timer dispara con.interrupt(); estouro vira
        QueryTimeoutError e a sessão continua utilizável.
        Limite de linhas: busca max_rows+1; exceder vira
        RowLimitExceededError (nunca trunca em silêncio).
        """
        self._ensure_open()
        cleaned = validate_readonly_sql(sql)
        limit = self.max_result_rows if max_rows is None else max_rows
        if limit <= 0:
            raise InvalidInputError("max_rows deve ser > 0")
        timeout = self.default_timeout_s if timeout_s is None else timeout_s
        if timeout is not None and timeout <= 0:
            raise InvalidInputError("timeout_s deve ser > 0")

        fired = threading.Event()

        def _interrupt() -> None:
            fired.set()
            try:
                self._con.interrupt()
            except Exception:
                pass

        timer = threading.Timer(timeout, _interrupt) if timeout else None
        started = time.monotonic()
        try:
            if timer:
                timer.start()
            cursor = self._con.execute(cleaned, list(params) if params else None)
            cols = [d[0] for d in cursor.description] if cursor.description else []
            fetched = cursor.fetchmany(limit + 1)
        except duckdb.InterruptException as exc:
            if fired.is_set():
                raise QueryTimeoutError(
                    f"consulta interrompida após {timeout}s (timeout)"
                ) from exc
            raise QueryExecutionError(f"consulta interrompida: {exc}") from exc
        except duckdb.Error as exc:
            raise QueryExecutionError(str(exc)) from exc
        finally:
            if timer:
                timer.cancel()
            if fired.is_set():
                # absorve interrupt que chegou logo após o fim da consulta
                try:
                    self._con.execute("SELECT 1").fetchone()
                except Exception:
                    pass
        _ = time.monotonic() - started
        if len(fetched) > limit:
            raise RowLimitExceededError(
                f"resultado excede o limite de {limit} linhas"
            )
        return [dict(zip(cols, row)) for row in fetched]

    def group_by(
        self,
        table: str,
        group_cols: Sequence[str],
        metric_col: Optional[str] = None,
        agg: str = "count",
        filters: Optional[dict[str, Any]] = None,
        timeout_s: Optional[float] = None,
    ) -> list[dict[str, Any]]:
        """Agrupamento seguro: identificadores validados, agg em whitelist,
        filtros parametrizados."""
        self._ensure_open()
        _validate_identifier(table, "nome de tabela")
        group_cols = [_validate_identifier(c, "coluna de grupo") for c in group_cols]
        if not group_cols:
            raise InvalidInputError("group_cols vazio")
        agg = agg.lower()
        if agg not in ("count", "sum", "avg", "min", "max"):
            raise InvalidInputError(f"agregação não suportada: {agg}")
        if agg == "count" and metric_col is None:
            metric_expr = "COUNT(*)"
        else:
            if metric_col is None:
                raise InvalidInputError(f"agg={agg} exige metric_col")
            _validate_identifier(metric_col, "coluna de métrica")
            metric_expr = f'{agg.upper()}("{metric_col}")'
        where_sql, params = self._filters_sql(filters)
        cols_sql = ", ".join(f'"{c}"' for c in group_cols)
        sql = (
            f'SELECT {cols_sql}, {metric_expr} AS valor FROM "{table}"'
            f"{where_sql} GROUP BY {cols_sql} ORDER BY {cols_sql}"
        )
        return self.query(sql, params=params, timeout_s=timeout_s)

    def filter_rows(
        self,
        table: str,
        filters: Optional[dict[str, Any]] = None,
        limit: Optional[int] = None,
        timeout_s: Optional[float] = None,
    ) -> list[dict[str, Any]]:
        self._ensure_open()
        _validate_identifier(table, "nome de tabela")
        where_sql, params = self._filters_sql(filters)
        sql = f'SELECT * FROM "{table}"{where_sql}'
        return self.query(
            sql, params=params, timeout_s=timeout_s,
            max_rows=limit if limit is not None else None,
        )

    @staticmethod
    def _filters_sql(
        filters: Optional[dict[str, Any]],
    ) -> tuple[str, list[Any]]:
        if not filters:
            return "", []
        clauses, params = [], []
        for col, value in filters.items():
            _validate_identifier(col, "coluna de filtro")
            if value is None:
                clauses.append(f'"{col}" IS NULL')
            else:
                clauses.append(f'"{col}" = ?')
                params.append(value)
        return " WHERE " + " AND ".join(clauses), params

    # -- exportação ---------------------------------------------------------
    def export_result(
        self,
        rows_or_sql: Sequence[dict[str, Any]] | str,
        fmt: str,
        filename: str,
    ) -> Path:
        """Exporta resultado (list[dict] ou SQL somente leitura) para
        CSV/JSON dentro do diretório temporário. Retorna o Path — leia o
        conteúdo antes de fechar a sessão (cleanup remove tudo)."""
        self._ensure_open()
        fmt = fmt.lower()
        if fmt not in ("csv", "json"):
            raise InvalidInputError(f"formato não suportado: {fmt}")
        if isinstance(rows_or_sql, str):
            rows = self.query(rows_or_sql)
        else:
            rows = list(rows_or_sql)
        dest = self._resolve_inside_temp(self._temp_dir / filename)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if fmt == "json":
            dest.write_text(
                json.dumps(rows, ensure_ascii=False, indent=2, default=str),
                encoding="utf-8",
            )
        else:
            columns = list(rows[0].keys()) if rows else []
            with dest.open("w", encoding="utf-8", newline="") as fh:
                writer = csv.DictWriter(fh, fieldnames=columns)
                if columns:
                    writer.writeheader()
                    writer.writerows(rows)
        return dest
