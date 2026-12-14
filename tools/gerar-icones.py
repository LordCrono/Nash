#!/usr/bin/env python3
"""NASH Ω: gera ícone e splash screens em código (sem IA de imagem).
Logo triangular verde-ácido sobre preto profundo, a partir da
referência de 6 telas do dono (2026-12-14).
Uso: python3 tools/gerar-icones.py  (a partir da raiz do repo)"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
FONT = next((f for f in FONT_CANDIDATES if os.path.exists(f)), None)
BG = (2, 6, 4)
ACCENT = (34, 229, 132)
LIGHT = (125, 255, 184)
DARK_GREEN = (10, 122, 69)

# Mesma geometria do symbol #nash-logo no index.html (viewBox 100x100)
OUTER = [(50, 5), (95, 91), (76, 91), (50, 35), (24, 91), (5, 91)]
INNER = [(50, 60), (61, 83), (39, 83)]
BAR = (36, 70, 64, 76)  # x0, y0, x1, y1

def draw_logo(img, box):
    """Desenha o triângulo NASH Ω dentro de box=(x, y, tamanho)."""
    x0, y0, size = box
    s = size / 100.0
    # glow: cópias ampliadas e transparentes atrás
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for grow, alpha in [(1.16, 26), (1.09, 44), (1.04, 70)]:
        cx, cy = x0 + size / 2, y0 + size / 2
        pts = [(cx + (x0 + px * s - cx) * grow, cy + (y0 + py * s - cy) * grow)
               for px, py in OUTER]
        gd.polygon(pts, fill=ACCENT + (alpha,))
    img.paste(Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB"), (0, 0))
    d = ImageDraw.Draw(img)
    # corpo com gradiente vertical simples (faixas)
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).polygon(
        [(x0 + px * s, y0 + py * s) for px, py in OUTER], fill=255)
    grad = Image.new("RGB", img.size, DARK_GREEN)
    gp = grad.load()
    for yy in range(img.height):
        t = max(0.0, min(1.0, (yy - y0) / max(1, size)))
        col = tuple(int(LIGHT[i] + (DARK_GREEN[i] - LIGHT[i]) * t) for i in range(3))
        for xx in range(img.width):
            gp[xx, yy] = col
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.polygon([(x0 + px * s, y0 + py * s) for px, py in INNER], fill=BG)
    d.rounded_rectangle(
        [x0 + BAR[0] * s, y0 + BAR[1] * s, x0 + BAR[2] * s, y0 + BAR[3] * s],
        radius=max(1, int(2 * s)), fill=LIGHT)
    return img

def icon(size):
    img = Image.new("RGB", (size, size), BG)
    # brilho verde profundo atrás do logo
    d = ImageDraw.Draw(img, "RGBA")
    for i in range(28, 0, -1):
        rr = size * 0.34 + i * size * 0.012
        d.ellipse([size/2-rr, size/2-rr, size/2+rr, size/2+rr],
                  fill=(10, 90, 48, int(10 * (28 - i) / 28)))
    logo = int(size * 0.68)
    img = draw_logo(img, ((size - logo) // 2, int(size * 0.13), logo))
    d = ImageDraw.Draw(img)
    m = size * 0.035
    d.rounded_rectangle([m, m, size-m, size-m], radius=size*0.20,
                        outline=ACCENT, width=max(2, size // 85))
    return img

def splash(w, h):
    img = Image.new("RGB", (w, h), BG)
    base = icon(min(w, h))
    img.paste(base, ((w - base.width)//2, (h - base.height)//2))
    if FONT:
        d = ImageDraw.Draw(img)
        font = ImageFont.truetype(FONT, max(28, min(w, h) // 14))
        d.text((w/2, (h + base.height)//2 + min(w, h) // 10), "NASH Ω",
               font=font, fill=(234, 255, 242), anchor="mm")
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
