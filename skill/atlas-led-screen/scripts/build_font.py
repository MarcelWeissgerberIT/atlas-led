#!/usr/bin/env python3
"""Bake DejaVu Sans Mono into a tiny 1-bit glyph atlas (assets/ledfont.json.gz).

Only needed to regenerate the atlas (other sizes, other font). The renderer
itself reads the baked atlas and needs no font files at runtime.

Usage: build_font.py [FONT_DIR] [OUT]
Requires: Pillow (with FreeType), fontTools, numpy.
"""
import gzip, json, os, sys, unicodedata
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

FONT_DIR = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/dejavu"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "assets", "ledfont.json.gz")

# key -> (file, pixel size).  s = body, m = H2, l = H1/title
FACES = {
    "s":  ("DejaVuSansMono.ttf", 10),
    "m":  ("DejaVuSansMono-Bold.ttf", 15),
    "l":  ("DejaVuSansMono-Bold.ttf", 20),
}


def bake(path, size):
    font = ImageFont.truetype(path, size)
    asc, desc = font.getmetrics()
    w, h = int(round(font.getlength("M"))), asc + desc
    glyphs = {}
    for cp in sorted(TTFont(path).getBestCmap()):
        if cp < 0x20 or 0x7F <= cp < 0xA0 or cp >= 0x3000:
            continue
        ch = chr(cp)
        if unicodedata.category(ch) in ("Mn", "Me", "Cf", "Cc"):
            continue
        im = Image.new("1", (w, h), 0)
        d = ImageDraw.Draw(im)
        d.fontmode = "1"                      # no antialiasing: one LED is on or off
        d.text((0, 0), ch, font=font, fill=1)
        a = np.array(im, dtype=bool)
        glyphs[format(cp, "x")] = np.packbits(a.ravel()).tobytes().hex() if a.any() else ""
    return {"w": w, "h": h, "base": asc, "glyphs": glyphs}


atlas = {k: bake(os.path.join(FONT_DIR, f), s) for k, (f, s) in FACES.items()}
with gzip.open(OUT, "wt", encoding="utf-8", compresslevel=9) as fh:
    json.dump(atlas, fh, separators=(",", ":"))
for k, v in atlas.items():
    print(k, v["w"], v["h"], v["base"], len(v["glyphs"]))
print(os.path.getsize(OUT), "bytes")
