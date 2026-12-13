#!/usr/bin/env python3
"""Baut ledfont.js aus der Pixelschrift des Skills atlas-led-screen.

Aufruf: schrift_bauen.py PFAD/ledfont.json.gz ZIEL/ledfont.js
Nimmt nur die Zeichen mit, die in Atlas-Texten vorkommen, damit die Seite klein bleibt.
"""
import base64, gzip, json, sys

# Von-bis-Bereiche je Schriftgröße (s = Text, m = Zwischentitel, l = Titel und Zahlen)
KERN = [(0x20, 0x7E), (0xA0, 0x17F), (0x2010, 0x2027), (0x2030, 0x203A), (0x20AC, 0x20AC),
        (0x2122, 0x2122), (0x2190, 0x2199), (0x25A0, 0x25FF)]
VOLL = KERN + [(0x370, 0x3FF), (0x400, 0x45F), (0x2070, 0x209C), (0x2100, 0x214F), (0x219A, 0x21FF),
               (0x2200, 0x22FF), (0x2300, 0x23CF), (0x2500, 0x259F), (0x2600, 0x26FF), (0x2701, 0x27BF)]

quelle = json.load(gzip.open(sys.argv[1]))
raus = {}
for name, bereiche in (("s", VOLL), ("m", KERN), ("l", KERN)):
    f = quelle[name]
    laenge = (f["w"] * f["h"] + 7) // 8
    cps = sorted({c for a, b in bereiche for c in range(a, b + 1) if format(c, "x") in f["glyphs"]})
    paare, daten = [], bytearray()
    for c in cps:
        if paare and paare[-1][0] + paare[-1][1] == c:
            paare[-1][1] += 1
        else:
            paare.append([c, 1])
        daten += bytes.fromhex(f["glyphs"][format(c, "x")]).ljust(laenge, b"\0")
    raus[name] = {"w": f["w"], "h": f["h"], "base": f["base"],
                  "cp": [z for p in paare for z in p], "d": base64.b64encode(daten).decode()}
    print(name, len(cps), "Zeichen")
with open(sys.argv[2], "w") as fh:
    fh.write("// Pixelschrift, gebaut mit werkzeug/schrift_bauen.py aus DejaVu Sans Mono (Lizenz: LICENSE-DejaVu.txt)\n")
    fh.write("window.LEDFONT=" + json.dumps(raus, separators=(",", ":")) + ";\n")
