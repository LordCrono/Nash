#!/usr/bin/env python3
"""
Testes reais do montador (rodam localmente, sem rede):
  1. gera os assets sintéticos (gen_test_assets.py)
  2. roda o assembler sobre um plano de teste
  3. verifica o MP4 com ffprobe + detecção de mudança de cena:
     duração, resolução 9:16, fps, presença de áudio, nº de cortes

Uso: python3 test_assembler.py [--keep]
Saída: PASS/FAIL por verificação + resumo "X/Y passed".
"""

import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "test_assets")
OUT = os.path.join(HERE, "test_out.mp4")
PLAN = os.path.join(HERE, "plans", "test-plan.json")

CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name} {detail}")


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)


def ffprobe_json(path):
    r = run(["ffprobe", "-v", "error", "-show_entries",
             "stream=codec_type,width,height,r_frame_rate,duration",
             "-show_entries", "format=duration",
             "-of", "json", path], check=True)
    return json.loads(r.stdout)


def mean_rgb_per_second(path):
    """Extrai 1 quadro/s em PPM e devolve a cor média (R,G,B) de cada segundo.

    Cada clipe sintético tem um matiz distinto, então uma mudança de cor
    média entre segundos consecutivos marca um corte. O detector de cena
    do ffmpeg (baseado em luma) não dispara no testsrc2 — os padrões são
    quase idênticos — por isso o teste usa croma, não cena.
    """
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", "fps=1",
                        "-f", "image2pipe", "-vcodec", "ppm", "-"],
                       capture_output=True)
    data, i, out = r.stdout, 0, []
    while i < len(data):
        assert data[i:i + 2] == b"P6"
        j = data.index(b"\n", i + 2)
        j2 = data.index(b"\n", j + 1)
        w, h = (int(x) for x in data[j + 1:j2].split())
        j3 = data.index(b"\n", j2 + 1)
        pix = data[j3 + 1:j3 + 1 + w * h * 3]
        n = len(pix) // 3
        out.append((sum(pix[0::3]) / n, sum(pix[1::3]) / n, sum(pix[2::3]) / n))
        i = j3 + 1 + w * h * 3
    return out


def count_color_boundaries(path, threshold=8.0):
    """Nº de fronteiras entre segundos consecutivos com mudança de cor."""
    rgbs = mean_rgb_per_second(path)
    n = 0
    for a, b in zip(rgbs, rgbs[1:]):
        dist = sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5
        if dist > threshold:
            n += 1
    return n, rgbs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true", help="não apaga test_out.mp4")
    args = ap.parse_args()

    print("== 1. gerando assets sintéticos ==")
    run([sys.executable, os.path.join(HERE, "gen_test_assets.py")],
        check=True)
    print("== 2. rodando o montador (plano de teste) ==")
    r = run([sys.executable, os.path.join(HERE, "assembler.py"), PLAN,
             "-o", OUT, "--verbose"])
    if r.returncode != 0:
        print(r.stderr[-2000:])
        print("FAIL: assembler não rodou")
        sys.exit(1)
    report = json.loads(r.stdout[r.stdout.index("{"):])
    print(json.dumps(report, indent=2, ensure_ascii=False))

    print("== 3. verificando com ffprobe ==")
    info = ffprobe_json(OUT)
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
    dur = float(info["format"]["duration"])
    fps_num, fps_den = video["r_frame_rate"].split("/")
    fps = float(fps_num) / float(fps_den)

    # esperado: 8 clipes x 2 s = 16 s, menos 0.3 s do crossfade = 15.7 s
    check("duração ~15.7s (±0.6)", abs(dur - 15.7) < 0.6, f"({dur:.2f}s)")
    check("resolução 720x1280 (9:16)",
          video["width"] == 720 and video["height"] == 1280,
          f"({video['width']}x{video['height']})")
    check("fps 30", abs(fps - 30) < 0.5, f"({fps:.2f})")
    check("áudio presente", len(audio) == 1,
          f"({len(audio)} stream(s) de áudio)")
    check("bytes > 0", os.path.getsize(OUT) > 0,
          f"({os.path.getsize(OUT)} bytes)")
    # cortes: 7 transições no plano de teste (5 cuts + 1 crossfade + 1 dip);
    # crossfade/dip podem não mudar a cor média entre segundos adjacentes,
    # então o piso exigido é o nº de cortes duros (5).
    boundaries, rgbs = count_color_boundaries(OUT)
    check("cortes detectados >= 5 (cortes duros, por mudança de cor)",
          boundaries >= 5, f"({boundaries} fronteiras de cor em {len(rgbs)}s)")
    check("plano reporta 8 clipes", report["clips"] == 8)
    check("transições no relatório",
          report["transitions"] == ["cut", "cut", "cut", "cut", "cut",
                                    "crossfade", "dip"],
          f"({report['transitions']})")

    passed = sum(1 for _, ok, _ in CHECKS if ok)
    print(f"\n== resultado: {passed}/{len(CHECKS)} passed ==")
    if not args.keep and os.path.exists(OUT):
        os.remove(OUT)
    sys.exit(0 if passed == len(CHECKS) else 1)


if __name__ == "__main__":
    main()
