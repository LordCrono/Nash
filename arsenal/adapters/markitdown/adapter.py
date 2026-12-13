"""Adaptador MarkItDown da NASH Ω (integração Top 5, PR #253).

Rota 100% local e R$ 0:
- Somente ``convert_local`` sobre arquivo local já existente.
- Plugins DESLIGADOS (``enable_plugins=False``).
- Extras Azure Document Intelligence / LLM são pagos: NÃO são usados,
  nenhum cliente LLM/Azure é passado ao MarkItDown e nenhuma URI é aceita.
- Allowlist estrita de formatos: html (.html/.htm), docx (.docx), pdf (.pdf).

API pública:
    from adapter import convert, MarkItDownAdapter
    resultado = convert("documento.html")
    # {"markdown": str, "formato": "html", "bytes": int, "duracao_s": float}

    adaptador = MarkItDownAdapter(max_bytes=5 * 1024 * 1024, timeout_s=30.0)
    resultado = adaptador.convert("documento.pdf")
"""

from __future__ import annotations

import os
import re
import signal
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Union

TOOL_ID = "nash.markitdown"
TOOL_NAME = "MarkItDown (adaptador NASH Ω)"
VERSION_PINNED = "0.1.10"
CAPABILITIES = ["html", "docx", "pdf"]

# Extensão (minúscula, com ponto) -> formato do contrato.
EXTENSION_TO_FORMAT = {
    ".html": "html",
    ".htm": "html",
    ".docx": "docx",
    ".pdf": "pdf",
}

DEFAULT_MAX_BYTES = 10 * 1024 * 1024  # 10 MiB
DEFAULT_TIMEOUT_S = 30.0

# Qualquer esquema de URI (http:, https:, file:, data:, ftp:, ...) é recusado:
# este adaptador só lê arquivo local. Um caminho POSIX comum não casa aqui
# porque exige ":" logo após o esquema, antes de qualquer "/".
_URI_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.\-]*:")


# --------------------------------------------------------------------------
# Erros tipados
# --------------------------------------------------------------------------
class AdapterError(Exception):
    """Base de todos os erros do adaptador. ``code`` é estável p/ o contrato."""

    code = "adapter_error"


class InvalidFileError(AdapterError):
    """Arquivo inexistente, não-regular, vazio ou ilegível/corrompido."""

    code = "invalid_file"


class UnsupportedFormatError(AdapterError):
    """Extensão fora da allowlist [html, docx, pdf]."""

    code = "unsupported_format"


class LimitExceededError(AdapterError):
    """Arquivo maior que o limite configurado (max_bytes)."""

    code = "limit_exceeded"


class ConversionTimeoutError(AdapterError):
    """Conversão excedeu o timeout configurado."""

    code = "timeout"


class SecurityError(AdapterError):
    """URI, path traversal ou caminho fora do diretório-base configurado."""

    code = "security_refused"


# --------------------------------------------------------------------------
# Configuração
# --------------------------------------------------------------------------
@dataclass(frozen=True)
class AdapterConfig:
    max_bytes: int = DEFAULT_MAX_BYTES
    timeout_s: Optional[float] = DEFAULT_TIMEOUT_S
    # Se definido, o caminho resolvido precisa estar dentro deste diretório.
    base_dir: Optional[Union[str, Path]] = None

    def __post_init__(self) -> None:
        if self.max_bytes <= 0:
            raise ValueError("max_bytes deve ser > 0")
        if self.timeout_s is not None and self.timeout_s <= 0:
            raise ValueError("timeout_s deve ser > 0 ou None")


def installed_version() -> str:
    """Versão realmente instalada do pacote markitdown (metadata)."""
    from importlib.metadata import version

    return version("markitdown")


# --------------------------------------------------------------------------
# Adaptador
# --------------------------------------------------------------------------
class MarkItDownAdapter:
    def __init__(
        self,
        max_bytes: int = DEFAULT_MAX_BYTES,
        timeout_s: Optional[float] = DEFAULT_TIMEOUT_S,
        base_dir: Optional[Union[str, Path]] = None,
    ) -> None:
        self.config = AdapterConfig(
            max_bytes=max_bytes, timeout_s=timeout_s, base_dir=base_dir
        )

    # -- validação ---------------------------------------------------------
    def _validate_path(self, path: Union[str, Path]) -> tuple[Path, str, int]:
        raw = os.fspath(path)
        if not isinstance(raw, str) or not raw.strip():
            raise InvalidFileError("caminho vazio ou inválido")
        if _URI_RE.match(raw.strip()):
            raise SecurityError(f"URI recusada (só arquivo local): {raw!r}")
        # Traversal explícito: qualquer componente ".." é recusado, mesmo que
        # o destino final existisse. Quem chama passa caminho direto/limpo.
        parts = Path(raw).parts
        if ".." in parts:
            raise SecurityError(f"path traversal recusado: {raw!r}")

        candidate = Path(raw)
        if self.config.base_dir is not None:
            base = Path(self.config.base_dir).expanduser().resolve()
            resolved = (base / candidate).resolve() if not candidate.is_absolute() \
                else candidate.resolve()
            if resolved != base and base not in resolved.parents:
                raise SecurityError(
                    f"caminho fora do diretório-base permitido: {raw!r}"
                )
        else:
            resolved = candidate.expanduser().resolve()

        suffix = resolved.suffix.lower()
        formato = EXTENSION_TO_FORMAT.get(suffix)
        if formato is None:
            raise UnsupportedFormatError(
                f"formato não suportado: {suffix or '(sem extensão)'} "
                f"(allowlist: {sorted(EXTENSION_TO_FORMAT)})"
            )
        if not resolved.exists():
            raise InvalidFileError(f"arquivo não existe: {raw!r}")
        if not resolved.is_file():
            raise InvalidFileError(f"não é um arquivo regular: {raw!r}")
        size = resolved.stat().st_size
        if size == 0:
            raise InvalidFileError(f"arquivo vazio: {raw!r}")
        if size > self.config.max_bytes:
            raise LimitExceededError(
                f"arquivo de {size} bytes excede o limite de "
                f"{self.config.max_bytes} bytes"
            )
        self._validate_signature(resolved, formato)
        return resolved, formato, size

    @staticmethod
    def _validate_signature(resolved: Path, formato: str) -> None:
        """Confere a assinatura do conteúdo contra a extensão declarada.

        Sem isto, um arquivo de texto renomeado p/ .docx/.pdf cai no
        conversor genérico do MarkItDown e "converte" lixo como se fosse
        válido (observado em teste real, 2026-12-13).
        """
        with resolved.open("rb") as fh:
            head = fh.read(4096)
            fh.seek(0, os.SEEK_END)
            tail_size = min(fh.tell(), 2048)
            fh.seek(-tail_size, os.SEEK_END)
            tail = fh.read()
        if formato == "pdf" and (
            not head.startswith(b"%PDF-") or b"%%EOF" not in tail
        ):
            raise InvalidFileError(
                f"assinatura inválida p/ PDF (sem cabeçalho %PDF- ou sem "
                f"%%EOF no fim): {resolved.name!r}"
            )
        if formato == "docx":
            if not zipfile.is_zipfile(resolved):
                raise InvalidFileError(
                    f"assinatura inválida p/ DOCX (não é ZIP/OOXML): "
                    f"{resolved.name!r}"
                )
            with zipfile.ZipFile(resolved) as zf:
                if "word/document.xml" not in zf.namelist():
                    raise InvalidFileError(
                        f"DOCX sem word/document.xml: {resolved.name!r}"
                    )
        if formato == "html" and b"<" not in head:
            raise InvalidFileError(
                f"assinatura inválida p/ HTML (sem marcação): "
                f"{resolved.name!r}"
            )

    # -- conversão ---------------------------------------------------------
    def _convert_once(self, resolved: Path) -> str:
        # Import tardio: validações de segurança/limite não pagam o custo de
        # importar o MarkItDown (magika/onnxruntime) nem dependem dele.
        from markitdown import MarkItDown

        # enable_plugins=False e NENHUM cliente LLM/Azure: rota local R$ 0.
        converter = MarkItDown(enable_plugins=False)
        result = converter.convert_local(str(resolved))
        markdown = getattr(result, "markdown", None)
        if markdown is None:
            markdown = getattr(result, "text_content", "")
        return markdown or ""

    def _convert_with_timeout(self, resolved: Path) -> str:
        timeout = self.config.timeout_s
        if timeout is None:
            return self._convert_once(resolved)

        # Rota preferida (Unix, thread principal): SIGALRM interrompe de fato
        # a conversão em andamento.
        if (
            threading.current_thread() is threading.main_thread()
            and hasattr(signal, "setitimer")
            and hasattr(signal, "SIGALRM")
        ):
            def _handler(signum, frame):  # noqa: ANN001
                raise ConversionTimeoutError(
                    f"conversão excedeu o timeout de {timeout}s"
                )

            previous = signal.signal(signal.SIGALRM, _handler)
            signal.setitimer(signal.ITIMER_REAL, timeout)
            try:
                return self._convert_once(resolved)
            finally:
                signal.setitimer(signal.ITIMER_REAL, 0)
                signal.signal(signal.SIGALRM, previous)

        # Fora da thread principal: executor com espera limitada. Limitação
        # honesta: a thread trabalhadora não pode ser morta; ela pode seguir
        # em segundo plano até terminar, mas quem chama recebe o timeout.
        executor = ThreadPoolExecutor(max_workers=1)
        future = executor.submit(self._convert_once, resolved)
        try:
            return future.result(timeout=timeout)
        except FuturesTimeoutError as exc:
            raise ConversionTimeoutError(
                f"conversão excedeu o timeout de {timeout}s"
            ) from exc
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    def convert(self, path: Union[str, Path]) -> dict[str, Any]:
        """Converte um arquivo local html/docx/pdf para Markdown.

        Retorna {"markdown", "formato", "bytes", "duracao_s"}.
        Levanta erro tipado (subclasse de AdapterError) em qualquer recusa.
        """
        resolved, formato, size = self._validate_path(path)
        start = time.perf_counter()
        try:
            markdown = self._convert_with_timeout(resolved)
        except ConversionTimeoutError:
            raise
        except AdapterError:
            raise
        except Exception as exc:  # arquivo corrompido/ilegível etc.
            raise InvalidFileError(
                f"falha ao converter {resolved.name!r} ({formato}): "
                f"{type(exc).__name__}: {exc}"
            ) from exc
        duracao = time.perf_counter() - start
        if not markdown.strip():
            # Ex.: PDF/DOCX corrompido do qual nada se extrai. Um documento
            # válido mas sem texto extraível também cai aqui (declarado).
            raise InvalidFileError(
                f"nenhum texto extraível de {resolved.name!r} ({formato})"
            )
        return {
            "markdown": markdown,
            "formato": formato,
            "bytes": size,
            "duracao_s": round(duracao, 6),
        }


def convert(
    path: Union[str, Path],
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    timeout_s: Optional[float] = DEFAULT_TIMEOUT_S,
    base_dir: Optional[Union[str, Path]] = None,
) -> dict[str, Any]:
    """Atalho funcional com a mesma validação do adaptador."""
    return MarkItDownAdapter(
        max_bytes=max_bytes, timeout_s=timeout_s, base_dir=base_dir
    ).convert(path)


# --------------------------------------------------------------------------
# Contrato uniforme
# --------------------------------------------------------------------------
def contract(evidence: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Contrato uniforme serializável (mesmo conteúdo de contract.json)."""
    return {
        "tool_id": TOOL_ID,
        "nome": TOOL_NAME,
        "versao_fixada": VERSION_PINNED,
        "pacote": "markitdown[pdf,docx]",
        "capacidades": list(CAPABILITIES),
        "extensoes_aceitas": sorted(EXTENSION_TO_FORMAT),
        "dependencias": {
            "python": ">=3.10 (testado em 3.12.3)",
            "pacotes": "requirements.txt (versões exatas instaladas)",
            "extras_pagos_desabilitados": [
                "azure-document-intelligence",
                "llm (cliente de modelo de linguagem)",
            ],
            "plugins": "desligados (enable_plugins=False)",
            "rede": "nenhuma em tempo de conversão; só pip install na instalação",
        },
        "requisitos_hardware": {
            "cpu": "qualquer CPU comum (conversão local, sem GPU)",
            "ram": "folgado com 512 MiB livres p/ o processo (magika/onnxruntime)",
            "disco": "venv com dependências ~ algumas centenas de MiB",
            "gpu": "não necessária",
        },
        "limites": {
            "tamanho_maximo_bytes_padrao": DEFAULT_MAX_BYTES,
            "tamanho_maximo_configuravel": "max_bytes no construtor/convert()",
            "timeout_s_padrao": DEFAULT_TIMEOUT_S,
            "timeout_configuravel": "timeout_s no construtor/convert() (None desliga)",
        },
        "entrada": {
            "tipo": "caminho de arquivo local (str ou pathlib.Path)",
            "formatos": list(CAPABILITIES),
            "recusas": [
                "URI de qualquer esquema (http/https/file/data/...)",
                "path traversal (componente '..')",
                "caminho fora de base_dir, quando base_dir é configurado",
                "extensão fora da allowlist",
                "arquivo inexistente, não-regular ou vazio",
                "arquivo acima de max_bytes",
                "assinatura do conteúdo incompatível com a extensão "
                "(PDF sem %PDF-/%%EOF, DOCX sem ZIP/word/document.xml, "
                "HTML sem marcação)",
            ],
        },
        "saida": {
            "tipo": "dict",
            "campos": {
                "markdown": "str — conteúdo convertido em Markdown",
                "formato": "str — 'html' | 'docx' | 'pdf'",
                "bytes": "int — tamanho do arquivo de entrada em bytes",
                "duracao_s": "float — duração da conversão em segundos",
            },
        },
        "timeout": {
            "padrao_s": DEFAULT_TIMEOUT_S,
            "mecanismo": (
                "SIGALRM/setitimer na thread principal (interrompe de fato); "
                "ThreadPoolExecutor com espera limitada fora dela (a thread "
                "trabalhadora não pode ser morta — limitação declarada)"
            ),
        },
        "erros": [
            {"codigo": InvalidFileError.code, "classe": "InvalidFileError",
             "quando": "arquivo inválido: inexistente, vazio, corrompido/ilegível"},
            {"codigo": UnsupportedFormatError.code,
             "classe": "UnsupportedFormatError",
             "quando": "formato fora da allowlist [html, docx, pdf]"},
            {"codigo": LimitExceededError.code, "classe": "LimitExceededError",
             "quando": "arquivo maior que max_bytes"},
            {"codigo": ConversionTimeoutError.code,
             "classe": "ConversionTimeoutError",
             "quando": "conversão excedeu timeout_s"},
            {"codigo": SecurityError.code, "classe": "SecurityError",
             "quando": "URI, traversal ou fora de base_dir"},
        ],
        "custo_estimado": {
            "valor": 0,
            "moeda": "BRL",
            "observacao": "R$ 0: conversão local, sem Azure/LLM, sem rede",
        },
        "evidencias": evidence or {
            "validacao_previa": (
                "MarkItDown 0.1.10 APPROVED: HTML/DOCX/PDF sintéticos, "
                "11/11 marcadores (validação anterior à integração)"
            ),
            "testes_locais": "ver RELATORIO.md e saída de test_adapter.py",
        },
    }


__all__ = [
    "TOOL_ID",
    "TOOL_NAME",
    "VERSION_PINNED",
    "CAPABILITIES",
    "EXTENSION_TO_FORMAT",
    "DEFAULT_MAX_BYTES",
    "DEFAULT_TIMEOUT_S",
    "AdapterConfig",
    "AdapterError",
    "InvalidFileError",
    "UnsupportedFormatError",
    "LimitExceededError",
    "ConversionTimeoutError",
    "SecurityError",
    "MarkItDownAdapter",
    "convert",
    "contract",
    "installed_version",
]
