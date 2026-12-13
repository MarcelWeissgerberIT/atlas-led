// Bedienleiste ganz unten: Suche, Knöpfe und Einstellungen als LED-Feld. Die echten Bedienelemente liegen unsichtbar darüber.
// app.js ruft window.baueLeiste(griff) auf und gibt darin den Zustand und die Handlungen mit.
window.baueLeiste = g => {
'use strict';
const { R, F, Blatt, Tafel, stil, zellen, sauber } = window.LED;
const $ = id => document.getElementById(id);
const tafel = new Tafel($('leistenled')), q = $('q'), HINWEISE = ['Wort, Nummer oder AQL', 'Wort oder Nummer', 'Suchen'];
let offen = null, blatt = null, unter = -1, fokus = false, blink = true, ab = 0, hoch = 0, dran = false, feld = null;

const FARBNAMEN = [['rgb', 'Vollfarbe'], ['amber', 'Bernstein'], ['green', 'Grün'], ['red', 'Rot'], ['white', 'Weiß']];
const klappe = was => { offen = offen === was ? null : was; zeige(); };

function zeige() {
  if (!tafel.cols) return;
  const s = g.zustand(), b = new Blatt(tafel.voll, tafel.voll < 220 ? 5 : 9), schmal = b.cols < 260, mittel = !schmal && b.cols < 400;
  const h = schmal ? 20 : 17, rechts = b.x + b.breite;
  b.y = 5;
  let x = b.x;
  const setze = ({ name, ...k }) => {             // Knopf in den Fluss legen, bei Platzmangel in die nächste Reihe
    const w = Blatt.knopfbreite(name);
    if (x > b.x && x + w > rechts) { x = b.x; b.y += h + 4; }
    b.knopf(x, b.y, name, { ...k, hoch: h });
    x += w + 4;
  };
  const atlas = s.adresse && { id: 'atlas', name: 'In Atlas', link: s.adresse, aussen: true, sag: 'Diese Seite in Atlas öffnen' };
  const tabelle = s.tabelle && { id: 'tabelle', name: 'Tabelle', sag: 'Diese Liste als Tabelle zeigen', tu: s.tabelle };
  const menue = { id: 'menue', name: 'Menü', an: offen === 'menue', klappt: true, tu: () => klappe('menue') };
  const bereich = s.bereiche.length > 1 && { id: 'bereich', name: s.bereich ? (s.bereich.length > 11 ? s.bereich.slice(0, 10) + '…' : s.bereich) : 'Bereich', sag: `Arbeitsbereich: ${s.bereich || 'alle'}`, an: offen === 'bereich', klappt: true, tu: () => klappe('bereich') };
  const anzeige = !schmal && { id: 'anzeige', name: 'Anzeige', an: offen === 'anzeige', klappt: true, tu: () => klappe('anzeige') };
  const voll = (!schmal && !mittel || s.voll) && { id: 'voll', name: 'Vollbild', an: s.voll, tu: g.vollbild };

  // Ausgeklapptes steht über der Leiste, damit die Knöpfe unten an ihrem Platz bleiben
  if (offen === 'menue') {                        // was die Wand selbst zeigen kann; auf dem Handy steckt hier auch die Anzeige
    for (const m of s.menue) setze({ id: 'm-' + m.name, name: m.name, sag: m.sag, tu: () => { offen = null; zeige(); m.tu(); } });
    if (schmal) setze({ id: 'm-anzeige', name: 'Anzeige', tu: () => klappe('anzeige') });
    b.y += h + 4; x = b.x;
  }
  if (offen === 'bereich' && bereich) {
    for (const n of ['', ...s.bereiche]) setze({ id: 'b-' + n, name: n || 'Alle', an: s.bereich === n, tu: () => { offen = null; g.setzeBereich(n); } });
    b.y += h + 4; x = b.x;
  }
  if (offen === 'anzeige') {
    const text = t => { const w = t.length * 6 + 4; if (x + w + 30 > rechts) { x = b.x; b.y += h + 4; } b.wort(x, t, R.DIM, 's', b.y + (h - 13 >> 1)); x += w; };
    text('Farbe');
    for (const [id, name] of FARBNAMEN) setze({ id: 'f-' + id, name, an: s.farbe === id, tu: () => g.setzeFarbe(id) });
    x += 8; text('Pixel');
    setze({ id: 'minus', name: '−', sag: 'Pixel kleiner', tu: () => g.pixel(-1) });
    setze({ id: 'plus', name: '+', sag: 'Pixel größer', tu: () => g.pixel(1) });
    if (mittel && !s.voll) { x += 8; setze({ id: 'a-voll', name: 'Vollbild', tu: g.vollbild }); }
    if (s.teilen) { x += 8; setze({ id: 'teilen', name: 'Teilen', tu: g.teilen }); }
    b.y += h + 4; x = b.x;
  }

  const hinten = [atlas, tabelle, menue, bereich, anzeige, voll].filter(Boolean);
  const summe = hinten.reduce((a, k) => a + Blatt.knopfbreite(k.name) + 4, 0);
  const marke = 'Atlas';                          // weicht, wenn dafür alles in eine Reihe passt
  let mw = marke.length * F.m.w + 8;
  if (b.breite - summe - mw < 84 && b.breite - summe >= 84) mw = 0;
  const frei = b.breite - summe - mw, eine = frei >= 84;
  if (!eine) { suchfeld(b, x, b.y, b.breite, h); b.y += h + 4; }
  if (mw && (eine || summe + mw <= b.breite + 4)) { b.wort(x, marke, R.H1, 'm', b.y + (h - 18 >> 1)); x += mw; }
  if (eine) { suchfeld(b, x, b.y, frei - 4, h); x += frei; }
  hinten.forEach(setze);
  b.y += h;
  b.y += 5;
  blatt = b;
  unter = -1;
  g.legeZiele(b, $('leistenziele'), tafel.css, (nr, f) => { unter = nr; fokus = f; plane(); });
  Object.assign($('suche').style, Object.fromEntries(['left', 'top', 'width', 'height'].map((k, i) => [k, feld[i] * tafel.css + 'px'])));
  if (b.y !== hoch || !$('leiste').style.height) {  // Höhe folgt dem Inhalt; die Wand darüber passt sich selbst an
    hoch = b.y;
    $('leiste').style.height = hoch * tafel.css + 'px';
    tafel.groesse($('leiste').clientWidth, $('leiste').clientHeight, g.punkt());
  }
  plane();
}

function suchfeld(b, x, y, w, h) {
  const an = document.activeElement === q, n = Math.floor((w - 25) / 6), text = [...q.value], cur = q.selectionEnd ?? text.length, von = q.selectionStart ?? cur;
  ab = Math.max(0, Math.min(ab, cur), cur - n + 1);
  if (text.length < n) ab = 0;
  b.rahmen(x, y, w, h, an ? R.H2 : R.DIM);
  const ty = y + (h - 13 >> 1), tx = x + 5;
  if (!text.length && !an) b.wort(tx, HINWEISE.find(t => t.length <= n) || '', R.DIM, 's', ty);
  for (let i = ab; i < Math.min(text.length, ab + n); i++) {
    if (an && i >= von && i < cur) b.feld(tx + (i - ab) * 6, ty, 6, 13, R.ZEILE);
    b.text(tx + (i - ab) * 6, zellen(sauber(text[i]) || '?', stil(R.BOLD)), 's', ty);
  }
  if (an && blink && von === cur) {
    b.feld(tx + (cur - ab) * 6, ty + 1, 6, 12, R.H2);
    if (text[cur]) b.text(tx + (cur - ab) * 6, zellen(sauber(text[cur]) || ' ', stil(R.AUS)), 's', ty);
  }
  b.wort(x + w - 11, '►', an || text.length ? R.H2 : R.DIM, 's', ty);
  b.ziele.push({ id: 'los', x: x + w - 16, y, w: 16, h, name: 'Suchen', tu: () => $('suche').requestSubmit() });
  feld = [x, y, w - 16, h];
}
// Klick ins Feld setzt den Cursor auf das Zeichen unter dem Zeiger
q.addEventListener('click', e => {
  if (q.selectionStart !== q.selectionEnd) return;
  const i = Math.max(0, Math.min(q.value.length, ab + Math.round((e.offsetX / tafel.css - 5) / 6)));
  q.setSelectionRange(i, i);
});
for (const art of ['input', 'focus', 'blur', 'select']) q.addEventListener(art, () => { blink = true; zeige(); });
document.addEventListener('selectionchange', () => { if (document.activeElement === q) zeige(); });
setInterval(() => { if (!document.hidden && document.activeElement === q) { blink = !blink; zeige(); } }, 530);

function plane() { if (!dran) { dran = true; requestAnimationFrame(male); } }
function male() {
  dran = false;
  if (!blatt) return;
  tafel.leeren();
  tafel.unter(blatt.ziele[unter]);
  tafel.rein(blatt.ops);
  if (fokus) tafel.umrande(blatt.ziele[unter]);
  tafel.zeigen();
}
return {
  zeige,
  zu: () => { const war = offen; offen = null; if (war) zeige(); return !!war; },
  farbe: f => { tafel.farbe(f); zeige(); },
  groesse: punkt => { tafel.groesse($('leiste').clientWidth, Math.max(1, $('leiste').clientHeight), punkt); $('leiste').style.height = ''; zeige(); },
};
};
