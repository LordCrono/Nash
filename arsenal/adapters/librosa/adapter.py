#!/usr/bin/env python3
"""Adaptador librosa da NASH Ω (integração Top 5, PR #253).

SOMENTE LEITURA / SOMENTE RELATÓRIO.
- Nunca altera o áudio original, timbres, samples, melodia, arranjo ou 808.
- BPM e tonalidade são ESTIMATIVAS (método e incerteza declarados no relatório),
  nunca valores exatos. Erro de oitava de tempo (metade/dobro) é possível.
- Custo R$ 0: biblioteca local, sem rede, sem serviço pago.

API pública:
    analyze(path) -> dict   (relatório JSON-serializável)
    get_contract() -> dict  (contrato uniforme, igual a contract.json)
    CONTRACT                (dict do contrato)

Erros tipados (todos subclasses de AdapterError, com atributo .code):
    InputSecurityError, InputNotFoundError, UnsupportedFormatError,
    InvalidAudioError, LimitExceededError, AnalysisTimeoutError,
    VersionMismatchError, DependencyError
"""
from __future__ import annotations

import math
import os
import signal
import threading
import time

TOOL_ID = "librosa"
TOOL_NAME = "librosa — análise de áudio/MIR (somente leitura)"
VERSION_PINNED = "1.0.1"

# Limites padrão (declarados no contrato; sobrescrevíveis por chamada p/ teste)
MAX_FILE_BYTES = 50 * 1024 * 1024      # 50 MiB
MAX_DURATION_S = 600.0                 # 10 min
DEFAULT_TIMEOUT_S = 120.0
TARGET_SR_HZ = 22050
SUPPORTED_EXTENSIONS = (".wav",)       # só WAV foi validado; resto = recusado

CONTRACT = {
    "tool_id": TOOL_ID,
    "nome": TOOL_NAME,
    "versao_fixada": VERSION_PINNED,
    "versao_pacote": "librosa==1.0.1",
    "licenca": "ISC",
    "custo_brl": 0.0,
    "custo": "R$ 0 — biblioteca local gratuita, sem rede, sem créditos, sem cartão",
    "capacidades": [
        "duracao_s exata (frames/samplerate do arquivo)",
        "bpm_estimado via librosa.beat.beat_track (ESTIMATIVA, erro de oitava possível)",
        "tonalidade_estimada via chroma CQT + perfis Krumhansl-Schmuckler (ESTIMATIVA)",
        "frequencia_fundamental_hz via YIN (mediana; ESTIMATIVA, válido p/ som afinado monofônico)",
        "características espectrais: centroide, RMS, ZCR, pico, chroma (12), MFCC (13)",
        "somente leitura: nenhum byte do arquivo de entrada é escrito",
    ],
    "dependencias": {
        "python": ">=3.12",
        "diretas": [
            "librosa==1.0.1", "numba>=0.61", "numpy>=2.1", "scipy>=1.15",
            "scikit-learn>=1.6", "joblib>=1.2", "decorator>=5.2.1",
            "soundfile>=0.12.1", "pooch>=1.7", "soxr>=1.0",
            "lazy_loader>=0.3", "msgpack>=1.0.5",
        ],
        "nota": "versões exatas instaladas em requirements.txt (pip freeze do venv)",
    },
    "hardware": {
        "cpu": "obrigatória (CPU-only; GPU não usada nem necessária)",
        "gpu": "não usada",
        "ram": "deps científicas + JIT numba; venv ~500 MB em disco (medido na validação)",
        "rede": "nenhuma em runtime (só pip install na instalação)",
        "jit": "1ª chamada de cada função paga compilação numba (frio ~22 s no sintético "
               "de 16 s; quente ~0,043 s no beat_track) — job efêmero paga o frio toda vez",
    },
    "limites": {
        "max_file_bytes": MAX_FILE_BYTES,
        "max_duracao_s": MAX_DURATION_S,
        "timeout_padrao_s": DEFAULT_TIMEOUT_S,
        "sample_rate_alvo_hz": TARGET_SR_HZ,
        "canais": "convertido para mono na análise (arquivo original intacto)",
    },
    "entrada": {
        "tipo": "caminho local para arquivo .wav (único formato validado)",
        "recusado": [
            "URI/URL (http://, https://, file://, ftp://, data:, qualquer '://')",
            "path traversal (componente '..' no caminho)",
            "extensão diferente de .wav",
            "arquivo acima de max_file_bytes ou max_duracao_s",
        ],
    },
    "saida": {
        "tipo": "dict JSON-serializável (relatório)",
        "campos": [
            "tool_id", "tool_version", "arquivo", "duracao_s", "sample_rate_hz",
            "samples", "bpm_estimado", "bpm_metodo", "bpm_incerteza",
            "tonalidade_estimada", "tonalidade_metodo", "tonalidade_incerteza",
            "frequencia_fundamental_hz", "frequencia_metodo",
            "caracteristicas_espectrais", "somente_leitura", "custo_brl",
            "tempo_analise_s",
        ],
    },
    "timeout": {
        "padrao_s": DEFAULT_TIMEOUT_S,
        "mecanismo": "deadline com checkpoints entre estágios + SIGALRM (thread principal); "
                     "estouro levanta AnalysisTimeoutError, sem matar o processo",
    },
    "erros_tipados": [
        "InputSecurityError", "InputNotFoundError", "UnsupportedFormatError",
        "InvalidAudioError", "LimitExceededError", "AnalysisTimeoutError",
        "VersionMismatchError", "DependencyError",
    ],
    "restricoes_musicais": [
        "NUNCA alterar o áudio original, timbres, samples, melodia, arranjo ou 808 — só relatórios",
        "somente leitura: o adaptador não escreve no arquivo de entrada (hash provado em teste)",
        "BPM é ESTIMATIVA: declarar método e incerteza, nunca afirmar exato; erro de oitava (metade/dobro) possível",
        "tonalidade é ESTIMATIVA: declarar método e incerteza, nunca afirmar exata",
        "frequência fundamental é ESTIMATIVA (YIN); só faz sentido em som afinado monofônico",
        "nenhuma censura/corte de conteúdo: análise não modifica nem julga o áudio",
        "R$ 0 permanente: nenhum serviço pago, crédito ou cartão",
    ],
}


def get_contract() -> dict:
    """Contrato uniforme serializável (idêntico a contract.json)."""
    import copy
    return copy.deepcopy(CONTRACT)


# ---------------------------------------------------------------- erros tipados
class AdapterError(Exception):
    code = "adapter_error"


class InputSecurityError(AdapterError):
    code = "input_security"


class InputNotFoundError(AdapterError):
    code = "input_not_found"


class UnsupportedFormatError(AdapterError):
    code = "unsupported_format"


class InvalidAudioError(AdapterError):
    code = "invalid_audio"


class LimitExceededError(AdapterError):
    code = "limit_exceeded"


class AnalysisTimeoutError(AdapterError):
    code = "analysis_timeout"


class VersionMismatchError(AdapterError):
    code = "version_mismatch"


class DependencyError(AdapterError):
    code = "dependency_error"


# ---------------------------------------------------------------- segurança
_URI_SCHEMES = ("http:", "https:", "file:", "ftp:", "data:", "s3:", "gs:")


def _validate_path(path) -> str:
    if not isinstance(path, (str, os.PathLike)):
        raise InputSecurityError(f"caminho deve ser str/PathLike, veio {type(path).__name__}")
    p = os.fspath(path)
    if not p or "\x00" in p:
        raise InputSecurityError("caminho vazio ou com byte nulo recusado")
    low = p.strip().lower()
    if "://" in low or low.startswith(_URI_SCHEMES):
        raise InputSecurityError(f"URI/URL recusada (só caminho local): {p!r}")
    parts = p.replace("\\", "/").split("/")
    if ".." in parts:
        raise InputSecurityError(f"path traversal ('..') recusado: {p!r}")
    ext = os.path.splitext(p)[1].lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise UnsupportedFormatError(
            f"extensão {ext or '(sem extensão)'} não suportada; validado apenas {SUPPORTED_EXTENSIONS}")
    if not os.path.isfile(p):
        raise InputNotFoundError(f"arquivo não encontrado: {p!r}")
    return p


def _check_deadline(deadline: float, timeout_s: float) -> None:
    if time.monotonic() > deadline:
        raise AnalysisTimeoutError(f"análise excedeu o timeout de {timeout_s} s")


# Perfis Krumhansl-Schmuckler (maior/menor), índice 0 = tônica
_KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
_KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def _estimate_key(chroma_mean):
    """Tonalidade estimada por correlação chroma x perfis KS. Retorna (nome, corr)."""
    import numpy as np
    x = np.asarray(chroma_mean, dtype=float)
    if x.std() == 0 or not np.all(np.isfinite(x)):
        return "indeterminada", 0.0
    best = (None, -2.0)
    for mode, profile in (("maior", _KS_MAJOR), ("menor", _KS_MINOR)):
        prof = np.asarray(profile, dtype=float)
        for tonic in range(12):
            rotated = np.roll(prof, tonic)  # perfil alinhado à tônica
            corr = float(np.corrcoef(x, rotated)[0, 1])
            if corr > best[1]:
                best = (f"{_NOTE_NAMES[tonic]} {mode}", corr)
    return best


def installed_version() -> str:
    try:
        import librosa
    except Exception as exc:  # pragma: no cover
        raise DependencyError(f"librosa não importável: {exc}") from exc
    return str(librosa.__version__)


def analyze(path, *, timeout_s: float = DEFAULT_TIMEOUT_S,
            max_file_bytes: int = MAX_FILE_BYTES,
            max_duration_s: float = MAX_DURATION_S) -> dict:
    """Analisa um .wav local SOMENTE LEITURA e devolve o relatório.

    Nunca escreve no arquivo de entrada. BPM/tonalidade/F0 são estimativas
    com método e incerteza declarados. Levanta erro tipado em qualquer recusa.
    """
    t0 = time.monotonic()
    deadline = t0 + float(timeout_s)
    p = _validate_path(path)

    size = os.path.getsize(p)
    if size > int(max_file_bytes):
        raise LimitExceededError(
            f"arquivo de {size} bytes acima do limite de {max_file_bytes} bytes")
    if size == 0:
        raise InvalidAudioError("arquivo vazio (0 bytes)")

    try:
        import librosa
        import numpy as np
        import soundfile as sf
    except Exception as exc:
        raise DependencyError(f"dependência não importável: {exc}") from exc

    version = str(librosa.__version__)
    if version != VERSION_PINNED:
        raise VersionMismatchError(
            f"librosa {version} instalado != versão fixada {VERSION_PINNED}")

    # Duração/limite ANTES da decodificação completa (header via soundfile)
    try:
        info = sf.info(p)
    except Exception as exc:
        raise InvalidAudioError(f"não é áudio WAV válido: {exc}") from exc
    if info.samplerate <= 0 or info.frames <= 0:
        raise InvalidAudioError("WAV sem frames/samplerate válido")
    duracao_header_s = info.frames / float(info.samplerate)
    if duracao_header_s > float(max_duration_s):
        raise LimitExceededError(
            f"duração {duracao_header_s:.3f} s acima do limite de {max_duration_s} s")
    _check_deadline(deadline, timeout_s)

    # Interrupção por SIGALRM quando na thread principal (checkpoint é o piso)
    use_alarm = (
        hasattr(signal, "SIGALRM") and hasattr(signal, "setitimer")
        and threading.current_thread() is threading.main_thread()
        and timeout_s is not None and float(timeout_s) > 0
    )
    old_handler = None
    if use_alarm:
        def _on_alarm(signum, frame):
            raise AnalysisTimeoutError(f"análise excedeu o timeout de {timeout_s} s")
        old_handler = signal.signal(signal.SIGALRM, _on_alarm)
        signal.setitimer(signal.ITIMER_REAL, max(0.001, deadline - time.monotonic()))

    try:
        try:
            y, sr = librosa.load(p, sr=TARGET_SR_HZ, mono=True)
        except AnalysisTimeoutError:
            raise
        except Exception as exc:
            raise InvalidAudioError(f"falha ao decodificar áudio: {exc}") from exc
        _check_deadline(deadline, timeout_s)
        if y is None or len(y) == 0:
            raise InvalidAudioError("áudio decodificado vazio")
        duracao_s = float(len(y) / sr)

        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        bpm = float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 0.0
        beat_times = librosa.frames_to_time(beat_frames, sr=sr)
        _check_deadline(deadline, timeout_s)

        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        chroma_mean = chroma.mean(axis=1)
        tonalidade, key_corr = _estimate_key(chroma_mean)
        _check_deadline(deadline, timeout_s)

        mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
        centroide = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
        rms = librosa.feature.rms(y=y)[0]
        zcr = librosa.feature.zero_crossing_rate(y=y)[0]
        _check_deadline(deadline, timeout_s)

        f0 = librosa.yin(y, fmin=50.0, fmax=1000.0, sr=sr)
        f0_finite = f0[np.isfinite(f0)] if np.size(f0) else np.array([])
        frequencia_hz = float(np.median(f0_finite)) if f0_finite.size else 0.0
        _check_deadline(deadline, timeout_s)
    finally:
        if use_alarm:
            signal.setitimer(signal.ITIMER_REAL, 0)
            signal.signal(signal.SIGALRM, old_handler)

    def _finite(v: float) -> float:
        v = float(v)
        return v if math.isfinite(v) else 0.0

    return {
        "tool_id": TOOL_ID,
        "tool_version": version,
        "arquivo": os.path.basename(p),
        "duracao_s": duracao_s,
        "sample_rate_hz": int(sr),
        "samples": int(len(y)),
        "bpm_estimado": _finite(bpm),
        "bpm_metodo": "librosa.beat.beat_track (onset envelope + programação dinâmica)",
        "bpm_incerteza": "ESTIMATIVA, nunca exata: tolerância declarada ±5 BPM no "
                         "sintético de 120 BPM (medido 117,45 na validação); música real "
                         "varia mais e erro de oitava (metade/dobro, ex. 60/240) é possível",
        "bpm_eh_estimativa": True,
        "beats_detectados": int(len(beat_times)),
        "beat_times_s_primeiros_10": [round(float(t), 4) for t in beat_times[:10]],
        "tonalidade_estimada": tonalidade,
        "tonalidade_metodo": "chroma CQT médio (12 classes) x perfis Krumhansl-Schmuckler "
                             "maior/menor (correlação máxima)",
        "tonalidade_incerteza": "ESTIMATIVA, nunca exata: material percussivo/sem altura "
                                "definida gera chroma difuso e tonalidade pouco confiável",
        "tonalidade_eh_estimativa": True,
        "tonalidade_correlacao": _finite(key_corr),
        "frequencia_fundamental_hz": _finite(frequencia_hz),
        "frequencia_metodo": "librosa.yin (fmin=50 Hz, fmax=1000 Hz), mediana dos frames; "
                             "ESTIMATIVA, válido para som afinado monofônico",
        "caracteristicas_espectrais": {
            "centroide_espectral_media_hz": _finite(np.mean(centroide)),
            "centroide_espectral_mediana_hz": _finite(np.median(centroide)),
            "rms_media": _finite(np.mean(rms)),
            "rms_max": _finite(np.max(rms)),
            "zcr_media": _finite(np.mean(zcr)),
            "pico_abs": _finite(np.max(np.abs(y))),
            "chroma_media_por_classe": [round(_finite(v), 6) for v in chroma_mean],
            "chroma_classe_max": _NOTE_NAMES[int(np.argmax(chroma_mean))],
            "chroma_shape": [int(chroma.shape[0]), int(chroma.shape[1])],
            "mfcc_media_13": [round(_finite(v), 4) for v in mfcc.mean(axis=1)],
            "mfcc_shape": [int(mfcc.shape[0]), int(mfcc.shape[1])],
        },
        "somente_leitura": True,
        "custo_brl": 0.0,
        "tempo_analise_s": round(time.monotonic() - t0, 4),
    }


if __name__ == "__main__":
    import json
    import sys
    if len(sys.argv) != 2:
        print("uso: adapter.py <arquivo.wav>", file=sys.stderr)
        raise SystemExit(2)
    print(json.dumps(analyze(sys.argv[1]), ensure_ascii=False, indent=2))
