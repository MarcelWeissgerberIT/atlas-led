// Zeitstrahl: eine Roadmap als Balken auf der LED-Wand, nach dem Vorbild des Planers in Atlas.
// Welche Epics dazugehören, sagt die Roadmap selbst (Abfrage, Bahnen, von Hand Dazugenommenes und Ausgeschlossenes).
// Start, Ende, Unterpunkte und Stichtage stehen nur am einzelnen Epic, darum wird jedes einmal nachgelesen, drei zugleich.
// app.js ruft window.baueStrahl(griff) auf, Seiten wie in code.js. Gerechnet wird in ganzen Tagen seit 1970.
window.baueStrahl = g => {
'use strict';
const { R, F, Blatt, stil, zellen, sauber, umbruch } = window.LED;
const FW = F.s.w, ZH = 16, AUF_EINMAL = 40;       // so viele Epics werden ohne Nachfrage nachgelesen
const FARBEN = [R.CYAN, R.GRUEN, R.ORANGE, R.MAGENTA, R.BLAU, R.GELB];
const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const gross = matchMedia('(hover: hover)');
const HINWEIS = gross.matches ? 'Anklicken klappt auf, + und - zoomen' : 'Antippen klappt auf';
const kurz = (s, n) => { const z = [...s]; return z.length > n ? z.slice(0, Math.max(0, n - 1)).join('') + '…' : s; };
const satz = e => g.erklaere(e).filter(x => typeof x === 'string').join(' ');

// --------------------------------------------------------------------- Tage
const nr = s => /^\d{4}-\d\d-\d\d$/.test(s || '') ? Date.parse(s + 'T00:00:00Z') / 864e5 : null;
const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);
const heute = () => nr(new Date().toLocaleDateString('sv-SE'));
const datum = (n, jahr) => n === null ? '' : g.tag(iso(n), jahr);
const monatsanfang = (n, plus = 0) => { const d = new Date(n * 864e5); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + plus, 1) / 864e5; };
const woche = n => {                              // ISO-Woche: der Donnerstag entscheidet
  const d = n + 3 - (n + 3) % 7, jahr = new Date(d * 864e5).getUTCFullYear();
  return Math.floor((d - Date.UTC(jahr, 0, 1) / 864e5) / 7) + 1;
};
const liste = x => { try { const l = typeof x === 'string' ? JSON.parse(x) : x; return Array.isArray(l) ? l : []; } catch { return []; } };
const nummern = x => [...new Set(liste(x).filter(n => Number.isInteger(n) && n > 0))];

// -------------------------------------------------------------------- Seite
function seite(merk) {
  const s = {
    merk, name: '≡ ' + merk.name, sag: 'Zeitstrahl: ' + merk.name, rolle: R.MAGENTA, adresse: '/r/' + merk.ref, breit: true,
    epics: null, bahnen: [], steine: new Map(), aql: '', plan: {}, stand: 0, fehler: null, laedt: null, holt: 0, rest: 0,
    ref: null, auf: null,                         // gewähltes Epic und das aufgeklappte
    stufe: 0, ab: null, von: 0, bis: 1, jeTag: 1, // Zoomstufe (0 = alles), erster sichtbarer Tag, Grenzen, LEDs je Tag
    x0: 0, w: 1, orte: new Map(), hinweis: '', benutzt: false,
  };
  s.lade = (t, frisch) => s.laedt ||= lade(s, t, frisch).finally(() => { s.laedt = null; g.neu(); });
  s.laeuft = () => !!g.tab(s)?.form?.laeuft;
  s.baue = (b, t) => baue(s, b, t);
  s.taste = (e, t) => taste(s, e, t);
  s.vorlesen = () => !s.epics ? '' : [s.sag, ...reihen(s).flatMap(v => [v.name, ...v.epics.map(e => `Record ${e.ref}, ${g.titel(e)}: ${stand(e)}`)])].join('\n');
  return s;
}
async function lade(s, t, frisch) {
  if (s.epics && !frisch && Date.now() - s.stand < 60000) return;
  const alt = new Map((s.epics || []).map(e => [e.ref, e])), neu = frisch || alt.size > 0;
  try {
    const plan = (await g.ruf('atlas_get', { ref: s.merk.ref, parts: [], includeConstraints: 'none' }, neu)).p?.item;
    if (!plan) throw { code: 'tool_error', message: `Record #${s.merk.ref} nicht gefunden.` };
    if (plan.kind !== 'roadmap') throw { code: 'tool_error', message: `Record #${s.merk.ref} ist keine Roadmap, sondern: ${plan.kind}.` };
    const f = plan.fields || {}, projekte = liste(f.projects).filter(p => /^[\w.-]+$/.test(p));
    s.plan = { von: nr(f.range_from), bis: nr(f.range_to), bahnen: liste(f.lanes).filter(l => l && typeof l.id === 'string') };
    s.aql = String(f.aql || '').trim() || 'kind = epic' + (projekte.length ? ` AND project IN (${projekte.map(p => `"${p}"`).join(', ')})` : '');
    const raus = nummern(f.excluded_refs), dazu = nummern(f.included_refs), gefunden = await g.frage(s.aql, 200, neu, true);
    const fehlt = dazu.filter(n => !gefunden.rows.some(r => r.ref === n));
    const hand = fehlt.length ? (await g.frage(`ref IN (${fehlt.join(', ')}) AND kind = epic`, 200, neu, true)).rows : [];
    const rows = [...gefunden.rows, ...hand].filter(r => r.kind === 'epic' && !raus.includes(r.ref));
    s.total = gefunden.total;
    // Was sich seit dem letzten Mal nicht geändert hat, muss nicht noch einmal gelesen werden.
    s.epics = rows.map(r => { const a = alt.get(r.ref); return !frisch && a?.da && a.updated === r.updated ? Object.assign(a, r) : { ...r, ...(a?.da && { start: a.start, ende: a.ende, kinder: a.kinder, fertig: a.fertig, steine: a.steine }), da: false }; });
    if (t.form && !s.epics.some(e => e.ref === t.bei) && alt.has(t.bei)) s.epics.push(alt.get(t.bei));      // wird gerade bearbeitet
    Object.assign(s, { stand: Date.now(), fehler: null });
    if (!s.epics.some(e => e.ref === s.ref)) s.ref = s.auf = null;
    ordne(s);
    s.ref ??= reihen(s)[0]?.epics[0]?.ref ?? null;
    if (g.vorn(s)) g.sag(`${s.sag}, ${s.epics.length} Epics`);
    g.neu();
    await holeTermine(s, AUF_EINMAL, frisch);
  } catch (e) { if (!s.epics || frisch) s.fehler = e; }
}
// Liest die Termine nach. Bricht ab, wenn Atlas gar nicht mehr antwortet; einzelne Fehler bleiben an ihrem Epic stehen.
async function holeTermine(s, hoechstens, frisch) {
  const alle = reihen(s).flatMap(v => v.epics).filter(e => !e.da), offen = alle.slice(0, hoechstens);
  s.rest = alle.length - offen.length;
  s.holt = offen.length;
  let schluss = null;
  const einer = async () => {
    for (let e; !schluss && (e = offen.shift());) {
      try { uebernimm(s, e, await lesen(e.ref, frisch)); e.fehler = ''; } catch (x) { e.fehler = satz(x); if (['needs_reauth', 'rate_limited', 'server_unavailable'].includes(x?.code)) schluss = x; }
      s.holt = offen.length;
      g.neu();
    }
  };
  await Promise.all([einer(), einer(), einer()]);
  s.holt = 0;
  if (schluss) s.abbruch = satz(schluss); else s.abbruch = '';
  await holeSteine(s, frisch);
  ordne(s);
  g.neu();
}
async function holeSteine(s, frisch) {            // Stichtage: das Datum steht nur am Record, der Originaltitel nur in der Abfrage
  const refs = [...new Set(s.epics.flatMap(e => e.steine || []))].filter(n => frisch || !s.steine.has(n)).slice(0, 30);
  if (!refs.length) return;
  g.frage(`ref IN (${refs.join(', ')}) AND archived IN (true, false)`, refs.length, false, true).then(g.neu, () => {});
  for (const ref of refs) try { const i = await lesen(ref, frisch); s.steine.set(ref, { ref, title: i.title, tag: nr(i.fields?.date) }); g.neu(); } catch { /* dann fehlt nur dieser Stichtag */ }
}
const lesen = async (ref, frisch) => {
  const i = (await g.ruf('atlas_get', { ref, parts: ['relations'], includeConstraints: 'none' }, frisch)).p?.item;
  if (!i) throw { code: 'tool_error', message: `Record #${ref} nicht gefunden.` };
  return i;
};
function uebernimm(s, e, i) {
  const kinder = (i.relations || []).filter(v => v.type === 'child' && v.direction === 'child');
  Object.assign(e, { da: true, start: nr(i.fields?.start_date), ende: nr(i.fields?.end_date), kinder: kinder.length, fertig: kinder.filter(v => /^(done|closed)$/i.test(v.status || '')).length,
    steine: (i.relations || []).filter(v => v.type === 'targets' && v.direction === 'in' && v.kind === 'milestone').map(v => v.ref), status: i.status, assignee: i.assignee, tags: i.tags || [], updated: i.updatedAt || e.updated });
}

// ------------------------------------------------------------------- Bahnen
// Wie in Atlas: gespeicherte Bahnen in ihrer Reihenfolge, alles Übrige landet in der Bahn seines Projekts.
function ordne(s) {
  const offen = new Map(s.epics.map(e => [e.ref, e])), bahnen = [];
  for (const l of s.plan.bahnen) {
    const refs = nummern(l.epicRefs).filter(n => offen.has(n));
    for (const n of refs) offen.delete(n);
    bahnen.push({ id: l.id, name: String(l.label || l.id), refs });
  }
  const frueh = e => e.start ?? e.ende ?? Infinity;
  for (const e of [...offen.values()].sort((a, b) => (frueh(a) === frueh(b) ? 0 : frueh(a) - frueh(b)) || g.titel(a).localeCompare(g.titel(b), 'de', { numeric: true }))) {
    const id = ('p-' + e.project).slice(0, 40);
    let l = bahnen.find(x => x.id === id);
    if (!l) bahnen.push(l = { id, name: e.project || 'ohne Projekt', refs: [] });
    l.refs.push(e.ref);
  }
  s.bahnen = bahnen.filter(l => l.refs.length);
}
const epicVon = (s, ref = s.ref) => s.epics?.find(e => e.ref === ref);
const reihen = s => s.bahnen.map((l, i) => ({ name: l.name, farbe: FARBEN[i % FARBEN.length], epics: l.refs.map(n => epicVon(s, n)).filter(Boolean) }));
const folge = s => reihen(s).flatMap(v => v.epics);
const spanne = e => { const a = e.start ?? e.ende, z = e.ende ?? e.start; return a === null || a === undefined ? null : a <= z ? [a, z] : [z, a]; };
const tage = n => n === 1 ? '1 Tag' : `${g.zahl(n)} Tage`;
const zeitraum = e => {
  const p = spanne(e);
  return !p ? '' : e.start === null ? `bis ${datum(e.ende, true)}` : e.ende === null ? `ab ${datum(e.start, true)}` : `${datum(p[0], true)} bis ${datum(p[1], true)}, ${tage(p[1] - p[0] + 1)}`;
};
const stand = e => zeitraum(e) || (e.da ? 'ohne eigene Termine' : e.fehler ? 'Termine nicht gelesen' : 'Termine noch nicht gelesen');
const zuSpaet = e => e.ende !== null && e.ende !== undefined && e.ende < heute() && !/^(done|closed)$/i.test(e.status || '') && !(e.kinder && e.fertig >= e.kinder) ? heute() - e.ende : 0;

// ------------------------------------------------------------ Blick und Zoom
function blick(s) {                               // Grenzen und Maßstab; Stufe 0 zeigt alles, jede weitere halbiert den Ausschnitt
  const p = s.epics.flatMap(e => spanne(e) || []), st = [...s.steine.values()].map(x => x.tag).filter(x => x !== null), h = heute();
  const alle = [s.plan.von, s.plan.bis, ...p, ...st].filter(x => x !== null);
  let von = alle.length ? Math.min(...alle) : h - 90, bis = alle.length ? Math.max(...alle) : h + 270;
  if (bis - von < 60) bis = von + 60;
  const nah = (bis - von) * 0.15;                 // heute mit ins Bild, wenn es nicht weit weg liegt
  if (h < von && von - h < nah) von = h; else if (h > bis && h - bis < nah) bis = h;
  Object.assign(s, { von: von - 3, bis: bis + 3 });
  const ganz = s.w / (s.bis - s.von + 1);
  s.jeTag = Math.min(Math.max(ganz, 8), ganz * 2 ** s.stufe);
  s.breiteTage = s.w / s.jeTag;
  s.ab = Math.max(s.von, Math.min(s.bis + 1 - s.breiteTage, s.ab ?? s.von));
}
const geht = (s, d) => d < 0 ? s.ab > s.von + 0.5 : s.ab < s.bis + 0.5 - s.breiteTage;
function schiebe(s, d) { if (!geht(s, d)) return false; s.ab += d * s.breiteTage / 2; g.neu(); return true; }
const kannZoom = (s, d) => d < 0 ? s.stufe > 0 : s.jeTag < 8;
function zoome(s, d) {
  if (d && !kannZoom(s, d)) return false;
  const p = spanne(epicVon(s) || {}), mitte = p && s.benutzt && (s.stufe === 0 || (p[1] >= s.ab && p[0] <= s.ab + s.breiteTage)) ? (p[0] + p[1]) / 2 : s.ab + s.breiteTage / 2;
  s.stufe = d ? s.stufe + d : 0;
  s.ab = mitte - s.breiteTage / 2 ** (d || 0) / 2;
  g.neu();
  g.sag(s.stufe ? `Ausschnitt ${datum(Math.round(s.ab), true)} bis ${datum(Math.round(s.ab + s.breiteTage), true)}` : 'Die ganze Roadmap');
  return true;
}
const X = (s, tag) => s.x0 + Math.round((tag - s.ab) * s.jeTag);
// Striche und Namen der Zeitachse: Wochen, Monate, Quartale oder Jahre, je nachdem, was nebeneinander passt
function achse(s) {
  const t = s.jeTag, aus = [], ende = s.ab + s.breiteTage, jahr = n => iso(n).slice(0, 4), monat = n => +iso(n).slice(5, 7) - 1;
  if (7 * t >= 34) for (let n = Math.floor(s.ab) - (Math.floor(s.ab) + 3) % 7; n < ende; n += 7) aus.push([n, 'KW ' + woche(n)]);
  else {
    const schritt = 30.4 * t >= 22 ? 1 : 91 * t >= 16 ? 3 : 12, platz = schritt * 30.4 * t;
    let n = monatsanfang(Math.floor(s.ab));
    n = monatsanfang(n, -(monat(n) % schritt));
    for (; n < ende; n = monatsanfang(n, schritt)) {
      const j = jahr(n), name = schritt === 1 ? MONATE[monat(n)] : 'Q' + (monat(n) / 3 + 1), neu = monat(n) === 0;
      aus.push([n, schritt === 12 ? (platz >= 28 ? j : platz >= 16 ? j.slice(2) : '') : neu ? (platz >= name.length * FW + 22 ? `${name} ${j.slice(2)}` : platz >= 26 ? j : `'${j.slice(2)}`) : name, neu]);
    }
  }
  return aus.map(([n, name, neu]) => ({ x: X(s, n), name, neu }));
}

// ------------------------------------------------------------------ Zeichnen
function baue(s, b, t) {
  const zeichen = s.zeichen = Math.floor(b.breite / FW), breit = zeichen >= 56;
  if (s.fehler && !s.epics) { if (!g.flach()) g.absatz(b, s.merk.name, R.H2); return g.meldung(b, s.fehler, () => { s.fehler = null; s.lade(t, true); g.neu(); }); }
  if (!s.epics) { g.absatz(b, s.merk.name, R.H2); b.warten ||= b.y + 12; b.y += 60; return; }
  const spalte = breit ? Math.min(40, Math.floor(zeichen * 0.36)) : 0;
  Object.assign(s, { x0: b.x + spalte * FW, w: b.breite - spalte * FW });
  blick(s);
  if (!g.flach()) {
    const lesend = s.holt ? `liest Termine, noch ${s.holt}` : '';
    g.absatz(b, [s.merk.name, `${s.epics.length} Epics`, lesend || (zeichen > 40 && `${datum(s.von + 3, true)} bis ${datum(s.bis - 3, true)}`)].filter(Boolean).join(' · '), R.H2);
    b.y += 4;
  }
  g.knopfreihe(b, [
    { id: 'p-neu', name: s.laedt ? 'Lädt …' : 'Neu laden', tu: () => { s.lade(t, true); g.neu(); } },
    { id: 'p-tabelle', name: breit ? 'Als Tabelle' : 'Tabelle', sag: 'Die Epics als Tabelle zum Bearbeiten', tu: () => g.oeffne({ w: 'tabelle', text: s.aql, aql: 1, name: s.merk.name }) },
    { id: 'p-record', name: breit ? 'Roadmap öffnen' : 'Record', sag: `Record ${s.merk.ref} mit dem Text der Roadmap öffnen`, tu: () => g.record(s.merk.ref) },
  ]);
  if (s.fehler || s.abbruch) { g.absatz(b, 'Nicht alles ließ sich laden. ' + (s.abbruch || satz(s.fehler)), R.ROT); b.y += 3; }
  if (!s.epics.length) { b.y += 6; g.absatz(b, 'Zu dieser Roadmap gehört gerade kein Epic.', R.H2, 'm'); return; }
  const striche = achse(s), steine = [...s.steine.values()].filter(x => x.tag !== null && s.epics.some(e => e.steine?.includes(x.ref))).sort((a, c) => a.tag - c.tag);
  kopfzeile(s, b, t, striche, steine, breit);

  s.orte.clear();
  const alle = reihen(s), hoehe = breit ? ZH : 28;
  for (const v of alle) {
    if (alle.length > 1 || s.plan.bahnen.length) {
      b.y += 3;
      gitter(s, b, striche, steine, b.y, 15);
      b.feld(b.x, b.y, Math.min(b.breite, [...v.name].length * FW + 4), 14, R.AUS);
      b.wort(b.x, kurz(sauber(v.name), zeichen), v.farbe);
      b.y += 15;
      b.feld(b.x, b.y - 1, b.breite, 1, v.farbe, 3);
    }
    for (const e of v.epics) {
      const y = b.y, hier = e.ref === s.ref, zahl = '#' + e.ref, meins = t.form && t.bei === e.ref;
      s.orte.set(e.ref, y);
      if (hier) { b.feld(b.x - 3, y, b.breite + 5, hoehe - 1, R.ZEILE); b.rahmen(b.x - 3, y, b.breite + 5, hoehe - 1, R.H2); }
      else gitter(s, b, striche, steine, breit ? y : y + 15, breit ? hoehe : 13);      // schmal: nicht durch den Titel
      b.wort(b.x, zahl, v.farbe, 's', y + 1);
      b.wort(b.x + (zahl.length + 1) * FW, kurz(sauber(g.titel(e)), (spalte || zeichen) - zahl.length - 2), R.TEXT, 's', y + 1);
      balken(s, b, meins ? entwurf(t.form, e) : e, y + (breit ? 2 : 17), breit ? 11 : 8, meins ? R.H2 : v.farbe);
      b.feld(b.x, y + hoehe - 1, b.breite, 1, R.DIM, 4);
      b.ziele.push({ id: 'p-' + e.ref, x: 0, y, w: b.cols, h: hoehe, zeile: true, still: true, name: `Record ${e.ref}, ${g.titel(e)}`, tu: x => klick(s, t, e, x, b), mitte: () => g.record(e.ref, true) });
      if (hier) b.ziele.push({ id: 'strahl', x: s.x0 - 1 - (breit ? 0 : 2), y, w: s.w + 2, h: hoehe - 1, an: s.auf === e.ref, klappt: true, name: `${g.titel(e)}, ${stand(e)}`, tu: () => klappe(s, t, e.ref), mitte: () => g.record(e.ref, true) });
      b.y += hoehe;
      if (s.auf === e.ref) band(s, b, t, e, v.farbe);
    }
  }
  b.y += 6;
  const ohne = s.epics.filter(e => e.da && !spanne(e)).length;
  if (ohne && !s.holt) g.absatz(b, `${ohne === 1 ? 'Ein Epic hat' : g.zahl(ohne) + ' Epics haben'} keinen eigenen Start und kein Ende. Atlas leitet deren Balken aus den Unterpunkten ab, hier stehen nur eingetragene Termine.`, R.DIM);
  if (s.rest && !s.laedt) { g.absatz(b, `Von ${g.zahl(s.rest)} Epics sind die Termine noch nicht gelesen.`, R.DIM); b.y += 2; g.knopf(b, 'Weitere lesen', () => { s.laedt ||= holeTermine(s, AUF_EINMAL).finally(() => { s.laedt = null; g.neu(); }); g.neu(); }); }
  if (s.total > 200) g.absatz(b, `Die Roadmap findet ${g.zahl(s.total)} Epics, mehr als 200 liefert Atlas nicht auf einmal.`, R.DIM);
  b.y += 8;
}
function gitter(s, b, striche, steine, y, h) {
  const drin = x => x >= s.x0 && x < s.x0 + s.w, hx = X(s, heute());
  for (const { x, neu } of striche) if (drin(x)) b.feld(x, y, 1, h, neu ? R.DIM : R.ZEILE, 1, neu ? 2 : 1);
  for (const m of steine) if (drin(X(s, m.tag))) b.feld(X(s, m.tag), y, 1, h, R.MAGENTA, 1, 4);
  if (drin(hx)) b.feld(hx, y, 1, h, R.GELB, 1, 2);
}
const raute = (b, x, y, r) => [1, 3, 5, 7, 5, 3, 1].forEach((w, i) => b.feld(x - (w >> 1), y + i, w, 1, r));
// Rahmen und lockere Fläche für den Zeitraum, dicht leuchtend, was an Unterpunkten fertig ist
function balken(s, b, e, y, h, farbe) {
  const p = spanne(e), l = s.x0, r = s.x0 + s.w, mitte = y + (h - 13 >> 1);
  if (!p) { b.wort(l + 4, e.fehler ? 'nicht gelesen' : e.da ? 'ohne Termine' : '…', e.fehler ? R.ROT : R.DIM, 's', mitte); return; }
  const a = X(s, p[0]), z = Math.max(a + 3, X(s, p[1] + 1)), rot = zuSpaet(e), f = rot ? R.ROT : farbe;
  if (z <= l) return b.wort(l, '‹', f, 's', mitte);
  if (a >= r) return b.wort(r - FW, '›', f, 's', mitte);
  const x1 = Math.max(a, l), x2 = Math.min(z, r), teil = e.kinder ? e.fertig / e.kinder : /^(done|closed)$/i.test(e.status || '') ? 1 : 0, voll = Math.min(x2, a + Math.round((z - a) * teil));
  b.feld(x1, y, x2 - x1, h, R.AUS);
  b.feld(x1, y, x2 - x1, 1, f); b.feld(x1, y + h - 1, x2 - x1, 1, f);
  if (a >= l) b.feld(a, y, 1, h, f);
  if (z <= r) b.feld(z - 1, y, 1, h, f);
  b.feld(x1 + 1, y + 2, x2 - x1 - 2, h - 4, f, 2, 2);
  if (voll > x1) b.feld(x1, y, voll - x1, h, f);
  const text = (rot ? '! ' : '') + datum(p[1]), w = text.length * FW;       // das Ende daneben, wo Platz ist
  if (z <= r && z + w + 5 <= r) { b.feld(z + 2, y - 1, w + 2, h + 1, R.AUS); b.wort(z + 3, text, rot ? R.ROT : R.DIM, 's', mitte); }
  else if (a - w - 5 >= l) { b.feld(a - w - 4, y - 1, w + 2, h + 1, R.AUS); b.wort(a - w - 3, text, rot ? R.ROT : R.DIM, 's', mitte); }
}
// Bleibt beim Rollen oben stehen: was gewählt ist, die Zeitachse und die Stichtage
function kopfzeile(s, b, t, striche, steine, breit) {
  const k = new Blatt(b.cols, b.rand), e = epicVon(s), w = Blatt.knopfbreite('+'), r = s.x0 + s.w;
  k.y = 2;
  const knoepfe = [[ '-', 'Kleiner, mehr auf einmal', () => zoome(s, -1), kannZoom(s, -1)], ['+', 'Größer, kürzerer Zeitraum', () => zoome(s, 1), kannZoom(s, 1)],
    ...(s.stufe ? [['‹', 'Früher', () => schiebe(s, -1), geht(s, -1)], ['›', 'Später', () => schiebe(s, 1), geht(s, 1)]] : [])];
  knoepfe.forEach(([name, sag, tu, ja], i) => {
    const x = b.x + b.breite - (knoepfe.length - i) * (w + 3) + 3;
    if (ja) k.knopf(x, k.y - 1, name, { id: 'p-k' + name, hoch: 16, sag, tu }); else { k.rahmen(x, k.y - 1, w, 16, R.ZEILE); k.wort(x + 5, name, R.DIM, 's', k.y); }
  });
  const platz = Math.floor((b.breite - knoepfe.length * (w + 3)) / FW) - 1;
  const [text, rolle] = s.hinweis ? [s.hinweis, R.GELB] : t.form?.laeuft ? ['Speichert …', R.GELB] : !s.benutzt ? [HINWEIS, R.DIM] : e ? [stand(e), R.BOLD] : ['', R.DIM];
  k.wort(b.x, kurz(text.length > platz ? text.replace(/(\d\d\.\d\d\.)\d\d(\d\d)/g, '$1$2').replace(' bis ', '-').replace(/, [\d.]+ Tage?$/, '') : text, platz), rolle, 's', k.y);
  k.y += 17;
  let frei = -1;                                  // Namen nur, wo der vorige schon zu Ende ist
  for (const { x, name, neu } of striche) {
    if (x >= s.x0 && x < r) k.feld(x, k.y, 1, 14, neu ? R.DIM : R.ZEILE);
    const von = Math.max(x + 2, s.x0 + 1);
    if (!name || von < frei || von + name.length * FW > r + 1 || (x < s.x0 && striche[1] && von + name.length * FW > striche[1].x)) continue;
    k.wort(von, name, neu ? R.H2 : R.H3);
    frei = von + name.length * FW + 1;            // im Februar wird es am engsten
  }
  if (breit) k.wort(b.x, 'Epic', R.H3);
  k.y += 14;
  if (steine.length && !g.flach()) {              // in niedrigen Fenstern reichen die Linien
    if (breit) k.wort(b.x, 'Stichtage', R.MAGENTA, 's', k.y - 1);
    for (const m of steine) {
      const x = X(s, m.tag), name = `${datum(m.tag, true)} ${g.titel(m)}`;
      if (x < s.x0 || x >= r) continue;
      raute(k, x, k.y + 2, R.MAGENTA);
      k.ziele.push({ id: 'p-m' + m.ref, x: x - 7, y: k.y - 1, w: 15, h: 13, name: 'Stichtag ' + name, tu: ev => { if (ev.metaKey || ev.ctrlKey) return g.record(m.ref, true); if (s.hinweis === name) return g.record(m.ref); hinweis(s, name); }, mitte: () => g.record(m.ref, true) });
    }
    k.y += 12;
  }
  k.feld(b.x, k.y, b.breite, 1, R.H3);
  const hx = X(s, heute());
  if (hx >= s.x0 && hx < r) [5, 3, 1].forEach((n, i) => k.feld(hx - (n >> 1), k.y - 3 + i, n, 1, R.GELB));      // Pfeil auf heute
  k.y += 2;
  b.fest = { y: b.y, h: k.y, ops: k.ops, ziele: k.ziele };
  b.y += k.y;
}
function band(s, b, t, e, farbe) {                // aufgeklappt: alles zum Epic und die Termine zum Ändern
  const { x, breite } = b, y0 = b.y + 3;
  Object.assign(b, { x: x + 8, breite: breite - 8, y: y0 });
  g.absatz(b, g.titel(e), R.BOLD);
  g.absatz(b, [stand(e), e.status, e.assignee && 'bei ' + e.assignee, e.kinder > 0 && `${e.fertig} von ${e.kinder} fertig`].filter(Boolean).join(' · '), R.TEXT);
  const spaet = zuSpaet(e);
  if (spaet) g.absatz(b, `Das Ende ist seit ${spaet === 1 ? '1 Tag' : g.zahl(spaet) + ' Tagen'} vorbei.`, R.ROT);
  if (e.fehler) g.absatz(b, e.fehler, R.ROT);
  for (const n of e.steine || []) {
    const m = s.steine.get(n);
    if (m) b.zeilen(b.x, umbruch(zellen(`${m.tag === null ? 'ohne Datum' : datum(m.tag, true)} ${g.titel(m)}`, stil(R.MAGENTA, { u: true, h: '/r/' + n })), Math.floor(b.breite / FW)));
  }
  if (e.meldung) g.absatz(b, e.meldung, R.GRUEN);
  if (t.form && t.bei === e.ref) t.form.baue(b);
  else {
    b.y += 3;
    g.knopfreihe(b, [
      e.da && { id: 'p-termine', name: 'Termine ändern', tu: () => aendere(s, t, e) },
      { id: 'p-auf', name: 'Öffnen', sag: `Record ${e.ref} öffnen`, tu: ev => g.record(e.ref, ev.metaKey || ev.ctrlKey) },
      e.kinder > 0 && { id: 'p-kinder', name: 'Unterpunkte', sag: 'Unterpunkte als Tabelle', tu: () => g.oeffne(g.unterpunkte(e.ref)) },
    ]);
  }
  Object.assign(b, { x, breite });
  b.feld(x + 1, y0, 2, b.y - 2 - y0, farbe);
  b.y += 2;
}

// ------------------------------------------------------------------- Auswahl
const ziel = () => document.querySelector('#inhalt .ziel[data-nr="strahl"]');
const fokus = () => ziel()?.focus({ preventScroll: true });
function hinweis(s, text) { s.hinweis = text; g.sag(text); g.neu(); }
function zeige(s, ref) {                          // samt dem, was darunter aufgeklappt ist
  const alle = folge(s), y = s.orte.get(ref), n = alle[alle.findIndex(e => e.ref === ref) + 1], bis = n ? s.orte.get(n.ref) : y + 110;
  if (y !== undefined) g.zeigeStelle(alle[0].ref === ref && s.auf !== ref ? 0 : y - 2, s.auf === ref ? bis - y : 30);
}
function waehle(s, t, ref, auf = null) {
  if (t.form && !fertigMit(t, () => waehle(s, t, ref, auf))) return false;
  const e = epicVon(s, ref), p = e && spanne(e);
  if (epicVon(s)) delete epicVon(s).meldung;
  Object.assign(s, { ref, auf, hinweis: '', benutzt: true });
  if (p && s.stufe && (p[1] < s.ab || p[0] > s.ab + s.breiteTage)) s.ab = p[0] - s.breiteTage / 8;       // der Balken kommt mit ins Bild
  g.neu();
  zeige(s, ref);
  fokus();
  if (e) g.sag(`${g.titel(e)}, ${stand(e)}`);
  return true;
}
const klappe = (s, t, ref) => waehle(s, t, ref, s.auf === ref ? null : ref);
function fertigMit(t, danach) {
  if (t.form.laeuft) return false;
  if (!t.form.geaendert()) { t.form = null; return true; }
  t.form.frag('Hier steht noch etwas Ungespeichertes.', [['Verwerfen', () => { t.form = null; danach(); }], ['Weiter schreiben', () => { const f = t.form; f.frage = null; g.neu(); f.start(); }]]);
  return false;
}
function klick(s, t, e, ev, b) {
  if (ev.metaKey || ev.ctrlKey) return g.record(e.ref, true);
  const o = ev.currentTarget.getBoundingClientRect(), x = ev.detail ? (ev.clientX - o.left) / o.width * b.cols : 999;
  const inNr = x < b.x + (String(e.ref).length + 1) * FW + 2 && (s.zeichen >= 56 || (ev.clientY - o.top) / o.height < 0.55);
  if (inNr) return g.record(e.ref);
  klappe(s, t, e.ref);
}
function taste(s, e, t) {
  const im = document.activeElement, ja = () => { e.preventDefault(); return true; };
  if (!s.epics?.length || e.isComposing || e.defaultPrevented) return false;
  if (t.form && im?.feld?.form === t.form) {
    if (e.key !== 'Escape' || t.form.laeuft) return false;
    t.form.abbrechen();
    return ja();
  }
  if (/^(INPUT|TEXTAREA)$/.test(im?.tagName) || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.key === '+' || e.key === '-') { zoome(s, e.key === '+' ? 1 : -1); return ja(); }
  if (e.key === '0') { zoome(s, 0); return ja(); }
  const hoch = { ArrowUp: -1, ArrowDown: 1, PageUp: -8, PageDown: 8 }[e.key], hier = im && im === ziel();
  if (!hier) {                                    // von der Seite aus führen die Pfeile zu den Balken
    if (t.form || !(e.key === 'ArrowUp' || e.key === 'ArrowDown')) return false;
    waehle(s, t, s.ref, s.auf);
    return ja();
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { schiebe(s, e.key === 'ArrowLeft' ? -1 : 1); return ja(); }
  if (hoch || e.key === 'Home' || e.key === 'End') {
    const alle = folge(s), i = alle.findIndex(x => x.ref === s.ref), z = e.key === 'Home' ? 0 : e.key === 'End' ? alle.length - 1 : Math.max(0, Math.min(alle.length - 1, i + hoch));
    waehle(s, t, alle[z].ref);
    return ja();
  }
  if (e.key === 'Escape') { if (s.auf) waehle(s, t, s.ref); else { im.blur(); s.hinweis = ''; g.neu(); } return ja(); }
  if (e.key === 'F2') { const x = epicVon(s); if (x?.da) aendere(s, t, x); return ja(); }
  return false;                                   // Enter und Leertaste drücken den Knopf, der hier liegt
}

// ------------------------------------------------------------ Termine ändern
// Beim Tippen wandert der Balken schon mit. Gesendet wird erst mit „Speichern“ und nur, was sich geändert hat.
const lies = (f, id) => { const roh = f.wert(id), d = roh && g.liesDatum(roh); return !roh ? null : d ? nr(d) : undefined; };
const entwurf = (f, e) => { const a = lies(f, 'start'), z = lies(f, 'ende'); return { ...e, start: a === undefined ? e.start : a, ende: z === undefined ? e.ende : z }; };
function aendere(s, t, e) {
  if (t.form) return;
  Object.assign(s, { ref: e.ref, auf: e.ref, hinweis: '', benutzt: true });
  delete e.meldung;
  t.bei = e.ref;
  const um = basis => () => [['Woche früher', -7], ['Woche später', 7], ['Monat später', 30]].map(([name, n]) => [name, datum((basis ?? heute()) + n, true)]);
  t.form = new g.Formular({ titel: '', knopf: 'Speichern', enter: true, weg: () => { t.form = null; g.neu(); zeige(s, e.ref); fokus(); },
    felder: [{ id: 'start', name: 'Start', wert: datum(e.start, true), hinweis: 'TT.MM.JJJJ', vorschlag: um(e.start) }, { id: 'ende', name: 'Ende', wert: datum(e.ende, true), hinweis: 'TT.MM.JJJJ', vorschlag: um(e.ende) },
      ...(g.brauchtGrund(e) ? [{ id: 'grund', name: 'Grund der Änderung', hinweis: 'hier Pflicht' }] : [])],
    senden: f => speichere(s, t, e, f) });
  g.neu();
  t.form.start();
  zeige(s, e.ref);
  t.form.felder[0].sicht();
}
async function speichere(s, t, e, f, doch) {
  const a = lies(f, 'start'), z = lies(f, 'ende'), grund = f.feld('grund') ? f.wert('grund') : '';
  for (const [id, wert] of [['start', a], ['ende', z]]) if (wert === undefined) return f.fehlt(id, 'Das Datum verstehe ich nicht. Beispiel: 24.12.2027');
  if (a !== null && z !== null && z < a) return f.fehlt('ende', 'Das Ende liegt vor dem Start.');
  const felder = { ...(a !== e.start && { start_date: a === null ? null : iso(a) }), ...(z !== e.ende && { end_date: z === null ? null : iso(z) }) };
  if (!Object.keys(felder).length) { t.form = null; g.neu(); zeige(s, e.ref); return fokus(); }
  if (f.feld('grund') && !grund) return f.fehlt('grund', g.GRUND(e));
  const schluss = text => { f.laeuft = false; f.meldung = { t: text, r: R.ROT }; g.sag(text); g.neu(); f.zeigeUnten(); };
  const steht = i => Object.entries(felder).every(([k, v]) => (i.fields?.[k] || null) === v);
  f.laeuft = true;
  g.neu();
  f.zeigeUnten();
  let i, zweifel = null;
  try { i = await lesen(e.ref, true); } catch (x) { return schluss('Noch nicht gespeichert. ' + satz(x)); }
  if (!doch && !steht(i) && (nr(i.fields?.start_date) !== e.start || nr(i.fields?.end_date) !== e.ende)) {
    uebernimm(s, e, i);
    f.laeuft = false;
    return f.frag(`Noch nicht gespeichert. Dort steht inzwischen: ${zeitraum(e) || 'kein Termin'}${i.lastEditedBy ? ', zuletzt geändert von ' + i.lastEditedBy : ''}.`,
      [['Trotzdem speichern', () => { f.frage = null; speichere(s, t, e, f, true); }], ['Weiter schreiben', () => { f.frage = null; g.neu(); f.start(); }]]);
  }
  if (!steht(i)) {
    try { await g.schicke('atlas_update', { ref: e.ref, fields: felder, ...(grund && { reason: grund }) }); } catch (x) {
      if (!g.unklar(x)) return schluss(g.warum(x));
      zweifel = x;
    }
    try { i = await lesen(e.ref, true); } catch { if (zweifel) return schluss(g.warum(zweifel)); i = null; }
    if (zweifel && !steht(i)) return schluss('Nicht gespeichert. Atlas hat nicht klar geantwortet, und beim Nachsehen stand es dort nicht.');
  }
  if (i) uebernimm(s, e, i); else Object.assign(e, { start: a, ende: z });
  f.laeuft = false;
  t.form = null;
  e.meldung = `Gespeichert: ${zeitraum(e) || 'keine Termine mehr'}`;
  g.sag(`${e.meldung}, Record ${e.ref}`);
  g.neu();
  if (g.vorn(s)) { zeige(s, e.ref); fokus(); }
}

// ---------------------------------------------- Seitlich rollen und wischen
const roll = document.getElementById('roll');
let finger = null;
const vorn = () => { const { s } = g.ansicht(); return s?.merk.w === 'strahl' && s.epics?.length ? s : null; };
const rutsche = (s, px) => { s.ab = Math.max(s.von, Math.min(s.bis + 1 - s.breiteTage, s.ab + px / g.css() / s.jeTag)); g.neu(); };
roll.addEventListener('wheel', e => {
  const s = vorn(), x = e.deltaX || (e.shiftKey ? e.deltaY : 0);
  if (!s?.stufe || Math.abs(x) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
  e.preventDefault();
  rutsche(s, x);
}, { passive: false });
roll.addEventListener('touchstart', e => { finger = vorn()?.stufe && e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
roll.addEventListener('touchend', e => {
  const s = vorn(), [x, y] = finger || [], o = e.changedTouches[0];
  finger = null;
  if (s && x !== undefined && Math.abs(o.clientX - x) > 45 && Math.abs(o.clientX - x) > 2 * Math.abs(o.clientY - y)) rutsche(s, (x - o.clientX) * 1.5);
}, { passive: true });

return { seiten: { strahl: [seite, m => 'strahl-' + m.ref] } };
};
