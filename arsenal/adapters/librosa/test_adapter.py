#!/usr/bin/env python3
"""Testes do adaptador librosa — executável com `python3 test_adapter.py`.

Se o python3 do sistema não tiver librosa, re-executa com ./venv/bin/python
(venv próprio do diretório). PASS/FAIL contados; exit 0 só se tudo PASS.
Só áudio sintético local; R$ 0; sem rede.
"""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
try:
    import librosa  # noqa: F401
except Exception:
    _venv_py = os.path.join(_HERE, "venv", "bin", "python")
    if os.path.isfile(_venv_py) and not os.environ.get("_LIBROSA_TEST_REEXEC"):
        os.environ["_LIBROSA_TEST_REEXEC"] = "1"
        os.execv(_venv_py, [_venv_py, os.path.abspath(__file__)] + sys.argv[1:])
    print("FAIL bootstrap: librosa ausente e venv/bin/python não encontrado")
    raise SystemExit(1)

import hashlib
import json
import math
import tempfile
import time

sys.path.insert(0, _HERE)
import adapter  # noqa: E402

LOOP = os.path.join(_HERE, "sintetico_120bpm_16s_22050hz.wav")
TOM = os.path.join(_HERE, "tom_440hz_4s_22050hz.wav")

_results = []


def check(name, ok, detail=""):
    _results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'} {name}" + (f" — {detail}" if detail else ""))


def expect_error(name, exc_type, fn):
    try:
        fn()
    except exc_type as exc:
        check(name, True, f"{type(exc).__name__} code={exc.code}: {exc}")
        return exc
    except Exception as exc:
        check(name, False, f"erro errado {type(exc).__name__}: {exc}")
        return None
    check(name, False, "nenhum erro levantado")
    return None


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    t_start = time.monotonic()
    hash_loop_antes, hash_tom_antes = sha256(LOOP), sha256(TOM)
    stat_loop_antes = os.stat(LOOP)

    # 1. versão fixada confere com a instalada
    check("versao_fixada_confere",
          adapter.VERSION_PINNED == "1.0.1" and adapter.installed_version() == "1.0.1",
          f"fixada={adapter.VERSION_PINNED} instalada={adapter.installed_version()}")

    # 2. contract.json == contrato do adapter, custo 0, restrições explícitas
    with open(os.path.join(_HERE, "contract.json"), encoding="utf-8") as f:
        contract_file = json.load(f)
    restr = " ".join(contract_file.get("restricoes_musicais", []))
    check("contract_json_consistente",
          contract_file == adapter.get_contract()
          and contract_file["tool_id"] == "librosa"
          and contract_file["versao_fixada"] == "1.0.1"
          and contract_file["custo_brl"] == 0.0
          and "NUNCA alterar" in restr and "ESTIMATIVA" in restr
          and "oitava" in restr,
          f"custo_brl={contract_file['custo_brl']} restricoes={len(contract_file['restricoes_musicais'])}")

    # 3-5. funcional loop 120 BPM / 16 s (tolerância declarada ±5 BPM)
    t0 = time.monotonic()
    loop = adapter.analyze(LOOP)
    t_loop_frio = time.monotonic() - t0
    check("loop_duracao_exata", abs(loop["duracao_s"] - 16.0) <= 0.05,
          f"conhecido=16.0 medido={loop['duracao_s']}")
    check("loop_bpm_120_tol5", abs(loop["bpm_estimado"] - 120.0) <= 5.0,
          f"conhecido=120 medido={loop['bpm_estimado']:.2f} erro={loop['bpm_estimado']-120:+.2f} "
          f"beats={loop['beats_detectados']} tempo_frio={t_loop_frio:.2f}s")
    check("loop_bpm_estimativa_declarada",
          loop["bpm_eh_estimativa"] is True and "beat_track" in loop["bpm_metodo"]
          and "oitava" in loop["bpm_incerteza"] and "ESTIMATIVA" in loop["bpm_incerteza"],
          loop["bpm_metodo"])

    # 6-8. funcional tom 440 Hz / 4 s (tolerância ±2 Hz)
    tom = adapter.analyze(TOM)
    check("tom_duracao_exata", abs(tom["duracao_s"] - 4.0) <= 0.05,
          f"conhecido=4.0 medido={tom['duracao_s']}")
    check("tom_frequencia_440_tol2", abs(tom["frequencia_fundamental_hz"] - 440.0) <= 2.0,
          f"conhecido=440 medido={tom['frequencia_fundamental_hz']:.2f} "
          f"erro={tom['frequencia_fundamental_hz']-440:+.2f} metodo={tom['frequencia_metodo'][:40]}...")
    check("tom_tonalidade_estimada_A",
          tom["tonalidade_estimada"].startswith("A ")
          and tom["tonalidade_eh_estimativa"] is True
          and tom["caracteristicas_espectrais"]["chroma_classe_max"] == "A",
          f"tonalidade={tom['tonalidade_estimada']} corr={tom['tonalidade_correlacao']:.3f} "
          f"chroma_max={tom['caracteristicas_espectrais']['chroma_classe_max']}")

    # 9. características espectrais presentes e finitas
    esp = loop["caracteristicas_espectrais"]
    check("caracteristicas_espectrais",
          len(esp["chroma_media_por_classe"]) == 12 and len(esp["mfcc_media_13"]) == 13
          and all(math.isfinite(v) for v in esp["chroma_media_por_classe"] + esp["mfcc_media_13"])
          and esp["centroide_espectral_media_hz"] > 0 and esp["rms_media"] > 0
          and loop["somente_leitura"] is True and loop["custo_brl"] == 0.0,
          f"centroide_media={esp['centroide_espectral_media_hz']:.1f}Hz rms_media={esp['rms_media']:.4f} "
          f"chroma_shape={esp['chroma_shape']} mfcc_shape={esp['mfcc_shape']}")

    with tempfile.TemporaryDirectory(dir=_HERE) as tmp:
        # 10. arquivo inválido: texto renomeado .wav -> erro tipado
        fake = os.path.join(tmp, "falso.wav")
        with open(fake, "w", encoding="utf-8") as f:
            f.write("isto nao e audio, e texto puro renomeado para .wav\n" * 20)
        expect_error("arquivo_invalido_erro_tipado", adapter.InvalidAudioError,
                     lambda: adapter.analyze(fake))

        # 11. formato não suportado + inexistente -> erros tipados
        mp3 = os.path.join(tmp, "x.mp3")
        with open(mp3, "wb") as f:
            f.write(b"\x00" * 100)
        expect_error("formato_nao_suportado", adapter.UnsupportedFormatError,
                     lambda: adapter.analyze(mp3))
        expect_error("arquivo_inexistente", adapter.InputNotFoundError,
                     lambda: adapter.analyze(os.path.join(tmp, "nao_existe.wav")))

    # 12-13. limites recusados (tamanho e duração acima do limite)
    expect_error("limite_tamanho_recusado", adapter.LimitExceededError,
                 lambda: adapter.analyze(LOOP, max_file_bytes=1024))
    expect_error("limite_duracao_recusado", adapter.LimitExceededError,
                 lambda: adapter.analyze(LOOP, max_duration_s=5.0))

    # 14. timeout/interrupção provado (mecanismo, sem matar o processo)
    t0 = time.monotonic()
    expect_error("timeout_mecanismo", adapter.AnalysisTimeoutError,
                 lambda: adapter.analyze(LOOP, timeout_s=0.001))
    check("timeout_nao_trava", time.monotonic() - t0 < 30,
          f"retornou em {time.monotonic()-t0:.2f}s")

    # 15. recuperação após falhas: análise válida volta a funcionar
    tom2 = adapter.analyze(TOM)
    check("recuperacao_apos_falha",
          abs(tom2["frequencia_fundamental_hz"] - 440.0) <= 2.0,
          f"apos invalido/limite/timeout, tom={tom2['frequencia_fundamental_hz']:.2f}Hz")

    # 16-17. segurança: URI e traversal recusados
    expect_error("seguranca_uri_recusada", adapter.InputSecurityError,
                 lambda: adapter.analyze("https://example.com/audio.wav"))
    expect_error("seguranca_file_uri_recusada", adapter.InputSecurityError,
                 lambda: adapter.analyze("file:///etc/passwd.wav"))
    expect_error("seguranca_traversal_recusado", adapter.InputSecurityError,
                 lambda: adapter.analyze("../librosa/sintetico_120bpm_16s_22050hz.wav"))

    # 18. integridade: hash (e tamanho/mtime) do original idênticos antes/depois
    hash_loop_depois, hash_tom_depois = sha256(LOOP), sha256(TOM)
    stat_loop_depois = os.stat(LOOP)
    check("integridade_hash_original",
          hash_loop_antes == hash_loop_depois and hash_tom_antes == hash_tom_depois
          and stat_loop_antes.st_size == stat_loop_depois.st_size
          and stat_loop_antes.st_mtime_ns == stat_loop_depois.st_mtime_ns,
          f"loop sha256={hash_loop_depois[:16]}... tom sha256={hash_tom_depois[:16]}... (inalterados)")

    passed = sum(1 for _, ok, _ in _results if ok)
    failed = len(_results) - passed
    print(f"\nRESUMO: PASS={passed} FAIL={failed} NOT_RUN=0 total={len(_results)} "
          f"tempo_total={time.monotonic()-t_start:.2f}s")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
