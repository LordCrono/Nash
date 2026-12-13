#!/usr/bin/env python3
"""Job real efêmero do adaptador librosa: analisa os dois sintéticos locais,
grava job_result.json com tempos (frio = 1ª análise do processo, inclui JIT
numba; quente = repetição no mesmo processo) e valores vs conhecidos.

Executável com `python3 run_job.py` (re-executa no venv próprio se preciso).
Somente leitura sobre os WAVs; R$ 0; sem rede.
"""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
try:
    import librosa  # noqa: F401
except Exception:
    _venv_py = os.path.join(_HERE, "venv", "bin", "python")
    if os.path.isfile(_venv_py) and not os.environ.get("_LIBROSA_JOB_REEXEC"):
        os.environ["_LIBROSA_JOB_REEXEC"] = "1"
        os.execv(_venv_py, [_venv_py, os.path.abspath(__file__)] + sys.argv[1:])
    print("FAIL bootstrap: librosa ausente e venv/bin/python não encontrado")
    raise SystemExit(1)

import hashlib
import json
import platform
import time

sys.path.insert(0, _HERE)
import adapter  # noqa: E402

LOOP = os.path.join(_HERE, "sintetico_120bpm_16s_22050hz.wav")
TOM = os.path.join(_HERE, "tom_440hz_4s_22050hz.wav")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    t_job = time.monotonic()
    hashes_antes = {os.path.basename(p): sha256(p) for p in (LOOP, TOM)}

    t0 = time.monotonic()
    loop_frio = adapter.analyze(LOOP)          # 1ª análise: paga JIT numba
    t_frio = time.monotonic() - t0

    t0 = time.monotonic()
    loop_quente = adapter.analyze(LOOP)        # repetição: JIT já compilado
    t_quente = time.monotonic() - t0

    t0 = time.monotonic()
    tom = adapter.analyze(TOM)
    t_tom = time.monotonic() - t0

    hashes_depois = {os.path.basename(p): sha256(p) for p in (LOOP, TOM)}

    resultado = {
        "job": "librosa-adapter-job-efemero",
        "tool_id": adapter.TOOL_ID,
        "tool_version": adapter.installed_version(),
        "python": platform.python_version(),
        "custo_brl": 0.0,
        "somente_leitura": True,
        "hash_original_inalterado": hashes_antes == hashes_depois,
        "sha256": hashes_depois,
        "tempos_s": {
            "loop_frio_primeira_analise_incl_jit": round(t_frio, 4),
            "loop_quente_mesmo_processo": round(t_quente, 4),
            "tom_quente": round(t_tom, 4),
            "job_total": round(time.monotonic() - t_job, 4),
            "nota": "frio inclui compilação JIT do numba; job efêmero paga o frio a cada execução",
        },
        "conhecido_vs_medido": {
            "loop_bpm": {
                "conhecido": 120.0, "medido_estimado": loop_frio["bpm_estimado"],
                "erro": round(loop_frio["bpm_estimado"] - 120.0, 4),
                "tolerancia_declarada": 5.0,
                "status": "PASS" if abs(loop_frio["bpm_estimado"] - 120.0) <= 5.0 else "FAIL",
                "nota": "ESTIMATIVA; erro de oitava (60/240) seria FAIL, não PASS",
            },
            "loop_duracao_s": {
                "conhecido": 16.0, "medido": loop_frio["duracao_s"],
                "status": "PASS" if abs(loop_frio["duracao_s"] - 16.0) <= 0.05 else "FAIL",
            },
            "tom_frequencia_hz": {
                "conhecido": 440.0, "medido_estimado": tom["frequencia_fundamental_hz"],
                "erro": round(tom["frequencia_fundamental_hz"] - 440.0, 4),
                "tolerancia_declarada": 2.0,
                "status": "PASS" if abs(tom["frequencia_fundamental_hz"] - 440.0) <= 2.0 else "FAIL",
            },
            "tom_duracao_s": {
                "conhecido": 4.0, "medido": tom["duracao_s"],
                "status": "PASS" if abs(tom["duracao_s"] - 4.0) <= 0.05 else "FAIL",
            },
            "tom_tonalidade_estimada": tom["tonalidade_estimada"],
            "loop_tonalidade_estimada": loop_frio["tonalidade_estimada"],
            "loop_bpm_quente_confere_frio": loop_quente["bpm_estimado"] == loop_frio["bpm_estimado"],
        },
        "relatorios": {"loop": loop_frio, "tom": tom},
    }

    out = os.path.join(_HERE, "job_result.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(resultado, f, ensure_ascii=False, indent=2)
        f.write("\n")

    c = resultado["conhecido_vs_medido"]
    print(f"job_result.json gravado em {out}")
    print(f"tempos_s frio={t_frio:.3f} quente={t_quente:.3f} tom={t_tom:.3f} "
          f"total={resultado['tempos_s']['job_total']:.3f}")
    print(f"BPM conhecido=120 estimado={c['loop_bpm']['medido_estimado']:.2f} "
          f"erro={c['loop_bpm']['erro']:+.2f} {c['loop_bpm']['status']}")
    print(f"Tom conhecido=440Hz estimado={c['tom_frequencia_hz']['medido_estimado']:.2f}Hz "
          f"erro={c['tom_frequencia_hz']['erro']:+.2f} {c['tom_frequencia_hz']['status']}")
    print(f"hash_original_inalterado={resultado['hash_original_inalterado']}")
    ok = all(c[k]["status"] == "PASS" for k in
             ("loop_bpm", "loop_duracao_s", "tom_frequencia_hz", "tom_duracao_s")) \
        and resultado["hash_original_inalterado"]
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
