// Tabelle: dieselben Records wie in einer Liste, aber als Blatt mit Zellen, nach dem Vorbild der Tabellen in Atlas (Roadmap, Handoff).
// Pfeile bewegen, Enter oder ein getipptes Zeichen ändert, Enter speichert und geht abwärts, Tab nach rechts.
// Eine Zelle ist ein Schreibaufruf. Was Atlas ablehnt, bleibt rot mit Begründung unter der Zeile stehen.
// app.js ruft window.baueTabelle(griff) auf, Seiten wie in code.js. Die Regeln je Feld stehen in schreiben.js.
window.baueTabelle = g => {
'use strict';
const { R, F, Blatt, stil, zellen, sauber, umbruch } = window.LED;
const FW = F.s.w, ZH = 16;                        // Zeichenbreite und Zeilenhöhe in LEDs
const kurz = (s, n) => { const z = [...s]; return z.length > n ? z.slice(0, Math.max(0, n - 1)).join('') + '…' : s; };
const gross = matchMedia('(hover: hover)');
const HINWEIS = gross.matches ? 'Pfeile bewegen, Enter ändert, Tab speichert und geht weiter.' : 'Zweimal tippen ändert';
const vorbei = r => r.due.slice(0, 10) < new Date().toLocaleDateString('sv-SE') && !/done|closed|cancel|reject/i.test(r.status || '');
const MARKE = { laeuft: ['…', R.GELB], gut: ['✓', R.GRUEN], fehler: ['✗', R.ROT] };
const RANG = { low: 1, normal: 2, medium: 2, high: 3, urgent: 4, critical: 4 };

// id wie in schreiben.js; die ohne feld lassen sich nur ansehen. sort liefert den Wert zum Sortieren, Leeres steht immer unten.
const SPALTEN = [
  { id: 'ref', name: 'Nr', max: 8, text: r => '#' + r.ref, rolle: r => g.artRolle(r.kind), sort: r => r.ref },
  { id: 'titel', name: 'Titel', min: 16, max: 400, feld: true, text: r => g.titel(r), rolle: () => R.TEXT },
  { id: 'status', name: 'Status', max: 15, feld: true, text: r => r.status || '', rolle: r => g.standRolle(r.status) },
  { id: 'person', name: 'Zuständig', max: 16, feld: true, text: r => r.assignee || '', rolle: () => R.TEXT },
  { id: 'prio', name: 'Prio', lang: 'Priorität', max: 9, feld: true, text: r => r.priority || '', rolle: r => RANG[r.priority] > 2 ? R.ORANGE : R.DIM, sort: r => RANG[r.priority] || r.priority },
  { id: 'faellig', name: 'Fällig', min: 8, max: 9, feld: true, text: r => g.tag(r.due), rolle: r => r.due && vorbei(r) ? R.ROT : R.ORANGE, sort: r => r.due },
  { id: 'tags', name: 'Schlagworte', min: 12, max: 400, feld: true, text: r => (r.tags || []).join(', '), rolle: () => R.TEXT },
  { id: 'art', name: 'Art', max: 12, text: r => r.kind || '', rolle: r => g.artRolle(r.kind) },
  { id: 'projekt', name: 'Projekt', max: 16, text: r => r.project || '', rolle: () => R.DIM },
  { id: 'stand', name: 'Geändert', min: 8, max: 8, text: r => g.tag(r.updated), rolle: () => R.DIM, sort: r => r.updated },
];
const spalteVon = id => SPALTEN.find(p => p.id === id), langName = p => p.lang || p.name;
const tiefer = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// -------------------------------------------------------------------- Seite
function seite(merk) {
  const s = {
    merk, name: '▦ ' + merk.name, sag: 'Tabelle: ' + merk.name, rolle: R.CYAN, adresse: merk.ref ? '/r/' + merk.ref : null, breit: true,
    zeilen: null, total: 0, stand: 0, fehler: null, laedt: null,
    ref: null, sp: 'titel',                       // die gewählte Zelle
    ab: 1, sort: null, fallend: false,            // erste bewegliche Spalte; Sortierung und ob absteigend
    zellen: new Map(),                            // was gerade gespeichert wird, gespeichert ist oder abgelehnt wurde
    orte: new Map(), sicht: [], zeichen: 60, hinweis: '', benutzt: false,
  };
  s.lade = (t, frisch) => s.laedt ||= (async () => {
    if (s.zeilen && !frisch && Date.now() - s.stand < 60000) return;
    const alt = s.zeilen;
    try {
      const e = await g.ladeTabelle(merk, frisch || !!alt);
      const offen = new Set([...s.zellen].filter(([, z]) => z.art !== 'gut').map(([k]) => k));
      for (const k of [...s.zellen.keys()]) if (!offen.has(k)) s.zellen.delete(k);
      Object.assign(s, { zeilen: e.rows, roh: e.rows, total: e.total, stand: e.stand, fehler: null });
      for (const z of offen) if (!e.rows.some(r => z.startsWith(r.ref + ' '))) s.zellen.delete(z);
      if (t.form && !e.rows.some(r => r.ref === t.bei)) s.zeilen = s.roh = [...alt.filter(r => r.ref === t.bei), ...e.rows];     // wird gerade bearbeitet
      if (!s.zeilen.some(r => r.ref === s.ref)) s.ref = s.zeilen[0]?.ref ?? null;
      sortiere(s);
      miss(s);
      if (g.vorn(s)) g.sag(`${s.sag}, ${g.zahl(s.total)} Records`);
    } catch (e) { if (!alt || frisch) s.fehler = e; }
  })().finally(() => { s.laedt = null; g.neu(); });
  s.laeuft = () => [...s.zellen.values()].some(z => z.art === 'laeuft');
  s.baue = (b, t) => baue(s, b, t);
  s.taste = (e, t) => taste(s, e, t);
  return s;
}
const zeileVon = (s, ref = s.ref) => s.zeilen?.find(r => r.ref === ref);
const miss = s => {                               // so breit, wie der Inhalt es braucht
  s.natur = SPALTEN.map(p => Math.min(p.max, (s.zeilen || []).reduce((a, r) => Math.max(a, [...sauber(p.text(r))].length + !!p.feld), Math.max(p.min || 0, p.name.length + 2))));
};
function sortiere(s) {
  if (!s.sort) return;
  const p = spalteVon(s.sort), wert = p.sort || (r => tiefer(p.text(r)));
  const teile = s.zeilen.map(r => [wert(r), r]), leer = w => w === '' || w === null || w === undefined;
  teile.sort(([a], [x]) => leer(a) || leer(x) ? leer(a) - leer(x) : (typeof a === 'number' && typeof x === 'number' ? a - x : String(a).localeCompare(String(x), 'de', { numeric: true })) * (s.fallend ? -1 : 1));
  s.zeilen = teile.map(x => x[1]);
}
function sortieren(s, id) {                       // aufsteigend, absteigend, wieder wie von Atlas geliefert
  if (s.sort !== id) Object.assign(s, { sort: id, fallend: false }); else if (!s.fallend) s.fallend = true; else s.sort = null;
  if (s.sort) sortiere(s); else s.zeilen = s.roh;
  const p = spalteVon(id);
  g.sag(s.sort ? `Sortiert nach ${langName(p)}, ${s.fallend ? 'absteigend' : 'aufsteigend'}` : 'Wieder in der Reihenfolge von Atlas');
  g.neu();
}

// ------------------------------------------------------------------ Spalten
// Vorn stehen Nummer und, wenn Platz ist, der Titel fest. Dahinter kommen so viele Spalten ab s.ab, wie hinpassen.
function teile(s, zeichen) {
  const fest = zeichen >= 56 ? 2 : 1, w = [...s.natur], aus = [];
  s.ab = Math.max(fest, Math.min(SPALTEN.length - 1, s.ab));
  if (fest > 1) w[1] = Math.min(w[1], Math.max(16, Math.floor(zeichen * 0.32)));
  let rest = zeichen;
  const nimm = (i, immer) => {
    const platz = Math.min(w[i], i === 6 && rest > 12 ? rest - 1 : w[i]);
    if (rest < platz + 1 && !immer) return false;
    aus.push({ i, p: SPALTEN[i], w: Math.max(3, Math.min(platz, rest - 1)) });
    rest -= aus.at(-1).w + 1;
    return true;
  };
  for (let i = 0; i < fest; i++) nimm(i, true);
  for (let i = s.ab, erste = true; i < SPALTEN.length && nimm(i, erste); i++) erste = false;
  const titel = aus.find(a => a.i === 1);         // was übrig ist, bekommt der Titel
  if (titel && rest > 0) titel.w += Math.min(rest, Math.max(0, s.natur[1] - titel.w));
  s.fest = fest;
  s.letzte = aus.at(-1).i;
  return aus;
}
function schiebe(s, d) {
  if (d > 0 ? s.letzte >= SPALTEN.length - 1 : s.ab <= s.fest) return false;
  s.ab += d;
  g.neu();
  return true;
}
const inSicht = (s, id) => {                      // die Spalte des Cursors ins Bild holen
  const i = SPALTEN.findIndex(p => p.id === id);
  if (i < s.fest) return;
  if (i < s.ab) s.ab = i;
  while (!teile(s, s.zeichen).some(a => a.i === i) && s.ab < i) s.ab++;
};

// ------------------------------------------------------------------ Zeichnen
function baue(s, b, t) {
  const { merk } = s, zeichen = s.zeichen = Math.floor(b.breite / FW);
  if (!g.flach()) {
    const titel = [merk.name, s.zeilen && `${g.zahl(s.total)} Records`, s.stand && 'Stand ' + g.uhr(s.stand)].filter(Boolean).join(' · ');
    g.absatz(b, titel.length > zeichen ? titel.replace('Stand ', '') : titel, R.H2);
    b.y += 4;
  }
  if (s.fehler && !s.zeilen) return g.meldung(b, s.fehler, () => { s.fehler = null; s.lade(t, true); g.neu(); });
  if (!s.zeilen) { b.warten ||= b.y + 12; b.y += 60; return; }
  g.knopfreihe(b, [
    { id: 't-neu', name: s.laedt ? 'Lädt …' : 'Neu laden', tu: () => { s.lade(t, true); g.neu(); } },
    s.zeilen.length > 0 && { id: 't-kopie', name: 'Kopieren', sag: 'Ganze Tabelle kopieren, zum Einfügen in ein Tabellenprogramm', tu: () => kopiereAlles(s) },
  ]);
  if (s.fehler) { g.absatz(b, 'Neu laden hat nicht geklappt. ' + g.erklaere(s.fehler).filter(x => typeof x === 'string').join(' '), R.ROT); b.y += 3; }
  if (!s.zeilen.length) { b.y += 6; g.absatz(b, 'Hier ist gerade nichts.', R.H2, 'm'); return; }
  const aus = s.sicht = teile(s, zeichen);
  let x = b.x;
  for (const a of aus) { a.x = x; x += (a.w + 1) * FW; }
  const rechts = Math.min(b.x + b.breite, x - 3);
  kopfzeile(s, b, t, aus, rechts);

  s.orte.clear();
  for (const r of s.zeilen) {
    const y = b.y, hier = r.ref === s.ref;
    s.orte.set(r.ref, y);
    for (const a of aus) {
      const z = s.zellen.get(r.ref + ' ' + a.p.id), an = hier && a.p.id === s.sp;
      if (an) { b.feld(a.x - 3, y, a.w * FW + 5, ZH - 1, R.ZEILE); b.rahmen(a.x - 3, y, a.w * FW + 5, ZH - 1, R.H2); }
      const [marke, rolle] = z ? MARKE[z.art] : ['', a.p.rolle(r)];      // ein Zeichen, weil nicht jede Anzeige mehrere Farben hat
      let text = sauber(z && z.art !== 'gut' ? z.text || 'leer' : a.p.text(r));
      if (marke) text = kurz(text, a.w - 1) + ([...text].length + 2 <= a.w ? ' ' : '') + marke;
      if (text) b.text(a.x, zellen(kurz(text, a.w), stil(rolle)), 's', y + 1);
      if (a !== aus[0]) b.feld(a.x - 4, y, 1, ZH, R.DIM, 1, 3);
    }
    b.feld(b.x, y + ZH - 1, rechts - b.x, 1, R.DIM, 4);
    b.ziele.push({ id: 'z-' + r.ref, x: 0, y, w: b.cols, h: ZH, zeile: true, still: true, name: `Record ${r.ref}, ${g.titel(r)}`, tu: e => klick(s, t, r, e, b.cols), mitte: () => g.record(r.ref, true) });
    b.y += ZH;
    if (t.form && t.bei === r.ref) einzug(b, R.H2, () => t.form.baue(b));
    for (const p of SPALTEN) { const z = s.zellen.get(r.ref + ' ' + p.id); if (z?.art === 'fehler') einzug(b, R.ROT, () => absage(s, b, t, r, p, z)); }
  }
  const a = aus.find(q => q.p.id === s.sp), y = s.orte.get(s.ref), r = zeileVon(s);
  if (a && r && !(t.form && t.bei === s.ref)) b.ziele.push({ id: 'zelle', x: a.x - 3, y, w: a.w * FW + 5, h: ZH - 1, name: `${langName(a.p)}: ${a.p.text(r) || 'leer'}, Record ${r.ref}${a.p.feld ? ', Enter ändert' : ''}`,
    tu: e => e.metaKey || e.ctrlKey ? g.record(r.ref, true) : bearbeite(s, t) });
  if (s.total > s.zeilen.length) {
    b.y += 6;
    g.absatz(b, `Hier stehen ${g.zahl(s.zeilen.length)} von ${g.zahl(s.total)} Records, mehr liefert Atlas nicht auf einmal. Sortiert wird nur, was hier steht. Eine engere Suche zeigt den Rest.`, R.DIM);
  }
  b.y += 8;
}
function einzug(b, rolle, tu) {                   // gehört zur Zeile darüber
  const { x, breite } = b, y0 = b.y + 3;
  b.x += 8; b.breite -= 8; b.y = y0;
  tu();
  Object.assign(b, { x, breite });
  b.feld(x + 1, y0, 2, b.y - 2 - y0, rolle);
  b.y += 2;
}
// Bleibt beim Rollen oben stehen: was in der gewählten Zelle ganz steht, darunter die Spaltennamen
function kopfzeile(s, b, t, aus, rechts) {
  const k = new Blatt(b.cols, b.rand), r = zeileVon(s), p = spalteVon(s.sp), rot = [...s.zellen].filter(([, z]) => z.art === 'fehler');
  k.y = 2;
  let platz = Math.floor(b.breite / FW), text = '', rolle = R.BOLD;
  if (s.ab > s.fest || s.letzte < SPALTEN.length - 1) {
    const w = Blatt.knopfbreite('›');
    for (const [n, name, d, sag, geht] of [[0, '‹', -1, 'Spalten davor', s.ab > s.fest], [1, '›', 1, 'Weitere Spalten', s.letzte < SPALTEN.length - 1]]) {
      const x = b.x + b.breite - (2 - n) * (w + 3) + 3;
      if (geht) k.knopf(x, k.y - 1, name, { id: 't-' + n, hoch: 16, sag, tu: () => schiebe(s, d) });
      else { k.rahmen(x, k.y - 1, w, 16, R.ZEILE); k.wort(x + 5, name, R.DIM, 's', k.y); }
    }
    platz -= Math.ceil((2 * (w + 3)) / FW) + 1;
  }
  if (s.hinweis) [text, rolle] = [s.hinweis, R.GELB];
  else if (rot.length) [text, rolle] = [`${rot.length} nicht gespeichert${platz > 40 ? ', hier klicken zum Ansehen' : ''}`, R.ROT];
  else if (s.laeuft()) [text, rolle] = ['Speichert …', R.GELB];
  else if (!s.benutzt) [text, rolle] = [HINWEIS, R.DIM];
  else if (r) {
    const a = aus.find(q => q.p === p), voll = sauber(p.text(r)), titel = aus.some(q => q.p.id === 'titel');
    text = p.id === 'titel' ? voll : titel || (a && [...voll].length > a.w) ? `${langName(p)}: ${voll || 'leer'}` : `#${r.ref} ${sauber(g.titel(r))}`;
  }
  k.wort(b.x, kurz(text, platz), rolle, 's', k.y);
  if (rot.length && !s.hinweis) k.ziele.push({ id: 't-rot', x: 0, y: 0, w: (platz + 1) * FW, h: 16, name: text, tu: () => { const [ref, sp] = rot[0][0].split(' '); if (waehle(s, t, +ref, sp)) g.zeigeStelle(s.orte.get(+ref), 6 * ZH); } });
  k.y += 16;
  for (const a of aus) {
    const an = s.sort === a.p.id, name = kurz(a.p.name, a.w - (an ? 2 : 0));
    k.wort(a.x, name + (an ? (s.fallend ? ' ▼' : ' ▲') : ''), an ? R.H2 : R.H3);
    k.ziele.push({ id: 's-' + a.p.id, x: a.x - 3, y: k.y - 1, w: a.w * FW + 5, h: 16, name: `Nach ${langName(a.p)} sortieren`, an, tu: () => sortieren(s, a.p.id) });
    if (a !== aus[0]) k.feld(a.x - 4, k.y, 1, 15, R.DIM, 1, 3);
  }
  k.y += 14;
  k.feld(b.x, k.y, rechts - b.x, 1, R.H3);
  k.y += 2;
  b.fest = { y: b.y, h: k.y, ops: k.ops, ziele: k.ziele };
  b.y += k.y;
}
function absage(s, b, t, r, p, z) {
  g.absatz(b, `Nicht gespeichert: ${langName(p)} ${z.text ? `„${z.text}“` : 'leeren'}. ${z.grund}`, R.ROT);
  b.y += 2;
  const weg = () => { s.zellen.delete(r.ref + ' ' + p.id); g.neu(); fokus(); }, id = `a-${r.ref}-${p.id}-`;
  g.knopfreihe(b, [
    z.fremd && { id: id + 'doch', name: 'Trotzdem speichern', tu: () => { s.zellen.delete(r.ref + ' ' + p.id); speichere(s, r, p, z.eingabe, z.warum, true); } },
    { id: id + 'neu', name: 'Nochmal ändern', tu: () => { if (waehle(s, t, r.ref, p.id)) { s.zellen.delete(r.ref + ' ' + p.id); bearbeite(s, t, z.eingabe); } } },
    { id: id + 'weg', name: 'Verwerfen', tu: weg },
  ]);
}

// ------------------------------------------------------------------- Cursor
const zelleEl = () => document.querySelector('#inhalt .ziel[data-nr="zelle"]');
const fokus = () => zelleEl()?.focus({ preventScroll: true });
// Wählt eine Zelle. Steht woanders noch Ungespeichertes, wird erst gefragt.
function waehle(s, t, ref, sp, still) {
  if (t.form && !fertigMit(t, () => waehle(s, t, ref, sp))) return false;
  Object.assign(s, { ref, sp, hinweis: '', benutzt: true });
  inSicht(s, sp);
  g.neu();
  const y = s.orte.get(ref);
  if (y !== undefined) g.zeigeStelle(ref === s.zeilen[0].ref ? 0 : y, ZH);
  if (!still) fokus();
  const r = zeileVon(s), p = spalteVon(sp);
  if (r) g.sag(`${langName(p)}: ${p.text(r) || 'leer'}, Record ${ref}`);
  return true;
}
function fertigMit(t, danach) {
  if (!t.form.geaendert()) { t.form = null; return true; }
  t.form.frag('Hier steht noch etwas Ungespeichertes.', [['Speichern', () => { t.form.frage = null; nimm(t.s, t, t.form, null, danach); }],
    ['Verwerfen', () => { t.form = null; danach(); }], ['Weiter schreiben', () => { const f = t.form; f.frage = null; g.neu(); f.start(); }]]);
  return false;
}
function geh(s, t, wohin) {                       // true, wenn es in diese Richtung weiterging
  const i = s.zeilen.findIndex(r => r.ref === s.ref), k = SPALTEN.findIndex(p => p.id === s.sp), n = SPALTEN.length;
  let z = i, c = k;
  if (wohin === 'links') c--; else if (wohin === 'rechts') c++;
  else if (wohin === 'anfang') c = 0; else if (wohin === 'ende') c = n - 1;
  else if (wohin === 'weiter' || wohin === 'davor') {       // Tab überspringt, was sich nicht ändern lässt
    const d = wohin === 'weiter' ? 1 : -1;
    do { c += d; if (c < 0 || c >= n) { c = (c + n) % n; z += d; } } while (!SPALTEN[c].feld);
  } else z = Math.max(0, Math.min(s.zeilen.length - 1, z + wohin));
  if (z < 0 || z >= s.zeilen.length || c < 0 || c >= n || (z === i && c === k)) return false;
  waehle(s, t, s.zeilen[z].ref, SPALTEN[c].id);
  return true;
}
function klick(s, t, r, e, cols) {
  if (e.metaKey || e.ctrlKey) return g.record(r.ref, true);
  const o = e.currentTarget.getBoundingClientRect(), x = e.detail ? (e.clientX - o.left) / o.width * cols : s.sicht[1].x;
  const a = s.sicht.find(q => x < q.x + q.w * FW + 2) || s.sicht.at(-1);
  if (a.p.id === 'ref') return g.record(r.ref);
  waehle(s, t, r.ref, a.p.id);
}
function taste(s, e, t) {
  const im = document.activeElement, ja = () => { e.preventDefault(); return true; };
  if (!s.zeilen?.length || e.isComposing || e.defaultPrevented) return false;      // Enter im Feld ist dort schon erledigt
  if (t.form && im?.feld?.form === t.form) {      // im Eingabefeld: Esc verwirft, Tab speichert und geht weiter
    if (e.key === 'Escape') { t.form = null; g.neu(); fokus(); return ja(); }
    if (e.key === 'Tab' && t.form.felder.length === 1) { nimm(s, t, t.form, e.shiftKey ? 'davor' : 'weiter'); return ja(); }
    return false;
  }
  if (/^(INPUT|TEXTAREA)$/.test(im?.tagName)) return false;
  const inZelle = im && im === zelleEl(), hoch = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[e.key];
  if (!inZelle) {                                 // von der Seite aus führen die Pfeile in die Tabelle
    if (t.form || !(e.key === 'ArrowUp' || e.key === 'ArrowDown') || e.metaKey || e.ctrlKey || e.altKey) return false;
    waehle(s, t, s.ref, s.sp);
    return ja();
  }
  if (e.metaKey || e.ctrlKey) {
    if (e.key.toLowerCase() !== 'c' || String(getSelection())) return false;
    const p = spalteVon(s.sp);
    kopiere(p.text(zeileVon(s))).then(ok => hinweis(s, ok ? `${langName(p)} kopiert` : 'Der Browser lässt das Kopieren hier nicht zu.'));
    return ja();
  }
  if (e.altKey && e.key.length > 1) return false;
  if (e.key === 'Escape') { im.blur(); s.hinweis = ''; g.neu(); return ja(); }
  if (hoch) { geh(s, t, hoch); return ja(); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { geh(s, t, e.key === 'ArrowLeft' ? 'links' : 'rechts'); return ja(); }
  if (e.key === 'Home' || e.key === 'End') { geh(s, t, e.key === 'Home' ? 'anfang' : 'ende'); return ja(); }
  if (e.key === 'Tab') return geh(s, t, e.shiftKey ? 'davor' : 'weiter') && ja();         // am Rand der Tabelle geht es auf der Seite weiter
  if (e.key === 'Enter' || e.key === 'F2' || e.key === ' ') { if (s.sp === 'ref') g.record(s.ref); else bearbeite(s, t); return ja(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { bearbeite(s, t, ''); return ja(); }
  if ([...e.key].length === 1) { bearbeite(s, t, e.key); return ja(); }
  return false;
}
function hinweis(s, text) { s.hinweis = text; g.sag(text); g.neu(); }

// ------------------------------------------------------------------- Ändern
function bearbeite(s, t, start) {
  const r = zeileVon(s), p = spalteVon(s.sp);
  if (!r) return;
  if (!p.feld) return hinweis(s, p.id === 'ref' ? 'Die Nummer bleibt. Ein Klick darauf öffnet den Record.' : `„${p.name}“ lässt sich hier nicht ändern.`);
  if (s.zellen.get(r.ref + ' ' + p.id)?.art === 'laeuft') return hinweis(s, 'Diese Zelle wird noch gespeichert.');
  g.holeIdeen(r.kind, r.project);
  s.hinweis = '';
  t.bei = r.ref;
  t.form = new g.Formular({ titel: '', knopf: 'Speichern', enter: true, weg: () => { t.form = null; g.neu(); fokus(); },
    felder: [g.felder(r).find(f => f.id === p.id), ...(p.id === 'titel' && g.brauchtGrund(r) ? [{ id: 'grund', name: 'Grund der Änderung', hinweis: 'hier Pflicht' }] : [])],
    senden: f => nimm(s, t, f, 1) });
  if (start !== undefined) t.form.felder[0].ta.value = start;
  g.neu();
  t.form.start();
  const y = s.orte.get(r.ref);
  g.zeigeStelle(y, t.form.unten - y + 6);         // Feld und Vorschläge ins Bild, die Zeile bleibt darüber stehen
  t.form.felder[0].sicht();                       // in niedrigen Fenstern geht das Eingabefeld vor
}
// Getipptes auf den einen Vorschlag ergänzen, der so anfängt: „in-p“ wird „in-progress“
function ergaenze(f, p) {
  const roh = f.wert(p.id), w = roh.toLowerCase();
  if (!roh || !['status', 'person', 'prio'].includes(p.id) || /^(mir|ich|niemand|keiner|-)$/.test(w)) return roh;
  const wahl = f.feld(p.id).auswahl(), genau = wahl.find(v => v.some(x => x.toLowerCase() === w));
  if (genau) return genau[1];
  const passt = [...new Set(wahl.filter(v => v.some(x => x.toLowerCase().startsWith(w))).map(v => v[1]))];
  return passt.length === 1 ? passt[0] : roh;
}
// Übernimmt die Eingabe und geht weiter, gespeichert wird im Hintergrund
function nimm(s, t, f, wohin, danach) {
  const r = zeileVon(s, t.bei), p = SPALTEN.find(q => q.id === f.felder[0].id), weiter = () => { if (danach) danach(); else if (!wohin || !geh(s, t, wohin)) waehle(s, t, s.ref, s.sp); };
  const roh = f.anders(p.id) ? ergaenze(f, p) : null, { fehler, ...ein } = roh === null ? {} : g.lies(p.id, roh, r);
  if (fehler) return f.fehlt(p.id, fehler);
  if (!Object.keys(ein).length || g.steht(r, ein)) { t.form = null; return weiter(); }
  const grund = f.feld('grund') ? f.wert('grund') : '';
  if (f.feld('grund') && !grund) return f.fehlt('grund', g.GRUND(r));
  t.form = null;
  speichere(s, r, p, roh, grund);
  weiter();
}

// ---------------------------------------------------------------- Speichern
// Eine Änderung nach der anderen: nachsehen, ob dort noch steht, was hier stand, einmal senden, nachlesen.
let kette = Promise.resolve();
const lesen = async ref => {
  const i = (await g.ruf('atlas_get', { ref, parts: [], includeConstraints: 'none' }, true)).p?.item;
  if (!i) throw { code: 'tool_error', message: `Record #${ref} nicht gefunden.` };
  return i;
};
const menge = x => [...(x || [])].sort().join('\n');
const unveraendert = (p, r, i) => p.id === 'titel' ? [r.title, r.titleOriginal, g.titel(r)].includes(i.title) : p.id === 'tags' ? menge(r.tags) === menge(i.tags) : g.gleich(r[g.FELD[p.id]] || '', i[g.FELD[p.id]] || '');
function uebernimm(r, i) {                        // der Stand aus Atlas gilt
  for (const k of ['status', 'assignee', 'priority', 'due', 'tags']) if (k in i) r[k] = i[k];
  r.updated = i.updatedAt || r.updated;
  if (i.title && ![r.title, r.titleOriginal, g.titel(r)].includes(i.title)) { r.title = r.titleOriginal = i.title; g.merkeTitel(r.ref, i.title); }
}
function speichere(s, r, p, eingabe, warum, doch) {
  const k = r.ref + ' ' + p.id, { fehler, ...ein } = g.lies(p.id, eingabe, r), text = p.text({ ...r, ...ein, ...(ein.title && { titleOriginal: ein.title }), ...(ein.addTags && { tags: [...(r.tags || []), ...ein.addTags] }) });
  const setze = z => { s.zellen.set(k, { text, eingabe, warum, ...z }); g.neu(); };
  if (fehler) return setze({ art: 'fehler', grund: fehler });
  const abgelehnt = (grund, mehr) => { setze({ art: 'fehler', grund, ...mehr }); g.sag(`Record ${r.ref}, ${langName(p)} nicht gespeichert. ${grund}`); };
  setze({ art: 'laeuft' });
  const z = () => zeileVon(s, r.ref) || r;        // nach einem Neuladen ist es ein anderes Objekt
  kette = kette.then(async () => {
    let i;
    try { i = await lesen(r.ref); } catch (e) { return abgelehnt(g.erklaere(e).filter(x => typeof x === 'string').join(' ')); }
    if (!doch && !ein.addTags && !unveraendert(p, r, i)) {      // ein Schlagwort dazu stört niemanden
      uebernimm(z(), i);
      if (!g.steht(i, ein)) return abgelehnt(`Dort steht inzwischen „${p.text(z()) || 'nichts'}“${i.lastEditedBy ? ', zuletzt geändert von ' + i.lastEditedBy : ''}.`, { fremd: true });
      return setze({ art: 'gut' });               // jemand hat genau dasselbe eingetragen
    }
    let zweifel = null;
    try { await g.schicke('atlas_update', { ref: r.ref, ...ein, ...(warum && { reason: warum }) }); } catch (e) {
      if (!g.unklar(e)) return abgelehnt(g.warum(e));
      zweifel = e;
    }
    if (!zweifel) {
      const { addTags, ...felder } = ein;
      Object.assign(z(), felder, addTags && { tags: [...new Set([...(r.tags || []), ...addTags])] }, ein.title && { titleOriginal: ein.title });
      if (ein.title) g.merkeTitel(r.ref, ein.title);
      setze({ art: 'gut' });
      g.sag(`Gespeichert: Record ${r.ref}, ${langName(p)}`);
    }
    try { i = await lesen(r.ref); } catch { if (zweifel) abgelehnt(g.warum(zweifel)); return; }
    if (zweifel && !g.steht(i, ein)) { uebernimm(z(), i); return abgelehnt('Atlas hat nicht klar geantwortet, und beim Nachsehen stand es dort nicht.'); }
    uebernimm(z(), i);
    setze({ art: 'gut' });
    if (zweifel) g.sag(`Gespeichert: Record ${r.ref}, ${langName(p)}`);
  }).catch(() => abgelehnt('Das hat nicht geklappt. Bitte neu laden und nachsehen.'));
}

// ----------------------------------------------------------------- Kopieren
async function kopiere(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* dann der ältere Weg */ }
  const war = document.activeElement, ta = Object.assign(document.createElement('textarea'), { value: text, className: 'schreibfeld' });
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* nicht erlaubt */ }
  ta.remove();
  war?.focus?.({ preventScroll: true });
  return ok;
}
// Mit Tabulatoren getrennt. Was ein Tabellenprogramm für eine Formel hielte, bekommt ein Hochkomma davor.
const fuersBlatt = x => { const s = String(x).replace(/\s+/g, ' ').trim(); return /^[=+\-@]/.test(s) ? "'" + s : s; };
async function kopiereAlles(s) {
  const wert = (p, r) => p.id === 'ref' ? r.ref : p.id === 'faellig' ? g.tag(r.due, true) : p.id === 'stand' ? g.tag(r.updated, true) : p.text(r);
  const ok = await kopiere([SPALTEN.map(langName).join('\t'), ...s.zeilen.map(r => SPALTEN.map(p => fuersBlatt(wert(p, r))).join('\t'))].join('\n'));
  hinweis(s, ok ? `${g.zahl(s.zeilen.length)} Zeilen kopiert` : 'Der Browser lässt das Kopieren hier nicht zu.');
}

// ---------------------------------------------- Seitlich rollen und wischen
const roll = document.getElementById('roll');
let weit = 0, finger = null;
const vorn = () => { const { s } = g.ansicht(); return s?.breit && s.zeilen?.length ? s : null; };
roll.addEventListener('wheel', e => {
  const s = vorn(), x = e.deltaX || (e.shiftKey ? e.deltaY : 0);
  if (!s || Math.abs(x) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
  e.preventDefault();
  weit += x;
  if (Math.abs(weit) > 70) { schiebe(s, Math.sign(weit)); weit = 0; }
}, { passive: false });
roll.addEventListener('touchstart', e => { finger = vorn() && e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
roll.addEventListener('touchend', e => {
  const s = vorn(), [x, y] = finger || [], o = e.changedTouches[0];
  finger = null;
  if (s && x !== undefined && Math.abs(o.clientX - x) > 45 && Math.abs(o.clientX - x) > 2 * Math.abs(o.clientY - y)) schiebe(s, o.clientX < x ? 1 : -1);
}, { passive: true });

// Kurzer, gleichbleibender Name für den Tab, ohne den Suchtext in die Adresse zu schreiben
const kennung = m => { let h = 7; for (const c of `${m.liste || ''}|${m.text || ''}|${m.aql || 0}`) h = (h * 31 + c.codePointAt(0)) >>> 0; return 'tabelle-' + h.toString(36); };
return { seiten: { tabelle: [seite, kennung] } };
};
