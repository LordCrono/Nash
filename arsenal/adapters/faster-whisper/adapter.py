#!/usr/bin/env python3
"""Adaptador faster-whisper da NASH Ω (integração Top 5, PR #253).

Contrato uniforme, CPU, R$ 0, áudio local apenas (nenhum áudio enviado a
terceiros; download de modelo do Hugging Face é download, não envio).

PIN OBRIGATÓRIO: av==16.0.1. Com av 19.1.0, transcribe() quebra com
TypeError: open() got an unexpected keyword argument 'metadata_errors'
(faster_whisper/audio.py -> av.open(..., metadata_errors="ignore")).
Não atualizar o av sem revalidar a transcrição ponta a ponta.
"""
import os
import re
import time
import wave
from importlib import metadata

TOOL_ID = "faster-whisper"
TOOL_VERSION = "1.2.1"
PIN_AV = "16.0.1"  # OBRIGATÓRIO — ver docstring do módulo

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_CACHE_DIR = os.path.join(BASE_DIR, "modelos-cache")

CONTRACT = {
    "tool_id": TOOL_ID,
    "versao_fixada": TOOL_VERSION,
    "descricao": "Transcrição de fala local (Whisper via CTranslate2), CPU, multilíngue.",
    "capacidades": [
        "transcricao_audio_local",
        "deteccao_automatica_de_idioma",
        "segmentos_com_timestamps",
        "idioma_forcavel_via_parametro",
    ],
    "dependencias": {
        "faster-whisper": "==1.2.1",
        # PIN OBRIGATÓRIO destacado: av 19.1.0 quebra transcribe()
        # (TypeError metadata_errors). Nunca afrouxar sem revalidar.
        "av": "==16.0.1",
        "pin_obrigatorio": "av==16.0.1",
        "motivo_pin": "av 19.1.0 quebra transcribe(): TypeError: open() got an unexpected keyword argument 'metadata_errors'",
        "transitivas_congeladas_em": "requirements.txt",
    },
    "hardware": {
        "device": "cpu",
        "compute_type": "int8",
        "gpu": "não requerida (não validado neste adaptador)",
        "ram_observada_mb": "~252 (tiny, prova anterior 2026-12-13)",
    },
    "limites": {
        "modelos_permitidos": ["tiny", "base", "small"],
        "modelo_padrao": "tiny",
        "duracao_maxima_s": 600,
        "tamanho_maximo_bytes": 200 * 1024 * 1024,
        "timeout_padrao_s": 300,
        "formatos_aceitos": [".wav", ".mp3", ".flac", ".ogg", ".m4a", ".opus"],
    },
    "entrada": {
        "api": "transcribe(path, language=None, model='tiny', timeout_s=None, max_duration_s=None)",
        "path": "caminho local de arquivo de áudio (URI e traversal são recusados)",
        "language": "código de idioma (ex.: 'pt', 'en') ou None para detecção automática",
    },
    "saida": {
        "texto": "str — transcrição completa",
        "idioma_detectado": "str — código do idioma detectado/usado",
        "probabilidade_idioma": "float 0..1",
        "segmentos": "[{inicio_s, fim_s, texto}] com timestamps ordenados",
        "duracao_audio_s": "float",
        "tempo_processamento_s": "float (inclui carga do modelo na 1ª chamada)",
        "modelo": "str",
    },
    "timeout": {
        "padrao_s": 300,
        "mecanismo": "cooperativo: deadline checado antes e entre segmentos",
        "limitacao": "não interrompe a decodificação nativa no meio de um segmento",
    },
    "erros_tipados": [
        "SecurityError", "InvalidInputError", "UnsupportedFormatError",
        "DurationLimitError", "SizeLimitError", "TimeoutAdapterError",
        "DependencyError", "ModelNotAvailableError", "TranscriptionError",
    ],
    "custo": {"valor": 0, "moeda": "BRL", "observacao": "R$ 0, sem API paga; áudio nunca sai da máquina"},
    "privacidade": "áudio processado localmente; único tráfego possível é download do modelo (Hugging Face Systran/*) quando ausente do cache local",
}


# ---------------------------------------------------------------- erros
class AdapterError(Exception):
    code = "adapter_error"


class SecurityError(AdapterError):
    code = "security_error"


class InvalidInputError(AdapterError):
    code = "invalid_input"


class UnsupportedFormatError(AdapterError):
    code = "unsupported_format"


class DurationLimitError(AdapterError):
    code = "duration_limit"


class SizeLimitError(AdapterError):
    code = "size_limit"


class TimeoutAdapterError(AdapterError):
    code = "timeout"


class DependencyError(AdapterError):
    code = "dependency_error"


class ModelNotAvailableError(AdapterError):
    code = "model_not_available"


class TranscriptionError(AdapterError):
    code = "transcription_error"


# ---------------------------------------------------------------- validação
_URI_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")
_MAGIC = {
    ".wav": lambda h: h[:4] == b"RIFF" and h[8:12] == b"WAVE",
    ".flac": lambda h: h[:4] == b"fLaC",
    ".ogg": lambda h: h[:4] == b"OggS",
    ".opus": lambda h: h[:4] == b"OggS",
    ".mp3": lambda h: h[:3] == b"ID3" or (len(h) > 1 and h[0] == 0xFF and (h[1] & 0xE0) == 0xE0),
    ".m4a": lambda h: h[4:8] == b"ftyp",
}


def check_dependencies():
    """Falha rápido se os pins não conferem (em especial av==16.0.1)."""
    found = {}
    for pkg, expected in (("faster-whisper", TOOL_VERSION), ("av", PIN_AV)):
        try:
            found[pkg] = metadata.version(pkg)
        except metadata.PackageNotFoundError as exc:
            raise DependencyError(f"dependência ausente: {pkg} (esperado {expected})") from exc
        if found[pkg] != expected:
            raise DependencyError(
                f"pin violado: {pkg}=={found[pkg]} instalado, esperado {pkg}=={expected}"
                + (" — av 19.1.0 quebra transcribe() (metadata_errors)" if pkg == "av" else "")
            )
    return found


def _validate_path(path):
    if not isinstance(path, (str, os.PathLike)) or not str(path).strip():
        raise InvalidInputError("path vazio ou inválido")
    raw = str(path)
    if _URI_RE.match(raw) or raw.lower().startswith(("data:", "file:")):
        raise SecurityError(f"URI recusada (só arquivo local): {raw[:80]}")
    if ".." in raw.replace("\\", "/").split("/"):
        raise SecurityError(f"path traversal recusado: {raw[:80]}")
    if not os.path.isfile(raw):
        raise InvalidInputError(f"arquivo não encontrado: {raw}")
    ext = os.path.splitext(raw)[1].lower()
    if ext not in CONTRACT["limites"]["formatos_aceitos"]:
        raise UnsupportedFormatError(f"extensão não aceita: {ext or '(sem extensão)'}")
    size = os.path.getsize(raw)
    if size == 0:
        raise InvalidInputError("arquivo vazio (0 bytes)")
    if size > CONTRACT["limites"]["tamanho_maximo_bytes"]:
        raise SizeLimitError(f"arquivo de {size} bytes acima do limite de {CONTRACT['limites']['tamanho_maximo_bytes']}")
    with open(raw, "rb") as fh:
        head = fh.read(16)
    if not _MAGIC[ext](head):
        raise UnsupportedFormatError(f"conteúdo incompatível com {ext} (magic bytes não conferem)")
    return raw, ext


def _wav_duration_s(path):
    try:
        with wave.open(path, "rb") as wf:
            return wf.getnframes() / float(wf.getframerate())
    except (wave.Error, EOFError) as exc:
        raise UnsupportedFormatError(f"WAV ilegível: {exc}") from exc


# ---------------------------------------------------------------- modelo
_models = {}


def _load_model(model_name):
    if model_name not in CONTRACT["limites"]["modelos_permitidos"]:
        raise InvalidInputError(
            f"modelo não permitido: {model_name} (permitidos: {CONTRACT['limites']['modelos_permitidos']})")
    if model_name in _models:
        return _models[model_name]
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise DependencyError(f"faster_whisper não importável: {exc}") from exc
    local = os.path.join(MODEL_CACHE_DIR, model_name)
    if os.path.isfile(os.path.join(local, "model.bin")):
        source = local  # cache local reutilizado — nenhum download
    else:
        # Download do modelo (Systran/* no Hugging Face). É download, não
        # envio de áudio. Só acontece se o cache local estiver ausente.
        try:
            from faster_whisper.utils import download_model
            source = download_model(model_name, output_dir=local)
        except Exception as exc:
            raise ModelNotAvailableError(f"modelo {model_name} indisponível: {exc}") from exc
    try:
        model = WhisperModel(source, device="cpu", compute_type="int8",
                             cpu_threads=os.cpu_count() or 4)
    except Exception as exc:
        raise ModelNotAvailableError(f"falha ao carregar modelo {model_name}: {exc}") from exc
    _models[model_name] = model
    return model


# ---------------------------------------------------------------- API
def transcribe(path, language=None, model="tiny", timeout_s=None, max_duration_s=None):
    """Transcreve áudio local. Retorna dict do contrato (ver CONTRACT['saida'])."""
    check_dependencies()
    raw, ext = _validate_path(path)
    limite_dur = CONTRACT["limites"]["duracao_maxima_s"] if max_duration_s is None else max_duration_s
    timeout = CONTRACT["limites"]["timeout_padrao_s"] if timeout_s is None else timeout_s
    if ext == ".wav":
        dur = _wav_duration_s(raw)
        if dur > limite_dur:
            raise DurationLimitError(f"duração {dur:.2f}s acima do limite de {limite_dur}s")
    t0 = time.monotonic()
    deadline = t0 + timeout
    whisper = _load_model(model)
    if time.monotonic() > deadline:
        raise TimeoutAdapterError(f"timeout de {timeout}s excedido na carga do modelo")
    try:
        segments, info = whisper.transcribe(raw, language=language, beam_size=5, vad_filter=False)
        if info.duration > limite_dur:
            raise DurationLimitError(f"duração {info.duration:.2f}s acima do limite de {limite_dur}s")
        segmentos = []
        for seg in segments:  # gerador: decodificação acontece aqui
            if time.monotonic() > deadline:
                raise TimeoutAdapterError(
                    f"timeout de {timeout}s excedido durante a transcrição "
                    f"(mecanismo cooperativo entre segmentos)")
            segmentos.append({
                "inicio_s": round(float(seg.start), 3),
                "fim_s": round(float(seg.end), 3),
                "texto": seg.text.strip(),
            })
        if time.monotonic() > deadline:
            raise TimeoutAdapterError(f"timeout de {timeout}s excedido durante a transcrição")
    except (DurationLimitError, TimeoutAdapterError):
        raise
    except Exception as exc:
        raise TranscriptionError(f"falha na transcrição: {type(exc).__name__}: {exc}") from exc
    return {
        "texto": " ".join(s["texto"] for s in segmentos).strip(),
        "idioma_detectado": info.language,
        "probabilidade_idioma": round(float(info.language_probability), 4),
        "segmentos": segmentos,
        "duracao_audio_s": round(float(info.duration), 3),
        "tempo_processamento_s": round(time.monotonic() - t0, 3),
        "modelo": model,
    }
