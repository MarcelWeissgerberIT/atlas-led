// Outline: die Überschriften des offenen Records, rechts fest auf der Wand wie in Atlas.
// Der aktuelle Abschnitt trägt einen grünen Balken, darüber wächst der Lesefortschritt. Auf schmalen Wänden ist sie eine Schublade.
// app.js ruft window.baueGliederung(griff) auf: { wand, roll, legeZiele, merke, ruhig, zeichne, neu, marke }.
window.baueGliederung = g => {
'use strict';
const { R, F, Blatt, stil, zellen, gekuerzt } = window.LED;
const $ = id => document.getElementById(id);
const feld = $('umriss'), roll = $('umrissroll'), KOPF = 31, SCHMAL = 330;    // Kopf in LEDs; darunter ist neben dem Text kein Platz
let an = g.merke.lies('outline', 'an') !== 'aus', schublade = false, punkte = [], blatt = null, kopf = null, x0 = 0, breit = 0, unter = -1, unterKopf = -1, fokus = false, sprung = null, zuletzt = -1;

const schmal = () => g.wand.voll < SCHMAL;
const offen = () => schmal() ? schublade : an;
const spalte = () => offen() && !schmal() ? Math.max(112, Math.min(190, Math.round(g.wand.voll * 0.28))) : 0;

// Punkte: { y, stufe, text, r?, ein?, tu? } in LEDs des Inhalts, Stufe 0 für eigene Abschnitte wie Kommentare. Weniger als zwei ergeben keine Outline.
function zeige(liste) {
  punkte = liste;
  const da = punkte.length > 1 && offen(), c = g.wand.css;
  feld.hidden = !da;
  if (!da) { blatt = kopf = null; schublade = false; return; }
  breit = schmal() ? g.wand.voll : spalte();
  x0 = g.wand.voll - breit;
  const rand = 7, flach = Math.min(6, ...punkte.filter(p => p.stufe).map(p => p.stufe)), b = new Blatt(breit - 6, rand);
  b.y = 2;
  punkte.forEach((p, i) => {
    const ein = p.stufe ? (Math.min(p.stufe - flach, 3) + (p.ein || 0)) * F.s.w : 0, x = b.x + ein, n = Math.max(6, Math.floor((b.cols - x - 2) / F.s.w)), y = b.y;
    p.zeilen = gekuerzt(zellen(p.text, stil(p.r ?? (p.stufe > flach ? R.DIM : R.TEXT))), n, 2);
    p.hell = p.zeilen.map(z => z.map(([c, s]) => [c, { ...s, r: R.BOLD }]));
    p.ort = [x, y];
    b.zeilen(x, p.zeilen);
    p.ende = b.y;
    b.ziele.push({ id: 'o-' + i, x: 0, y: y - 1, w: b.cols, h: b.y - y, name: p.text, tu: () => springe(i) });
    b.y += 2;
  });
  blatt = b;
  kopf = new Blatt(breit, rand);
  kopf.wort(rand, 'Outline', R.GRUEN, 's', 5);
  kopf.wort(breit - 18, '×', R.DIM, 's', 5);
  kopf.ziele.push({ id: 'o-zu', x: breit - 24, y: 2, w: 18, h: 18, name: 'Outline ausblenden', tu: () => schalte(false) });
  Object.assign(feld.style, { left: x0 * c + 'px', width: breit * c + 'px' });
  Object.assign(roll.style, { top: KOPF * c + 'px' });
  const merk = (nr, f) => { unter = nr; fokus = f; g.zeichne(); };
  g.legeZiele(b, $('umrissinhalt'), c, merk);
  g.legeZiele(kopf, $('umrisskopf'), c, (nr, f) => { unterKopf = nr; fokus = f; g.zeichne(); });
  $('umrissinhalt').style.height = b.hoehe * c + 'px';
  unter = unterKopf = -1;
  zuletzt = -1;
}

const ende = () => Math.max(0, g.roll.scrollHeight - g.roll.clientHeight);
const zielVon = p => Math.min(ende(), Math.max(0, (p.y - 8) * g.wand.css));
function springe(i) {
  const p = punkte[i];
  if (!p) return;
  if (schublade) { schublade = false; g.neu(); }
  p.tu?.();
  const top = zielVon(punkte[i] || p);
  sprung = { i, top, seit: performance.now() };
  // Im Formular rückt der Browser das Textfeld erst selbst ins Bild und bräche einen weichen Bildlauf ab: danach springen.
  if (p.tu) requestAnimationFrame(() => requestAnimationFrame(() => { g.roll.scrollTop = top; }));
  else g.roll.scrollTo({ top, behavior: g.ruhig.matches ? 'auto' : 'smooth' });
  g.zeichne();
}
// Welcher Abschnitt ist dran? Nach einem Sprung der angeklickte, auch wenn er am Seitenende nicht bis nach oben kommt.
function aktiv() {
  const top = g.roll.scrollTop, marke = g.marke();
  if (marke !== null) return Math.max(0, punkte.findLastIndex(p => p.y <= marke + 1));      // beim Schreiben zählt die Schreibmarke
  if (sprung) {
    if (Math.abs(top - sprung.top) < 2) { sprung.da = true; return sprung.i; }
    if (!sprung.da && performance.now() - sprung.seit < 1500) return sprung.i;
    sprung = null;
  }
  if (top > 2 && top >= ende() - 2) return punkte.length - 1;
  const dy = top / g.wand.css + 14;
  let i = 0;
  punkte.forEach((p, k) => { if (p.y <= dy) i = k; });
  return i;
}
const fortschritt = () => { const e = ende(); return e < 2 ? 1 : Math.min(1, Math.max(0, g.roll.scrollTop / e)); };

function male() {
  if (!blatt) return;
  const w = g.wand, c = w.css, i = aktiv(), p = punkte[i], flaeche = (x, y, b, h, r, sx = 1, sy = 1) => ({ t: 'r', x, y, y1: y + h, w: b, r, sx, sy });
  if (i !== zuletzt) {                            // den aktuellen Abschnitt auch in langen Listen im Bild halten
    zuletzt = i;
    const oben = (p.ort[1] - 14) * c, unten = (p.ende + 14) * c;
    if (oben < roll.scrollTop) roll.scrollTop = oben; else if (unten > roll.scrollTop + roll.clientHeight) roll.scrollTop = unten - roll.clientHeight;
  }
  const dy = Math.round(roll.scrollTop / c) - KOPF;
  w.rein([flaeche(0, 0, breit - 4, w.rows, R.AUS)], 0, -x0);
  if (blatt.ziele[unter]) w.rein([flaeche(3, blatt.ziele[unter].y, breit - 10, blatt.ziele[unter].h, R.ZEILE)], dy, -x0);
  w.rein(blatt.ops, dy, -x0);
  w.rein([flaeche(3, p.ort[1], 2, p.ende - p.ort[1] - 2, R.GRUEN), ...p.hell.map((zs, k) => ({ t: 't', x: p.ort[0], y: p.ort[1] + k * 15, y1: p.ort[1] + k * 15 + 13, f: F.s, zs }))], dy, -x0);
  const strich = breit - 14, voll = Math.round(strich * fortschritt());
  w.rein([flaeche(0, 0, breit - 4, KOPF, R.AUS), flaeche(7, 23, strich, 2, R.ZEILE), ...(voll ? [flaeche(7, 23, voll, 2, R.GRUEN)] : [])], 0, -x0);
  if (kopf.ziele[unterKopf]) w.rein([flaeche(breit - 24, 2, 18, 18, R.ZEILE)], 0, -x0);
  w.rein(kopf.ops, 0, -x0);
  const z = fokus && (kopf.ziele[unterKopf] || blatt.ziele[unter]);
  if (z) w.umrande({ ...z, x: z.x + x0 + (z === kopf.ziele[unterKopf] ? 0 : 2), w: z === kopf.ziele[unterKopf] ? z.w : z.w - 2 }, z === kopf.ziele[unterKopf] ? 0 : dy);
  if (!schmal()) w.rein([flaeche(0, 0, 1, w.rows, R.DIM, 1, 2)], 0, -x0);
}

function schalte(soll = !offen()) {
  if (schmal()) schublade = soll; else { an = soll; g.merke.setze('outline', an ? 'an' : 'aus'); }
  g.neu();
  return soll;
}
roll.addEventListener('scroll', g.zeichne, { passive: true });
feld.addEventListener('wheel', e => { if (roll.scrollHeight <= roll.clientHeight + 1) g.roll.scrollTop += e.deltaY; }, { passive: true });
return {
  spalte, will: offen, vergiss: () => { sprung = null; }, zeige, male, schalte, springe, offen: () => !!blatt, punkte: () => punkte,
  zu: () => { if (!schublade) return false; schalte(false); return true; },
};
};
