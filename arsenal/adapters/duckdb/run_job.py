"""Job real efêmero do adaptador DuckDB NASH Ω.

Gera dataset sintético determinístico (artistas/faixas), importa via CSV e
list[dict], roda consultas analíticas, confere contra Python puro, exporta
CSV/JSON (dentro do temp da sessão; grava hash/tamanho) e escreve
job_result.json ao lado deste script, com tempos e conferências.
Exit code != 0 se qualquer conferência falhar.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapter import TOOL_ID, DuckDBSession, get_contract  # noqa: E402

GENEROS = ["trap", "boom_bap", "drill", "grime", "phonk"]
N_ARTISTAS = 50
N_FAIXAS = 5_000


def gerar_dataset() -> tuple[list[dict], list[dict]]:
    artistas = [
        {
            "artista_id": i,
            "nome": f"artista_{i:02d}",
            "genero": GENEROS[i % len(GENEROS)],
            "cidade": f"cidade_{i % 7}",
        }
        for i in range(1, N_ARTISTAS + 1)
    ]
    faixas = [
        {
            "faixa_id": i,
            "artista_id": (i * 7 % N_ARTISTAS) + 1,
            "titulo": f"faixa_{i:05d}",
            "plays": (i * 37_919) % 100_000,
            "duracao_s": 90 + (i * 13) % 240,
            "ano": 2019 + (i % 7),
        }
        for i in range(1, N_FAIXAS + 1)
    ]
    return artistas, faixas


def main() -> int:
    here = Path(__file__).resolve().parent
    tempos: dict[str, float] = {}
    conferencias: dict[str, bool] = {}
    t_total = time.monotonic()

    artistas, faixas = gerar_dataset()

    with DuckDBSession(memory_limit_mb=256, threads=2) as s:
        settings = s.settings()

        # importação: faixas via CSV, artistas via list[dict]
        t0 = time.monotonic()
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=list(faixas[0].keys()))
        writer.writeheader()
        writer.writerows(faixas)
        csv_path = s.temp_dir / "faixas.csv"
        csv_path.write_text(buf.getvalue(), encoding="utf-8")
        n_faixas = s.import_csv("faixas", csv_path)
        n_artistas = s.import_records("artistas", artistas)
        tempos["importacao_s"] = round(time.monotonic() - t0, 4)
        conferencias["importacao_contagens"] = (
            n_faixas == N_FAIXAS and n_artistas == N_ARTISTAS
        )

        # Q1: top 10 artistas por plays (JOIN + GROUP BY)
        t0 = time.monotonic()
        top_artistas = s.query(
            "SELECT a.nome AS nome, a.genero AS genero, "
            "SUM(f.plays) AS total_plays, COUNT(*) AS n_faixas "
            "FROM faixas f JOIN artistas a ON a.artista_id = f.artista_id "
            "GROUP BY a.nome, a.genero ORDER BY total_plays DESC LIMIT 10"
        )
        tempos["q1_top_artistas_s"] = round(time.monotonic() - t0, 4)
        plays_por_artista: dict[int, int] = defaultdict(int)
        for f in faixas:
            plays_por_artista[f["artista_id"]] += f["plays"]
        melhor_id = max(plays_por_artista, key=lambda k: plays_por_artista[k])
        nome_melhor = next(a["nome"] for a in artistas if a["artista_id"] == melhor_id)
        conferencias["q1_top1_confere_python"] = (
            top_artistas[0]["nome"] == nome_melhor
            and top_artistas[0]["total_plays"] == plays_por_artista[melhor_id]
        )

        # Q2: plays e duração média por gênero
        t0 = time.monotonic()
        por_genero = s.query(
            "SELECT a.genero AS genero, SUM(f.plays) AS total_plays, "
            "AVG(f.duracao_s) AS duracao_media "
            "FROM faixas f JOIN artistas a ON a.artista_id = f.artista_id "
            "GROUP BY a.genero ORDER BY genero"
        )
        tempos["q2_por_genero_s"] = round(time.monotonic() - t0, 4)
        genero_de = {a["artista_id"]: a["genero"] for a in artistas}
        esperado_genero: dict[str, int] = defaultdict(int)
        for f in faixas:
            esperado_genero[genero_de[f["artista_id"]]] += f["plays"]
        conferencias["q2_genero_confere_python"] = {
            r["genero"]: r["total_plays"] for r in por_genero
        } == dict(esperado_genero)

        # Q3: filtro — faixas de 2025 com plays acima de 90k (API filter via SQL param)
        t0 = time.monotonic()
        hits = s.query(
            "SELECT COUNT(*) AS n FROM faixas WHERE ano = ? AND plays > ?",
            params=[2025, 90_000],
        )
        tempos["q3_filtro_s"] = round(time.monotonic() - t0, 4)
        conferencias["q3_filtro_confere_python"] = hits[0]["n"] == sum(
            1 for f in faixas if f["ano"] == 2025 and f["plays"] > 90_000
        )

        # Q4: agrupamento via API group_by (plays por ano)
        t0 = time.monotonic()
        por_ano = s.group_by("faixas", ["ano"], metric_col="plays", agg="sum")
        tempos["q4_group_by_api_s"] = round(time.monotonic() - t0, 4)
        esperado_ano: dict[int, int] = defaultdict(int)
        for f in faixas:
            esperado_ano[f["ano"]] += f["plays"]
        conferencias["q4_ano_confere_python"] = {
            r["ano"]: r["valor"] for r in por_ano
        } == dict(esperado_ano)

        # exportação CSV/JSON dentro do temp; registra hash e tamanho
        t0 = time.monotonic()
        p_csv = s.export_result(top_artistas, "csv", "top_artistas.csv")
        p_json = s.export_result(por_genero, "json", "por_genero.json")
        exports = {}
        for label, path in (("top_artistas_csv", p_csv), ("por_genero_json", p_json)):
            data = path.read_bytes()
            exports[label] = {
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
            }
        tempos["exportacao_s"] = round(time.monotonic() - t0, 4)
        conferencias["export_json_legivel"] = (
            len(json.loads(p_json.read_text(encoding="utf-8"))) == len(GENEROS)
        )
        temp_dir_str = str(s.temp_dir)

    # após o with: cleanup provado
    conferencias["cleanup_temp_removido"] = not Path(temp_dir_str).exists()
    tempos["total_s"] = round(time.monotonic() - t_total, 4)

    resultado = {
        "tool_id": TOOL_ID,
        "job": "analise_sintetica_faixas_artistas",
        "dataset": {"artistas": N_ARTISTAS, "faixas": N_FAIXAS, "sintetico": True},
        "settings": {k: str(v) for k, v in settings.items()},
        "tempos_s": tempos,
        "conferencias": conferencias,
        "todas_conferencias_ok": all(conferencias.values()),
        "top_artistas": top_artistas,
        "por_genero": por_genero,
        "exports_no_temp_da_sessao": exports,
        "escopo": get_contract()["scope"],
    }
    out = here / "job_result.json"
    out.write_text(json.dumps(resultado, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(
        {"tempos_s": tempos, "conferencias": conferencias,
         "top1": top_artistas[0], "job_result": str(out)},
        ensure_ascii=False, indent=2,
    ))
    return 0 if resultado["todas_conferencias_ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
