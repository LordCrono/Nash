"""Testes executáveis do adaptador MarkItDown NASH Ω (sem pytest).

Uso (a partir deste diretório):
    venv/bin/python test_adapter.py
    # ou, com o venv ativado: python3 test_adapter.py

Imprime PASS/FAIL por teste, contagem final e sai com exit code
0 (tudo passou) ou 1 (houve FAIL). Só arquivos sintéticos locais.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Se rodado com o python3 do sistema (sem markitdown), re-executa no venv
# local deste diretório — assim `python3 test_adapter.py` funciona direto.
try:
    import markitdown  # noqa: F401
except ImportError:
    _venv_python = Path(__file__).resolve().parent / "venv" / "bin" / "python"
    if _venv_python.exists() and not os.environ.get("NASH_VENV_REEXEC"):
        os.environ["NASH_VENV_REEXEC"] = "1"
        os.execv(str(_venv_python), [str(_venv_python), *sys.argv])
    raise

from adapter import (  # noqa: E402
    CAPABILITIES,
    TOOL_ID,
    VERSION_PINNED,
    ConversionTimeoutError,
    InvalidFileError,
    LimitExceededError,
    MarkItDownAdapter,
    SecurityError,
    UnsupportedFormatError,
    contract,
    convert,
    installed_version,
)

HERE = Path(__file__).resolve().parent

HTML_MARKERS = ["NASHHTMLTITULO7421", "NASHHTMLPARAGRAFO7421", "NASHHTMLITEM7421"]
DOCX_MARKERS = ["NASHDOCXTITULO8532", "NASHDOCXPARAGRAFO8532", "NASHDOCXITEM8532"]
PDF_MARKERS = ["NASHPDFTITULO9643", "NASHPDFPARAGRAFO9643", "NASHPDFITEM9643"]

RESULTS: list[tuple[str, bool, str, float]] = []


def check(name: str, fn) -> None:
    start = time.perf_counter()
    try:
        detail = fn() or ""
        RESULTS.append((name, True, str(detail), time.perf_counter() - start))
        print(f"PASS {name} ({time.perf_counter() - start:.3f}s) {detail}")
    except Exception as exc:  # noqa: BLE001 - contagem PASS/FAIL é o objetivo
        RESULTS.append((name, False, f"{type(exc).__name__}: {exc}",
                        time.perf_counter() - start))
        print(f"FAIL {name} ({time.perf_counter() - start:.3f}s) "
              f"{type(exc).__name__}: {exc}")


def expect_error(exc_type, fn) -> str:
    try:
        fn()
    except exc_type as exc:
        return f"erro tipado {exc_type.__name__} code={exc.code}: {exc}"
    except Exception as exc:  # noqa: BLE001
        raise AssertionError(
            f"esperava {exc_type.__name__}, veio {type(exc).__name__}: {exc}"
        ) from exc
    raise AssertionError(f"esperava {exc_type.__name__}, mas não houve erro")


def assert_markers(markdown: str, markers: list[str]) -> str:
    found = [m for m in markers if m in markdown]
    assert found == markers, f"marcadores {len(found)}/{len(markers)}: {found}"
    return f"marcadores {len(found)}/{len(markers)}"


# ---------------------------------------------------------------------------
# Geradores sintéticos (sem dependência extra: python-docx/reportlab NÃO
# vêm no extra [pdf,docx] do markitdown 0.1.10 — vem mammoth/pdfplumber)
# ---------------------------------------------------------------------------
def make_html(path: Path) -> Path:
    path.write_text(
        "<!DOCTYPE html><html><head><title>sintetico</title></head><body>"
        f"<h1>{HTML_MARKERS[0]}</h1>"
        f"<p>{HTML_MARKERS[1]} texto sintetico de teste.</p>"
        f"<ul><li>{HTML_MARKERS[2]}</li></ul>"
        "</body></html>",
        encoding="utf-8",
    )
    return path


def make_docx(path: Path) -> Path:
    paragraphs = "".join(
        f"<w:p><w:r><w:t>{xml_escape(m)}</w:t></w:r></w:p>" for m in DOCX_MARKERS
    )
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/'
        'wordprocessingml/2006/main"><w:body>'
        + paragraphs
        + "</w:body></w:document>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/'
        'content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats'
        '-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd'
        '.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/'
        '2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/'
        'officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/></Relationships>'
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", document)
    return path


def make_pdf(path: Path) -> Path:
    lines = PDF_MARKERS
    stream_lines = ["BT /F1 14 Tf 72 720 Td"]
    for i, line in enumerate(lines):
        if i:
            stream_lines.append("0 -24 Td")
        stream_lines.append(f"({line}) Tj")
    stream_lines.append("ET")
    stream = "\n".join(stream_lines).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n"
        + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref}\n%%EOF\n"
    ).encode()
    path.write_bytes(bytes(out))
    return path


# ---------------------------------------------------------------------------
def main() -> int:
    total_start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="nash-markitdown-test-") as tmp:
        tmpdir = Path(tmp)
        html = make_html(tmpdir / "sintetico.html")
        docx = make_docx(tmpdir / "sintetico.docx")
        pdf = make_pdf(tmpdir / "sintetico.pdf")
        corrupt_docx = tmpdir / "corrompido.docx"
        corrupt_docx.write_bytes(b"isto nao e um docx de verdade" * 8)
        corrupt_pdf = tmpdir / "corrompido.pdf"
        corrupt_pdf.write_bytes(b"%PDF-lixo-sem-estrutura" * 8)
        txt = tmpdir / "nota.txt"
        txt.write_text("fora da allowlist", encoding="utf-8")

        def t_versao():
            v = installed_version()
            assert v == VERSION_PINNED == "0.1.10", f"versão instalada {v}"
            assert CAPABILITIES == ["html", "docx", "pdf"]
            assert contract()["custo_estimado"]["valor"] == 0
            return f"markitdown=={v} capacidades={CAPABILITIES} custo=0"

        def t_html():
            r = convert(html)
            assert r["formato"] == "html" and r["bytes"] == html.stat().st_size
            assert isinstance(r["duracao_s"], float) and r["duracao_s"] >= 0
            return assert_markers(r["markdown"], HTML_MARKERS) + \
                f" bytes={r['bytes']} duracao_s={r['duracao_s']}"

        def t_docx():
            r = convert(docx)
            assert r["formato"] == "docx" and r["bytes"] == docx.stat().st_size
            return assert_markers(r["markdown"], DOCX_MARKERS) + \
                f" bytes={r['bytes']} duracao_s={r['duracao_s']}"

        def t_pdf():
            r = convert(pdf)
            assert r["formato"] == "pdf" and r["bytes"] == pdf.stat().st_size
            return assert_markers(r["markdown"], PDF_MARKERS) + \
                f" bytes={r['bytes']} duracao_s={r['duracao_s']}"

        def t_invalido_docx():
            return expect_error(InvalidFileError, lambda: convert(corrupt_docx))

        def t_invalido_pdf():
            return expect_error(InvalidFileError, lambda: convert(corrupt_pdf))

        def t_inexistente():
            return expect_error(
                InvalidFileError, lambda: convert(tmpdir / "nao-existe.html"))

        def t_limite():
            adapter = MarkItDownAdapter(max_bytes=16)
            return expect_error(LimitExceededError, lambda: adapter.convert(html))

        def t_uri_http():
            return expect_error(
                SecurityError,
                lambda: convert("https://example.com/documento.html"))

        def t_uri_file():
            return expect_error(
                SecurityError, lambda: convert(f"file://{html}"))

        def t_extensao():
            return expect_error(UnsupportedFormatError, lambda: convert(txt))

        def t_traversal():
            traversal = f"{tmpdir}/../{tmpdir.name}/sintetico.html"
            detail = expect_error(SecurityError, lambda: convert(traversal))
            # E com base_dir: caminho absoluto fora da base também é recusado.
            with tempfile.TemporaryDirectory() as other:
                outside = make_html(Path(other) / "fora.html")
                adapter = MarkItDownAdapter(base_dir=tmpdir)
                detail += " | " + expect_error(
                    SecurityError, lambda: adapter.convert(outside))
            return detail

        def t_timeout():
            adapter = MarkItDownAdapter(timeout_s=0.0005)
            start = time.perf_counter()
            detail = expect_error(
                ConversionTimeoutError, lambda: adapter.convert(html))
            elapsed = time.perf_counter() - start
            assert elapsed < 5, f"timeout demorou {elapsed:.3f}s"
            return f"{detail} (interrompido em {elapsed:.3f}s)"

        def t_recuperacao():
            # Depois de inválido + timeout, conversão válida volta a funcionar.
            r = convert(html)
            return "recuperou: " + assert_markers(r["markdown"], HTML_MARKERS)

        def t_contract_json():
            data = json.loads((HERE / "contract.json").read_text("utf-8"))
            assert data["tool_id"] == TOOL_ID
            assert data["versao_fixada"] == "0.1.10"
            assert data["capacidades"] == ["html", "docx", "pdf"]
            assert data["custo_estimado"]["valor"] == 0
            codes = {e["codigo"] for e in data["erros"]}
            assert codes == {"invalid_file", "unsupported_format",
                             "limit_exceeded", "timeout", "security_refused"}, codes
            return f"contract.json ok, erros={sorted(codes)}"

        def t_requirements():
            text = (HERE / "requirements.txt").read_text("utf-8")
            assert "markitdown[pdf,docx]==0.1.10" in text
            return "requirements.txt fixa markitdown[pdf,docx]==0.1.10"

        check("instalacao_versao", t_versao)
        check("funcional_html", t_html)
        check("funcional_docx", t_docx)
        check("funcional_pdf", t_pdf)
        check("arquivo_invalido_docx", t_invalido_docx)
        check("arquivo_invalido_pdf", t_invalido_pdf)
        check("arquivo_inexistente", t_inexistente)
        check("limite_tamanho_recusado", t_limite)
        check("seguranca_uri_http_recusada", t_uri_http)
        check("seguranca_uri_file_recusada", t_uri_file)
        check("seguranca_extensao_fora_allowlist", t_extensao)
        check("seguranca_traversal_recusado", t_traversal)
        check("timeout_forcado", t_timeout)
        check("recuperacao_apos_falha", t_recuperacao)
        check("contract_json_confere", t_contract_json)
        check("requirements_confere", t_requirements)

    passed = sum(1 for _, ok, _, _ in RESULTS if ok)
    failed = len(RESULTS) - passed
    total = time.perf_counter() - total_start
    print(f"\nRESULTADO: {passed} PASS, {failed} FAIL, 0 NOT RUN "
          f"(total {len(RESULTS)} testes, {total:.3f}s)")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
