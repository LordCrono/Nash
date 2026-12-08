#!/usr/bin/env python3
"""NASH FaceID — instalador das fotos de referência no Colab.

Cole este arquivo no Colab (ou rode a célula que o importa) DEPOIS de subir
as 3 fotos da Trava Tripla pelo painel Files do Colab (arrastar p/ /content/).

Por que existe este passo manual: o gateway do notebook (célula 6 de
NASH_Colab.ipynb) só expõe POST /prompt, GET /history, /view e /system_stats —
NÃO há rota /upload. A foto só chega ao ComfyUI como arquivo em
/content/ComfyUI/input/, e o workflow a referencia pelo nome (LoadImage).

O que este helper faz (tudo local, sem rede, sem GPU):
  1. valida cada foto (formato, tamanho, dimensões, EXIF/GPS) — mesmas regras
     de faceid-validate.js;
  2. normaliza a orientação EXIF e REMOVE todos os metadados EXIF (privacidade:
     foto de celular carrega GPS);
  3. copia para /content/ComfyUI/input/ com os nomes canônicos que os
     workflows esperam: faceid_front.jpg, faceid_left.jpg, faceid_right.jpg;
  4. instala a foto aprovada do checkpoint como
     NASH_FACEID_CHECKPOINT_approved.png (a que o workflow de vídeo lê).

Uso no Colab:
    python3 colab_upload_helper.py --front frente.jpg --left esquerda.jpg \\
        --right direita.jpg
    python3 colab_upload_helper.py --approved NASH_FACEID_CHECKPOINT_00001_.png

Uso como biblioteca:
    from colab_upload_helper import install_triple_lock, install_approved_still
"""
import argparse
import os
import shutil
import struct
import sys

try:
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover
    Image = None

MAX_PHOTO_BYTES = 10_000_000
MIN_PHOTO_DIMENSION = 512
MIN_ASPECT = 0.4
MAX_ASPECT = 2.5
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
SAFE_NAME = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-")

CANONICAL = {
    "front": "faceid_front.jpg",
    "left": "faceid_left.jpg",
    "right": "faceid_right.jpg",
}
APPROVED_NAME = "NASH_FACEID_CHECKPOINT_approved.png"
DEFAULT_INPUT_DIR = "/content/ComfyUI/input"


# ------------------------------------------------------------------ EXIF (JPEG)
def read_jpeg_exif_info(data: bytes) -> dict:
    """Mínimo de EXIF de um JPEG: {has_exif, orientation, has_gps}."""
    out = {"has_exif": False, "orientation": None, "has_gps": False}
    if len(data) < 4 or data[0] != 0xFF or data[1] != 0xD8:
        return out
    off = 2
    while off + 4 <= len(data):
        if data[off] != 0xFF:
            break
        marker = data[off + 1]
        if marker in (0xD9, 0xDA):
            break
        seg_len = struct.unpack(">H", data[off + 2:off + 4])[0]
        if seg_len < 2 or off + 2 + seg_len > len(data):
            break
        if marker == 0xE1 and data[off + 4:off + 10] == b"Exif\x00\x00":
            out["has_exif"] = True
            tiff = off + 10
            endian = data[tiff:tiff + 2]
            if endian == b"II":
                fmt16, fmt32 = "<H", "<I"
            elif endian == b"MM":
                fmt16, fmt32 = ">H", ">I"
            else:
                return out
            if struct.unpack(fmt16, data[tiff + 2:tiff + 4])[0] != 42:
                return out
            ifd0 = tiff + struct.unpack(fmt32, data[tiff + 4:tiff + 8])[0]
            if ifd0 + 2 > len(data):
                return out
            count = struct.unpack(fmt16, data[ifd0:ifd0 + 2])[0]
            for i in range(count):
                e = ifd0 + 2 + i * 12
                if e + 12 > len(data):
                    break
                tag = struct.unpack(fmt16, data[e:e + 2])[0]
                typ = struct.unpack(fmt16, data[e + 2:e + 4])[0]
                if tag == 0x0112 and typ == 3:
                    out["orientation"] = struct.unpack(fmt16, data[e + 8:e + 10])[0]
                if tag == 0x8825:
                    out["has_gps"] = True
            return out
        off += 2 + seg_len
    return out


# ------------------------------------------------------------------ validação
def _require_pil():
    if Image is None:
        raise RuntimeError("Pillow não instalado — rode: pip install pillow")


def validate_photo(path: str) -> list:
    """Retorna a lista de erros (vazia = foto aceita)."""
    errors = []
    name = os.path.basename(path)
    if not name or any(c not in SAFE_NAME for c in name):
        errors.append("nome de arquivo inválido: %r (use só A-Z a-z 0-9 . _ -)" % name)
    if not os.path.isfile(path):
        return errors + ["arquivo não encontrado: %s" % path]
    size = os.path.getsize(path)
    if size <= 0:
        errors.append("arquivo vazio: %s" % path)
    elif size > MAX_PHOTO_BYTES:
        errors.append("arquivo com %d bytes excede 10 MB: %s" % (size, path))
    ext = os.path.splitext(name)[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        errors.append("extensão não aceita: %r" % ext)
    with open(path, "rb") as f:
        head = f.read(12)
    magic = None
    if head[:3] == b"\xff\xd8\xff":
        magic = "JPEG"
    elif head[:4] == b"\x89PNG":
        magic = "PNG"
    elif head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        magic = "WEBP"
    if magic is None:
        errors.append("conteúdo não é JPEG, PNG ou WebP: %s" % path)
    elif ext in (".jpg", ".jpeg") and magic != "JPEG":
        errors.append("extensão %s não bate com o conteúdo %s" % (ext, magic))
    if magic == "JPEG":
        with open(path, "rb") as f:
            info = read_jpeg_exif_info(f.read())
        if info["has_gps"]:
            errors.append("EXIF contém GPS — remova os metadados antes de enviar: %s" % path)
    _require_pil()
    try:
        with Image.open(path) as img:
            if img.format not in ALLOWED_FORMATS:
                errors.append("formato %s não aceito: %s" % (img.format, path))
            w, h = img.size
    except Exception as exc:  # noqa: BLE001 — qualquer falha de decode é erro
        return errors + ["não consegui decodificar a imagem %s: %s" % (path, exc)]
    if w < MIN_PHOTO_DIMENSION or h < MIN_PHOTO_DIMENSION:
        errors.append("foto %dx%d: lado menor que 512px: %s" % (w, h, path))
    aspect = w / h
    if aspect < MIN_ASPECT or aspect > MAX_ASPECT:
        errors.append("proporção %.2f fora de %.1f–%.1f: %s" % (aspect, MIN_ASPECT, MAX_ASPECT, path))
    return errors


def prepare_photo(src: str, dst: str) -> dict:
    """Normaliza orientação EXIF, remove EXIF e salva como JPEG q92.

    Retorna {"width", "height", "bytes", "orientation_removed"}.
    A foto resultante NÃO carrega GPS nem orientação — o upload fica limpo.
    """
    _require_pil()
    with Image.open(src) as img:
        had_orientation = False
        try:
            exif = img.getexif()
            had_orientation = bool(exif and exif.get(274) not in (None, 1))
        except Exception:  # noqa: BLE001
            had_orientation = False
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGB")
        img.save(dst, "JPEG", quality=92)  # sem parâmetro exif => sem EXIF
    return {
        "width": img.size[0],
        "height": img.size[1],
        "bytes": os.path.getsize(dst),
        "orientation_removed": had_orientation,
    }


# ------------------------------------------------------------------ instalação
def install_triple_lock(front: str, left: str, right: str,
                        input_dir: str = DEFAULT_INPUT_DIR) -> dict:
    """Valida as 3 fotos e as instala com os nomes canônicos.

    Retorna {"front": path, "left": path, "right": path}.
    Levanta ValueError com todos os erros encontrados, sem instalar nada.
    """
    sources = {"front": front, "left": left, "right": right}
    errors = []
    for role, src in sources.items():
        if not src:
            errors.append("falta a foto de %s" % role)
            continue
        errors += ["[%s] %s" % (role, e) for e in validate_photo(src)]
    names = [os.path.basename(s) for s in sources.values() if s]
    if len(set(names)) != len(names):
        errors.append("as 3 fotos têm nomes repetidos — envie 3 arquivos diferentes")
    if errors:
        raise ValueError("Trava Tripla inválida:\n- " + "\n- ".join(errors))
    os.makedirs(input_dir, exist_ok=True)
    installed = {}
    for role, src in sources.items():
        dst = os.path.join(input_dir, CANONICAL[role])
        prepare_photo(src, dst)
        installed[role] = dst
    return installed


def install_approved_still(src: str, input_dir: str = DEFAULT_INPUT_DIR) -> str:
    """Instala a foto APROVADA do checkpoint como o arquivo que o vídeo lê.

    Só aceita PNG (o SaveImage do ComfyUI salva PNG). Levanta ValueError se
    o arquivo não for um PNG válido.
    """
    if not os.path.isfile(src):
        raise ValueError("foto aprovada não encontrada: %s" % src)
    with open(src, "rb") as f:
        head = f.read(8)
    if head != b"\x89PNG\r\n\x1a\n":
        raise ValueError("a foto aprovada precisa ser PNG (SaveImage do ComfyUI): %s" % src)
    _require_pil()
    with Image.open(src) as img:
        if img.size[0] < MIN_PHOTO_DIMENSION or img.size[1] < MIN_PHOTO_DIMENSION:
            raise ValueError("foto aprovada %dx%d menor que 512px: %s" % (img.size[0], img.size[1], src))
    os.makedirs(input_dir, exist_ok=True)
    dst = os.path.join(input_dir, APPROVED_NAME)
    shutil.copyfile(src, dst)
    return dst


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="NASH FaceID — instalar fotos no Colab")
    ap.add_argument("--front", help="foto de frente")
    ap.add_argument("--left", help="foto de perfil esquerdo")
    ap.add_argument("--right", help="foto de perfil direito")
    ap.add_argument("--approved", help="foto aprovada do checkpoint (PNG)")
    ap.add_argument("--input-dir", default=DEFAULT_INPUT_DIR,
                    help="pasta input do ComfyUI (padrão: %(default)s)")
    args = ap.parse_args(argv)
    try:
        if args.front or args.left or args.right:
            installed = install_triple_lock(args.front, args.left, args.right, args.input_dir)
            for role, path in installed.items():
                print("OK %-5s -> %s" % (role, path))
        if args.approved:
            dst = install_approved_still(args.approved, args.input_dir)
            print("OK approved -> %s" % dst)
        if not (args.front or args.left or args.right or args.approved):
            ap.print_help()
            return 2
    except (ValueError, RuntimeError) as exc:
        print("ERRO: %s" % exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
