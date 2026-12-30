"""Genera los íconos de Caudal (PNG) sin dependencias externas salvo Pillow."""
import math, sys
from PIL import Image, ImageDraw

def draw(size, pad_ratio=0.0):
    S = size * 4  # sobremuestreo para antialias
    img = Image.new('RGB', (S, S), (11, 12, 14))
    d = ImageDraw.Draw(img)
    pad = S * pad_ratio
    inner = S - 2 * pad
    colors = [(79, 192, 160), (205, 178, 122), (242, 240, 234)]
    for k, col in enumerate(colors):
        y0 = pad + inner * (0.36 + k * 0.14)
        amp = inner * 0.055
        pts = []
        for i in range(0, 201):
            x = pad + inner * (0.18 + 0.64 * i / 200)
            y = y0 + amp * math.sin(i / 200 * 2 * math.pi + k * 0.9)
            pts.append((x, y))
        d.line(pts, fill=col, width=int(inner * 0.06), joint='curve')
        r = inner * 0.03
        for (x, y) in (pts[0], pts[-1]):
            d.ellipse((x - r, y - r, x + r, y + r), fill=col)
    return img.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
draw(180).save(f'{out}/apple-touch-icon.png')
draw(192).save(f'{out}/icon-192.png')
draw(512).save(f'{out}/icon-512.png')
draw(512, 0.1).save(f'{out}/icon-maskable-512.png')
