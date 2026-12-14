#!/usr/bin/env python3
"""NASH DARK: gera ícone e splash screens em código (sem IA de imagem).
Esfera líquida verde-ácido sobre preto profundo, letra N no centro.
Uso: python3 tools/gerar-icones.py  (a partir da raiz do repo)"""
import math, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
FONT = next((f for f in FONT_CANDIDATES if os.path.exists(f)), None)

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def sphere(size):
    """Esfera verde com brilho, sombra e faixas líquidas (swirls)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()
    cx = cy = size / 2
    r = size / 2
    stops = [(0.0, (184, 255, 214)), (0.30, (34, 229, 132)),
             (0.58, (10, 122, 69)), (0.85, (3, 36, 15)), (1.0, (1, 10, 5))]
    for y in range(size):
        for x in range(size):
            dx, dy = (x - cx) / r, (y - cy) / r
            d2 = dx * dx + dy * dy
            if d2 > 1: continue
            # luz vinda do canto superior esquerdo
            light = max(0.0, min(1.0, 0.5 - 0.55 * dx - 0.55 * dy))
            t = 1.0 - light
            for i in range(len(stops) - 1):
                if stops[i][0] <= t <= stops[i + 1][0]:
                    f = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
                    col = lerp(stops[i][1], stops[i + 1][1], f); break
            else:
                col = stops[-1][1]
            # faixa líquida diagonal (swirl)
            swirl = math.sin((dx * 1.6 + dy * 2.4) * math.pi)
            if swirl > 0.72:
                col = lerp(col, (125, 255, 184), (swirl - 0.72) * 1.4)
            edge = min(1.0, (1 - math.sqrt(d2)) * size / 6)
            px[x, y] = col + (int(255 * edge),)
    return img

def icon(size):
    img = Image.new("RGB", (size, size), (2, 6, 4))
    d = ImageDraw.Draw(img, "RGBA")
    # glow verde profundo atrás da esfera
    for i in range(28, 0, -1):
        rr = size * 0.36 + i * size * 0.012
        d.ellipse([size/2-rr, size/2-rr, size/2+rr, size/2+rr],
                  fill=(10, 90, 48, int(10 * (28 - i) / 28)))
    sp = sphere(int(size * 0.72))
    img.paste(sp, (int(size * 0.14), int(size * 0.14)), sp)
    d = ImageDraw.Draw(img)
    if FONT:
        font = ImageFont.truetype(FONT, int(size * 0.42))
        d.text((size/2, size/2), "N", font=font, fill=(234, 255, 242),
               anchor="mm", stroke_width=max(1, size // 128),
               stroke_fill=(2, 30, 16))
    # anel fino verde-ácido
    m = size * 0.035
    d.rounded_rectangle([m, m, size-m, size-m], radius=size*0.20,
                        outline=(34, 229, 132), width=max(2, size // 85))
    return img

def splash(w, h):
    img = Image.new("RGB", (w, h), (2, 6, 4))
    base = icon(min(w, h))
    img.paste(base, ((w - base.width)//2, (h - base.height)//2))
    return img

if __name__ == "__main__":
    for name, size in [("icon-512.png", 512), ("icon-192.png", 192),
                       ("apple-touch-icon.png", 180)]:
        icon(size).save(os.path.join(ROOT, name), optimize=True)
        print(name, size)
    for w, h in [(750,1334),(1125,2436),(1170,2532),(1179,2556),(1284,2778),
                 (1290,2796),(1536,2048),(1668,2388),(2048,2732)]:
        name = f"splash-{w}x{h}.png"
        splash(w, h).save(os.path.join(ROOT, name), optimize=True)
        print(name)
