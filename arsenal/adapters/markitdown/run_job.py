"""Job real efêmero local do adaptador MarkItDown NASH Ω.

Gera um documento sintético (HTML) num diretório temporário, converte via
adaptador, confere marcadores conhecidos e grava ``job_result.json`` ao lado
deste arquivo, com tempos e marcadores conferidos. Sem rede, R$ 0.

Uso: venv/bin/python run_job.py   (exit 0 = marcadores 3/3)
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Idem test_adapter.py: `python3 run_job.py` re-executa no venv local se
# o Python do sistema não tiver o markitdown.
try:
    import markitdown  # noqa: F401
except ImportError:
    _venv_python = Path(__file__).resolve().parent / "venv" / "bin" / "python"
    if _venv_python.exists() and not os.environ.get("NASH_VENV_REEXEC"):
        os.environ["NASH_VENV_REEXEC"] = "1"
        os.execv(str(_venv_python), [str(_venv_python), *sys.argv])
    raise

from adapter import TOOL_ID, VERSION_PINNED, convert, installed_version  # noqa: E402

HERE = Path(__file__).resolve().parent
MARKERS = ["NASHJOBTITULO1357", "NASHJOBPARAGRAFO1357", "NASHJOBITEM1357"]


def main() -> int:
    job_start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="nash-markitdown-job-") as tmp:
        doc = Path(tmp) / "documento-sintetico.html"
        gen_start = time.perf_counter()
        doc.write_text(
            "<!DOCTYPE html><html><head><title>job sintetico</title></head>"
            "<body>"
            f"<h1>{MARKERS[0]}</h1>"
            f"<p>{MARKERS[1]} documento sintetico do job efemero local.</p>"
            f"<ul><li>{MARKERS[2]}</li></ul>"
            "</body></html>",
            encoding="utf-8",
        )
        gen_s = time.perf_counter() - gen_start

        result = convert(doc)
        found = [m for m in MARKERS if m in result["markdown"]]
        ok = found == MARKERS

        payload = {
            "tool_id": TOOL_ID,
            "versao_fixada": VERSION_PINNED,
            "versao_instalada": installed_version(),
            "executado_em_utc": datetime.now(timezone.utc).isoformat(),
            "entrada": {
                "tipo": "documento sintetico efemero (TemporaryDirectory)",
                "formato": result["formato"],
                "bytes": result["bytes"],
                "geracao_s": round(gen_s, 6),
            },
            "saida": {
                "markdown": result["markdown"],
                "markdown_chars": len(result["markdown"]),
                "duracao_conversao_s": result["duracao_s"],
            },
            "marcadores": {
                "esperados": MARKERS,
                "encontrados": found,
                "conferidos": f"{len(found)}/{len(MARKERS)}",
            },
            "duracao_total_job_s": round(time.perf_counter() - job_start, 6),
            "custo_estimado_brl": 0,
            "status": "PASS" if ok else "FAIL",
        }

    out = HERE / "job_result.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                   encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    print(f"\ngravado em {out} — status {payload['status']}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
