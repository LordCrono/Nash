#!/usr/bin/env python3
"""Testes de colab_upload_helper.py — rodam sem GPU, sem rede, sem Colab.
Rode: python3 -m unittest discover -s tests -p 'colab_helper_test.py' -v
"""
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from PIL import Image

from colab_upload_helper import (
    APPROVED_NAME,
    CANONICAL,
    install_approved_still,
    install_triple_lock,
    prepare_photo,
    read_jpeg_exif_info,
    validate_photo,
)


def craft_jpeg(*, orientation=None, gps=False):
    """JPEG mínimo com APP1/EXIF (mesma construção do teste JS)."""
    entries = []
    if orientation is not None:
        e = bytearray(12)
        struct.pack_into("<H", e, 0, 0x0112)
        struct.pack_into("<H", e, 2, 3)
        struct.pack_into("<I", e, 4, 1)
        struct.pack_into("<H", e, 8, orientation)
        entries.append(bytes(e))
    if gps:
        e = bytearray(12)
        struct.pack_into("<H", e, 0, 0x8825)
        struct.pack_into("<H", e, 2, 4)
        struct.pack_into("<I", e, 4, 1)
        struct.pack_into("<I", e, 8, 38)
        entries.append(bytes(e))
    ifd = bytearray(2 + len(entries) * 12 + 4)
    struct.pack_into("<H", ifd, 0, len(entries))
    for i, e in enumerate(entries):
        ifd[2 + i * 12:2 + (i + 1) * 12] = e
    tiff = b"II*\x00" + struct.pack("<I", 8) + bytes(ifd)
    app1_data = b"Exif\x00\x00" + tiff
    app1 = b"\xff\xe1" + struct.pack(">H", len(app1_data) + 2) + app1_data
    return b"\xff\xd8" + app1 + b"\xff\xd9"


def make_photo(path, size=(1024, 1280), color=(30, 30, 30), exif_orientation=None):
    img = Image.new("RGB", size, color)
    if exif_orientation is not None:
        exif = Image.Exif()
        exif[274] = exif_orientation
        img.save(path, "JPEG", exif=exif)
    else:
        img.save(path, "JPEG", quality=92)
    return path


class TestReadJpegExif(unittest.TestCase):
    def test_sem_exif(self):
        self.assertEqual(
            read_jpeg_exif_info(b"\xff\xd8\xff\xd9"),
            {"has_exif": False, "orientation": None, "has_gps": False},
        )

    def test_orientation_e_gps(self):
        self.assertEqual(
            read_jpeg_exif_info(craft_jpeg(orientation=6)),
            {"has_exif": True, "orientation": 6, "has_gps": False},
        )
        self.assertEqual(
            read_jpeg_exif_info(craft_jpeg(orientation=1, gps=True)),
            {"has_exif": True, "orientation": 1, "has_gps": True},
        )

    def test_nao_jpeg(self):
        self.assertEqual(
            read_jpeg_exif_info(b"\x89PNG\r\n\x1a\n"),
            {"has_exif": False, "orientation": None, "has_gps": False},
        )


class TestValidatePhoto(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def photo(self, name="foto.jpg", **kw):
        return make_photo(os.path.join(self.dir, name), **kw)

    def test_foto_valida_passa(self):
        self.assertEqual(validate_photo(self.photo()), [])

    def test_gps_e_erro(self):
        p = os.path.join(self.dir, "gps.jpg")
        with open(p, "wb") as f:
            f.write(craft_jpeg(gps=True))
        errors = validate_photo(p)
        self.assertTrue(any("GPS" in e for e in errors), errors)

    def test_arquivo_inexistente(self):
        errors = validate_photo(os.path.join(self.dir, "falta.jpg"))
        self.assertTrue(any("não encontrado" in e for e in errors), errors)

    def test_dimensao_pequena(self):
        errors = validate_photo(self.photo(size=(400, 600)))
        self.assertTrue(any("512px" in e for e in errors), errors)

    def test_conteudo_invalido(self):
        p = os.path.join(self.dir, "falso.jpg")
        with open(p, "wb") as f:
            f.write(b"isto nao e uma imagem........")
        errors = validate_photo(p)
        self.assertTrue(any("não é JPEG" in e for e in errors), errors)

    def test_nome_inseguro(self):
        errors = validate_photo(self.photo(name="foto ruim.jpg"))
        self.assertTrue(any("inválido" in e for e in errors), errors)


class TestPreparePhoto(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def test_remove_exif_e_normaliza_orientacao(self):
        src = make_photo(os.path.join(self.dir, "orig.jpg"), size=(1280, 1024),
                         exif_orientation=6)
        dst = os.path.join(self.dir, "limpa.jpg")
        info = prepare_photo(src, dst)
        self.assertTrue(info["orientation_removed"])
        # Orientação 6 = girar 90°: 1280x1024 vira 1024x1280.
        self.assertEqual((info["width"], info["height"]), (1024, 1280))
        with open(dst, "rb") as f:
            self.assertEqual(read_jpeg_exif_info(f.read())["has_exif"], False)

    def test_foto_sem_exif_passa_limpa(self):
        src = make_photo(os.path.join(self.dir, "orig.jpg"))
        dst = os.path.join(self.dir, "limpa.jpg")
        info = prepare_photo(src, dst)
        self.assertFalse(info["orientation_removed"])
        self.assertEqual((info["width"], info["height"]), (1024, 1280))


class TestInstall(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.input_dir = os.path.join(self.dir, "input")

    def tearDown(self):
        self.tmp.cleanup()

    def test_triple_lock_instala_nomes_canonicos(self):
        front = make_photo(os.path.join(self.dir, "a.jpg"), color=(10, 10, 10))
        left = make_photo(os.path.join(self.dir, "b.jpg"), size=(1000, 1250), color=(20, 20, 20))
        right = make_photo(os.path.join(self.dir, "c.jpg"), size=(1100, 1300), color=(30, 30, 30))
        installed = install_triple_lock(front, left, right, self.input_dir)
        self.assertEqual(installed, {
            "front": os.path.join(self.input_dir, CANONICAL["front"]),
            "left": os.path.join(self.input_dir, CANONICAL["left"]),
            "right": os.path.join(self.input_dir, CANONICAL["right"]),
        })
        for path in installed.values():
            self.assertTrue(os.path.isfile(path))
            with open(path, "rb") as f:
                self.assertFalse(read_jpeg_exif_info(f.read())["has_exif"])

    def test_triple_lock_recusa_foto_com_gps(self):
        front = os.path.join(self.dir, "gps.jpg")
        with open(front, "wb") as f:
            f.write(craft_jpeg(gps=True))
        left = make_photo(os.path.join(self.dir, "b.jpg"))
        right = make_photo(os.path.join(self.dir, "c.jpg"))
        with self.assertRaises(ValueError) as ctx:
            install_triple_lock(front, left, right, self.input_dir)
        self.assertIn("GPS", str(ctx.exception))
        # Nada instalado quando há erro.
        self.assertFalse(os.path.exists(self.input_dir))

    def test_approved_still_exige_png(self):
        jpg = make_photo(os.path.join(self.dir, "foto.jpg"))
        with self.assertRaises(ValueError):
            install_approved_still(jpg, self.input_dir)
        png = os.path.join(self.dir, "aprovada.png")
        Image.new("RGB", (512, 512), (40, 40, 40)).save(png, "PNG")
        dst = install_approved_still(png, self.input_dir)
        self.assertEqual(dst, os.path.join(self.input_dir, APPROVED_NAME))
        self.assertTrue(os.path.isfile(dst))


if __name__ == "__main__":
    unittest.main()
