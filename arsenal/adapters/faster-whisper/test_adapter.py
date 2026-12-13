#!/usr/bin/env python3
"""Testes do adaptador faster-whisper. Executável com python3 (re-executa no
venv local se as dependências não estiverem no python3 do sistema) ou com
./venv/bin/python. PASS/FAIL/NOT RUN contados; exit 0 só se FAIL == 0.

Tolerância funcional declarada: >= 70% das palavras do esperado presentes
(normalizadas: minúsculas, sem pontuação) no texto transcrito.
"""
import os
import re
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
import time
from importlib import metadata

sys.path.insert(0, BASE)
import adapter

WAV = os.path.join(BASE, "teste-fala.wav")
ESPERADO = open(os.path.join(BASE, "esperado.txt"), encoding="utf-8").read().strip()
TOLERANCIA_PALAVRAS = 0.70

resultados = []


def check(nome, fn):
    t0 = time.monotonic()
    try:
        detalhe = fn() or ""
        resultados.append(("PASS", nome, detalhe))
        print(f"PASS  {nome}  [{time.monotonic()-t0:.2f}s] {detalhe}")
    except Exception as exc:
        resultados.append(("FAIL", nome, f"{type(exc).__name__}: {exc}"))
        print(f"FAIL  {nome}  [{time.monotonic()-t0:.2f}s] {type(exc).__name__}: {exc}")


def palavras(texto):
    return re.findall(r"[a-zà-ÿ0-9]+", texto.lower())


def recall(esperado, obtido):
    esp, obt = palavras(esperado), set(palavras(obtido))
    return sum(1 for p in esp if p in obt) / len(esp), len(esp)


def espera_erro(tipo, fn):
    try:
        fn()
    except tipo as exc:
        return f"{tipo.__name__}({exc.code}): {exc}"
    raise AssertionError(f"esperava {tipo.__name__}, nenhum erro levantado")


estado = {}


def t_versao_fw():
    v = metadata.version("faster-whisper")
    assert v == "1.2.1", v
    return f"faster-whisper=={v}"


def t_versao_av():
    v = metadata.version("av")
    assert v == "16.0.1", f"av=={v} — PIN OBRIGATÓRIO av==16.0.1 violado"
    return f"av=={v} (pin obrigatório)"


def t_contrato():
    with open(os.path.join(BASE, "contract.json"), encoding="utf-8") as fh:
        contrato = json.load(fh)
    assert contrato == adapter.CONTRACT, "contract.json diverge de adapter.CONTRACT"
    assert contrato["tool_id"] == "faster-whisper"
    assert contrato["dependencias"]["pin_obrigatorio"] == "av==16.0.1"
    assert contrato["custo"]["valor"] == 0
    return "contract.json == CONTRACT, pin av==16.0.1 destacado, custo 0"


def t_funcional():
    r = adapter.transcribe(WAV)  # language=None: detecção automática, tiny
    estado["r"] = r
    rec, n = recall(ESPERADO, r["texto"])
    estado["recall"] = rec
    assert rec >= TOLERANCIA_PALAVRAS, f"recall {rec:.1%} < {TOLERANCIA_PALAVRAS:.0%}: {r['texto']!r}"
    return (f"recall {rec:.1%} de {n} palavras (tolerância >={TOLERANCIA_PALAVRAS:.0%}); "
            f"texto={r['texto']!r}; audio={r['duracao_audio_s']}s proc={r['tempo_processamento_s']}s")


def t_timestamps():
    segs = estado["r"]["segmentos"]
    assert segs, "sem segmentos"
    for s in segs:
        assert 0 <= s["inicio_s"] < s["fim_s"], s
    inicios = [s["inicio_s"] for s in segs]
    assert inicios == sorted(inicios), inicios
    return f"{len(segs)} segmento(s) ordenados: {segs}"


def t_idioma():
    r = estado["r"]
    assert r["idioma_detectado"] == "en", r["idioma_detectado"]
    return f"idioma_detectado={r['idioma_detectado']} prob={r['probabilidade_idioma']}"


def t_invalido():
    lixo = os.path.join(BASE, "_lixo.wav")
    with open(lixo, "wb") as fh:
        fh.write(b"isto nao e audio, e texto puro disfarcado de wav")
    try:
        return espera_erro(adapter.UnsupportedFormatError, lambda: adapter.transcribe(lixo))
    finally:
        os.remove(lixo)


def t_inexistente():
    return espera_erro(adapter.InvalidInputError,
                       lambda: adapter.transcribe(os.path.join(BASE, "nao-existe.wav")))


def t_limite_duracao():
    return espera_erro(adapter.DurationLimitError,
                       lambda: adapter.transcribe(WAV, max_duration_s=1.0))


def t_timeout():
    return espera_erro(adapter.TimeoutAdapterError,
                       lambda: adapter.transcribe(WAV, timeout_s=0.01))


def t_recuperacao():
    r = adapter.transcribe(WAV, language="en")
    rec, _ = recall(ESPERADO, r["texto"])
    assert r["texto"] and rec >= TOLERANCIA_PALAVRAS, r["texto"]
    return f"transcreveu após falhas anteriores; recall {rec:.1%}; proc={r['tempo_processamento_s']}s"


def t_uri():
    return espera_erro(adapter.SecurityError,
                       lambda: adapter.transcribe("https://exemplo.com/audio.wav"))


def t_traversal():
    return espera_erro(adapter.SecurityError,
                       lambda: adapter.transcribe("../faster-whisper/teste-fala.wav"))


def main():
    print(f"python={sys.version.split()[0]} executável={sys.executable}")
    print(f"esperado={ESPERADO!r}")
    check("versao faster-whisper==1.2.1", t_versao_fw)
    check("versao av==16.0.1 (pin obrigatorio)", t_versao_av)
    check("contract.json consistente + custo 0", t_contrato)
    check("funcional tiny no WAV sintetico", t_funcional)
    check("timestamps presentes e ordenados", t_timestamps)
    check("idioma detectado reportado", t_idioma)
    check("arquivo invalido/incompativel tratado", t_invalido)
    check("arquivo inexistente tratado", t_inexistente)
    check("limite de duracao recusado", t_limite_duracao)
    check("timeout mecanismo (cooperativo)", t_timeout)
    check("recuperacao apos falha", t_recuperacao)
    check("seguranca: URI recusada", t_uri)
    check("seguranca: traversal recusado", t_traversal)
    # PT-BR: NOT RUN honesto — sem TTS PT-BR local (flite só tem vozes EN:
    # awb/kal/kal16/rms/slt; sem espeak/espeak-ng/festival/flite/piper).
    motivo = ("sem TTS PT-BR local: ffmpeg flite só tem vozes EN "
              "(awb, kal, kal16, rms, slt); espeak/espeak-ng/festival/piper ausentes")
    resultados.append(("NOT RUN", "transcricao PT-BR", motivo))
    print(f"NOT RUN  transcricao PT-BR  {motivo}")
    p = sum(1 for s, *_ in resultados if s == "PASS")
    f = sum(1 for s, *_ in resultados if s == "FAIL")
    n = sum(1 for s, *_ in resultados if s == "NOT RUN")
    print(f"\nRESUMO: PASS={p} FAIL={f} NOT RUN={n} TOTAL={len(resultados)}")
    return 0 if f == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
