// Reiter wie im Browser, aber aus LEDs: links fest „Listen“, daneben je ein Tab für jeden offenen Record und jede Suche.
// app.js ruft window.baueReiter(griff) auf. Passen nicht alle Tabs hin, lässt sich der Streifen seitlich schieben.
window.baueReiter = g => {
'use strict';
const { R, F, Blatt, Tafel, stil, zellen, sauber } = window.LED;
const $ = id => document.getElementById(id);
const HOCH = 21, fw = F.s.w;                      // die unterste LED-Reihe ist die Grundlinie
const tafel = new Tafel($('reiterled')), roll = $('reiterroll');
let fest = null, lose = null, links = 0, rechts = 0, breit = 0, grund = R.DIM, unter = null, dran = false, zuletzt = '';

const kuerze = (s, n) => { const z = [...sauber(s)]; return z.length > n ? z.slice(0, n - 1).join('') + '…' : z.join(''); };
// Ein Tab: der aktive ist unten offen und geht in die Wand über, die anderen stehen dahinter
function lasche(b, x, t, zeichen) {
  const name = kuerze(t.name, zeichen), w = [...name].length * fw + 11 + (t.zu ? 12 : 0), r = t.an ? t.rolle : R.DIM;
  if (t.an) {
    b.feld(x + 1, HOCH - 1, w - 2, 1, R.AUS);
    b.feld(x + 1, 0, w - 2, 2, r);
    b.feld(x, 1, 1, HOCH - 1, r); b.feld(x + w - 1, 1, 1, HOCH - 1, r);
  } else {
    b.feld(x + 1, 2, w - 2, 1, r);
    b.feld(x, 3, 1, HOCH - 4, r, 1, 2); b.feld(x + w - 1, 3, 1, HOCH - 4, r, 1, 2);
  }
  b.text(x + 6, zellen(name, stil(t.an ? R.BOLD : R.TEXT)), 's', 5);
  b.ziele.push({ id: t.id, x, y: t.an ? 0 : 2, w, h: HOCH - (t.an ? 1 : 3), name: t.sag || t.name, an: t.an, tab: true, tu: t.tu, mitte: t.zu });
  if (t.zu) {
    b.wort(x + w - 12, '×', t.an ? R.ROT : R.DIM, 's', 5);
    b.ziele.push({ id: 'zu-' + t.id, x: x + w - 15, y: 3, w: 14, h: HOCH - 5, name: `Tab schließen: ${t.name}`, tu: t.zu, mitte: t.zu });
  }
  return w;
}

function zeige() {
  if (!tafel.cols) return;
  const s = g.zustand(), rand = tafel.voll < 220 ? 3 : 7, [erste, ...rest] = s.tabs, c = tafel.css;
  grund = s.tabs.find(t => t.an)?.rolle ?? R.DIM;
  fest = new Blatt(tafel.voll, 0);
  rechts = 0;
  if (s.zeit) {                                   // im Vollbild steht rechts die Uhr
    const w = s.zeit.length * F.m.w;
    fest.wort(tafel.voll - w - rand, s.zeit, R.H2, 'm', 1);
    rechts = w + rand + 4;
  }
  links = rand + lasche(fest, rand, erste, 60) + 2;
  const ohneNeu = rechts;
  rechts += 18;                                   // Platz für das + am Ende
  // So viele Zeichen je Tab, wie hineinpassen, aber nie so wenige, dass man nichts mehr erkennt
  const platz = tafel.voll - links - rechts - rand, summe = n => rest.reduce((a, t) => a + Math.min([...t.name].length, n) * fw + 25, 0);
  let n = 24;
  while (n > 10 && summe(n) > platz) n--;
  const pfeile = summe(n) > platz && 13;
  if (pfeile) { links += pfeile; rechts += pfeile; }
  lose = new Blatt(1e6, 0);
  breit = 0;
  let aktiv = null;
  for (const t of rest) {
    const w = lasche(lose, breit, t, n);
    if (t.an) aktiv = [breit, breit + w];
    breit += w + 2;
  }
  if (pfeile) for (const [id, zeichen, x, weit, name] of [['links', '‹', links - pfeile, -1, 'Tabs nach links schieben'], ['rechts', '›', tafel.voll - rechts, 1, 'Tabs nach rechts schieben']]) {
    fest.wort(x + 4, zeichen, R.H2, 's', 5);
    fest.ziele.push({ id, x, y: 1, w: pfeile, h: HOCH - 3, name, tu: () => roll.scrollBy({ left: weit * roll.clientWidth * 0.7, behavior: 'smooth' }) });
  }
  const px = pfeile ? tafel.voll - ohneNeu - 16 : links + breit + 1;
  fest.wort(px + 5, '+', R.GRUEN, 's', 5);
  fest.ziele.push({ id: 'plus', x: px, y: 2, w: 16, h: HOCH - 4, name: 'Neuen Record anlegen', tu: s.neu });
  Object.assign(roll.style, { left: links * c + 'px', right: `calc(100% - ${(tafel.voll - rechts) * c}px)` });
  $('reiterlose').style.width = breit * c + 'px';
  unter = null;
  g.legeZiele(lose, $('reiterlose'), c, (nr, f) => { unter = nr < 0 ? null : { b: lose, nr, f }; plane(); });
  g.legeZiele(fest, $('reiterfest'), c, (nr, f) => { unter = nr < 0 ? null : { b: fest, nr, f }; plane(); });
  const id = [s.tabs.find(t => t.an)?.id, tafel.voll, aktiv].join();
  if (id !== zuletzt && aktiv) {                  // ein neu gewählter Tab kommt ins Bild und bleibt es, wenn links daneben Titel nachkommen
    const ab = roll.scrollLeft / c, sicht = roll.clientWidth / c;
    if (aktiv[0] < ab) roll.scrollLeft = aktiv[0] * c;
    else if (aktiv[1] > ab + sicht) roll.scrollLeft = (aktiv[1] - sicht) * c;
  }
  zuletzt = id;
  plane();
}
function plane() { if (!dran) { dran = true; requestAnimationFrame(male); } }
function male() {
  dran = false;
  if (!fest) return;
  const dx = Math.round(roll.scrollLeft / tafel.css) - links, v = tafel.voll, z = unter && unter.b.ziele[unter.nr];
  const flaeche = (x, y, w, h, r) => ({ t: 'r', x, y, y1: y + h, w, r, sx: 1, sy: 1 });
  const betone = (b, weg) => {
    if (z && unter.b === b) tafel.rein([flaeche(z.x + 1, z.y + 1, z.w - 2, z.h - 1, R.ZEILE)], 0, weg);
  };
  const umrande = (b, weg) => {
    if (!z || unter.b !== b || !unter.f) return;
    const k = new Blatt(v, 0);
    k.rahmen(z.x, z.y, z.w, z.h, R.BOLD);
    tafel.rein(k.ops, 0, weg);
  };
  tafel.leeren();
  tafel.rein([flaeche(0, HOCH - 1, tafel.cols, 1, grund)]);
  betone(lose, dx); tafel.rein(lose.ops, 0, dx); umrande(lose, dx);
  for (const [x, w] of [[0, links], [v - rechts, rechts + 2]]) if (w > 0 && (x === 0 || breit > v - links - rechts)) tafel.rein([flaeche(x, 0, w, HOCH - 1, R.AUS), flaeche(x, HOCH - 1, w, 1, grund)]);
  betone(fest, 0); tafel.rein(fest.ops); umrande(fest, 0);
  tafel.zeigen();
}
roll.addEventListener('scroll', plane, { passive: true });
roll.addEventListener('wheel', e => {             // ein gewöhnliches Mausrad schiebt seitlich
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { roll.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });
return {
  zeige,
  farbe: f => { tafel.farbe(f); plane(); },
  groesse: punkt => {
    const dpr = Math.min(devicePixelRatio || 1, 3), hoch = HOCH * Math.max(2, Math.round(punkt * dpr)) / dpr;
    $('reiter').style.height = hoch + 'px';
    tafel.groesse($('reiter').clientWidth, hoch, punkt);
    zeige();
  },
};
};
