// Atlas LED: holt Records über den Atlas-Connector des Betrachters und stellt sie auf die LED-Wand.
// Gelesen wird hier, geschrieben nur in schreiben.js und nur auf Knopfdruck. Inhalte bleiben im Browser.
(() => {
'use strict';
const { R, F, FARBEN, Blatt, Tafel, stil, zellen, inline, lese, umbruch, gekuerzt } = window.LED;
const $ = id => document.getElementById(id);

const SERVER = 'Atlas', ADRESSE = 'https://aj-atlas.com';
const ZU = '(done, closed, cancelled, rejected)';
const OFFEN = `status IS NOT EMPTY AND status NOT IN ${ZU}`;
const TABS = [
  { id: 'neu', name: '7 Tage', lang: 'Geändert in den letzten 7 Tagen', farbe: R.CYAN,
    aql: () => 'updated > -7d AND kind NOT IN (scheduler-run, run-event, constraint-hit)' },
  { id: 'meine', name: 'Bei mir', lang: 'Offen und mir zugewiesen', farbe: R.H3,
    aql: () => person ? `assignee = "${person.replace(/["\\]/g, '')}" AND ${OFFEN}` : null },
  { id: 'arbeit', name: 'In Arbeit', lang: 'In Arbeit', farbe: R.GELB, aql: () => 'status IN (in-progress, "In Development")' },
  { id: 'bugs', name: 'Bugs offen', kurz: 'Bugs', lang: 'Offene Bugs', farbe: R.ROT, aql: () => `kind = bug AND status NOT IN ${ZU}` },
  { id: 'faellig', name: 'Überfällig', kurz: 'Fällig', lang: 'Überfällig, am längsten zuerst', farbe: R.ORANGE, ordnung: 'due ASC', frist: true,
    aql: () => `due < now() AND ${OFFEN}` },
  { id: 'beschluss', name: 'Beschlüsse', kurz: 'Beschluss', lang: 'Beschlüsse, neueste zuerst', farbe: R.MAGENTA, aql: () => 'kind = decision' },
];
const ART = { bug: 'ROT', finding: 'ROT', deviation: 'ROT', constraint: 'ROT', capa: 'ROT', 'threat-model': 'ROT', risk: 'ROT',
  feature: 'CYAN', story: 'CYAN', improvement: 'CYAN', ticket: 'GELB', epic: 'MAGENTA', roadmap: 'MAGENTA', milestone: 'MAGENTA',
  decision: 'ORANGE', 'change-control': 'ORANGE', requirement: 'GRUEN', test: 'GRUEN', 'test-run': 'GRUEN', clause: 'GRUEN' };
const KURZ = { requirement: 'anforder.', 'change-control': 'änderung', 'scheduler-run': 'lauf', 'code-snapshot-pin': 'code-pin', 'threat-model': 'bedrohung' };
const BEZUG = { child: 'Enthält', parent: 'Gehört zu', relates: 'Verwandt' };
const SEITE = 60, HOECHSTENS = 200;             // Zeilen je Abruf; mehr als 200 liefert Atlas nicht

const artRolle = k => R[ART[k] || 'BLAU'];
const standRolle = s => {
  s = String(s || '').toLowerCase();
  if (/done|closed|accept|approved|released|verified|active|confirmed/.test(s)) return R.GRUEN;
  if (/block|reject|fail|cancel/.test(s)) return R.ROT;
  if (/progress|develop|review|approval|testing|ready/.test(s)) return R.GELB;
  return R.DIM;
};
const zahl = n => Number(n).toLocaleString('de-DE');
const tag = (s, jahr) => {                        // reine Datumswerte nie über UTC umrechnen
  if (!s) return '';
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s), d = m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(s);
  if (isNaN(d)) return String(s);
  const mitJahr = jahr || d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(mitJahr && { year: jahr ? 'numeric' : '2-digit' }) });
};
const uhr = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const titelVon = r => r.titleOriginal || originale.get(r.ref) || r.title || 'Ohne Titel';
const warte = ms => new Promise(f => setTimeout(f, ms));

// ------------------------------------------------------------------ Zustand
const merke = {
  lies(k, sonst) { try { return localStorage.getItem('atlas-led-' + k) ?? sonst; } catch { return sonst; } },
  setze(k, v) { try { localStorage.setItem('atlas-led-' + k, v); } catch { /* ohne Speicher geht es auch */ } },
};
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
const STUFEN = [1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8];               // Kantenlänge einer LED in Bildpunkten
let rechte = null, person = null, bereich = '', bereiche = [], mcp = null, sperre = null;      // sperre = Fehler, der die ganze Seite betrifft
let farbe = merke.lies('farbe', 'rgb'), stufe = Number(merke.lies('stufe', NaN));
// Reiter (Tabs): der erste zeigt die sechs Listen und bleibt immer stehen, jeder Record und jede Suche bekommt einen eigenen.
// y merkt sich die Bildlaufstelle in LEDs, von den Reiter, aus dem heraus er geöffnet wurde.
const LISTE = { id: 'liste', art: 'tafel', tab: 'neu', y: 0 }, REITER_MAX = 20;
let reiter = [LISTE], ansicht = LISTE, suchNr = 0;
let blatt = null, unterZeile = -1, unterFokus = false;
const originale = new Map(), listen = new Map(), zaehler = new Map();

const wand = new Tafel($('led'));

// -------------------------------------------------------------------- Atlas
async function ruf(tool, eingabe, frisch) {
  const opt = { cache: { staleTime: 30000, gcTime: 600000, ...(frisch && { refresh: true }) } };
  const einmal = () => mcp.callTool(SERVER, tool, eingabe, opt);
  let r;
  try { r = await einmal(); } catch (e) {
    if (!e || !e.retryable) throw e;
    await warte(Math.min(e.retryAfterMs || 1500, 20000) + Math.random() * 800);
    r = await einmal();
  }
  let p = r.payload ?? (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { throw { code: 'tool_error', message: p.slice(0, 300) }; } }
  return { p, stand: r.cache?.storedAt || Date.now() };
}
async function frage(aql, limit, frisch, ueberall) {       // ueberall: eine Roadmap meint immer alles, was man sehen darf
  const { p, stand } = await ruf('atlas_query', { aql, limit, ...(bereich && !ueberall && { tenant: bereich }) }, frisch);
  const rows = Array.isArray(p.rows) ? p.rows : [];
  for (const r of rows) if (r.titleOriginal) originale.set(r.ref, r.titleOriginal);
  return { rows, total: p.total ?? rows.length, stand };
}
// Was der Betrachter tun kann, je Fehlerart
function erklaere(e) {
  const c = e?.code, text = String(e?.message || '');
  if (c === 'held_export' && text) return [text];
  if (c === 'needs_reauth') return ['Die Anmeldung bei Atlas ist abgelaufen.', 'In claude.ai unter Einstellungen, Connectors neu verbinden.', 1];
  if (c === 'server_not_connected' || c === 'server_not_found') return ['Der Connector „Atlas“ ist nicht verbunden.', 'In claude.ai unter Einstellungen, Connectors prüfen.', 1];
  if (c === 'selection_required') return ['Es gibt mehrere Connectoren namens „Atlas“.', 'Bitte in claude.ai einen davon auswählen.', 1];
  if (['approval_required', 'consent_required', 'not_in_manifest'].includes(c)) return ['Diese Seite darf Atlas noch nicht lesen.', 'Beim nächsten Versuch fragt claude.ai nach der Erlaubnis.', 1];
  if (c === 'blocked_by_policy') return ['Atlas steht dieser Seite hier nicht zur Verfügung.'];
  if (c === 'response_too_large') return ['Die Antwort von Atlas ist zu groß für diese Seite.', 'Der Link „In Atlas öffnen“ zeigt den Record.'];
  if (c === 'tool_error') return ['Atlas hat die Anfrage abgelehnt.', text.slice(0, 300), 1];
  if (c === 'server_unavailable' || c === 'rate_limited') return ['Atlas antwortet gerade nicht.', 'Das gibt sich meist nach kurzer Zeit.', 1];
  if (['keine', 'not_granted', 'capability_disabled', 'capability_removed'].includes(c)) return ['Hier ist kein Zugriff auf Atlas möglich.', 'Bitte die Seite angemeldet auf claude.ai öffnen.'];
  return ['Das Laden hat nicht geklappt.', text.slice(0, 200), 1];
}
const SEITENWEIT = ['needs_reauth', 'server_not_connected', 'server_not_found', 'selection_required', 'approval_required',
  'consent_required', 'not_in_manifest', 'blocked_by_policy', 'held_export', 'keine', 'not_granted', 'capability_disabled', 'capability_removed'];

// ------------------------------------------------------------- Listen laden
const tabVon = id => TABS.find(t => t.id === id) || TABS[0];
const listenId = () => ansicht.art === 'suche' ? ansicht.id : ansicht.tab;
const istListe = () => ansicht.art === 'tafel' || ansicht.art === 'suche';
const ordne = (aql, o = 'updated DESC') => /\border\s+by\b/i.test(aql) ? aql : `${aql} ORDER BY ${o}`;

async function ladeListe(id, { limit, frisch, leise } = {}) {
  if (!mcp) return;
  const t = tabVon(id), such = reiter.find(r => r.id === id && r.art === 'suche'), alt = listen.get(id) || {}, lauf = (alt.lauf || 0) + 1;
  const l = { ...alt, lauf, laedt: !leise, fehler: null, limit: limit || alt.limit || SEITE };
  listen.set(id, l);
  if (!leise) baue();
  const gilt = () => listen.get(id)?.lauf === lauf;
  try {
    let erg;
    if (such) erg = await sucheLaden(such, l.limit, frisch);
    else {
      const aql = t.aql();
      erg = aql ? await frage(ordne(aql, t.ordnung), l.limit, frisch) : { rows: [], total: 0, stand: Date.now() };
      if (gilt()) zaehler.set(id, erg.total);
    }
    if (!gilt()) return;
    const anders = JSON.stringify(erg.rows.map(r => [r.ref, r.updated])) !== JSON.stringify((alt.rows || []).map(r => [r.ref, r.updated]));
    listen.set(id, { ...l, ...erg, laedt: false });
    if (istListe() && listenId() === id) {
      baue(anders && !leise);
      $('melder').textContent = `${such ? 'Suche' : t.lang}: ${zahl(erg.total)} Records`;
    }
  } catch (e) {
    if (!gilt()) return;
    if (SEITENWEIT.includes(e?.code)) { sperre = e; listen.clear(); zaehler.clear(); baue(); return; }
    // Vorübergehende Fehler lassen vorhandene Zeilen stehen, der Stand zeigt ihr Alter.
    listen.set(id, { ...l, laedt: false, fehler: alt.rows && e?.code !== 'tool_error' && !limit ? null : e });
    baue();
  }
}
async function sucheLaden(s, limit, frisch) {
  if (s.aql) return frage(ordne(s.text), limit, frisch);
  const woerter = s.text.replace(/["\\]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 6);
  const in_ = feld => ordne(woerter.map(w => `${feld} ~ "${w}"`).join(' AND '));
  const a = await frage(in_('title'), limit, frisch);
  s.wo = 'im Titel';
  if (a.total) return a;
  s.wo = 'in der Kurzfassung';
  return frage(in_('summary'), limit, frisch);
}
async function ladeZaehler(frisch) {
  const offen = TABS.filter(t => !(ansicht.art === 'tafel' && t.id === ansicht.tab) && t.aql());
  const einer = async () => {                     // höchstens zwei Abfragen zugleich, Atlas ist ein gemeinsames System
    for (let t; (t = offen.shift()) && !sperre;) {
      try { zaehler.set(t.id, (await frage(ordne(t.aql(), t.ordnung), 1, frisch)).total); if (istListe()) baue(); } catch { /* Zähler bleibt beim alten Stand */ }
    }
  };
  await Promise.all([einer(), einer()]);
}
async function ladeRecord(t, frisch) {                // ein schon geladener Record bleibt stehen und wird leise aufgefrischt
  const { ref } = t, alt = t.record?.item ? t.record : null, r = { ...alt, ref, laedt: true, fehler: null };
  t.record = r;
  if (!alt) baue();
  try {
    const kennt = originale.has(ref) || zeileZu(ref);
    const [{ p, stand }] = await Promise.all([
      ruf('atlas_get', { ref, parts: ['body', 'relations', 'comments'], includeConstraints: 'none' }, frisch),
      kennt ? null : frage(`ref = ${ref} AND archived IN (true, false)`, 1).catch(() => null),   // nur für den Originaltitel
    ]);
    if (t.record !== r) return;
    if (!p?.item) throw { code: 'tool_error', message: `Record #${ref} nicht gefunden.` };
    const anders = JSON.stringify(p.item) !== JSON.stringify(alt?.item);
    Object.assign(r, { item: p.item, stand, laedt: false });
    Object.assign(t, { titel: titelVon(p.item), kind: p.item.kind });
    if (ansicht === t && anders) { baue(!alt); if (!alt) $('melder').textContent = `Record ${ref} geöffnet`; } else streifen?.zeige();
  } catch (e) {
    if (t.record !== r) return;
    if (SEITENWEIT.includes(e?.code)) sperre = e;
    Object.assign(r, { fehler: alt ? null : e, laedt: false });
    baue();
  }
}
// Zeilen für die Tabelle: dieselben Abfragen wie für Listen und Suchen, nur gleich so viele, wie Atlas auf einmal hergibt
function ladeTabelle(m, frisch) {
  const t = m.liste && tabVon(m.liste), aql = t?.aql();
  if (t) return aql ? frage(ordne(aql, t.ordnung), HOECHSTENS, frisch) : Promise.resolve({ rows: [], total: 0, stand: Date.now() });
  return sucheLaden({ text: m.text, aql: !!m.aql }, HOECHSTENS, frisch);
}
const unterpunkte = ref => ({ w: 'tabelle', text: `ref IN childrenOf(${ref})`, aql: 1, name: `Unterpunkte von #${ref}`, ref });
const strahlVon = r => ({ w: 'strahl', ref: r.ref, name: titelVon(r) });
function tabelleHier() {                          // was gerade auf der Wand steht, als Tabelle
  const i = ansicht.record?.item, t = tabVon(LISTE.tab);
  if (ansicht.s?.merk.w === 'tabelle') return ansicht.s.merk;
  if (ansicht.s?.merk.w === 'strahl' && ansicht.s.aql) return { w: 'tabelle', text: ansicht.s.aql, aql: 1, name: ansicht.s.merk.name };
  if (ansicht.art === 'suche') return { w: 'tabelle', text: ansicht.text, aql: +!!ansicht.aql, name: ansicht.name || ansicht.text };
  return (i?.relations || []).some(v => v.type === 'child') ? unterpunkte(i.ref) : { w: 'tabelle', liste: t.id, name: t.name };
}
const zeileZu = ref => [...listen.values()].flatMap(l => l.rows || []).find(z => z.ref === ref);

// ------------------------------------------------------------- Wand bestücken
// Eine Zeile der Tafel: links Nummer und Art, in der Mitte der Titel, rechts Status und Datum.
function zeile(b, r, frist) {
  const fw = F.s.w, zeichen = Math.floor(b.breite / fw), y0 = b.y, titel = titelVon(r);
  const art = String(KURZ[r.kind] || r.kind || ''), datum = tag(frist ? r.due : r.updated), status = String(r.status || '');
  const schneide = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  b.y += 3;
  if (zeichen >= 56) {
    const links = 11, rechts = zeichen >= 74 ? 18 : 13, y = b.y;
    b.wort(b.x, '#' + r.ref, R.DIM);
    b.wort(b.x, schneide(art, 9), artRolle(r.kind), 's', y + 15);
    const zs = gekuerzt(zellen(titel, stil(R.TEXT)), zeichen - links - rechts, 2);
    zs.forEach((z, i) => b.text(b.x + links * fw, z, 's', y + i * 15));
    const s = schneide(status, rechts - 2);
    b.wort(b.x + b.breite - s.length * fw, s, standRolle(status));
    b.wort(b.x + b.breite - datum.length * fw, datum, frist ? R.ORANGE : R.DIM, 's', y + (s ? 15 : 0));
    b.y = y + 30;
  } else {
    const nr = '#' + r.ref + ' ', platz = zeichen - nr.length - datum.length - 1;
    b.wort(b.x, nr, R.DIM);
    const a = schneide(art, Math.min(9, platz));
    b.wort(b.x + nr.length * fw, a, artRolle(r.kind));
    const s = platz - a.length - 1 >= 5 ? schneide(status, platz - a.length - 1) : '';
    b.wort(b.x + (nr.length + a.length + 1) * fw, s, standRolle(status));
    b.wort(b.x + b.breite - datum.length * fw, datum, frist ? R.ORANGE : R.DIM);
    b.y += 15;
    b.zeilen(b.x, gekuerzt(zellen(titel, stil(R.TEXT)), zeichen, 3));
  }
  b.y += 1;
  b.ziele.push({ x: 0, y: y0, w: b.cols, h: b.y - y0, zeile: true, ref: r.ref, name: [`Record ${r.ref}`, r.kind, titel, status, datum].filter(Boolean).join(', ') });
  b.linie(b.x, b.breite, R.DIM, 1, 3);
}
function knopf(b, name, tu) { b.y += 4; b.knopf(b.x, b.y, name, { hoch: 20, tu }); b.y += 24; }
const absatz = (b, text, r = R.TEXT, g = 's') => b.zeilen(b.x, umbruch(zellen(text, stil(r)), Math.floor(b.breite / F[g].w)), g);
function meldung(b, e, nochmal) {
  const [was, rat, wieder] = erklaere(e);
  b.y += 8;
  absatz(b, was, R.ROT, 'm');
  if (rat) { b.y += 4; absatz(b, rat); }
  if (wieder) { b.y += 6; knopf(b, 'Nochmal versuchen', nochmal); }
}

function baueTafel(b) {
  if (sperre) return meldung(b, sperre, start);
  const proReihe = b.breite >= 372 ? 6 : 3, w = Math.floor(b.breite / proReihe), oben = b.y;
  const flach = wand.rows < 165, zeileHoch = flach ? 33 : 50;     // wenig Höhe: kleine Ziffern, kein Zwischentitel
  if (ansicht.art !== 'suche') TABS.forEach((t, i) => {
    const x = b.x + (i % proReihe) * w, y = oben + Math.floor(i / proReihe) * zeileHoch, an = ansicht.art === 'tafel' && ansicht.tab === t.id;
    const z = zaehler.has(t.id) ? zahl(zaehler.get(t.id)) : '···', g = flach ? 's' : z.length * F.l.w <= w - 5 ? 'l' : 'm';
    b.wort(x, z, t.farbe, g, y + (g === 'm' ? 5 : 0));
    b.wort(x, w < 70 && t.kurz || t.name, an ? R.BOLD : R.DIM, 's', y + (flach ? 13 : 24));
    b.feld(x, y + (flach ? 27 : 40), w - 6, an ? 2 + !flach : 1, an ? t.farbe : R.DIM, an ? 1 : 3);
    b.ziele.push({ x: x - 2, y, w: w - 2, h: zeileHoch - 4, tu: () => gehe('#' + t.id), name: `${t.lang}: ${z}`, an });
  });
  if (ansicht.art !== 'suche') b.y = oben + Math.ceil(TABS.length / proReihe) * zeileHoch + (flach ? 0 : 2);

  const l = listen.get(listenId()) || { laedt: true }, t = tabVon(ansicht.tab), zeichen = Math.floor(b.breite / 6);
  const kopf = ansicht.art === 'suche' ? ansicht.name || (ansicht.aql ? 'AQL: ' + ansicht.text : `Suche „${ansicht.text}“`) : zeichen < 40 && l.rows ? '' : t.lang;
  const menge = l.rows ? `${kopf && ' · '}${zahl(l.total)} ${ansicht.art === 'suche' ? 'Treffer' + (ansicht.wo && l.total ? ' ' + ansicht.wo : '') : 'Records'}` : '';
  const stand = l.stand ? 'Stand ' + uhr(l.stand) : '';
  const links = kopf.length + menge.length + stand.length + 1 <= zeichen;
  if (!flach || ansicht.art === 'suche' || !l.rows) {
    if (links) b.wort(b.x + b.breite - stand.length * 6, stand, R.DIM);
    absatz(b, kopf + menge + (links || !stand ? '' : ' · ' + stand), R.H2);
    b.y += 2;
    b.linie(b.x, b.breite, R.H2, 1, 1);
  }

  if (l.fehler) meldung(b, l.fehler, () => ladeListe(listenId(), { frisch: true }));
  else if (!l.rows) { b.warten = b.y + 12; b.y += 60; }
  else if (!l.rows.length) {
    b.y += 8;
    absatz(b, ansicht.art === 'suche' ? 'Keine Treffer.' : 'Hier ist gerade nichts.', R.H2, 'm');
    if (ansicht.art === 'suche') absatz(b, 'Viele Titel in Atlas sind englisch. Ein englisches Wort findet oft mehr.');
  } else {
    for (const r of l.rows) zeile(b, r, ansicht.art === 'tafel' && t.frist);
    const rest = l.total - l.rows.length;
    b.y += 6;
    if (l.laedt) { b.warten = b.y + 4; b.y += 24; }
    else if (rest > 0 && l.rows.length < HOECHSTENS) knopf(b, `Mehr zeigen (${l.rows.length} von ${zahl(l.total)})`, () => ladeListe(listenId(), { limit: HOECHSTENS }));
    else if (rest > 0) absatz(b, `${zahl(rest)} weitere Records. Mit der Suche lässt sich die Liste eingrenzen.`, R.DIM);
  }
}

function knopfreihe(b, liste) {
  let x = b.x;
  for (const { name, ...k } of liste.filter(Boolean)) {
    const w = Blatt.knopfbreite(name);
    if (x > b.x && x + w > b.x + b.breite) { x = b.x; b.y += 22; }
    b.knopf(x, b.y, name, { hoch: 19, ...k });
    x += w + 4;
  }
  b.y += 24;
}
// Aufklappbares am Record: erst beim Öffnen geladen
async function klappe(t, was, hole) {
  if (t[was]) { t[was] = null; return baue(); }
  const k = t[was] = { laedt: true };
  baue();
  try { Object.assign(k, await hole(), { laedt: false }); } catch (e) { Object.assign(k, { fehler: erklaere(e).filter(x => typeof x === 'string').join(' '), laedt: false }); }
  if (ansicht === t) baue();
}
const zeigeVerlauf = t => klappe(t, 'verlauf', async () => (({ revisions, revisionsTotal, attachments }) => ({ revisions, revisionsTotal, attachments }))((await ruf('atlas_get', { ref: t.ref, parts: ['revisions', 'attachments'], includeConstraints: 'none' })).p.item));
const zeigeAehnliche = t => klappe(t, 'aehnlich', async () => ({ hits: (await ruf('atlas_similar', { ref: t.ref, limit: 8 })).p.hits || [] }));
const FELDNAMEN = { body: 'Text', title: 'Titel', status: 'Status', tag: 'Schlagworte', tags: 'Schlagworte', assignee: 'Zuständig', priority: 'Priorität', due: 'Fällig', summary: 'Kurzfassung', archived: 'Archiv' };

function baueHandlungen(b, t, i, abschnitte) {
  b.y += 1;
  knopfreihe(b, [
    { id: 'h-bearbeiten', name: 'Bearbeiten', tu: () => schreiben.bearbeiten(t) },
    { id: 'h-kommentar', name: 'Kommentar', tu: () => schreiben.kommentar(t) },
    (i.tags || []).includes('awaiting-confirmation') && { id: 'h-ja', name: 'Bestätigen', tu: () => schreiben.bestaetigen(t) },
    i.kind === 'roadmap' && { id: 'h-strahl', name: 'Zeitstrahl', sag: 'Diese Roadmap als Zeitstrahl', tu: () => oeffneSeite(strahlVon(i)) },
    (i.relations || []).some(v => v.type === 'child') && { id: 'h-tabelle', name: 'Tabelle', sag: 'Unterpunkte als Tabelle', tu: () => oeffneSeite(unterpunkte(i.ref)) },
    abschnitte > 1 && !gliederung.will() && { id: 'h-outline', name: 'Outline', tu: () => gliederung.schalte(true) },
    { id: 'h-mehr', name: 'Mehr', an: !!t.mehr, klappt: true, tu: () => { t.mehr = !t.mehr; baue(); } },
  ]);
  if (t.mehr) knopfreihe(b, [
    { id: 'h-zeit', name: 'Zeit buchen', tu: () => schreiben.zeit(t) },
    { id: 'h-knuepf', name: 'Verknüpfen', tu: () => schreiben.verknuepfen(t) },
    { id: 'h-kind', name: 'Unterpunkt', sag: 'Neuen Record darunter anlegen', tu: () => schreiben.anlegen({ vater: i }) },
    { id: 'h-verlauf', name: 'Verlauf', an: !!t.verlauf, klappt: true, tu: () => zeigeVerlauf(t) },
    { id: 'h-aehnlich', name: 'Ähnliche', an: !!t.aehnlich, klappt: true, tu: () => zeigeAehnliche(t) },
    { id: 'h-archiv', name: i.archivedAt ? 'Zurückholen' : 'Archivieren', tu: () => schreiben.archivieren(t) },
  ]);
  if (t.meldung) { absatz(b, t.meldung.t, t.meldung.r); b.y += 4; }
  const trenne = () => { b.y += 2; b.linie(b.x, b.breite, R.DIM, 1, 3); b.y += 6; };
  if (t.form) { t.form.baue(b); trenne(); }
  for (const [k, name] of [[t.verlauf, 'Verlauf'], [t.aehnlich, 'Ähnliche Records']]) {
    if (!k) continue;
    absatz(b, name, R.H2, 'm');
    b.y += 2;
    if (k.laedt) { b.warten = b.y + 6; b.y += 22; }
    else if (k.fehler) absatz(b, k.fehler, R.ROT);
    else if (k.hits) { for (const h of k.hits) zeile(b, { ...h, status: Math.round(h.score * 100) + ' %' }); if (!k.hits.length) absatz(b, 'Nichts Ähnliches gefunden.', R.DIM); }
    else {
      for (const v of k.revisions || []) {
        const was = [...new Set((v.changedFields || []).map(x => FELDNAMEN[x] || x))].join(', ');
        absatz(b, `${tag(v.at, true)} ${uhr(v.at)} · ${v.editedBy || 'unbekannt'}${was && ' · ' + was}`, R.H3);
        if (v.reason) absatz(b, v.reason);
      }
      const rest = (k.revisionsTotal || 0) - (k.revisions || []).length;
      if (rest > 0) absatz(b, `${zahl(rest)} ältere Änderungen stehen in Atlas.`, R.DIM);
      if (!k.revisions?.length) absatz(b, 'Seit dem Anlegen unverändert.', R.DIM);
      for (const a of k.attachments || []) {
        const z = zellen(`Anhang: ${a.filename || 'ohne Namen'}`, stil(R.LINK, { u: true, h: /^\//.test(a.url || '') ? a.url : null }));
        b.zeilen(b.x, umbruch(z, Math.floor(b.breite / 6)));
      }
    }
    trenne();
  }
}

function baueRecord(b) {
  const r = ansicht.record || { ref: ansicht.ref }, i = r.item;
  if (i && ansicht.form?.ganz) return ansicht.form.baue(b);
  if (!i) {
    b.y += 4;
    absatz(b, `#${r.ref}`, R.H1, 'l');
    if (r.fehler) meldung(b, r.fehler, () => ladeRecord(ansicht, true));
    else { b.warten = b.y + 10; b.y += 60; }
    return;
  }
  const titel = titelVon(i), gross = b.breite >= 300 && titel.length <= 70;
  absatz(b, titel, R.H1, gross ? 'l' : b.breite >= 170 ? 'm' : 's');
  b.y += 2;
  const stuecke = [['#' + i.ref, R.DIM], [i.kind, artRolle(i.kind)], [i.status, standRolle(i.status)], [i.project, R.DIM],
    ['geändert ' + tag(i.updatedAt, true), R.DIM], [i.assignee && 'bei ' + i.assignee, R.DIM],
    [i.priority && i.priority !== 'normal' && 'Priorität ' + i.priority, R.ORANGE], [i.due && 'fällig ' + tag(i.due, true), R.ORANGE],
    [i.archivedAt && 'archiviert', R.DIM]].filter(s => s[0]);
  b.zeilen(b.x, umbruch(stuecke.flatMap(([s, rolle], k) => [...(k ? zellen(' · ', stil(R.DIM)) : []),
    ...zellen(String(s), stil(rolle)).map(z => z[0] === ' ' ? ['\u00a0', z[1]] : z)]), Math.floor(b.breite / 6)));
  b.linie(b.x, b.breite, R.ACCENT, 2);
  b.y += 6;
  const bloecke = lese(i.body), arten = new Set((i.relations || []).map(v => v.type + v.direction));
  baueHandlungen(b, ansicht, i, bloecke.filter(x => x.art === 'h').length + arten.size + ((i.comments || []).length ? 1 : 0));

  b.gliedern = true;
  if (bloecke.length) b.bloecke(bloecke);
  else absatz(b, i.summary || 'Dieser Record hat keinen Text.', i.summary ? R.TEXT : R.DIM);

  b.gliedern = false;
  const belege = Array.isArray(i.fields?.codeEvidence) ? i.fields.codeEvidence : [];
  const ueber = s => { b.y += 14; b.kopfe.push({ y: b.y, stufe: 0, text: s, r: R.H2 }); absatz(b, s, R.H2, 'm'); b.linie(b.x, b.breite, R.H2, 1, 2); b.y += 2; };
  const gruppen = new Map();
  for (const v of i.relations || []) {
    const name = (BEZUG[v.type] || v.type) + (['child', 'parent', 'relates'].includes(v.type) ? '' : v.direction === 'in' ? ' (eingehend)' : '');
    gruppen.set(name, [...(gruppen.get(name) || []), v]);
  }
  if (belege.length) { ueber(`Code-Belege (${belege.length})`); code.belege(b, belege); }
  for (const [name, liste] of gruppen) { ueber(`${name} (${liste.length})`); for (const v of liste) zeile(b, v); }
  const k = i.comments || [];
  if (k.length) {
    const alle = i.commentsTotal || k.length;
    ueber(`Kommentare (${alle > k.length ? `${k.length} von ${alle}` : alle})`);
    k.forEach((c, n) => {
      if (n) { b.y += 6; b.linie(b.x, b.breite, R.DIM, 1, 3); b.y += 4; }
      absatz(b, `${c.author || 'Unbekannt'} · ${tag(c.at, true)}`, R.H3);
      b.bloecke(lese(c.body));
    });
  }
  b.y += 12;
}

// Unsichtbare Knöpfe und Links genau über die leuchtenden Stellen legen.
// Vorhandene Elemente bleiben stehen: Ein Klick ginge verloren, wenn sein Knopf zwischen Drücken und Loslassen ersetzt würde.
function legeZiele(b, ort, c, unter, dazu = []) {
  const da = new Map([...ort.querySelectorAll('.ziel')].map(el => [el.tagName + el.dataset.nr, el]));
  const aktiv = ort.contains(document.activeElement) ? document.activeElement : null;
  const teile = b.ziele.map((z, nr) => {
    let url = null, record = z.ref;
    if (z.link) {
      const m = !z.aussen && /^(?:https:\/\/aj-atlas\.com)?\/r\/(\d+)$/.exec(z.link);
      if (m) record = m[1];
      else url = z.link.startsWith('/') && !z.link.startsWith('//') ? ADRESSE + z.link : z.link;
      if (url && !/^https:\/\//.test(url)) return null;
    }
    const art = url ? 'A' : 'BUTTON', key = String(z.id ?? nr);
    const el = da.get(art + key) || document.createElement(art);
    if (url) Object.assign(el, { href: url, target: '_blank', rel: 'noopener' });
    else {
      el.type = 'button';
      el.onclick = record ? e => e.metaKey || e.ctrlKey ? oeffneHinten(+record) : gehe('#r-' + record) : z.tu;
      for (const k of ['aria-expanded', 'aria-pressed']) el.removeAttribute(k);
      if (z.tab) el.setAttribute('aria-current', z.an ? 'page' : 'false');
      else if ('an' in z) el.setAttribute(z.klappt ? 'aria-expanded' : 'aria-pressed', !!z.an);
      const mitte = z.mitte || (record && (() => oeffneHinten(+record)));      // mittlere Maustaste wie im Browser
      el.onauxclick = mitte ? e => { if (e.button === 1) { e.preventDefault(); mitte(); } } : null;
      if (z.still) el.tabIndex = -1; else el.removeAttribute('tabindex');      // mit der Maus erreichbar, für Tab gibt es einen anderen Weg
      el.onmousedown = mitte ? e => { if (e.button === 1) e.preventDefault(); } : null;
    }
    el.onpointerenter = () => unter(nr, false);
    el.onfocus = () => unter(nr, el.matches(':focus-visible'));
    el.onpointerleave = el.onblur = () => unter(-1, false);
    el.className = 'ziel';
    el.dataset.nr = key;
    el.dataset.i = nr;
    el.setAttribute('aria-label', z.name);
    Object.assign(el.style, { left: z.x * c + 'px', top: z.y * c + 'px', width: z.w * c + 'px', height: z.h * c + 'px' });
    return el;
  }).filter(Boolean);
  const alle = [...dazu, ...teile];
  const bleibt = new Set(alle);                   // nur verschieben, was sich ändert, sonst verlöre ein Textfeld beim Tippen den Fokus
  for (const el of [...ort.children]) if (!bleibt.has(el)) el.remove();
  alle.forEach((el, i) => { if (ort.children[i] !== el) ort.insertBefore(el, ort.children[i] || null); });
  if (aktiv && aktiv !== document.activeElement && bleibt.has(aktiv)) aktiv.focus({ preventScroll: true });
  const betont = teile.find(el => el === document.activeElement && el.matches(':focus-visible')) || teile.find(el => el.matches(':hover'));
  if (betont) unter(+betont.dataset.i, betont === document.activeElement && betont.matches(':focus-visible'));
}

// Layout neu rechnen
const vorleser = Object.assign(document.createElement('div'), { className: 'vorlesen' });
let hoch = 0, baut = false, nochmal = false;
// Was ein Blatt als „fest“ mitgibt, bleibt beim Rollen oben stehen. Die echten Elemente liegen dafür in einem eigenen, haftenden Feld.
const festfeld = Object.assign(document.createElement('div'), { className: 'fest' });
let festNr = -1, festFokus = false;
// Wird beim Umbau ein Textfeld entfernt, meldet es „blur“ und will selbst neu zeichnen: das kommt erst danach dran.
function baue(wechsel) {
  if (baut) { nochmal = true; return; }
  baut = true;
  try { baueNeu(wechsel); } finally { baut = false; }
  if (nochmal) { nochmal = false; baue(); }
}
function baueNeu(wechsel) {
  if (!wand.cols) return;
  const imRecord = ansicht.art === 'record', mitOutline = !istListe() && !sperre && !ansicht.s?.breit;
  const zeichneBlatt = cols => {
    const b = new Blatt(cols, wand.voll < 220 ? 5 : 9);
    if (imRecord && !sperre) baueRecord(b); else if (ansicht.s && !sperre) ansicht.s.baue(b, ansicht); else if (ansicht.art === 'neu' && !sperre) ansicht.form?.baue(b); else baueTafel(b);
    return b;
  };
  const spalte = mitOutline ? gliederung.spalte() : 0;
  let b = zeichneBlatt(wand.voll - spalte);
  if (spalte && b.kopfe.length < 2) b = zeichneBlatt(wand.voll);      // nichts zu gliedern: der Text bekommt die ganze Breite
  blatt = b;
  unterZeile = -1;
  hoch = b.hoehe;
  const c = wand.css, roll = $('roll'), davor = [];
  const offen = imRecord && !ansicht.form?.ganz && ansicht.record?.item;
  const text = offen ? titelVon(offen) + '\n\n' + (offen.body || offen.summary || '') : ansicht.s?.vorlesen?.();
  if (text) {                                     // der ganze Text auch für Vorleseprogramme
    if (vorleser.textContent !== text) vorleser.textContent = text;
    davor.push(vorleser);
  }
  festNr = -1;
  if (b.fest) {
    Object.assign(festfeld.style, { marginTop: b.fest.y * c + 'px', height: b.fest.h * c + 'px' });
    davor.push(festfeld);
  }
  legeZiele(b, $('inhalt'), c, (nr, f) => { unterZeile = nr; unterFokus = f; zeichne(); }, [...davor, ...(b.dazu || [])]);
  if (b.fest) legeZiele(b.fest, festfeld, c, (nr, f) => { festNr = nr; festFokus = f; zeichne(); });
  b.formular?.lege(c);
  $('inhalt').style.height = Math.max(hoch * c, roll.clientHeight) + 'px';
  gliederung.zeige(mitOutline ? b.kopfe : []);
  leiste?.zeige();
  streifen?.zeige();
  if (wechsel && !ruhig.matches) wechselAb = performance.now();
  zeichne();
}

// ------------------------------------------------------------------ Zeichnen
let geplant = false, wechselAb = 0;
function zeichne() { if (!geplant) { geplant = true; requestAnimationFrame(male); } }
function male(t) {
  geplant = false;
  if (!blatt) return;
  const dy = Math.round($('roll').scrollTop / wand.css);
  wand.leeren();
  wand.unter(blatt.ziele[unterZeile], dy);
  blatt.formular?.unterText(wand, dy);
  wand.rein(blatt.ops, dy);
  blatt.formular?.ueberText(wand, dy);
  if (unterFokus) wand.umrande(blatt.ziele[unterZeile], dy);
  if (blatt.fest) {
    const { y, h, ops, ziele } = blatt.fest, ab = -Math.max(0, y - dy);
    wand.rein([{ t: 'r', x: 0, y: 0, y1: h, w: wand.cols, r: R.AUS, sx: 1, sy: 1 }], ab);
    wand.unter(ziele[festNr], ab);
    wand.rein(ops, ab);
    if (festFokus) wand.umrande(ziele[festNr], ab);
  }
  wand.lauf(dy, hoch);
  if (blatt.warten) {                             // Lauflicht, solange Atlas noch antwortet
    const n = 10, schritt = Math.floor(t / 90), w = 8;
    for (let i = 0; i < n; i++) {
      const weit = Math.abs(i - Math.abs(schritt % (2 * n - 2) - (n - 1)));
      wand.rein([{ t: 'r', x: blatt.x + i * (w + 3), y: blatt.warten, y1: blatt.warten + 6, w, sx: 1, sy: 1, r: weit === 0 ? R.H1 : weit === 1 ? R.LINK : R.ZEILE }], dy);
    }
    wand.rein([{ t: 't', x: blatt.x + n * (w + 3) + 6, y: blatt.warten - 4, y1: blatt.warten + 9, f: F.s, zs: zellen(mcp ? 'Atlas antwortet gleich' : 'Verbinde mit Atlas', stil(R.DIM)) }], dy);
  }
  gliederung.male();
  const an = wechselAb ? Math.min(1, (performance.now() - wechselAb) / 380) : 1;
  wand.zeigen(an);
  if (an >= 1) wechselAb = 0; else zeichne();
  if (blatt.warten && an >= 1) setTimeout(zeichne, ruhig.matches ? 1000 : 90);
}

// --------------------------------------------------------------------- Größe
function passe() {
  const b = $('wand').clientWidth, auto = b < 480 ? 1 : b < 900 ? 2 : b < 1800 ? 3 : 5;
  const punkt = STUFEN[Number.isInteger(stufe) ? Math.max(0, Math.min(STUFEN.length - 1, stufe)) : auto];
  const anteil = hoch ? $('roll').scrollTop / wand.css / hoch : 0;
  punktJetzt = punkt;
  streifen?.groesse(punkt);
  leiste?.groesse(punkt);
  wand.groesse(b, $('wand').clientHeight, punkt);
  konsole?.groesse(punkt);
  baue();
  $('roll').scrollTop = anteil * hoch * wand.css;
}
let konsole = null, leiste = null, streifen = null, punktJetzt = 3, passtGleich = 0;
new ResizeObserver(() => { cancelAnimationFrame(passtGleich); passtGleich = requestAnimationFrame(passe); }).observe($('wand'));
$('roll').addEventListener('scroll', zeichne, { passive: true });
const stufeJetzt = () => STUFEN.reduce((a, s, i) => Math.abs(s - wand.css) < Math.abs(STUFEN[a] - wand.css) ? i : a, 0);
const stelle = d => {
  const vorher = wand.css;
  for (stufe = stufeJetzt() + d; stufe >= 0 && stufe < STUFEN.length; stufe += d) { passe(); if (wand.css !== vorher) break; }
  stufe = Math.max(0, Math.min(STUFEN.length - 1, stufe));
  merke.setze('stufe', stufe);
};

// ------------------------------------------------------------------- Wege
// #bugs zeigt eine Liste, #r-123 einen Record, #suche-1 eine Suche, #anlegen-1 einen neuen Record. Suchtexte bleiben aus der Adresse heraus.
const wegZu = t => '#' + (t === LISTE ? t.tab : t.id);
function gehe(hash) { if (location.hash === hash) weg(); else location.hash = hash; }
function weg() {
  const h = location.hash.slice(1), m = /^r-(\d+)$/.exec(h);
  ansicht.y = $('roll').scrollTop / wand.css;
  const ziel = reiter.find(t => t !== LISTE && t.id === h) || (m ? neuerReiter(+m[1]) : ['code', 'agenten'].includes(h) ? neueSeite({ w: h }) : LISTE);
  if (ziel === LISTE && (ansicht === LISTE || (TABS.some(t => t.id === h) && h !== LISTE.tab))) {
    LISTE.y = 0;
    if (TABS.some(t => t.id === h)) LISTE.tab = h;
  }
  if (ansicht !== ziel) { ansicht.meldung = null; leiste?.zu(); }
  gliederung.vergiss();
  ansicht = ziel;
  ziel.zuletzt = Date.now();
  $('q').value = ziel.art === 'suche' ? ziel.text : '';
  merkeReiter();
  baue(true);
  $('roll').scrollTop = ziel.y * wand.css;
  if (ziel.art === 'record') {
    if (!mcp) { ziel.record ||= { ref: ziel.ref, laedt: true }; return baue(); }
    if (!ziel.record?.item || Date.now() - ziel.record.stand > 60000) ladeRecord(ziel);
    return;
  }
  if (ziel.art === 'neu') return;
  if (ziel.s) {
    if (!mcp) return;
    const { sprung } = ziel.s;
    ziel.s.sprung = 0;
    ziel.s.lade(ziel);
    if (sprung) ziel.s.springe(sprung);
    return;
  }
  const id = listenId(), l = listen.get(id);
  if (!l?.rows) ladeListe(id);
  else if (Date.now() - l.stand > 60000) ladeListe(id, { leise: true });
}
addEventListener('hashchange', weg);
addEventListener('beforeunload', e => { if (reiter.some(t => entwurf(t) || t.s?.laeuft?.())) e.preventDefault(); });      // ungespeicherte Entwürfe, laufendes Speichern

const entwurf = t => !!t.form?.geaendert();      // hat ungespeicherte Eingaben
function nimmAuf(t) {                             // neuer Reiter ans Ende; ab dem 21. weicht der am längsten unbenutzte
  reiter.push(t);
  if (reiter.length > REITER_MAX + 1) {
    const alt = reiter.filter(x => x !== LISTE && x !== ansicht && x !== t && !entwurf(x)).sort((a, x) => a.zuletzt - x.zuletzt)[0];
    reiter = reiter.filter(x => x !== alt);
    listen.delete(alt?.id);
  }
  return t;
}
function neuerReiter(ref) {
  const id = 'r-' + ref, z = zeileZu(ref) || ansicht.record?.item?.relations?.find(v => v.ref === ref);
  return nimmAuf({ id, art: 'record', ref, y: 0, zuletzt: Date.now(), von: ansicht.von === id ? LISTE.id : ansicht.id,
    titel: z ? titelVon(z) : originale.get(ref), kind: z?.kind });
}
// Seiten sind Tabs, die weder Record noch Liste sind: Code, Dateien, Agenten. merk beschreibt, was sie zeigen.
const bauart = merk => { const alle = { ...code.seiten, ...agenten.seiten, ...tabelle.seiten, ...strahl.seiten }; return Object.hasOwn(alle, merk?.w) ? alle[merk.w] : null; };
function neueSeite(merk) {
  const [bau, nr] = bauart(merk), id = nr(merk);
  return nimmAuf({ id, art: 'seite', s: bau(merk), y: 0, zuletzt: Date.now(), von: ansicht.von === id ? LISTE.id : ansicht.id });
}
function oeffneSeite(merk, hinten) {
  const id = bauart(merk)[1](merk), da = reiter.find(t => t.id === id), t = da || neueSeite(merk);
  if (da && merk.zeile) { Object.assign(da.s.merk, { zeile: merk.zeile, bis: merk.bis }); da.s.sprung = merk.zeile; }
  if (hinten) { merkeReiter(); streifen.zeige(); } else gehe('#' + id);
  return t;
}
function oeffneHinten(ref) {
  if (!reiter.some(t => t.id === 'r-' + ref)) neuerReiter(ref);
  merkeReiter();
  streifen.zeige();
}
const herkunft = t => reiter.find(x => x.id === t.von && x !== t) || LISTE;
const zurueck = () => gehe(wegZu(herkunft(ansicht)));
function schliesse(t = ansicht) {
  if (t === LISTE || !reiter.includes(t)) return false;
  if (entwurf(t)) {                               // erst fragen, sonst wäre das Geschriebene weg
    if (t !== ansicht) gehe(wegZu(t));
    setTimeout(() => t.form?.frag('In diesem Tab steht ein Entwurf. Verwerfen und schließen?', [['Verwerfen', () => { t.form = null; schliesse(t); }], ['Weiter schreiben', () => { t.form.frage = null; baue(); }]]), 60);
    return 'entwurf';
  }
  reiter = reiter.filter(x => x !== t);
  listen.delete(t.id);
  // ersetzt den Eintrag im Browserverlauf, damit „Zurück“ den geschlossenen Reiter nicht wieder öffnet
  if (t === ansicht) location.replace(location.href.split('#')[0] + wegZu(herkunft(t)));
  else { merkeReiter(); streifen.zeige(); }
  return true;
}
function schliesseAlle() {
  const vorher = reiter.length;
  for (const t of reiter) if (t !== LISTE && !entwurf(t)) listen.delete(t.id);
  reiter = reiter.filter(t => t === LISTE || entwurf(t));
  const n = vorher - reiter.length;
  if (!reiter.includes(ansicht)) location.replace(location.href.split('#')[0] + wegZu(LISTE));
  else { merkeReiter(); streifen.zeige(); }
  return n;
}
const nachbar = d => gehe(wegZu(reiter[(reiter.indexOf(ansicht) + d + reiter.length) % reiter.length]));

// Offene Reiter überstehen das Neuladen. Gemerkt werden nur Nummern, Suchtexte und Dateipfade, keine Inhalte aus Atlas.
const merkeReiter = () => merke.setze('reiter', JSON.stringify(reiter.slice(1).filter(t => t.art !== 'neu').map(t => t.s ? { p: t.s.merk } : t.art === 'suche' ? { s: t.text, aql: !!t.aql, ...(t.name && { n: t.name }) } : { r: t.ref })));
function holeReiter() {
  let da = [];
  try { da = JSON.parse(merke.lies('reiter', '[]')); } catch { /* unlesbar: ohne Reiter beginnen */ }
  if (!Array.isArray(da)) return;
  for (const e of da.slice(0, REITER_MAX)) {
    if (Number.isInteger(e?.r)) reiter.push({ id: 'r-' + e.r, art: 'record', ref: e.r, y: 0, zuletzt: 0, von: LISTE.id });
    else if (bauart(e?.p) && Object.values(e.p).every(v => ['string', 'number'].includes(typeof v))) {
      const [bau, nr] = bauart(e.p);
      try { reiter.push({ id: nr(e.p), art: 'seite', s: bau(e.p), y: 0, zuletzt: 0, von: LISTE.id }); } catch { /* unvollständig gemerkt */ }
    } else if (typeof e?.s === 'string') reiter.push({ id: 'suche-' + ++suchNr, art: 'suche', text: e.s, aql: !!e.aql, name: typeof e.n === 'string' ? e.n : null, y: 0, zuletzt: 0, von: LISTE.id });
  }
}
async function holeTitel() {                      // eine Abfrage für alle Reiter, die nur ihre Nummer kennen
  if (reiter.some(t => t.s?.merk.w === 'repo')) code.holeRepos().then(() => streifen.zeige(), () => {});
  if (reiter.some(t => t.s?.merk.w === 'agent')) agenten.hole().then(() => streifen.zeige(), () => {});
  const ohne = reiter.filter(t => t.art === 'record' && !t.titel);
  if (!ohne.length) return;
  try {
    const { rows } = await frage(`ref IN (${ohne.map(t => t.ref).join(', ')}) AND archived IN (true, false)`, ohne.length);
    for (const z of rows) { const t = ohne.find(x => x.ref === z.ref); if (t) Object.assign(t, { titel: titelVon(z), kind: z.kind }); }
    streifen.zeige();
  } catch { /* dann steht im Reiter weiter die Nummer */ }
}

const istAql = t => /(^|\s|\()[A-Za-z]+\s*(=|!=|~|<=?|>=?)\s*\S|\b(NOT\s+)?IN\s*\(|\bIS\s+(NOT\s+)?EMPTY\b/.test(t);
function sucheNach(text, alsAql, name = null) {                // im Such-Reiter ersetzt eine neue Suche die alte, sonst entsteht ein neuer
  const aql = !!alsAql, gleich = reiter.find(t => t.art === 'suche' && t.text === text && t.aql === aql);
  let t = gleich || (ansicht.art === 'suche' && ansicht);
  if (t && t !== gleich) { Object.assign(t, { text, aql, name, wo: '' }); listen.delete(t.id); }
  t ||= nimmAuf({ id: 'suche-' + ++suchNr, art: 'suche', text, aql, name, y: 0, zuletzt: Date.now(), von: ansicht.id });
  if (t === ansicht) $('roll').scrollTop = 0;
  gehe('#' + t.id);
  return t.id;
}
$('suche').onsubmit = e => {
  e.preventDefault();
  const text = $('q').value.trim();
  if (!text) return gehe(wegZu(LISTE));
  const nr = /^(?:(?:https?:\/\/[^\s/]+)?\/r\/|#)?(\d{1,7})$/.exec(text);
  if (nr) return gehe('#r-' + nr[1]);
  sucheNach(text, istAql(text));
  $('q').blur();
};
function setzeBereich(b) {
  bereich = b;
  listen.clear(); zaehler.clear();
  if (!istListe()) gehe(wegZu(LISTE)); else ladeListe(listenId());
  warte(50).then(zaehlerNachListe);
}

addEventListener('keydown', e => {
  if (istVoll()) wach();
  if (e.target !== $('eingabe') && e.target !== $('q') && ansicht.s?.taste?.(e, ansicht)) return;
  const tippt = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') {
    if (istVoll()) return wandAus();
    if (tippt) return document.activeElement.blur();
    if (gliederung.zu() || leiste.zu()) return;
    if (ansicht.s?.hoch?.(ansicht)) return;
    if (ansicht !== LISTE) return zurueck();
  }
  if (e.target === $('eingabe')) return;
  if (tippt || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'k') { e.preventDefault(); konsole.fokus(); }
  if (e.key === '+' || e.key === '-') { e.preventDefault(); stelle(e.key === '+' ? 1 : -1); }
  if (e.key === 'o' && !istListe()) { e.preventDefault(); gliederung.schalte(); }
  if (e.key === 'n') { e.preventDefault(); schreiben.anlegen(); }
  if (e.key === 'e' && ansicht.record?.item) { e.preventDefault(); schreiben.bearbeiten(ansicht); }
  if (e.key === 'c' && ansicht.record?.item) { e.preventDefault(); schreiben.kommentar(ansicht); }
  if (e.key === 'x' && ansicht !== LISTE) { e.preventDefault(); schliesse(); }
  if (/^[1-9]$/.test(e.key) && reiter[e.key - 1]) { e.preventDefault(); gehe(wegZu(reiter[e.key - 1])); }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && reiter.length > 1) { e.preventDefault(); nachbar(e.key === 'ArrowLeft' ? -1 : 1); }
  if (e.key === '/') { e.preventDefault(); $('q').focus(); $('q').select(); }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (istListe() || ansicht.s?.liste)) {
    const zs = [...$('inhalt').querySelectorAll('.ziel')].filter(el => blatt.ziele[el.dataset.i]?.zeile);
    if (!zs.length) return;
    e.preventDefault();
    const i = zs.indexOf(document.activeElement);
    zs[Math.max(0, Math.min(zs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') $('roll').scrollTop += (e.key === 'ArrowDown' ? 45 : -45) * wand.css;
  else if (e.key === ' ' && document.activeElement === document.body) { e.preventDefault(); blaettere(e.shiftKey ? -1 : 1); }
});

// ------------------------------------------------------------------ Vollbild
// Für einen Bildschirm an der Wand: blättert von selbst durch alle Listen. Leiste und Konsole bleiben stehen.
const istVoll = () => document.body.classList.contains('voll');
let blaetterUhr = 0, wachUhr = 0, uhrTakt = 0;
function blaettere(richtung = 1) {                // ganze Seite weiter, an einer Zeilenkante
  const roll = $('roll'), c = wand.css, unten = Math.floor((roll.scrollTop + roll.clientHeight) / c);
  if (richtung <= 0) { roll.scrollTop = richtung ? roll.scrollTop - roll.clientHeight * 0.9 : 0; return true; }
  if (roll.scrollTop + roll.clientHeight >= roll.scrollHeight - 4) return false;
  const naechste = blatt.ziele.find(z => z.zeile && z.y + z.h > unten);
  roll.scrollTop = (naechste && naechste.y * c > roll.scrollTop + 1 ? naechste.y : unten - 10) * c;
  if (!ruhig.matches) wechselAb = performance.now();
  zeichne();
  return true;
}
function wandAn() {
  document.body.classList.add('voll');
  document.documentElement.requestFullscreen?.().catch(() => { /* ohne echtes Vollbild füllt die Wand die Seite */ });
  wach();
  clearInterval(uhrTakt);
  uhrTakt = setInterval(() => streifen.zeige(), 10000);
  streifen.zeige();
  leiste.zeige();
  clearInterval(blaetterUhr);
  blaetterUhr = setInterval(() => {
    if (document.hidden || document.body.classList.contains('wach') || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) || entwurf(ansicht)) return;
    const seiten = Math.floor($('roll').scrollTop / Math.max(1, $('roll').clientHeight));
    if (seiten < 2 && blaettere()) return;        // je Liste die ersten Seiten, dann die nächste
    const i = TABS.findIndex(t => t.id === LISTE.tab);
    gehe('#' + TABS[(i + 1) % TABS.length].id);
    $('roll').scrollTop = 0;
  }, 12000);
}
function wandAus() {
  clearInterval(blaetterUhr);
  clearInterval(uhrTakt);
  document.body.classList.remove('voll', 'wach');
  streifen.zeige();
  leiste.zeige();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function wach() {
  document.body.classList.add('wach');
  clearTimeout(wachUhr);
  wachUhr = setTimeout(() => document.body.classList.remove('wach'), 3000);
}
addEventListener('pointermove', () => { if (istVoll()) wach(); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && istVoll()) wandAus(); });

// ------------------------------------------------------------------- Anzeige
function setzeFarbe(id) {
  farbe = id;
  merke.setze('farbe', id);
  for (const f of [wand, streifen, konsole, leiste]) f.farbe(id);
  zeichne();
}
if (!FARBEN[farbe]) farbe = 'rgb';
wand.farbe(farbe);

// --------------------------------------------------------------------- Start
async function start() {
  sperre = null;
  baue();
  try {
    mcp = mcp || await window.claude?.use?.('mcp');
    if (!mcp) throw { code: 'keine' };
    const { p } = await ruf('atlas_whoami', {});  // fragt beim ersten Mal nach der Erlaubnis
    rechte = p;
    person = p.person || null;
    bereiche = p.effectiveTenantScope || [];
  } catch (e) { sperre = e; baue(); return; }
  weg();
  holeTitel();
  await zaehlerNachListe();
}
async function zaehlerNachListe() {               // erst die sichtbare Liste, dann die Zähler
  while (listen.get(listenId())?.laedt) await warte(150);
  await ladeZaehler();
}
let takt = 0;
setInterval(() => {                               // alle zwei Minuten frisch, die Zähler alle zehn
  if (document.hidden || !mcp || sperre || !istListe()) return;
  const l = listen.get(listenId());
  if (l && !l.laedt && !l.fehler) ladeListe(listenId(), { frisch: true, leise: true });
  if (++takt % 5 === 0) ladeZaehler(true);
}, 120000);

// ------------------------------------------------------------------ Outline
const gliederung = window.baueGliederung({
  wand, roll: $('roll'), legeZiele, merke, ruhig, zeichne, neu: () => baue(),
  marke() {                                       // Höhe der Schreibmarke im offenen Formular, in LEDs
    const f = ansicht.form?.ganz && document.activeElement?.feld;
    return f && f.zeilen ? f.y + f.ort(f.kopf)[0] * 15 : null;
  },
});

// ----------------------------------------------------------------- Schreiben
const formulare = window.baueFormulare({ neu: () => baue(), zeichne, css: () => wand.css, roll: $('roll'), sag: s => { $('melder').textContent = s; }, kopf: () => blatt?.fest?.h || 0 });
const schreiben = window.baueSchreiben({
  formulare, server: SERVER, mcp: () => mcp, ruf, frage, erklaere, tag, uhr, titel: titelVon, ladeRecord, neu: () => baue(), schliesse,
  person: () => person, offen: () => ansicht.record?.item, ansicht: () => ansicht, sag: s => { $('melder').textContent = s; },
  zeilen: () => [...listen.values()].flatMap(l => l.rows || []), offene: () => reiter.filter(t => t.art === 'record'),
  oben: ganz => { if (ganz) $('roll').scrollTop = 0; },
  veraltet() {                                    // beim nächsten Ansehen neu holen
    for (const l of listen.values()) l.stand = 0;
    for (const t of reiter) if (t !== ansicht) for (const x of [t.record, ['tabelle', 'strahl'].includes(t.s?.merk.w) && t.s]) if (x) x.stand = 0;
  },
  neuerTitel(t, titel) { originale.set(t.ref, titel); t.titel = titel; baue(); },
  neuerTab() {
    const t = nimmAuf({ id: 'anlegen-' + ++suchNr, art: 'neu', y: 0, zuletzt: Date.now(), von: ansicht.id });
    setTimeout(() => gehe(wegZu(t)), 0);
    return t;
  },
  angelegt(t, ref) {                              // aus dem Entwurf wird der Tab des neuen Records
    reiter = reiter.filter(x => x !== t);
    if (!ref) return gehe('#neu');
    const r = reiter.find(x => x.ref === ref) || neuerReiter(ref);
    Object.assign(r, { von: LISTE.id, meldung: { t: `Angelegt als #${ref}`, r: R.GRUEN } });
    location.replace(location.href.split('#')[0] + wegZu(r));
  },
});

// -------------------------------------- Code, Agenten, Tabelle und Zeitstrahl
const adminIn = () => (rechte?.memberships || []).filter(m => m.role === 'admin').map(m => m.tenant);
const griff = {
  ruf, absatz, meldung, knopf, knopfreihe, zeile, tag, uhr, zahl, neu: baue, oeffne: oeffneSeite, Formular: formulare.Formular, suche: sucheNach, adminIn,
  schicke: schreiben.schicke, warum: schreiben.warum, holeProjekte: schreiben.holeProjekte, projektWahl: schreiben.projektWahl, admin: () => adminIn().length > 0, offene: () => reiter.filter(t => t.art === 'record'), sag: s => { $('melder').textContent = s; },
  tab: s => reiter.find(t => t.s === s), vorn: s => ansicht.s === s, oben: () => { $('roll').scrollTop = 0; }, rolle: y => { $('roll').scrollTop = y * wand.css; },
};
const code = window.baueCode(griff), agenten = window.baueAgenten({ ...griff, code });
const blaetter = {
  ...griff, ...schreiben, erklaere, frage, unterpunkte, css: () => wand.css, ladeTabelle, artRolle, standRolle, titel: titelVon, ansicht: () => ansicht, flach: () => wand.rows < 165,
  record: (ref, hinten) => hinten ? oeffneHinten(ref) : gehe('#r-' + ref),
  merkeTitel: (ref, titel) => { originale.set(ref, titel); const t = reiter.find(x => x.ref === ref); if (t) t.titel = titel; },
  zeigeStelle(y, h) {                             // holt eine Stelle ins Bild, unter der stehenden Kopfzeile
    const r = $('roll'), c = wand.css, kopf = blatt?.fest?.h || 0;
    if ((y - kopf) * c < r.scrollTop || h > r.clientHeight / c - kopf) r.scrollTop = (y - kopf) * c;
    else if ((y + h) * c > r.scrollTop + r.clientHeight) r.scrollTop = (y + h) * c - r.clientHeight;
  },
};
const tabelle = window.baueTabelle(blaetter), strahl = window.baueStrahl(blaetter);

// ------------------------------------------------------------------ Konsole
const bis = async (fertig, hoechstens = 140000) => { for (const ab = Date.now(); !fertig() && Date.now() - ab < hoechstens;) await warte(80); };
konsole = window.baueKonsole({
  merke, punkt: () => punktJetzt, gehe, erklaere, legeZiele, istAql, zahl, tag, setzeBereich, setzeFarbe, zurueck, blaettere, pixel: stelle,
  suche: sucheNach, vollbild: () => istVoll() ? wandAus() : wandAn(), titel: titelVon, record: () => ansicht.record, name: id => tabVon(id).lang,
  async geladen(id) {                             // wartet, bis die Liste auf der Wand steht
    await warte(60);
    const weg = () => !TABS.some(t => t.id === id) && !reiter.some(t => t.id === id);       // Reiter inzwischen geschlossen
    await bis(() => sperre || weg() || (listen.get(id) && !listen.get(id).laedt && (listen.get(id).rows || listen.get(id).fehler)));
    return sperre || !weg() ? sperre ? { fehler: sperre } : listen.get(id) || { fehler: { code: 'server_unavailable' } } : null;
  },
  async recordDa(nr) {
    await warte(60);
    const t = reiter.find(x => x.id === 'r-' + nr);
    await bis(() => sperre || !reiter.includes(t) || (t.record && !t.record.laedt));
    return sperre ? { fehler: sperre } : t?.record;
  },
  tabs: () => reiter.map((t, i) => ({ nr: i + 1, name: nameVon(t), ref: t.ref, an: t === ansicht, tu: () => gehe(wegZu(t)), zu: () => schliesse(t) })),
  schliesseAlle, schreiben, code, agenten, oeffneSeite, strahlVon, frage, tabelleHier, unterpunkte, listeAlsTabelle: id => ({ w: 'tabelle', liste: id, name: tabVon(id).name }), ansicht: () => ansicht, verlauf: () => zeigeVerlauf(ansicht), aehnlich: () => zeigeAehnliche(ansicht),
  async meta(ref) {
    const { p } = await ruf('atlas_get', { ref, parts: [], includeConstraints: 'none' });
    if (!p?.item) throw { code: 'tool_error', message: `Record #${ref} nicht gefunden.` };
    return p.item;
  },
  async zaehle(tab, text) {
    const t = tab && tabVon(tab), worte = text.replace(/["\\]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 6);
    const aql = t ? t.aql() : istAql(text) ? text : worte.map(w => `title ~ "${w}"`).join(' AND ');
    return aql ? (await frage(aql, 1)).total : 0;
  },
  bereiche: () => bereiche, adresse: ADRESSE, gliederung, rechte: () => rechte,
  admin: () => (rechte?.memberships || []).some(m => m.role === 'admin' && (!bereich || m.tenant === bereich)),
  oeffne(url) {                                   // neuer Tab; klappt das nicht, bleibt der Link in der Konsole
    Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener' }).click();
  },
  projekte: () => [...new Set([...listen.values()].flatMap(l => (l.rows || []).map(r => r.project)))].filter(Boolean).sort(),
});
konsole.farbe(farbe);

// ---------------------------------------------------------- Reiter und Leiste
const nameVon = t => t === LISTE ? 'Listen' : t.s ? t.s.name : t.art === 'neu' ? 'Neu' + (t.form?.wert('titel') ? ': ' + t.form.wert('titel') : '') : t.art === 'suche' ? t.name || (t.aql ? 'AQL ' : 'Suche ') + t.text : t.titel || '#' + t.ref;
streifen = window.baueReiter({
  legeZiele,
  zustand: () => ({
    zeit: istVoll() && uhr(Date.now()),
    tabs: reiter.map(t => ({ id: t.id, name: (entwurf(t) ? '• ' : '') + nameVon(t), an: t === ansicht, tu: () => gehe(wegZu(t)), zu: t !== LISTE && (() => schliesse(t)),
      sag: t.art === 'record' ? `Record ${t.ref}: ${nameVon(t)}` : t.s?.sag || nameVon(t),
      rolle: t === LISTE ? tabVon(t.tab).farbe : t.s ? t.s.rolle : t.art === 'suche' ? R.H2 : t.art === 'neu' ? R.GRUEN : artRolle(t.kind) })),
    neu: () => schreiben.anlegen(),
  }),
});
let teilen = null;
leiste = window.baueLeiste({
  legeZiele, setzeBereich, setzeFarbe, pixel: stelle, punkt: () => punktJetzt, vollbild: () => istVoll() ? wandAus() : wandAn(),
  teilen: () => teilen?.griff.set({ open: !teilen.s?.open }),
  zustand: () => ({ adresse: ansicht.art === 'record' ? `${ADRESSE}/r/${ansicht.ref}` : ansicht.s?.adresse ? ADRESSE + ansicht.s.adresse : null, bereich, menue: konsole.menue(),
    tabelle: istListe() && !sperre && (() => oeffneSeite(tabelleHier())),
    bereiche, farbe, voll: istVoll(), teilen: !!teilen?.s }),
});
leiste.farbe(farbe); streifen.farbe(farbe);
window.claude?.use?.('ui').then(async ui => {     // Teilen gibt es nur, wo claude.ai es anbietet
  if (ui) teilen = { griff: await ui.share({ at: $('teilort'), change(s) { if (teilen) { teilen.s = s; leiste.zeige(); } else queueMicrotask(() => { if (teilen) { teilen.s = s; leiste.zeige(); } }); } }) };
}).catch(() => {});

holeReiter();
passe();
start();
})();
