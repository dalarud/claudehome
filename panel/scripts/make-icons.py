"""Ritar panelens app-ikoner (stjärnan från designen på mörk botten).

Kör: python3 scripts/make-icons.py  (kräver Pillow)
"""

from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG = (28, 27, 25)
ACCENT = (217, 119, 87)


def icon(size: int, pad: float = 0.27) -> Image.Image:
    s = size * 4  # rita stort och skala ner för mjuka kanter
    im = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(im)
    c = s / 2
    r = s * (0.5 - pad)
    w = max(2, int(s * 0.07))
    k = r * 0.7071
    for (x1, y1, x2, y2) in [(c, c - r, c, c + r), (c - r, c, c + r, c), (c - k, c - k, c + k, c + k), (c + k, c - k, c - k, c + k)]:
        d.line([(x1, y1), (x2, y2)], fill=ACCENT, width=w)
    for x, y in [(c, c - r), (c, c + r), (c - r, c), (c + r, c), (c - k, c - k), (c + k, c + k), (c + k, c - k), (c - k, c + k)]:
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=ACCENT)
    return im.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
for n in (192, 512):
    icon(n).save(OUT / f"icon-{n}.png")
icon(512, pad=0.33).save(OUT / "maskable-512.png")
icon(180).save(OUT / "apple-touch-icon.png")
print("ikoner →", OUT)
