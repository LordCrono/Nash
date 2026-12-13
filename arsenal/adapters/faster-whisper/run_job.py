#!/usr/bin/env python3
"""Job real efêmero local: transcreve o WAV sintético com tiny/CPU/int8 e
grava job_result.json. R$ 0, nenhum áudio sai da máquina (modelo vem do
cache local modelos-cache/ reutilizado da validação anterior)."""
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
try:
    import faster_whisper  # noqa: F401
    import av  # noqa: F401
except ImportError:
    _venv_py = os.path.join(BASE, "venv", "bin", "python")
    if os.path.isfile(_venv_py) and not os.environ.get("_FW_REEXEC"):
        os.environ["_FW_REEXEC"] = "1"
        os.execv(_venv_py, [_venv_py, os.path.abspath(__file__)] + sys.argv[1:])
    raise

import json
import platform
import re
import resource
import time
from importlib import metadata

sys.path.insert(0, BASE)
import adapter


def palavras(texto):
    return re.findall(r"[a-zà-ÿ0-9]+", texto.lower())


def main():
    esperado = open(os.path.join(BASE, "esperado.txt"), encoding="utf-8").read().strip()
    t0 = time.monotonic()
    r = adapter.transcribe(os.path.join(BASE, "teste-fala.wav"))  # tiny, auto-idioma
    total_s = time.monotonic() - t0
    esp, obt = palavras(esperado), set(palavras(r["texto"]))
    acertos = sum(1 for p in esp if p in obt)
    resultado = {
        "job": "faster-whisper tiny CPU int8 — WAV sintético local (efêmero)",
        "tool_id": adapter.TOOL_ID,
        "versoes": {"faster-whisper": metadata.version("faster-whisper"),
                    "av": metadata.version("av")},
        "modelo": r["modelo"],
        "hardware": {
            "device": "cpu", "compute_type": "int8",
            "plataforma": platform.platform(),
            "cpu_logicas": os.cpu_count(),
            "python": sys.version.split()[0],
            "rss_max_mb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1),
        },
        "tempos": {
            "duracao_audio_s": r["duracao_audio_s"],
            "tempo_processamento_s": r["tempo_processamento_s"],
            "tempo_total_job_s": round(total_s, 3),
            "nota": "tempo_processamento inclui carga do modelo (1ª chamada, cache local)",
        },
        "idioma_detectado": r["idioma_detectado"],
        "probabilidade_idioma": r["probabilidade_idioma"],
        "segmentos": r["segmentos"],
        "texto": r["texto"],
        "esperado": esperado,
        "comparacao": {
            "palavras_esperadas": len(esp),
            "palavras_presentes": acertos,
            "recall_palavras": round(acertos / len(esp), 4),
        },
        "custo_brl": 0,
        "reutilizado_da_validacao_anterior": [
            "teste-fala.wav", "esperado.txt", "modelos-cache/tiny (sem novo download)",
        ],
        "pt_br": "NOT RUN — sem TTS PT-BR local (flite só vozes EN; sem espeak/piper)",
    }
    destino = os.path.join(BASE, "job_result.json")
    with open(destino, "w", encoding="utf-8") as fh:
        json.dump(resultado, fh, ensure_ascii=False, indent=2)
    print(json.dumps(resultado, ensure_ascii=False, indent=2))
    print(f"\ngravado: {destino}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
