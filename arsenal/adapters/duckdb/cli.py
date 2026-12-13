#!/usr/bin/env python3
"""CLI JSON do adaptador DuckDB p/ integração com o Arsenal (Node).
Entrada: JSON em stdin. Saída: JSON em stdout {ok, result|error}.
R$ 0, local, sem rede. Erros tipados viram codigo, sem vazar caminho/segredo."""
import json, sys
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))

from adapter import DuckDBAdapterError as AdapterError, DuckDBSession
def main():
    req = json.load(sys.stdin)
    if req.get("operation") != "analyze":
        raise ValueError("operacao nao permitida")
    with DuckDBSession() as s:
        imported = s.import_records(req.get("table", "dados"), req["records"])
        rows = s.query(req["sql"], req.get("params"))
    return {"imported": imported, "rows": rows}

if __name__ == "__main__":
    try:
        print(json.dumps({"ok": True, "result": main()}, ensure_ascii=False, default=str))
    except AdapterError as e:
        print(json.dumps({"ok": False, "error": type(e).__name__}))
        sys.exit(1)
    except Exception as e:
        print(json.dumps({"ok": False, "error": type(e).__name__}))
        sys.exit(1)
