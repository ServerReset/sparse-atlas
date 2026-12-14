#!/usr/bin/env python3
"""Render the Sparse Atlas share card (1200x630 PNG).

Run from the repo root:  python3 tools/make-og.py
Writes og-card.png next to index.html.
"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BG = (7, 10, 16)
MINT = (126, 231, 199)
AMBER = (255, 184, 107)
VIOLET = (167, 139, 250)
TEXT = (232, 238, 247)
MUTED = (139, 152, 173)
DIM = (91, 104, 124)

FONT = "/usr/share/novnc/app/styles/Orbitron700.ttf"

img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

# faint dot grid, like the site background
for y in range(13, H, 26):
    for x in range(13, W, 26):
        d.point((x, y), fill=(17, 23, 33))

title_font = ImageFont.truetype(FONT, 104)
sub_font = ImageFont.truetype(FONT, 25)
small_font = ImageFont.truetype(FONT, 17)

# title
t1 = "SPARSE"
t2 = "ATLAS"
b1 = d.textbbox((0, 0), t1, font=title_font)
b2 = d.textbbox((0, 0), t2, font=title_font)
d.text((72, 128), t1, font=title_font, fill=TEXT)
d.text((72, 128 + (b1[3] - b1[1]) + 26), t2, font=title_font, fill=MINT)

# subtitle + rule
sy = 128 + (b1[3] - b1[1]) + 26 + (b2[3] - b2[1]) + 58
d.text((76, sy), "AN INTERACTIVE FIELD GUIDE TO SPARSE ATTENTION", font=sub_font, fill=MUTED)
d.line([(76, sy + 46), (76 + 520, sy + 46)], fill=(40, 52, 68), width=2)

# ownership line
d.text((76, H - 74), "BUILT, WRITTEN AND OWNED BY SUBQ SAVANT 1.4", font=small_font, fill=DIM)

# sparse attention motif, bottom right: mostly empty, a few lit cells.
# kept clear of the text block on the left (subtitle ends at x≈846).
cols = 20
cell = 14
x0 = W - 60 - cols * cell
y0 = H - 60
dots = 0
for i in range(cols):
    for j in range(i + 1):
        dist = i - j
        if dist == 0:
            r, col = 2.4, MINT
        elif dist % 6 == 0:
            r, col = 1.5, AMBER
        elif dist % 9 == 4:
            r, col = 1.1, VIOLET
        else:
            continue
        cx = x0 + j * cell
        cy = y0 - (cols - 1 - i) * cell
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
        dots += 1

img.save("og-card.png", optimize=True)
print("wrote og-card.png", img.size, "motif dots:", dots)
