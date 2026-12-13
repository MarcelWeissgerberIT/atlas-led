// LED-Wand: Pixelschrift, Markdown-Umbruch und das Zeichnen der Punkte.
// Maße in diesem Teil sind immer LEDs, nie Bildpixel.
(() => {
'use strict';

// ---------------------------------------------------------------- Farbrollen
const NAMEN = ['AUS', 'TEXT', 'BOLD', 'H1', 'H2', 'H3', 'CODE', 'LINK', 'EM', 'QUOTE', 'DIM', 'ACCENT',
  'ROT', 'GRUEN', 'GELB', 'BLAU', 'MAGENTA', 'CYAN', 'ORANGE', 'ZEILE'];
const R = Object.fromEntries(NAMEN.map((n, i) => [n, i]));

// Je Farbe: 12 Rollen wie im Skill atlas-led-screen, dann die Signalfarben, zuletzt die schwach leuchtende Zeile.
const einfarbig = (zwoelf, zeile) => {
  const b = zwoelf[R.BOLD], a = zwoelf[R.ACCENT], h = zwoelf[R.H2];
  return [...zwoelf, a, h, b, h, b, b, a, zeile];
};
const FARBEN = {
  rgb: [[24, 26, 32], [232, 232, 222], [255, 255, 255], [0, 224, 255], [255, 186, 0], [64, 255, 128],
    [120, 255, 150], [96, 168, 255], [255, 214, 120], [170, 160, 220], [128, 136, 158], [255, 64, 96],
    [255, 66, 58], [58, 236, 110], [255, 206, 40], [84, 156, 255], [236, 104, 255], [0, 224, 255], [255, 138, 30], [30, 44, 74]],
  amber: einfarbig([[30, 21, 9], [255, 166, 0], [255, 214, 96], [255, 236, 170], [255, 200, 40], [255, 214, 96],
    [255, 120, 0], [255, 214, 96], [255, 190, 60], [196, 120, 0], [178, 108, 0], [255, 96, 0]], [66, 40, 6]),
  green: einfarbig([[11, 26, 13], [48, 232, 72], [160, 255, 170], [210, 255, 214], [110, 255, 130], [160, 255, 170],
    [0, 190, 90], [160, 255, 170], [120, 240, 130], [30, 160, 60], [24, 140, 48], [200, 255, 60]], [14, 58, 22]),
  red: einfarbig([[30, 11, 11], [255, 60, 50], [255, 150, 140], [255, 214, 206], [255, 100, 90], [255, 150, 140],
    [220, 30, 60], [255, 150, 140], [255, 110, 100], [186, 40, 34], [170, 34, 30], [255, 170, 0]], [70, 16, 14]),
  white: einfarbig([[24, 24, 27], [214, 220, 230], [255, 255, 255], [255, 255, 255], [236, 240, 248], [255, 255, 255],
    [170, 184, 204], [255, 255, 255], [232, 236, 244], [150, 158, 172], [124, 131, 145], [255, 255, 255]], [48, 50, 58]),
};

// ------------------------------------------------------------------- Schrift
class Schnitt {
  constructor(d) {
    this.w = d.w; this.h = d.h; this.base = d.base;
    this.bytes = Uint8Array.from(atob(d.d), c => c.charCodeAt(0));
    this.laenge = (d.w * d.h + 7) >> 3;
    this.platz = new Map();
    let n = 0;
    for (let i = 0; i < d.cp.length; i += 2) for (let k = 0; k < d.cp[i + 1]; k++) this.platz.set(d.cp[i] + k, n++);
    this.cache = new Map();
  }
  hat(ch) { return this.platz.has(ch.codePointAt(0)); }
  // Leuchtende Punkte eines Zeichens als [x, y, x, y, ...]
  punkte(ch) {
    let p = this.cache.get(ch);
    if (p) return p;
    p = [];
    const i = this.platz.get(ch.codePointAt(0));
    if (i !== undefined) {
      const ab = i * this.laenge;
      for (let b = 0; b < this.w * this.h; b++) {
        if (this.bytes[ab + (b >> 3)] & (128 >> (b & 7))) p.push(b % this.w, (b / this.w) | 0);
      }
    }
    this.cache.set(ch, p);
    return p;
  }
}
const F = { s: new Schnitt(window.LEDFONT.s), m: new Schnitt(window.LEDFONT.m), l: new Schnitt(window.LEDFONT.l) };

// Text auf vorhandene Zeichen abbilden. Emoji fallen weg, Akzente fallen notfalls auf den Grundbuchstaben.
function sauber(text) {
  let aus = '';
  for (const ch of String(text)) {
    if (ch === '\n') aus += ch;
    else if (ch === '\t') aus += '    ';
    else if (/[  -  ]/.test(ch)) aus += ' ';
    else if (ch === '‑') aus += '-';
    else if (ch === ' ') aus += '\n';
    else if (F.s.hat(ch)) aus += ch;
    else if (/[\p{M}\p{C}\p{So}\p{Sk}]/u.test(ch) || ch.codePointAt(0) >= 0x1f000) continue;
    else aus += [...ch.normalize('NFKD')].filter(c => F.s.hat(c)).join('') || '?';
  }
  return aus;
}

// ----------------------------------------------------------- Markdown: Zeile
// Eine Zelle ist [Zeichen, Stil]. Stil: r Rolle, u unterstrichen, s durchgestrichen, h Linkziel.
const stil = (r, mehr) => ({ r, u: false, s: false, h: null, ...mehr });
const NORMAL = stil(R.TEXT);
const INLINE = new RegExp([
  '\\\\(?<esc>[\\\\`*_{}\\[\\]()#+\\-.!|~<>])',
  '(?<t>`+)(?<code>.+?)\\k<t>(?!`)',
  '(?<img>!\\[(?<alt>[^\\]]*)\\]\\([^)]*\\))',
  '\\[(?<ltxt>(?:[^\\[\\]]|\\[[^\\]]*\\])+)\\]\\(\\s*<?(?<href>[^)\\s>]*)>?(?:\\s+["\'][^)]*["\'])?\\s*\\)',
  '<(?<auto>(?:https?://|mailto:)[^>\\s]+)>',
  '(?<url>https?://[^\\s<>)\\]]+)',
  '(?<rec>(?<![\\w/])/r/\\d+)',
  '(?<br><br\\s*/?>)',
  '(?<tag></?[A-Za-z][^>]*>)',
  '\\*\\*(?=\\S)(?<b1>.+?)(?<=\\S)\\*\\*',
  '__(?=\\S)(?<b2>.+?)(?<=\\S)__',
  '~~(?=\\S)(?<st>.+?)(?<=\\S)~~',
  '\\*(?=\\S)(?<e1>.+?)(?<=\\S)\\*',
  '(?<![A-Za-z0-9])_(?=\\S)(?<e2>.+?)(?<=\\S)_(?![A-Za-z0-9])',
].join('|'), 'gs');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const entitaeten = s => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+);/g, (g, n) =>
  n[0] === '#' ? (+n.slice(1) < 0x110000 ? String.fromCodePoint(+n.slice(1)) : '') : ENT[n]);
const umfaerben = (st, r) => [R.TEXT, R.BOLD, R.EM].includes(st.r) ? { ...st, r } : st;
const zellen = (text, st) => [...sauber(text)].map(c => [c, st]);

function inline(text, st = NORMAL) {
  const aus = [];
  const roh = (s, x) => { for (const z of zellen(entitaeten(s), x)) aus.push(z); };
  const rein = liste => { for (const z of liste) aus.push(z); };
  let pos = 0;
  for (const m of text.matchAll(INLINE)) {
    const g = m.groups;
    roh(text.slice(pos, m.index), st);
    pos = m.index + m[0].length;
    if (g.esc) roh(g.esc, st);
    else if (g.code) roh(g.code.trim(), { ...st, r: R.CODE });
    else if (g.img) roh(g.alt ? `[Bild: ${g.alt}]` : '[Bild]', umfaerben(st, R.DIM));
    else if (g.ltxt) rein(inline(g.ltxt, { ...umfaerben(st, R.LINK), u: true, h: g.href || null }));
    else if (g.auto || g.url || g.rec) {
      const z = g.auto || g.url || g.rec;
      roh(z, { ...umfaerben(st, R.LINK), u: true, h: z });
    } else if (g.br) aus.push(['\n', st]);
    else if (g.b1 || g.b2) rein(inline(g.b1 || g.b2, st.r === R.TEXT ? { ...st, r: R.BOLD } : st));
    else if (g.st) rein(inline(g.st, { ...st, s: true }));
    else if (g.e1 || g.e2) rein(inline(g.e1 || g.e2, st.r === R.TEXT ? { ...st, r: R.EM } : st));
  }
  roh(text.slice(pos), st);
  return aus;
}

// ---------------------------------------------------------- Markdown: Blöcke
const ZAUN = /^\s{0,3}(```+|~~~+)(.*)$/, KOPF = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  STRICH = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/, PUNKT = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/,
  TRENN = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/, ZITAT = /^\s{0,3}>\s?(.*)$/;
const faengtAn = z => ZAUN.test(z) || KOPF.test(z) || STRICH.test(z) || PUNKT.test(z) || ZITAT.test(z);
const spalten = z => z.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
const verbinde = zs => zs.map((z, i) =>
  z.replace(/\\+$/, '').trim() + (i < zs.length - 1 ? (/( {2}|\\)$/.test(z) ? '\n' : ' ') : '')).join('');

function lese(md) {
  const zs = String(md || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const aus = [];
  for (let i = 0; i < zs.length;) {
    const z = zs[i];
    let m;
    if (!z.trim()) { i++; continue; }
    if ((m = ZAUN.exec(z))) {
      const inhalt = [];
      for (i++; i < zs.length && !zs[i].trim().startsWith(m[1].slice(0, 3)); i++) inhalt.push(zs[i]);
      i++;
      aus.push({ art: 'code', zeilen: inhalt });
    } else if ((m = KOPF.exec(z))) {
      aus.push({ art: 'h', stufe: m[1].length, text: m[2] });
      i++;
    } else if (STRICH.test(z)) {
      aus.push({ art: 'hr' });
      i++;
    } else if (z.includes('|') && i + 1 < zs.length && zs[i + 1].includes('-') && TRENN.test(zs[i + 1])) {
      const kopf = spalten(z);
      const seite = spalten(zs[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'c' : 'r') : 'l');
      const reihen = [];
      for (i += 2; i < zs.length && zs[i].trim() && zs[i].includes('|'); i++) reihen.push(spalten(zs[i]));
      aus.push({ art: 'tabelle', kopf, reihen, seite });
    } else if (ZITAT.test(z)) {
      const innen = [];
      for (; i < zs.length && zs[i].trim() && (ZITAT.test(zs[i]) || !faengtAn(zs[i])); i++) {
        const q = ZITAT.exec(zs[i]);
        innen.push(q ? q[1] : zs[i]);
      }
      aus.push({ art: 'zitat', bloecke: lese(innen.join('\n')) });
    } else if ((m = PUNKT.exec(z))) {
      const teile = [m[3]];
      for (i++; i < zs.length && zs[i].trim() && !faengtAn(zs[i]); i++) teile.push(zs[i]);
      aus.push({ art: 'li', tiefe: m[1].length >> 1, zeichen: m[2], text: verbinde(teile) });
    } else {
      const absatz = [z];
      let stufe = 0;
      for (i++; i < zs.length && zs[i].trim() && !faengtAn(zs[i]); i++) {
        if (/^\s{0,3}=+\s*$/.test(zs[i])) { stufe = 1; i++; break; }
        if (/^\s{0,3}-+\s*$/.test(zs[i])) { stufe = 2; i++; break; }
        absatz.push(zs[i]);
      }
      aus.push(stufe ? { art: 'h', stufe, text: verbinde(absatz) } : { art: 'p', text: verbinde(absatz) });
    }
  }
  return aus;
}

// ------------------------------------------------------------------- Umbruch
function umbruch(zs, breite) {
  breite = Math.max(1, breite);
  const zeilen = [];
  let zeile = [], wort = [], luecke = null;
  const setze = () => {
    if (!wort.length) return;
    let w = wort;
    wort = [];
    if (zeile.length && zeile.length + w.length + (luecke ? 1 : 0) > breite) { zeilen.push(zeile); zeile = []; luecke = null; }
    if (luecke && zeile.length) zeile.push(luecke);
    luecke = null;
    while (w.length > breite - zeile.length) {
      const platz = breite - zeile.length;
      zeilen.push(zeile.concat(w.slice(0, platz)));
      w = w.slice(platz);
      zeile = [];
    }
    for (const z of w) zeile.push(z);
  };
  for (const z of zs) {
    if (z[0] === '\n') { setze(); zeilen.push(zeile); zeile = []; luecke = null; }
    else if (z[0] === ' ') { setze(); if (zeile.length) luecke = z; }
    else wort.push(z);
  }
  setze();
  if (zeile.length || !zeilen.length) zeilen.push(zeile);
  return zeilen;
}
// Höchstens n Zeilen; was nicht passt, endet mit „…“
function gekuerzt(zs, breite, n) {
  const alle = umbruch(zs, breite);
  if (alle.length <= n) return alle;
  const kurz = alle.slice(0, n), letzte = kurz[n - 1].slice(0, breite - 1);
  kurz[n - 1] = [...letzte, ['…', letzte.length ? letzte[letzte.length - 1][1] : NORMAL]];
  return kurz;
}

// --------------------------------------------------------------------- Blatt
// Sammelt Zeichenbefehle und anklickbare Stellen, während y nach unten läuft.
class Blatt {
  constructor(cols, rand) {
    this.cols = cols; this.rand = rand; this.y = rand;
    this.ops = []; this.ziele = []; this.halte = []; this.kopfe = [];      // kopfe: Überschriften für die Outline
    this.x = rand; this.breite = cols - 2 * rand;
  }
  text(x, zs, groesse = 's', y = this.y) {
    if (!zs.length) return;
    const f = F[groesse];
    this.ops.push({ t: 't', x, y, y1: y + f.h, zs, f });
    for (let i = 0; i < zs.length;) {           // zusammenhängende Links anklickbar machen
      const h = zs[i][1].h;
      let k = i + 1;
      while (k < zs.length && zs[k][1].h === h) k++;
      if (h) this.ziele.push({ x: x + i * f.w, y, w: (k - i) * f.w, h: f.h, link: h, name: zs.slice(i, k).map(z => z[0]).join('') });
      i = k;
    }
  }
  wort(x, s, rolle, groesse = 's', y = this.y) { this.text(x, zellen(s, stil(rolle)), groesse, y); }
  feld(x, y, w, h, r, sx = 1, sy = 1) { this.ops.push({ t: 'r', x, y, y1: y + h, w, r, sx, sy }); }
  linie(x, w, r, dick = 1, schritt = 1) { this.feld(x, this.y, w, dick, r, schritt); this.y += dick; }
  zeilen(x, liste, groesse = 's') {
    for (const z of liste) { this.text(x, z, groesse); this.y += F[groesse].h + (groesse === 's' ? 2 : 3); }
  }
  get hoehe() { return this.y + this.rand; }
  rahmen(x, y, w, h, r) {
    this.feld(x + 1, y, w - 2, 1, r); this.feld(x + 1, y + h - 1, w - 2, 1, r);
    this.feld(x, y + 1, 1, h - 2, r); this.feld(x + w - 1, y + 1, 1, h - 2, r);
  }
  static knopfbreite(name) { return [...name].length * F.s.w + 9; }
  // Knopf aus LEDs; gedrückt (an) leuchtet die Fläche und die Schrift bleibt dunkel
  knopf(x, y, name, { hoch = 17, an, sag, r = R.H2, ...ziel } = {}) {
    const w = Blatt.knopfbreite(name);
    if (an) this.feld(x + 1, y + 1, w - 2, hoch - 2, r);
    this.rahmen(x, y, w, hoch, an ? r : R.DIM);
    this.wort(x + 5, name, an ? R.AUS : R.TEXT, 's', y + (hoch - 13 >> 1));
    this.ziele.push({ x, y, w, h: hoch, name: sag || name, ...(an !== undefined && { an }), ...ziel });
    return w;
  }

  bloecke(liste, x = this.x, breite = this.breite, basis = NORMAL) {
    const fw = F.s.w, zeichen = Math.max(4, Math.floor(breite / fw)), imZitat = basis.r === R.QUOTE;
    let vor = null;
    for (const b of liste) {
      if (vor && !(b.art === 'li' && vor === 'li')) this.y += 6 + (b.art === 'h' && b.stufe <= 2 ? 5 : 0);
      else if (vor) this.y += 2;
      vor = b.art;
      if (b.art === 'h') {
        if (this.gliedern && !imZitat) this.kopfe.push({ y: this.y, stufe: b.stufe, text: inline(b.text).map(z => z[0]).join('').trim() });
        const [r, g] = imZitat ? [R.QUOTE, 's'] : [[R.H1, breite >= 260 ? 'l' : 'm'], [R.H2, 'm'], [R.H3, 's']][Math.min(b.stufe, 3) - 1];
        this.zeilen(x, umbruch(inline(b.text, stil(r)), Math.max(4, Math.floor(breite / F[g].w))), g);
        if (b.stufe <= 2 && !imZitat) { this.linie(x, breite, r, b.stufe === 1 ? 2 : 1, b.stufe === 1 ? 1 : 2); this.y += 2; }
      } else if (b.art === 'p') this.zeilen(x, umbruch(inline(b.text, basis), zeichen));
      else if (b.art === 'li') {
        let { text } = b, marke;
        const haken = /^\[([ xX])\]\s+(.*)$/s.exec(text);
        if (haken) { marke = haken[1] === ' ' ? '☐' : '☑'; text = haken[2]; }
        else marke = /\d/.test(b.zeichen[0]) ? b.zeichen.slice(0, -1) + '.' : '•◦▪'[Math.min(b.tiefe, 2)];
        const ix = x + Math.min(b.tiefe, 6) * 2 * fw, tx = ix + (marke.length + 1) * fw;
        this.wort(ix, marke, imZitat ? R.QUOTE : R.ACCENT);
        this.zeilen(tx, umbruch(inline(text, basis), Math.max(4, Math.floor((x + breite - tx) / fw))));
      } else if (b.art === 'code') {
        const y0 = this.y, cw = Math.max(4, zeichen - 2), st = stil(R.CODE);
        for (const z of b.zeilen.length ? b.zeilen : ['']) {
          const c = zellen(z, st).filter(q => q[0] !== '\n');
          for (let k = 0; k === 0 || k < c.length; k += cw) this.zeilen(x + 2 * fw, [c.slice(k, k + cw)]);
        }
        this.feld(x + 1, y0, 2, this.y - 2 - y0, R.CODE, 1, 2);
      } else if (b.art === 'zitat') {
        const y0 = this.y;
        this.bloecke(b.bloecke, x + 2 * fw, breite - 2 * fw, stil(R.QUOTE));
        this.feld(x + 1, y0, 2, this.y - 2 - y0, R.QUOTE);
      } else if (b.art === 'hr') { this.y += 2; this.linie(x, breite, R.DIM, 1, 3); this.y += 2; }
      else if (b.art === 'tabelle') this.tabelle(b, x, breite, basis);
    }
  }

  tabelle(b, x, breite, basis) {
    const fw = F.s.w, n = Math.max(b.kopf.length, ...b.reihen.map(r => r.length));
    const voll = r => Array.from({ length: n }, (_, i) => r[i] || '');
    const hst = stil(basis.r === R.TEXT ? R.BOLD : basis.r);
    const kopf = voll(b.kopf).map(c => inline(c, hst)), reihen = b.reihen.map(r => voll(r).map(c => inline(c, basis)));
    const platz = Math.floor(breite / fw) - 3 * (n - 1);
    if (platz < 7 * n) {                          // zu schmal: je Zeile „Spalte: Wert“, damit nichts fehlt
      reihen.forEach((r, i) => {
        if (i) { this.y += 2; this.linie(x, breite, R.DIM, 1, 3); this.y += 3; }
        r.forEach((c, k) => {
          if (c.length) this.zeilen(x, umbruch([...(kopf[k].length ? [...kopf[k], [':', hst], [' ', basis]] : []), ...c], Math.floor(breite / fw)));
        });
      });
      return;
    }
    const alle = [kopf, ...reihen], zahl = Array.from({ length: n }, (_, i) => i);
    const laengstes = c => c.map(z => z[0]).join('').split(/\s/).reduce((a, w) => Math.max(a, [...w].length), 0);
    const natur = zahl.map(c => Math.max(1, ...alle.map(r => r[c].length)));
    const deckel = Math.max(4, Math.floor(platz / n));
    const w = zahl.map(c => Math.min(natur[c], Math.max(3, Math.min(deckel, Math.max(...alle.map(r => laengstes(r[c])))))));
    for (let rest = platz - w.reduce((a, v) => a + v, 0); rest > 0; rest--) {
      const offen = zahl.filter(c => w[c] < natur[c]);
      if (!offen.length) break;
      const last = c => alle.reduce((a, r) => a + Math.ceil(r[c].length / w[c]), 0);
      w[offen.reduce((a, c) => last(c) > last(a) ? c : a)]++;
    }
    const xs = [];
    let cx = x;
    for (const c of zahl) { xs.push(cx); cx += (w[c] + 3) * fw; }
    const rechts = xs[n - 1] + w[n - 1] * fw - x, oben = this.y;
    const reihe = r => {
      const um = r.map((c, i) => umbruch(c, w[i])), hoch = Math.max(...um.map(v => v.length));
      for (let z = 0; z < hoch; z++, this.y += F.s.h + 2) um.forEach((v, c) => {
        if (!v[z]) return;
        const frei = w[c] - v[z].length, s = b.seite[c];
        this.text(xs[c] + (s === 'r' ? frei : s === 'c' ? frei >> 1 : 0) * fw, v[z]);
      });
    };
    reihe(kopf);
    this.linie(x, rechts, hst.r); this.y += 2;
    reihen.forEach((r, i) => { if (i) { this.linie(x, rechts, R.DIM, 1, 3); this.y += 2; } reihe(r); });
    for (let c = 1; c < n; c++) this.feld(xs[c] - 9, oben, 1, this.y - 2 - oben, R.DIM, 1, 2);
  }
}

// --------------------------------------------------------------------- Tafel
// Ein Feld aus LEDs auf einem Canvas. Das Raster steht fest, nur der Inhalt wandert darüber.
class Tafel {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.klein = document.createElement('canvas'); this.kctx = this.klein.getContext('2d');
    this.hell = document.createElement('canvas'); this.hctx = this.hell.getContext('2d');
    this.halb = document.createElement('canvas'); this.bctx = this.halb.getContext('2d');
    this.maske = document.createElement('canvas');
    this.farbe('rgb');
  }
  farbe(name) {
    const p = FARBEN[name] || FARBEN.rgb;
    this.lut = new Uint32Array(p.length * 8);       // je Rolle acht Helligkeiten: keine LED gleicht der anderen
    p.forEach((c, r) => {
      for (let j = 0; j < 8; j++) {
        const v = (r === R.AUS || r === R.ZEILE ? 0.9 : 0.86) + j * 0.02;
        this.lut[r * 8 + j] = (255 << 24 | (c[2] * v & 255) << 16 | (c[1] * v & 255) << 8 | (c[0] * v & 255)) >>> 0;
      }
    });
  }
  // breite/hoehe in CSS-Pixeln, punkt = Wunschgröße einer LED in CSS-Pixeln
  groesse(breite, hoehe, punkt) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3), p = Math.max(2, Math.round(punkt * dpr));
    const W = Math.max(1, Math.round(breite * dpr)), H = Math.max(1, Math.round(hoehe * dpr));
    this.p = p; this.css = p / dpr;                 // echte Kantenlänge einer LED in CSS-Pixeln
    this.cols = Math.ceil(W / p); this.rows = Math.ceil(H / p); this.voll = Math.floor(W / p);
    Object.assign(this.canvas, { width: W, height: H });
    for (const c of [this.klein, this.hell]) Object.assign(c, { width: this.cols, height: this.rows });
    Object.assign(this.halb, { width: Math.ceil(this.cols / 2), height: Math.ceil(this.rows / 2) });
    const n = this.cols * this.rows;
    this.rollen = new Uint8Array(n); this.rausch = new Uint8Array(n);
    for (let i = 0, s = 7; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; this.rausch[i] = s >>> 16; }
    this.bild = this.kctx.createImageData(this.cols, this.rows); this.px = new Uint32Array(this.bild.data.buffer);
    this.licht = this.hctx.createImageData(this.cols, this.rows); this.lx = new Uint32Array(this.licht.data.buffer);
    this.baueMaske(W, H, p);
  }
  baueMaske(W, H, p) {
    const k = document.createElement('canvas');
    k.width = k.height = p;
    const c = k.getContext('2d'), im = c.createImageData(p, p), ss = 6, mitte = p * ss / 2 - 0.5, rad = p * ss * 0.46;
    for (let y = 0; y < p; y++) for (let x = 0; x < p; x++) {
      let a = 0;
      for (let v = 0; v < ss; v++) for (let u = 0; u < ss; u++) {
        const d = Math.hypot(x * ss + u - mitte, y * ss + v - mitte);
        a += d <= rad ? 1 - 0.22 * (d / rad) ** 2 : 0.1;
      }
      const g = Math.min(255, 255 * a / ss / ss);
      im.data.set([g, g, g, 255], (y * p + x) * 4);
    }
    c.putImageData(im, 0, 0);
    Object.assign(this.maske, { width: W, height: H });
    const m = this.maske.getContext('2d');
    m.fillStyle = m.createPattern(k, 'repeat');
    m.fillRect(0, 0, W, H);
    m.fillStyle = 'rgba(0,0,0,.55)';                // Fugen zwischen den Modulen (64 × 32 LEDs)
    for (let x = 64 * p; x < W; x += 64 * p) m.fillRect(x - 1, 0, 1, H);
    for (let y = 32 * p; y < H; y += 32 * p) m.fillRect(0, y - 1, W, 1);
  }
  leeren() { this.rollen.fill(0); }
  // Hervorheben, was unter dem Zeiger liegt (Fläche) oder die Tastatur gewählt hat (Rahmen)
  unter(z, dy = 0) { if (z) this.rein([{ t: 'r', x: z.x, y: z.y, y1: z.y + z.h, w: z.w, r: R.ZEILE, sx: 1, sy: 1 }], dy); }
  umrande(z, dy = 0) {
    if (!z) return;
    const b = new Blatt(this.cols, 0), x = Math.max(0, z.x), w = Math.min(z.w, this.voll - x);
    b.rahmen(x, z.y, w, z.h, R.BOLD);
    this.rein(b.ops, dy);
  }
  // Bildlauf als Streifen am rechten Rand
  lauf(dy, hoehe) {
    if (hoehe <= this.rows + 1) return;
    const n = Math.max(8, Math.round(this.rows * this.rows / hoehe)), y = Math.round(dy / (hoehe - this.rows) * (this.rows - n));
    this.rein([{ t: 'r', x: this.voll - 2, y: 0, y1: this.rows, w: 1, r: R.ZEILE, sx: 1, sy: 2 },
      { t: 'r', x: this.voll - 3, y, y1: y + n, w: 3, r: R.DIM, sx: 1, sy: 1 }]);
  }
  // Befehle eines Blatts eintragen, dy = wie weit der Inhalt nach oben geschoben ist
  rein(ops, dy = 0, dx = 0) {
    const { cols, rows, rollen } = this;
    for (const o of ops) {
      if (o.y1 - dy <= 0 || o.y - dy >= rows) continue;
      if (o.t === 'r') {
        for (let y = o.y; y < o.y1; y += o.sy) {
          const z = y - dy;
          if (z < 0 || z >= rows) continue;
          for (let x = o.x - dx; x < o.x - dx + o.w; x += o.sx) if (x >= 0 && x < cols) rollen[z * cols + x] = o.r;
        }
        continue;
      }
      let x = o.x - dx;
      const y = o.y - dy, { f } = o;
      for (const [ch, st] of o.zs) {
        if (x >= cols) break;
        if (x + f.w > 0) {
          const p = f.punkte(ch);
          for (let i = 0; i < p.length; i += 2) {
            const px = x + p[i], py = y + p[i + 1];
            if (px >= 0 && px < cols && py >= 0 && py < rows) rollen[py * cols + px] = st.r;
          }
          for (const [an, ly] of [[st.u, y + f.base + 1], [st.s, y + f.base - (f.h >> 2)]]) {
            if (an && ly >= 0 && ly < rows) for (let i = Math.max(0, x); i < Math.min(cols, x + f.w); i++) rollen[ly * cols + i] = st.r;
          }
        }
        x += f.w;
      }
    }
  }
  // an: 0 bis 1, so viele LEDs haben beim Bildwechsel schon umgeschaltet
  zeigen(an = 1) {
    const { rollen, rausch, px, lx, lut, ctx, canvas } = this, grenze = an * 256;
    for (let i = 0; i < rollen.length; i++) {
      const r = rausch[i] < grenze ? rollen[i] : 0, c = lut[r * 8 + (rausch[i] & 7)];
      px[i] = c;
      lx[i] = r === R.AUS || r === R.ZEILE ? 0xff000000 : c;
    }
    this.kctx.putImageData(this.bild, 0, 0);
    this.hctx.putImageData(this.licht, 0, 0);
    const b = this.cols * this.p, h = this.rows * this.p;
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.klein, 0, 0, b, h);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(this.maske, 0, 0);
    this.bctx.imageSmoothingEnabled = true;         // Lichtschein: halbe Auflösung, weich hochgezogen
    this.bctx.drawImage(this.hell, 0, 0, this.halb.width, this.halb.height);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.42;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.halb, 0, 0, this.halb.width * 2 * this.p, this.halb.height * 2 * this.p);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
}

window.LED = { R, F, FARBEN, Blatt, Tafel, stil, zellen, inline, lese, umbruch, gekuerzt, sauber };
})();
