#!/usr/bin/env python3
"""NASH IA: gera ícone, icon.svg e splash screens em código (sem IA de imagem).
Logo escolhido pelo dono em 2026-12-14 (opção G — Rede neural):
N roxo claro no centro dentro de anel roxo/azul, 6 nós de rede neural
roxo/azul/rosa orbitando conectados por linhas finas, sobre roxo profundo
(paleta UI Ω: #a855f7 / #38bdf8 / #f472b6).
Uso: python3 tools/gerar-icones.py  (a partir da raiz do repo)"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
FONT = next((f for f in FONT_CANDIDATES if os.path.exists(f)), None)

# Geometria canônica em canvas 1024 (mesma do symbol #nash-logo no
# index.html, viewBox 100x100, e do icon.svg gerado abaixo).
BG = (13, 6, 32)           # #0d0620
PURPLE = (168, 85, 247)    # #a855f7 (accent)
LIGHT = (192, 132, 252)    # #c084fc
BLUE = (56, 189, 248)      # #38bdf8 (accent-2)
PINK = (244, 114, 182)     # #f472b6 (accent-3)
LINK = (124, 106, 168)     # #7c6aa8
CENTER = 512
RING_R = 215
RING_W = 24
ARC_CYAN = (200, 340)      # graus, sentido horário a partir do leste
# (ângulo, raio) dos 6 nós; cores ciclam roxo claro/azul/rosa
NODES = [(-90, 330), (-25, 300), (45, 335), (120, 300), (185, 330), (250, 295)]
NODE_R = 36
NODE_W = 14
NODE_CORE = 12
N_BOX = (425, 395, 600, 630)  # x0, y0, x1, y1 do N geométrico


def node_xy(angle, radius):
    return (CENTER + radius * math.cos(math.radians(angle)),
            CENTER + radius * math.sin(math.radians(angle)))


def node_color(i):
    return (LIGHT, BLUE, PINK)[i % 3]


def links():
    """Pares conectados: (i + j) par, como no desenho original."""
    return [(i, j) for i in range(len(NODES)) for j in range(i + 1, len(NODES))
            if (i + j) % 2 == 0]


def draw_logo(img, scale, ox=0, oy=0):
    """Desenha a rede neural G; scale = tamanho/1024, (ox, oy) = origem."""
    def p(x, y):
        return (ox + x * scale, oy + y * scale)

    def w(v):
        return max(1, round(v * scale))

    # glow do anel
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([p(CENTER - RING_R, CENTER - RING_R),
                p(CENTER + RING_R, CENTER + RING_R)],
               outline=PURPLE + (255,), width=w(RING_W))
    blur = max(2, int(28 * scale))
    img.paste(Image.alpha_composite(
        img.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(blur))
    ).convert("RGB"), (0, 0))

    d = ImageDraw.Draw(img, "RGBA")
    # conexões entre nós (atrás de tudo)
    pts = [node_xy(a, r) for a, r in NODES]
    for i, j in links():
        d.line([p(*pts[i]), p(*pts[j])], fill=LINK + (110,), width=w(8))
    # anel roxo com arco azul no topo
    ring_box = [p(CENTER - RING_R, CENTER - RING_R),
                p(CENTER + RING_R, CENTER + RING_R)]
    d.ellipse(ring_box, outline=PURPLE + (255,), width=w(RING_W))
    d.arc(ring_box, start=ARC_CYAN[0], end=ARC_CYAN[1],
          fill=BLUE + (255,), width=w(RING_W))
    # N geométrico roxo claro
    x0, y0, x1, y1 = N_BOX
    stroke = (x1 - x0) * 0.26
    lx, rx = x0 + stroke / 2, x1 - stroke / 2
    d.line([p(lx, y1), p(lx, y0)], fill=LIGHT + (255,), width=w(stroke))
    d.line([p(rx, y1), p(rx, y0)], fill=LIGHT + (255,), width=w(stroke))
    d.line([p(lx, y0 + stroke / 2), p(rx, y1 - stroke / 2)],
           fill=LIGHT + (255,), width=w(stroke))
    # nós orbitando (centro vazado, miolo cheio)
    for i, (x, y) in enumerate(pts):
        col = node_color(i)
        d.ellipse([p(x - NODE_R, y - NODE_R), p(x + NODE_R, y + NODE_R)],
                  fill=BG + (255,), outline=col + (255,), width=w(NODE_W))
        d.ellipse([p(x - NODE_CORE, y - NODE_CORE),
                   p(x + NODE_CORE, y + NODE_CORE)], fill=col + (255,))
    return img


def icon(size):
    # supersampling: renderiza >=1024 e reduz, p/ antialias em tamanhos pequenos
    ss = max(1, math.ceil(1024 / size))
    big = size * ss
    img = Image.new("RGB", (big, big), BG)
    d = ImageDraw.Draw(img, "RGBA")
    for r in range(520, 0, -8):
        rr = r * big / 1024
        a = int(55 * (1 - r / 520))
        d.ellipse([big / 2 - rr, big / 2 - rr, big / 2 + rr, big / 2 + rr],
                  fill=(a, a // 3, a, 255))
    img = draw_logo(img, big / 1024)
    d = ImageDraw.Draw(img)
    m = 18 * big / 1024
    d.rounded_rectangle([m, m, big - m, big - m], radius=210 * big / 1024,
                        outline=PURPLE, width=max(2, round(10 * big / 1024)))
    if ss > 1:
        img = img.resize((size, size), Image.LANCZOS)
    return img


def splash(w, h):
    img = Image.new("RGB", (w, h), BG)
    base = icon(min(w, h))
    img.paste(base, ((w - base.width) // 2, (h - base.height) // 2))
    if FONT:
        d = ImageDraw.Draw(img)
        font = ImageFont.truetype(FONT, max(28, min(w, h) // 14))
        y = (h + base.height) // 2 + min(w, h) // 10
        # wordmark "NASH IA": NASH branco, IA rosa, conjunto centrado
        w_nash = d.textlength("NASH ", font=font)
        w_ia = d.textlength("IA", font=font)
        x = w / 2 - (w_nash + w_ia) / 2
        d.text((x, y), "NASH ", font=font, fill=(245, 240, 255), anchor="lm")
        d.text((x + w_nash, y), "IA", font=font, fill=PINK, anchor="lm")
    return img


def icon_svg():
    """icon.svg (viewBox 512) a partir da mesma geometria canônica."""
    s = 512 / 1024

    def f(v):
        return f"{v * s:.1f}".rstrip("0").rstrip(".")

    pts = [node_xy(a, r) for a, r in NODES]
    link_els = "\n    ".join(
        f'<line x1="{f(pts[i][0])}" y1="{f(pts[i][1])}" '
        f'x2="{f(pts[j][0])}" y2="{f(pts[j][1])}"/>'
        for i, j in links())
    node_els = "\n    ".join(
        f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(NODE_R)}" fill="#0d0620" '
        f'stroke="{("#c084fc", "#38bdf8", "#f472b6")[i % 3]}" '
        f'stroke-width="{f(NODE_W)}"/>'
        f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(NODE_CORE)}" '
        f'fill="{("#c084fc", "#38bdf8", "#f472b6")[i % 3]}"/>'
        for i, (x, y) in enumerate(pts))
    x0, y0, x1, y1 = N_BOX
    stroke = (x1 - x0) * 0.26
    lx, rx = x0 + stroke / 2, x1 - stroke / 2
    # arco azul 200°->340° (topo do anel)
    ax0, ay0 = node_xy(ARC_CYAN[0], RING_R)
    ax1, ay1 = node_xy(ARC_CYAN[1], RING_R)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <!-- NASH IA — rede neural (opção G do dono, 2026-12-14), gerado por tools/gerar-icones.py -->
  <defs>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.55">
      <stop offset="0" stop-color="#a855f7" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#0d0620" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="104" fill="#0d0620"/>
  <rect width="512" height="512" rx="104" fill="url(#glow)"/>
  <g stroke="#7c6aa8" stroke-opacity="0.45" stroke-width="{f(8)}">
    {link_els}
  </g>
  <circle cx="{f(CENTER)}" cy="{f(CENTER)}" r="{f(RING_R)}" fill="none" stroke="#a855f7" stroke-width="{f(RING_W)}"/>
  <path d="M{f(ax0)} {f(ay0)} A{f(RING_R)} {f(RING_R)} 0 0 1 {f(ax1)} {f(ay1)}" fill="none" stroke="#38bdf8" stroke-width="{f(RING_W)}"/>
  <path d="M{f(lx)} {f(y1)} L{f(lx)} {f(y0)} L{f(rx)} {f(y1)} L{f(rx)} {f(y0)}" fill="none" stroke="#c084fc" stroke-width="{f(stroke)}" stroke-linejoin="miter"/>
  <g>
    {node_els}
  </g>
  <rect x="9" y="9" width="494" height="494" rx="100" fill="none" stroke="#a855f7" stroke-width="5"/>
</svg>
'''


if __name__ == "__main__":
    with open(os.path.join(ROOT, "icon.svg"), "w", encoding="utf-8") as fh:
        fh.write(icon_svg())
    print("icon.svg")
    for name, size in [("icon-512.png", 512), ("icon-192.png", 192),
                       ("apple-touch-icon.png", 180)]:
        icon(size).save(os.path.join(ROOT, name), optimize=True)
        print(name, size)
    for w, h in [(750, 1334), (1125, 2436), (1170, 2532), (1179, 2556),
                 (1284, 2778), (1290, 2796), (1536, 2048), (1668, 2388),
                 (2048, 2732)]:
        name = f"splash-{w}x{h}.png"
        splash(w, h).save(os.path.join(ROOT, name), optimize=True)
        print(name)
