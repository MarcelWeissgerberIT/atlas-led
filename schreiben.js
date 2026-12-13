// Alles, was Atlas verändert: Formulare am Record, neue Records und die Schreibbefehle der Konsole.
// Grundsätze: Gesendet wird nur auf ausdrücklichen Knopfdruck, nur das Geänderte, und nie von selbst ein zweites Mal.
// app.js ruft window.baueSchreiben(griff) auf.
window.baueSchreiben = g => {
'use strict';
const { R } = window.LED;
const { Formular } = g.formulare;
const UPDATE = 'atlas_update', GRUNDPFLICHT = ['constraint', 'decision', 'requirement', 'memory'];
const ARTEN = ['ticket', 'bug', 'feature', 'story', 'epic', 'decision', 'requirement', 'doc', 'note', 'meeting', 'improvement', 'risk'];

// ------------------------------------------------------------------- Senden
async function schicke(tool, eingabe) {
  const r = await g.mcp().callTool(g.server, tool, eingabe, { cache: false });
  let p = r.payload ?? (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { /* reiner Text ist auch eine Antwort */ } }
  if (p?.error) throw { code: 'tool_error', message: JSON.stringify(p) };
  await frischAb();
  return p;
}
const frischAb = async () => { try { await g.mcp().invalidate?.(g.server); } catch { /* dann gab es nichts zu vergessen */ } g.veraltet(); };
const UNKLAR = ['server_unavailable', 'upstream_error', 'response_too_large', 'cancelled'];
function warum(e) {
  const c = e?.code;
  if (c === 'tool_error') {
    let p = null;
    try { p = JSON.parse(e.message); } catch { /* schon lesbarer Text */ }
    const t = String((p && (p.error?.message || (typeof p.error === 'string' && p.error) || p.message)) || e.message || 'ohne Begründung').slice(0, 600).replace(/([^.!?])$/, '$1.');
    return `Atlas hat abgelehnt: ${t}${(p?.override || p?.error?.override) ? ' Eine Ausnahme mit Begründung geht nur in Atlas selbst.' : ''}`;
  }
  if (UNKLAR.includes(c)) return 'Keine klare Antwort von Atlas. Vielleicht ist es trotzdem gespeichert. Bitte erst nachsehen, dann neu senden.';
  if (['approval_required', 'consent_required', 'not_in_manifest'].includes(c)) return 'Das Schreiben ist für diese Seite nicht erlaubt worden. Beim nächsten Versuch fragt claude.ai noch einmal.';
  if (c === 'blocked_by_policy') return 'Das Schreiben in Atlas steht dieser Seite hier nicht zur Verfügung.';
  return g.erklaere(e).filter(x => typeof x === 'string').join(' ');
}

// ---------------------------------------------------------------- Vorschläge
// Status und Personen kommen aus echten Records derselben Art, denn jede Art und jedes Projekt hat eigene.
const ideen = new Map();
async function holeIdeen(kind, project) {
  const k = `${kind}|${project}`;
  if (ideen.has(k) || !kind || !/^[\w.-]+$/.test(project || '')) return;
  ideen.set(k, []);
  try { ideen.set(k, (await g.frage(`kind = "${kind.replace(/["\\]/g, '')}" AND project = ${project} AND archived IN (true, false) ORDER BY updated DESC`, 150)).rows); g.neu(); } catch { ideen.delete(k); }
}
const haeufig = liste => { const n = new Map(); for (const x of liste) if (x) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]); };
const reihen = (kind, project) => [...(ideen.get(`${kind}|${project}`) || []), ...g.zeilen().filter(r => r.project === project)];
const stati = (kind, project) => haeufig([...reihen(kind, project).filter(r => r.kind === kind).map(r => r.status), ...(['ticket', 'bug'].includes(kind) ? ['backlog', 'todo', 'in-progress', 'done'] : [])]);
const personen = (kind, project) => [...new Set([g.person(), ...haeufig(reihen(kind, project).map(r => r.assignee))])].filter(Boolean);
let projekte = null;
async function holeProjekte() {
  if (projekte) return;
  projekte = [];
  try { projekte = ((await g.ruf('atlas_project_list', {})).p.projects || []).map(p => p.slug); g.neu(); } catch { projekte = null; }
}
const projektWahl = () => [...new Set([...haeufig(g.zeilen().map(r => r.project)), ...(projekte || [])])];

// ------------------------------------------------------------------- Eingaben
const zwei = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
const inTagen = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
function liesDatum(s) {                           // 24.12., 24.12.2026, 2026-12-24, heute, morgen, +7; null = ungültig
  s = s.trim().toLowerCase();
  const tage = { heute: 0, morgen: 1, übermorgen: 2 }[s] ?? (/^\+\d{1,3}$/.test(s) ? +s : null);
  if (tage !== null) return iso(inTagen(tage));
  let m = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(s), j, mo, t;
  if (m) [, j, mo, t] = m.map(Number);
  else if ((m = /^(\d\d?)\.(\d\d?)\.(\d{4}|\d\d)?$/.exec(s))) {
    [, t, mo, j] = m.map(Number);
    if (!m[3]) { j = new Date().getFullYear(); if (new Date(j, mo - 1, t) < inTagen(-1)) j++; } else if (j < 100) j += 2000;
  } else return null;
  const d = new Date(j, mo - 1, t);
  return d.getMonth() === mo - 1 && d.getDate() === t ? iso(d) : null;
}
function liesDauer(s) {                           // 90, 45m, 1h 30m, 1:30, 1,5h → Minuten
  s = s.trim().toLowerCase().replace(',', '.');
  let m;
  if (/^\d+$/.test(s)) return +s;
  if ((m = /^(\d+):(\d\d)$/.exec(s))) return m[1] * 60 + +m[2];
  m = /^(?:(\d+(?:\.\d+)?)\s*(?:h|std\.?|stunden?))?\s*(?:(\d+)\s*(?:m|min\.?|minuten?)?)?$/.exec(s);
  return m && (m[1] || m[2]) ? Math.round((m[1] || 0) * 60 + +(m[2] || 0)) : null;
}
const ich = s => /^(mir|ich)$/i.test(s) && g.person() ? g.person() : /^(niemand|keiner|-)$/i.test(s) ? '' : s;
const tagListe = s => [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))];
// Die einzelnen Felder eines Records. Formular und Tabelle benutzen dieselben Regeln.
const FELD = { titel: 'title', status: 'status', person: 'assignee', prio: 'priority', faellig: 'due', tags: 'tags' };
const felder = i => [
  { id: 'titel', name: 'Titel', wert: g.titel(i) },
  { id: 'status', name: 'Status', wert: i.status || '', vorschlag: () => stati(i.kind, i.project) },
  { id: 'person', name: 'Zuständig', wert: i.assignee || '', hinweis: 'niemand', vorschlag: () => personen(i.kind, i.project).map(p => [p === g.person() ? 'Ich' : p, p]) },
  { id: 'prio', name: 'Priorität', wert: i.priority || '', hinweis: 'nicht gesetzt', vorschlag: ['low', 'normal', 'high'] },
  { id: 'faellig', name: 'Fällig', wert: i.due ? g.tag(i.due, true) : '', hinweis: 'TT.MM.JJJJ', vorschlag: () => [['Heute', 0], ['Morgen', 1], ['In 7 Tagen', 7], ['In 30 Tagen', 30]].map(([n, z]) => [n, g.tag(iso(inTagen(z)), true)]) },
  { id: 'tags', name: 'Schlagworte', wert: (i.tags || []).join(', '), hinweis: 'durch Komma getrennt', liste: true },
];
// Aus einer Eingabe wird die Änderung für Atlas. Leer heißt: nichts geändert. Geht sie so nicht, steht in fehler, warum.
function lies(id, roh, i) {
  if (id === 'titel') return roh ? { title: roh } : { fehler: 'Ein Titel muss sein.' };
  if (id === 'status') return roh ? { status: roh } : { fehler: 'Ein Status muss sein.' };
  if (id === 'person') return { assignee: ich(roh) };
  if (id === 'prio') return roh ? { priority: roh } : { fehler: 'Leeren geht hier nicht, nur ändern.' };
  if (id === 'faellig') { const d = roh ? liesDatum(roh) : null; return roh && !d ? { fehler: 'Das Datum verstehe ich nicht. Beispiel: 24.12.2026' } : { due: d }; }
  const tags = i.tags || [], neu = tagListe(roh), dazu = neu.filter(x => !tags.includes(x));
  return tags.some(x => !neu.includes(x)) ? { tags: neu } : dazu.length ? { addTags: dazu } : {};
}
const gleich = (a, b) => String(a ?? '') === String(b ?? '');
// Steht die Änderung im Record schon drin?
const steht = (n, ein) => (!ein.title || [n.title, n.titleOriginal].includes(ein.title)) && ['status', 'assignee', 'priority', 'due'].every(k => !(k in ein) || gleich(n[k], ein[k]))
  && (!ein.addTags || ein.addTags.every(x => (n.tags || []).includes(x))) && (!ein.tags || gleich([...(n.tags || [])].sort(), [...ein.tags].sort()));
const GRUND = i => `Bei ${i.kind}${(i.tags || []).includes('security-related') ? ' mit security-related' : ''} verlangt Atlas einen Grund.`;
const brauchtGrund = i => GRUNDPFLICHT.includes(i.kind) || (i.kind === 'test' && i.status === 'approved') || (i.tags || []).includes('security-related');

// ------------------------------------------------------------- Formulare am Record
const zeige = (t, d, id) => {
  if (t.form?.geaendert()) { t.form.frag('Hier ist noch ein Entwurf offen. Verwerfen?', [['Verwerfen', () => { t.form = null; zeige(t, d, id); }], ['Weiter schreiben', () => { t.form.frage = null; g.neu(); }]]); return; }
  t.form = new Formular({ weg: () => { g.oben(t.form?.ganz); t.form = null; g.neu(); }, ...d });
  t.meldung = null;
  g.oben(t.form.ganz);
  g.neu();
  t.form.start(id);
};
const fertig = async (t, text, neu = true) => { g.oben(t.form?.ganz); t.form = null; t.meldung = { t: text, r: R.GRUEN }; g.sag(text); if (neu) await g.ladeRecord(t, true); else g.neu(); };
// Führt Schritte nacheinander aus; scheitert einer, steht da, was schon gespeichert ist
async function fuehreAus(t, form, schritte, text) {
  form.laeuft = true;
  g.neu();
  form.zeigeUnten();
  const da = [];
  try {
    for (const s of schritte) {
      await schicke(s.tool || UPDATE, s.ein);
      da.push(s.name);
      for (const id of s.felder || []) { const f = form.feld(id); f.anfang = f.ta.value; }
    }
    form.laeuft = false;
    await fertig(t, text);
  } catch (e) {
    const offen = schritte.slice(da.length), unklar = UNKLAR.includes(e?.code);
    if (da.length || unklar) { await frischAb(); await g.ladeRecord(t, true); }
    form.laeuft = false;
    // Ohne klare Antwort selbst nachsehen: Steht schon alles im Record, ist es gespeichert. Gesendet wird nichts noch einmal.
    const i = t.record?.item;
    if (unklar && offen.length === 1 && offen[0].steht && i && offen[0].steht(i)) return fertig(t, text, false);
    form.meldung = { t: (da.length ? `Gespeichert: ${da.join(', ')}. Nicht gespeichert: ${schritte[da.length].name}. ` : '') + warum(e), r: R.ROT };
    g.sag(form.meldung.t);
    if (da.length) form.basis = i?.updatedAt || form.basis;
    g.neu();
    form.zeigeUnten();
  }
}

function bearbeiten(t, feld) {
  const i = t.record?.item;
  if (!i) return;
  holeIdeen(i.kind, i.project);
  const einzeln = felder(i);
  zeige(t, {
    ganz: true, titel: `#${i.ref} bearbeiten`, knopf: 'Speichern', basis: i.updatedAt,
    felder: [...einzeln,
      { id: 'text', name: 'Text', wert: i.body || '', mehr: true, hinweis: 'Markdown' },
      { id: 'grund', name: 'Grund der Änderung', hinweis: brauchtGrund(i) ? 'hier Pflicht' : 'freiwillig' },
    ],
    async senden(f) {
      const ein = {}, dabei = [], namen = [];
      for (const { id, name } of einzeln) {
        if (!f.anders(id)) continue;
        const { fehler, ...neu } = lies(id, f.wert(id), i);
        if (fehler) return f.fehlt(id, fehler);
        if (!Object.keys(neu).length) continue;
        Object.assign(ein, neu); dabei.push(id); namen.push(name);
      }
      const text = f.anders('text'), grund = f.wert('grund');
      if (text && !f.wert('text')) return f.fehlt('text', 'Einen leeren Text speichert diese Seite nicht.');
      if (!dabei.length && !text) { f.meldung = { t: 'Es hat sich nichts geändert.', r: R.GELB }; return g.neu(); }
      if ((text || ein.title) && brauchtGrund(i) && !grund) return f.fehlt('grund', GRUND(i));
      const warumEs = grund ? { reason: grund } : {};
      // Atlas nimmt den Text nur allein entgegen, darum höchstens zwei Schritte
      // Felder zuerst: Die lehnt Atlas eher ab, dann ist noch nichts gespeichert.
      const body = f.feld('text').ta.value;
      const schritte = [...(dabei.length ? [{ name: namen.join(', '), felder: dabei, steht: n => steht(n, ein), ein: { ref: i.ref, ...ein, ...warumEs } }] : []),
        ...(text ? [{ name: 'Text', felder: ['text'], steht: n => gleich(n.body, body), ein: { ref: i.ref, replaceBody: body, ...warumEs } }] : [])];
      const alles = [...namen, ...(text ? ['Text'] : [])].join(', ');
      const los = () => { f.frage = null; return fuehreAus(t, f, schritte, `Gespeichert: ${alles}`).then(() => { if (!t.form && ein.title) g.neuerTitel(t, ein.title); }); };
      // Hat inzwischen jemand anderes gespeichert? Dann erst fragen.
      f.laeuft = true; g.neu(); f.zeigeUnten();
      let jetzt = null;
      try { jetzt = (await g.ruf('atlas_get', { ref: i.ref, parts: [], includeConstraints: 'none' }, true)).p?.item; } catch (e) { f.laeuft = false; f.meldung = { t: 'Noch nicht gespeichert. ' + g.erklaere(e).filter(x => typeof x === 'string').join(' '), r: R.ROT }; return g.neu(); }
      f.laeuft = false;
      if (jetzt && jetzt.updatedAt !== f.basis) {
        const basis = jetzt.updatedAt;
        return f.frag(`Inzwischen hat ${jetzt.lastEditedBy || 'jemand'} diesen Record geändert (${g.tag(jetzt.updatedAt, true)}, ${g.uhr(jetzt.updatedAt)}). ${text ? 'Dein Text würde den neuen Text ersetzen.' : `Du änderst nur: ${alles}.`}`,
          [['Trotzdem speichern', () => { f.basis = basis; return los(); }], ['Weiter schreiben', () => { f.frage = null; g.neu(); }]]);
      }
      return los();
    },
  }, feld);
}
function kommentar(t) {
  const { ref } = t;
  zeige(t, { titel: 'Kommentar', knopf: 'Senden', felder: [{ id: 'text', name: 'Text', mehr: true, hinweis: 'Markdown' }],
    async senden(f) {
      if (!f.wert('text')) return f.fehlt('text', 'Der Kommentar ist noch leer.');
      await fuehreAus(t, f, [{ name: 'Kommentar', tool: 'atlas_comment', felder: ['text'], steht: n => (n.comments || []).some(c => c.body === f.wert('text')), ein: { ref, text: f.wert('text') } }], 'Kommentar gesendet');
    } });
}
function zeit(t) {
  const { ref } = t;
  zeige(t, { titel: 'Zeit buchen', knopf: 'Buchen', felder: [
    { id: 'dauer', name: 'Dauer', hinweis: 'zum Beispiel 90 oder 1h 30m', vorschlag: ['15m', '30m', '1h', '2h', '4h', '8h'] }, { id: 'notiz', name: 'Notiz', hinweis: 'freiwillig' }],
    async senden(f) {
      const minutes = liesDauer(f.wert('dauer'));
      if (!minutes) return f.fehlt('dauer', 'Die Dauer verstehe ich nicht. Beispiel: 1h 30m');
      await fuehreAus(t, f, [{ name: 'Zeit', felder: ['dauer', 'notiz'], ein: { ref, logWork: { minutes, ...(f.wert('notiz') && { note: f.wert('notiz') }) } } }], `${minutes} Minuten gebucht`);
    } });
}
function verknuepfen(t) {
  const { ref } = t, da = (t.record?.item?.relations || []).map(v => v.type).filter(x => !['child', 'parent', 'relates'].includes(x));
  zeige(t, { titel: 'Verknüpfen', knopf: 'Verknüpfen', text: 'Welche Arten erlaubt sind, hängt vom Record ab. Passt eine nicht, sagt Atlas es.', felder: [
    { id: 'ziel', name: 'Mit Record', hinweis: 'Nummer, zum Beispiel 1234', vorschlag: () => g.offene().filter(x => x.ref !== ref).map(x => [`#${x.ref}`, String(x.ref)]) },
    { id: 'art', name: 'Art', wert: 'relates', vorschlag: [['Verwandt', 'relates'], ['Gehört zu', 'gehört zu'], ...haeufig(da).map(x => [x, x])] }],
    async senden(f) {
      const ziel = +(/(\d{1,7})$/.exec(f.wert('ziel'))?.[1] || 0), art = f.wert('art');
      if (!ziel || ziel === ref) return f.fehlt('ziel', ziel ? 'Das ist dieser Record selbst.' : 'Hier fehlt die Nummer des anderen Records.');
      if (!art) return f.fehlt('art', 'Hier fehlt die Art, zum Beispiel relates.');
      await fuehreAus(t, f, [{ name: 'Verknüpfung', felder: ['ziel', 'art'], ein: { ref, ...(art === 'gehört zu' ? { parent: String(ziel) } : { relations: [{ type: art, target: ziel }] }) } }], `Verknüpft mit #${ziel}`);
    } });
}
function bestaetigen(t) {
  const i = t.record.item;
  zeige(t, { titel: 'Bestätigen', knopf: 'Bestätigen', text: `Du nimmst die Umsetzung ab.${['bug', 'ticket'].includes(i.kind) ? ' Atlas setzt den Record damit auf done.' : ''} Dein Name und die Uhrzeit werden vermerkt.`, felder: [],
    senden: f => fuehreAus(t, f, [{ name: 'Bestätigung', ein: { ref: i.ref, confirm: true } }], 'Bestätigt') });
}
function archivieren(t) {
  const i = t.record.item, zurueck = !!i.archivedAt;
  zeige(t, { titel: zurueck ? 'Aus dem Archiv holen' : 'Archivieren', knopf: zurueck ? 'Zurückholen' : 'Archivieren',
    text: zurueck ? 'Der Record erscheint wieder in den Listen.' : 'Der Record verschwindet aus den Listen, gelöscht wird nichts.', felder: [{ id: 'grund', name: 'Grund', hinweis: zurueck ? 'freiwillig' : 'Pflicht' }],
    async senden(f) {
      if (!zurueck && !f.wert('grund')) return f.fehlt('grund', 'Ohne Grund nimmt Atlas das nicht an.');
      await fuehreAus(t, f, [{ name: 'Archiv', felder: ['grund'], steht: n => !!n.archivedAt !== zurueck, ein: { ref: i.ref, archive: !zurueck, ...(f.wert('grund') && { reason: f.wert('grund') }) } }], zurueck ? 'Zurückgeholt' : 'Archiviert');
    } });
}

// -------------------------------------------------------------- Neuer Record
function anlegen({ kind = '', titel = '', vater = null } = {}) {
  holeProjekte();
  const t = g.neuerTab(), von = vater && { ref: vater.ref, project: vater.project };
  t.form = new Formular({
    ganz: true, titel: von ? `Neuer Unterpunkt von #${von.ref}` : 'Neuer Record', knopf: 'Anlegen', weg: () => { t.form = null; g.schliesse(t); },
    felder: [
      { id: 'art', name: 'Art', wert: '', hinweis: 'zum Beispiel ticket', vorschlag: ARTEN },
      { id: 'projekt', name: 'Projekt', hinweis: 'tippen sucht', vorschlag: projektWahl },
      { id: 'titel', name: 'Titel' },
      { id: 'text', name: 'Text', mehr: true, hinweis: 'Markdown' },
      { id: 'person', name: 'Zuständig', hinweis: 'niemand', vorschlag: () => personen('', t.form?.wert('projekt')).map(p => [p === g.person() ? 'Ich' : p, p]) },
      { id: 'prio', name: 'Priorität', hinweis: 'nicht gesetzt', vorschlag: ['low', 'normal', 'high'] },
      { id: 'vater', name: 'Gehört zu', hinweis: 'Nummer, freiwillig' },
    ],
    async senden(f) {
      const kindNeu = f.wert('art').toLowerCase(), project = f.wert('projekt'), vaterNr = /(\d{1,7})$/.exec(f.wert('vater'))?.[1];
      if (!kindNeu) return f.fehlt('art', 'Welche Art soll es werden?');
      if (!project || (projekte?.length && !projekte.includes(project))) return f.fehlt('projekt', project ? `Das Projekt „${project}“ gibt es nicht.` : 'In welches Projekt?');
      if (!f.wert('titel')) return f.fehlt('titel', 'Ein Titel muss sein.');
      if (f.wert('vater') && !vaterNr) return f.fehlt('vater', 'Hier gehört eine Nummer hin.');
      f.laeuft = true; g.neu(); f.zeigeUnten();
      try {
        const p = await schicke('atlas_create', { kind: kindNeu, project, title: f.wert('titel'), ...(f.wert('text') && { body: f.feld('text').ta.value }),
          ...(f.wert('person') && { assignee: ich(f.wert('person')) }), ...(f.wert('prio') && { priority: f.wert('prio') }), ...(vaterNr && { parent: vaterNr }) });
        const ref = p?.item?.ref ?? p?.ref ?? p?.record?.ref ?? p?.entry?.ref ?? +(/"ref":\s*(\d+)/.exec(JSON.stringify(p ?? ''))?.[1] || 0);
        t.form = null;
        g.angelegt(t, ref);
        g.sag(ref ? `Angelegt als #${ref}` : 'Angelegt');
      } catch (e) {
        f.laeuft = false;
        f.meldung = { t: warum(e), r: R.ROT };
        g.sag(f.meldung.t);
        g.neu(); f.zeigeUnten();
      }
    },
  });
  // Vorbelegtes zählt als Entwurf erst, wenn etwas dazukommt
  for (const [id, w] of [['art', kind], ['titel', titel], ['projekt', von?.project || ''], ['vater', von ? String(von.ref) : '']]) { const x = t.form.feld(id); x.ta.value = w; if (id !== 'titel') x.anfang = x.ta.value; }
  g.neu();
  setTimeout(() => t.form?.start(!kind ? 'art' : !von ? 'projekt' : 'titel'), 60);
}

// ------------------------------------------------------- Befehle der Konsole
// Liefert, was passieren würde, und die Handlung dazu. Ausgeführt wird erst nach der Bestätigung in der Konsole.
async function befehl(was, roh) {
  const i = g.offen();
  if (!i) return { fehler: 'Dafür muss oben ein Record offen sein, zum Beispiel mit seiner Nummer.' };
  const [, wert, grund] = /^(.*?)(?:\s+weil\s+(.+))?$/is.exec(roh.trim()), tab = g.ansicht();
  const bau = (zeile, ein, tool = UPDATE) => ({ kopf: `#${i.ref} ${g.titel(i)}`, zeile, async tu() {
    try { await schicke(tool, { ref: i.ref, ...ein, ...(grund && tool === UPDATE && { reason: grund }) }); } catch (e) { if (UNKLAR.includes(e?.code)) g.ladeRecord(tab, true); return { fehler: warum(e) }; }
    if (ein.title) g.neuerTitel(tab, ein.title);
    await g.ladeRecord(tab, true);
    return {};
  } });
  if (was === 'status' && !wert) await holeIdeen(i.kind, i.project);
  if (was === 'status') return wert ? bau(`Status: ${i.status || 'keiner'} → ${wert}`, { status: wert }) : { fehler: `Jetzt: ${i.status || 'keiner'}. Möglich sind zum Beispiel: ${stati(i.kind, i.project).slice(0, 8).join(', ') || 'noch unbekannt'}` };
  if (was === 'person') return wert ? bau(`Zuständig: ${i.assignee || 'niemand'} → ${ich(wert) || 'niemand'}`, { assignee: ich(wert) }) : { fehler: 'Wer? Beispiel: zuständig mir' };
  if (was === 'prio') return wert ? bau(`Priorität: ${i.priority || 'keine'} → ${wert}`, { priority: wert }) : { fehler: 'Beispiel: prio high' };
  if (was === 'frist') {
    const weg = /^(keine|weg|aus)$/i.test(wert), d = weg ? null : liesDatum(wert);
    return weg || d ? bau(`Fällig: ${i.due ? g.tag(i.due, true) : 'kein Datum'} → ${d ? g.tag(d, true) : 'kein Datum'}`, { due: d }) : { fehler: 'Beispiel: frist 24.12., frist morgen, frist +7, frist keine' };
  }
  if (was === 'titel') return wert ? bau(`Titel: ${wert}`, { title: wert }) : { fehler: 'Beispiel: titel Neuer Titel' };
  if (was === 'tag') return wert ? bau(`Schlagwort dazu: ${tagListe(wert).join(', ')}`, { addTags: tagListe(wert) }) : { fehler: 'Beispiel: tag sicherheit' };
  if (was === 'kommentar') return roh.trim() ? { ...bau(`Kommentar: ${roh.trim()}`, { text: roh.trim() }, 'atlas_comment') } : { fehler: 'Beispiel: kommentar Geprüft, passt.' };
  if (was === 'zeit') {
    const m = /^((?:\d+[.,]?\d*\s*(?:h|std|m|min)?\s*)+|\d+:\d\d)(?:\s+(.*))?$/is.exec(roh.trim()), minutes = m && liesDauer(m[1]);
    return minutes ? bau(`Zeit: ${minutes} Minuten${m[2] ? `, ${m[2]}` : ''}`, { logWork: { minutes, ...(m[2] && { note: m[2] }) } }) : { fehler: 'Beispiel: zeit 1h 30m Besprechung' };
  }
  return { fehler: 'Das kenne ich nicht.' };
}
return { bearbeiten, kommentar, zeit, verknuepfen, bestaetigen, archivieren, anlegen, befehl, arten: ARTEN, holeIdeen, holeProjekte, projektWahl, schicke, warum, liesDatum, liesDauer,
  felder, lies, steht, gleich, brauchtGrund, GRUND, FELD, unklar: e => UNKLAR.includes(e?.code) };
};
