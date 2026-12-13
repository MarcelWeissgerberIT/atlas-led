#!/usr/bin/env python3
"""led_render.py — render a Markdown document as an LED-matrix screen (PNG).

The image is as wide as the LED grid (--cols x --pitch pixels) and exactly as
long as the content needs. Nothing is truncated.

    led_render.py doc.md -o doc-led.png --title "Titel" --meta "projekt · #123"

Layouts:  page   (default) fixed width, height grows with the content
          ticker fixed height (--rows), width grows with the content
Output:   LED look (round dots, glow) or --raw (1 pixel = 1 LED, for real panels)

Requires Pillow and numpy. Fonts come from the baked atlas in ../assets.
"""
import argparse
import gzip
import html
import json
import os
import re
import sys
import unicodedata
from collections import namedtuple

import numpy as np
from PIL import Image, ImageChops, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = os.path.join(HERE, "..", "assets", "ledfont.json.gz")

# ----------------------------------------------------------------- roles/themes
OFF, TEXT, BOLD, H1, H2, H3, CODE, LINK, EM, QUOTE, DIM, ACCENT = range(12)

THEMES = {
    #          OFF           TEXT             BOLD             H1               H2               H3
    #          CODE          LINK             EM               QUOTE            DIM              ACCENT
    "amber": [(26, 17, 6), (255, 166, 0), (255, 214, 96), (255, 236, 170), (255, 200, 40), (255, 214, 96),
              (255, 120, 0), (255, 214, 96), (255, 190, 60), (196, 120, 0), (168, 100, 0), (255, 96, 0)],
    "rgb":   [(18, 19, 24), (232, 232, 222), (255, 255, 255), (0, 224, 255), (255, 186, 0), (64, 255, 128),
              (120, 255, 150), (96, 168, 255), (255, 214, 120), (170, 160, 220), (112, 120, 142), (255, 64, 96)],
    "green": [(8, 22, 10), (48, 232, 72), (160, 255, 170), (210, 255, 214), (110, 255, 130), (160, 255, 170),
              (0, 190, 90), (160, 255, 170), (120, 240, 130), (30, 160, 60), (18, 104, 36), (200, 255, 60)],
    "red":   [(26, 8, 8), (255, 48, 40), (255, 150, 140), (255, 214, 206), (255, 100, 90), (255, 150, 140),
              (220, 30, 60), (255, 150, 140), (255, 110, 100), (176, 30, 26), (112, 18, 16), (255, 170, 0)],
    "white": [(18, 18, 20), (214, 220, 230), (255, 255, 255), (255, 255, 255), (236, 240, 248), (255, 255, 255),
              (170, 184, 204), (255, 255, 255), (232, 236, 244), (150, 158, 172), (88, 94, 106), (255, 255, 255)],
    "blue":  [(8, 14, 28), (60, 150, 255), (170, 214, 255), (220, 238, 255), (110, 186, 255), (170, 214, 255),
              (0, 200, 230), (170, 214, 255), (130, 196, 255), (40, 100, 190), (24, 60, 124), (0, 240, 220)],
}

Style = namedtuple("Style", "role bold ul st")
PLAIN = Style(TEXT, False, False, False)


# ------------------------------------------------------------------------ font
class Face:
    def __init__(self, d):
        self.w, self.h, self.base, self._hex = d["w"], d["h"], d["base"], d["glyphs"]
        self._cache = {}

    def has(self, ch):
        return format(ord(ch), "x") in self._hex

    def glyph(self, ch):
        g = self._cache.get(ch)
        if g is None:
            hx = self._hex.get(format(ord(ch), "x"), "")
            if hx:
                bits = np.unpackbits(np.frombuffer(bytes.fromhex(hx), np.uint8))
                g = bits[: self.w * self.h].reshape(self.h, self.w).astype(bool)
            else:
                g = np.zeros((self.h, self.w), bool)
            self._cache[ch] = g
        return g


class Fonts:
    def __init__(self, path=ATLAS):
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            d = json.load(fh)
        self.s, self.m, self.l = (Face(d[k]) for k in ("s", "m", "l"))

    def face(self, size, bold=False):
        # Body bold is shown by a brighter colour, not a heavier face: at 6 LEDs per
        # character a bold stroke fills the counters and the text gets harder to read.
        return getattr(self, size)


FONTS = None
_SUBST = {" ": " ", " ": " ", " ": " ", " ": " ", " ": " ", "\t": "    ",
          " ": "\n", "‑": "-"}


def clean(text):
    """Map text onto glyphs the LED font has. Emoji and other unknown symbols are
    dropped rather than shown as boxes; accented letters fall back to the base letter."""
    out = []
    for ch in text:
        if ch in _SUBST:
            out.append(_SUBST[ch])
        elif ch == "\n" or FONTS.s.has(ch):
            out.append(ch)
        else:
            cat = unicodedata.category(ch)
            if cat[0] in "MC" or cat in ("So", "Sk") or ord(ch) >= 0x1F000:
                continue
            dec = "".join(c for c in unicodedata.normalize("NFKD", ch) if FONTS.s.has(c))
            out.append(dec or "?")
    return "".join(out)


# --------------------------------------------------------------- inline parser
INLINE = re.compile(r"""
    (?P<esc>\\(?P<escch>[\\`*_{}\[\]()\#+\-.!|~<>]))
  | (?P<code>(?P<ticks>`+)(?P<codetxt>.+?)(?P=ticks)(?!`))
  | (?P<img>!\[(?P<alt>[^\]]*)\]\([^)]*\))
  | (?P<link>\[(?P<ltxt>(?:[^\[\]]|\[[^\]]*\])+)\]\(\s*<?(?P<href>[^)\s>]*)>?(?:\s+["'][^)]*["'])?\s*\))
  | (?P<auto><(?P<autourl>(?:https?://|mailto:)[^>\s]+)>)
  | (?P<url>https?://[^\s<>)\]]+)
  | (?P<br><br\s*/?>)
  | (?P<tag></?[A-Za-z][^>]*>)
  | (?P<bold>\*\*(?=\S)(?P<b1>.+?)(?<=\S)\*\*|__(?=\S)(?P<b2>.+?)(?<=\S)__)
  | (?P<strike>~~(?=\S)(?P<stxt>.+?)(?<=\S)~~)
  | (?P<em>\*(?=\S)(?P<e1>.+?)(?<=\S)\*|(?<![A-Za-z0-9])_(?=\S)(?P<e2>.+?)(?<=\S)_(?![A-Za-z0-9]))
""", re.X | re.S)


def _recolor(st, role):
    """Inline colours apply to body text; headings and quotes keep their own colour."""
    return st._replace(role=role) if st.role in (TEXT, BOLD, EM) else st


def inline(text, st=PLAIN, show_urls=False):
    """Markdown inline text -> list of (char, Style) cells. '\\n' cells are hard breaks."""
    cells = []

    def emit(s, style):
        for ch in clean(html.unescape(s)):
            cells.append((ch, style))

    pos = 0
    for m in INLINE.finditer(text):
        emit(text[pos:m.start()], st)
        pos = m.end()
        g = m.group
        if g("esc"):
            emit(g("escch"), st)
        elif g("code"):
            emit(g("codetxt").strip(), st._replace(role=CODE))
        elif g("img"):
            emit("[Bild: %s]" % g("alt") if g("alt") else "[Bild]", _recolor(st, DIM))
        elif g("link"):
            ls = _recolor(st, LINK)._replace(ul=True)
            cells.extend(inline(g("ltxt"), ls, show_urls))
            href = g("href")
            if show_urls and href and href != g("ltxt"):
                emit(" <%s>" % href, _recolor(st, DIM))
        elif g("auto") or g("url"):
            emit(g("autourl") or g("url"), _recolor(st, LINK)._replace(ul=True))
        elif g("br"):
            cells.append(("\n", st))
        elif g("tag"):
            pass
        elif g("bold"):
            bs = st._replace(bold=True, role=BOLD if st.role == TEXT else st.role)
            cells.extend(inline(g("b1") or g("b2"), bs, show_urls))
        elif g("strike"):
            cells.extend(inline(g("stxt"), st._replace(st=True), show_urls))
        elif g("em"):
            cells.extend(inline(g("e1") or g("e2"), _recolor(st, EM) if st.role == TEXT else st, show_urls))
    emit(text[pos:], st)
    return cells


# ---------------------------------------------------------------- block parser
RE_FENCE = re.compile(r"^\s{0,3}(```+|~~~+)(.*)$")
RE_HEAD = re.compile(r"^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$")
RE_HR = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
RE_LI = re.compile(r"^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$")
RE_TSEP = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
RE_QUOTE = re.compile(r"^\s{0,3}>\s?(.*)$")
RE_TASK = re.compile(r"^\[([ xX])\]\s+(.*)$", re.S)


def _split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|") and not line.endswith("\\|"):
        line = line[:-1]
    return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", line)]


def _join(lines):
    """Join soft-wrapped source lines; two trailing spaces or a backslash is a hard break."""
    out = []
    for i, ln in enumerate(lines):
        hard = ln.endswith("  ") or ln.endswith("\\")
        out.append(ln.rstrip("\\").strip())
        if i < len(lines) - 1:
            out.append("\n" if hard else " ")
    return "".join(out)


def parse(md):
    """Markdown -> list of blocks:
    ("h", level, text) ("p", text) ("li", depth, marker, text) ("code", [lines])
    ("quote", [blocks]) ("table", header, rows, aligns) ("hr",)"""
    lines = md.replace("\r\n", "\n").replace("\r", "\n").expandtabs(4).split("\n")
    blocks, i, n = [], 0, len(lines)

    def starts_block(ln):
        return bool(RE_FENCE.match(ln) or RE_HEAD.match(ln) or RE_HR.match(ln)
                    or RE_LI.match(ln) or RE_QUOTE.match(ln))

    while i < n:
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue
        m = RE_FENCE.match(ln)
        if m:
            fence, body = m.group(1), []
            i += 1
            while i < n and not lines[i].strip().startswith(fence[:3]):
                body.append(lines[i])
                i += 1
            i += 1
            blocks.append(("code", body))
            continue
        m = RE_HEAD.match(ln)
        if m:
            blocks.append(("h", len(m.group(1)), m.group(2)))
            i += 1
            continue
        if RE_HR.match(ln):
            blocks.append(("hr",))
            i += 1
            continue
        if "|" in ln and i + 1 < n and "-" in lines[i + 1] and RE_TSEP.match(lines[i + 1]):
            header = _split_row(ln)
            aligns = []
            for c in _split_row(lines[i + 1]):
                aligns.append("c" if c.startswith(":") and c.endswith(":") else "r" if c.endswith(":") else "l")
            i += 2
            rows = []
            while i < n and lines[i].strip() and "|" in lines[i]:
                rows.append(_split_row(lines[i]))
                i += 1
            blocks.append(("table", header, rows, aligns))
            continue
        if RE_QUOTE.match(ln):
            inner = []
            while i < n and lines[i].strip() and (RE_QUOTE.match(lines[i]) or not starts_block(lines[i])):
                q = RE_QUOTE.match(lines[i])
                inner.append(q.group(1) if q else lines[i])
                i += 1
            blocks.append(("quote", parse("\n".join(inner))))
            continue
        m = RE_LI.match(ln)
        if m:
            depth, marker, parts = len(m.group(1)) // 2, m.group(2), [m.group(3)]
            i += 1
            while i < n and lines[i].strip() and not starts_block(lines[i]) and not (
                    "|" in lines[i] and i + 1 < n and RE_TSEP.match(lines[i + 1])):
                parts.append(lines[i])
                i += 1
            blocks.append(("li", depth, marker, _join(parts)))
            continue
        para = [ln]
        i += 1
        while i < n and lines[i].strip() and not starts_block(lines[i]):
            if re.match(r"^\s{0,3}=+\s*$", lines[i]) or re.match(r"^\s{0,3}-+\s*$", lines[i]):
                break
            para.append(lines[i])
            i += 1
        if i < n and re.match(r"^\s{0,3}=+\s*$", lines[i]):          # setext H1
            blocks.append(("h", 1, _join(para)))
            i += 1
        elif i < n and re.match(r"^\s{0,3}-+\s*$", lines[i]):        # setext H2
            blocks.append(("h", 2, _join(para)))
            i += 1
        else:
            blocks.append(("p", _join(para)))
    return blocks


# ---------------------------------------------------------------------- layout
def wrap(cells, width):
    """Greedy word wrap of a cell list into lines of at most `width` cells."""
    width = max(1, width)
    tokens, word = [], []
    for c in cells:
        if c[0] in (" ", "\n"):
            if word:
                tokens.append(word)
                word = []
            tokens.append(c)
        else:
            word.append(c)
    if word:
        tokens.append(word)
    lines, cur, space = [], [], None
    for t in tokens:
        if isinstance(t, tuple):
            if t[0] == "\n":
                lines.append(cur)
                cur, space = [], None
            elif cur:
                space = t
            continue
        need = len(t) + (1 if space and cur else 0)
        if cur and len(cur) + need > width:
            lines.append(cur)
            cur, space = [], None
        if space and cur:
            cur.append(space)
        space = None
        while len(t) > width - len(cur):                 # word longer than the line
            room = width - len(cur)
            cur.extend(t[:room])
            t = t[room:]
            lines.append(cur)
            cur = []
        cur.extend(t)
    if cur or not lines:
        lines.append(cur)
    return lines


class Page:
    """Collects draw operations in LED coordinates while the y cursor moves down."""

    def __init__(self, cols, pad, leading):
        self.cols, self.pad, self.leading = cols, pad, leading
        self.ops, self.y, self.breaks = [], pad, []

    def text(self, x, cells, size="s", y=None):
        if cells:
            self.ops.append(("t", x, self.y if y is None else y, cells, size))

    def hline(self, x0, x1, role, thick=1, step=1):
        self.ops.append(("h", x0, x1, self.y, thick, role, step))
        self.y += thick

    def vline(self, x, y0, y1, role, thick=1, step=1):
        self.ops.append(("v", x, y0, y1, thick, role, step))

    def gap(self, dy):
        self.y += dy
        self.breaks.append(self.y)

    def lines(self, x, lines, size="s", bold_face=False):
        f = FONTS.face(size, bold_face)
        for ln in lines:
            self.text(x, ln, size)
            self.y += f.h + (self.leading if size == "s" else self.leading + 1)
            self.breaks.append(self.y)


def lay_blocks(pg, blocks, x, width, base=PLAIN, opts=None):
    """Lay out blocks into the column [x, x+width) in LED units."""
    fw = FONTS.s.w
    chars = max(4, width // fw)
    GAP = 6
    prev = None
    for b in blocks:
        kind = b[0]
        if prev is not None and not (kind == "li" and prev == "li"):
            pg.gap(GAP + (5 if kind == "h" and b[1] <= 2 else 0))
        elif prev == "li":
            pg.gap(2)
        prev = kind

        if kind == "h":
            level = b[1]
            if base.role == QUOTE:
                role, size = QUOTE, "s"
            else:
                role, size = ((H1, "l"), (H2, "m"), (H3, "s"))[min(level, 3) - 1]
            st = Style(role, True, False, False)
            f = FONTS.face(size, True)
            pg.lines(x, wrap(inline(b[2], st, opts.show_urls), max(4, width // f.w)), size, True)
            if level == 1 and base.role != QUOTE:
                pg.y += 1
                pg.hline(x, x + width, H1, thick=2)
                pg.y += 2
            elif level == 2 and base.role != QUOTE:
                pg.hline(x, x + width, H2, step=2)
                pg.y += 2
        elif kind == "p":
            pg.lines(x, wrap(inline(b[1], base, opts.show_urls), chars))
        elif kind == "li":
            depth, marker, text = b[1], b[2], b[3]
            task = RE_TASK.match(text)
            if task:
                done = task.group(1) != " "
                box = "☑" if done else "☐"
                mark = box if FONTS.s.has(box) else ("[x]" if done else "[ ]")
                text = task.group(2)
            elif marker[0].isdigit():
                mark = marker[:-1] + "."
            else:
                mark = ("•", "◦", "▪")[min(depth, 2)]
            mst = Style(ACCENT if base.role != QUOTE else QUOTE, True, False, False)
            ix = x + depth * 2 * fw
            tx = ix + (len(mark) + 1) * fw
            pg.text(ix, [(c, mst) for c in mark])
            pg.lines(tx, wrap(inline(text, base, opts.show_urls), max(4, (x + width - tx) // fw)))
        elif kind == "code":
            y0 = pg.y
            st = Style(CODE, False, False, False)
            cw = max(4, (width - 2 * fw) // fw)
            rows = []
            for ln in b[1] or [""]:
                ln = clean(ln).replace("\n", " ")
                rows.extend([ln[k:k + cw] for k in range(0, len(ln), cw)] or [""])
            pg.lines(x + 2 * fw, [[(c, st) for c in r] for r in rows])
            pg.vline(x + 1, y0, pg.y - pg.leading, CODE, thick=2, step=2)
        elif kind == "quote":
            y0 = pg.y
            lay_blocks(pg, b[1], x + 2 * fw, width - 2 * fw, Style(QUOTE, False, False, False), opts)
            pg.vline(x + 1, y0, pg.y - pg.leading, QUOTE, thick=2)
        elif kind == "hr":
            pg.y += 2
            pg.hline(x, x + width, DIM, step=3)
            pg.y += 2
        elif kind == "table":
            lay_table(pg, b, x, width, base, opts)


def lay_table(pg, b, x, width, base, opts):
    fw = FONTS.s.w
    header, rows, aligns = b[1], b[2], b[3]
    ncol = max([len(header)] + [len(r) for r in rows])
    pad_row = lambda r: list(r) + [""] * (ncol - len(r))
    aligns = (aligns + ["l"] * ncol)[:ncol]
    hst = Style(BOLD if base.role == TEXT else base.role, True, False, False)
    hcells = [inline(c, hst, opts.show_urls) for c in pad_row(header)]
    rcells = [[inline(c, base, opts.show_urls) for c in pad_row(r)] for r in rows]
    avail = width // fw - 3 * (ncol - 1)

    if avail < 4 * ncol:
        # Too many columns for this grid: one "Header: value" record per row, so nothing is lost.
        for ri, r in enumerate(rcells):
            if ri:
                pg.y += 2
                pg.hline(x, x + width, DIM, step=3)
                pg.gap(3)
            for ci, cell in enumerate(r):
                if not cell:
                    continue
                label = hcells[ci] + [(":", hst), (" ", base)] if hcells[ci] else []
                pg.lines(x, wrap(label + cell, width // fw))
        return

    nat = [max([len(hcells[c])] + [len(r[c]) for r in rcells] + [1]) for c in range(ncol)]
    # Column widths: start every column at its longest word, then hand the spare
    # characters one by one to the column that still wraps the most. Short columns
    # (IDs, status) stay narrow and the long text column gets the room.
    allrows = [hcells] + rcells

    def longest_word(cells):
        best = run = 0
        for ch, _ in cells:
            run = 0 if ch in " \n" else run + 1
            best = max(best, run)
        return best

    cap = max(4, avail // ncol)
    w = [min(nat[c], max(3, min(cap, max(longest_word(r[c]) for r in allrows)))) for c in range(ncol)]
    while sum(w) > avail:
        k = max(range(ncol), key=lambda c: w[c])
        w[k] -= 1
    for _ in range(avail - sum(w)):
        grow = [c for c in range(ncol) if w[c] < nat[c]]
        if not grow:
            break
        k = max(grow, key=lambda c: sum(-(-len(r[c]) // w[c]) for r in allrows))
        w[k] += 1
    xs, cx = [], x
    for c in range(ncol):
        xs.append(cx)
        cx += (w[c] + 3) * fw
    right = xs[-1] + w[-1] * fw
    y_top = pg.y

    def row(cells):
        wrapped = [wrap(cells[c], w[c]) for c in range(ncol)]
        f = FONTS.s
        for li in range(max(len(v) for v in wrapped)):
            for c in range(ncol):
                if li < len(wrapped[c]):
                    ln = wrapped[c][li]
                    off = {"l": 0, "r": w[c] - len(ln), "c": (w[c] - len(ln)) // 2}[aligns[c]]
                    pg.text(xs[c] + off * fw, ln)
            pg.y += f.h + pg.leading

    row(hcells)
    pg.hline(x, right, hst.role)
    pg.y += 2
    for ri, r in enumerate(rcells):
        if ri:
            pg.hline(x, right, DIM, step=3)
            pg.y += 2
        row(r)
        pg.breaks.append(pg.y)
    for c in range(1, ncol):
        pg.vline(xs[c] - 2 * fw + fw // 2, y_top, pg.y - pg.leading, DIM, step=2)


def build_page(blocks, opts):
    pg = Page(opts.cols, opts.pad, opts.leading)
    x, width = opts.pad, opts.cols - 2 * opts.pad
    if opts.title:
        st = Style(H1, True, False, False)
        pg.lines(x, wrap([(c, st) for c in clean(opts.title)], max(4, width // FONTS.l.w)), "l", True)
    if opts.meta:
        st = Style(DIM, False, False, False)
        pg.lines(x, wrap([(c, st) for c in clean(opts.meta)], width // FONTS.s.w))
    if opts.title or opts.meta:
        pg.y += 1
        pg.hline(x, x + width, ACCENT, thick=2)
        pg.gap(7)
    lay_blocks(pg, blocks, x, width, PLAIN, opts)
    if opts.footer:
        pg.gap(8)
        pg.hline(x, x + width, DIM, step=3)
        pg.y += 3
        st = Style(DIM, False, False, False)
        for ln in wrap([(c, st) for c in clean(opts.footer)], width // FONTS.s.w):
            pg.text(x + (width - len(ln) * FONTS.s.w) // 2, ln)
            pg.y += FONTS.s.h + pg.leading
    height = pg.y + opts.pad - (pg.leading if pg.ops else 0)
    return pg, max(height, 2 * opts.pad + FONTS.s.h)


def build_ticker(blocks, opts):
    """Everything on one line; the image grows sideways with the content."""
    sep = [(c, Style(ACCENT, True, False, False)) for c in "  ◆  "]
    runs = []

    def flat(bs, base):
        for b in bs:
            k = b[0]
            if k == "h":
                runs.append(inline(b[2], Style((H1, H2, H3)[min(b[1], 3) - 1], True, False, False)))
            elif k == "p":
                runs.append(inline(b[1], base))
            elif k == "li":
                runs.append([("•", Style(ACCENT, True, False, False)), (" ", base)] + inline(b[3], base))
            elif k == "code":
                runs.append([(c, Style(CODE, False, False, False)) for c in clean(" ".join(s.strip() for s in b[1]))])
            elif k == "quote":
                flat(b[1], Style(QUOTE, False, False, False))
            elif k == "table":
                for r in [b[1]] + b[2]:
                    runs.append(inline(" | ".join(r), base))

    if opts.title:
        runs.append([(c, Style(H1, True, False, False)) for c in clean(opts.title)])
    flat(blocks, PLAIN)
    cells = []
    for r in runs:
        r = [(" " if c == "\n" else c, s) for c, s in r]
        if r:
            cells.extend((sep if cells else []) + r)
    size = "s"
    for cand in ("l", "m"):
        if FONTS.face(cand, True).h + 2 <= opts.rows:
            size = cand
            break
    f = FONTS.face(size, False)
    pg = Page(opts.pad * 2 + len(cells) * f.w, opts.pad, 0)
    pg.text(opts.pad, cells, size, y=max(0, (opts.rows - f.h) // 2))
    return pg, opts.rows


# ------------------------------------------------------------------- rasterize
def rasterize(pg, height):
    """Draw operations -> uint8 role map (height x cols). 0 = LED off."""
    cols = pg.cols
    roles = np.zeros((height, cols), np.uint8)
    for op in pg.ops:
        if op[0] == "t":
            _, x, y, cells, size = op
            for ch, st in cells:
                f = FONTS.face(size, st.bold)
                if x >= cols:
                    break
                if ch != " ":
                    g = f.glyph(ch)
                    h, w = min(f.h, height - y), min(f.w, cols - x)
                    if h > 0 and w > 0 and x >= 0 and y >= 0:
                        roles[y:y + h, x:x + w][g[:h, :w]] = st.role
                if st.ul and 0 <= y + f.base + 1 < height:
                    roles[y + f.base + 1, max(0, x):x + f.w] = st.role
                if st.st and 0 <= y + f.base - f.h // 4 < height:
                    roles[y + f.base - f.h // 4, max(0, x):x + f.w] = st.role
                x += f.w
        elif op[0] == "h":
            _, x0, x1, y, thick, role, step = op
            roles[y:y + thick, x0:x1:step] = role
        elif op[0] == "v":
            _, x, y0, y1, thick, role, step = op
            roles[y0:y1:step, x:x + thick] = role
    return roles


def led_image(roles, palette, pitch, glow=True, seed=7):
    """Role map -> RGB image with round LED dots, dark unlit LEDs and a soft glow."""
    h, w = roles.shape
    pal = np.array(palette, np.uint8)
    lit = roles > 0
    rng = np.random.default_rng(seed)
    out = Image.new("RGB", (w * pitch, h * pitch))

    # One LED: an antialiased disc that leaves a dark gap to its neighbours.
    ss = 8
    yy, xx = np.mgrid[0:pitch * ss, 0:pitch * ss]
    c = (pitch * ss - 1) / 2.0
    disc = ((xx - c) ** 2 + (yy - c) ** 2 <= (pitch * ss * 0.43) ** 2).astype(np.float32)
    dot = (disc.reshape(pitch, ss, pitch, ss).mean(axis=(1, 3)) * 255).astype(np.uint8)

    CH, OV = 1024, 6                                     # work in strips to keep memory flat
    for y0 in range(0, h, CH):
        y1 = min(h, y0 + CH)
        a0, a1 = max(0, y0 - OV), min(h, y1 + OV)
        rgb = pal[roles[a0:a1]]                          # (n, w, 3)
        jitter = rng.integers(218, 256, size=(a1 - a0, w, 1), dtype=np.uint16)   # LEDs are never identical
        rgb_lit = np.where(lit[a0:a1, :, None], (rgb.astype(np.uint16) * jitter >> 8).astype(np.uint8), 0)
        base = np.where(lit[a0:a1, :, None], rgb_lit, pal[OFF]).astype(np.uint8)

        n = a1 - a0
        big = Image.fromarray(base, "RGB").resize((w * pitch, n * pitch), Image.NEAREST)
        mask = Image.fromarray(np.tile(dot, (n, w)), "L")
        strip = ImageChops.multiply(big, Image.merge("RGB", (mask, mask, mask)))
        if glow:
            g = Image.fromarray(rgb_lit, "RGB").resize((w * 2, n * 2), Image.BILINEAR)
            g = g.filter(ImageFilter.GaussianBlur(2.4)).resize((w * pitch, n * pitch), Image.BILINEAR)
            strip = ImageChops.add(strip, g.point(lambda v: v * 0.55))
        out.paste(strip.crop((0, (y0 - a0) * pitch, w * pitch, (y1 - a0) * pitch)), (0, y0 * pitch))
    return out


def raw_image(roles, palette, scale=1):
    pal = np.array(palette, np.uint8)
    pal[OFF] = 0
    im = Image.fromarray(pal[roles], "RGB")
    return im.resize((im.width * scale, im.height * scale), Image.NEAREST) if scale > 1 else im


# ------------------------------------------------------------------------ main
def main(argv=None):
    global FONTS
    ap = argparse.ArgumentParser(description="Render Markdown as an LED-matrix screen (PNG).")
    ap.add_argument("input", help="Markdown file, or - for stdin")
    ap.add_argument("-o", "--output", default="led-screen.png")
    ap.add_argument("--title", default="", help="banner title (e.g. the Atlas record title)")
    ap.add_argument("--meta", default="", help="small line under the title (project, ref, date)")
    ap.add_argument("--footer", default="", help="small centred line at the very end")
    ap.add_argument("--theme", default="amber", choices=sorted(THEMES))
    ap.add_argument("--layout", default="page", choices=("page", "ticker"))
    ap.add_argument("--cols", type=int, default=240, help="LEDs per row (page layout)")
    ap.add_argument("--rows", type=int, default=32, help="LEDs per column (ticker layout)")
    ap.add_argument("--pitch", type=int, default=5, help="output pixels per LED")
    ap.add_argument("--pad", type=int, default=7, help="empty LEDs around the content")
    ap.add_argument("--leading", type=int, default=2, help="extra LED rows between text lines")
    ap.add_argument("--raw", action="store_true", help="1 pixel = 1 LED, black background (for real panels)")
    ap.add_argument("--raw-scale", type=int, default=1, help="integer upscale for --raw")
    ap.add_argument("--no-glow", action="store_true")
    ap.add_argument("--show-urls", action="store_true", help="print link targets after the link text")
    ap.add_argument("--max-height", type=int, default=0,
                    help="split into several images of at most this many output pixels (0 = one image)")
    opts = ap.parse_args(argv)
    if opts.cols < 60 or opts.pitch < 2 or opts.rows < 13:
        ap.error("--cols must be >= 60, --pitch >= 2, --rows >= 13")

    FONTS = Fonts()
    md = sys.stdin.read() if opts.input == "-" else open(opts.input, encoding="utf-8").read()
    blocks = parse(md)
    if opts.layout == "ticker":
        pg, height = build_ticker(blocks, opts)
    else:
        pg, height = build_page(blocks, opts)
    roles = rasterize(pg, height)
    palette = THEMES[opts.theme]
    px = opts.raw_scale if opts.raw else opts.pitch

    # Optional split at line boundaries so no text line is cut in half.
    cuts = [0]
    if opts.max_height and opts.layout == "page" and height * px > opts.max_height:
        limit = max(40, opts.max_height // px)
        breaks = sorted(set(pg.breaks))
        while height - cuts[-1] > limit:
            ok = [b for b in breaks if cuts[-1] < b <= cuts[-1] + limit]
            cuts.append(ok[-1] if ok else cuts[-1] + limit)
    cuts.append(height)

    stem, ext = os.path.splitext(opts.output)
    files = []
    for k in range(len(cuts) - 1):
        part = roles[cuts[k]:cuts[k + 1]]
        im = raw_image(part, palette, opts.raw_scale) if opts.raw else led_image(part, palette, opts.pitch,
                                                                                not opts.no_glow)
        path = opts.output if len(cuts) == 2 else "%s-%02d%s" % (stem, k + 1, ext or ".png")
        im.save(path)
        files.append({"file": path, "width": im.width, "height": im.height})
    info = {"files": files, "led_grid": [int(roles.shape[1]), int(roles.shape[0])],
            "blocks": len(blocks), "lit_leds": int((roles > 0).sum()),
            "theme": opts.theme, "layout": opts.layout}
    if len(files) == 1 and max(files[0]["width"], files[0]["height"]) > 8000:
        info["hint"] = ("Longer than 8000 px: chat apps and phones often show such images scaled down. "
                        "The file itself is complete; send it zipped for full size, or split it at line "
                        "boundaries with --max-height 8000.")
    print(json.dumps(info, ensure_ascii=False))


if __name__ == "__main__":
    main()
