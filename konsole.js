// Konsole: ein LED-Feld mit Eingabezeile, direkt über der Bedienleiste. Befehle steuern die Wand, Antworten stehen im Feld.
// app.js ruft window.baueKonsole(griff) auf und gibt darin alles mit, was die Befehle brauchen.
window.baueKonsole = g => {
'use strict';
const { R, F, Blatt, Tafel, stil, zellen, umbruch, gekuerzt, sauber } = window.LED;
const $ = id => document.getElementById(id);
const tafel = new Tafel($('kon')), eingabe = $('eingabe'), roll = $('konroll'), RUHE = 3 * 15 + 5;   // in Ruhe drei Zeilen hoch: Befehl, Antwort, Eingabe
const verlauf = (() => { try { return JSON.parse(g.merke.lies('verlauf', '[]')); } catch { return []; } })();
let blatt = null, hoch = 0, stelle = verlauf.length, entwurf = '', blink = true, tut = false, unter = -1, fokus = false, zuletzt = true;
let wartet = null;                                // Schreibbefehl, der noch auf die Bestätigung wartet
const zeilen = [{ t: '„hilfe“ zeigt alle Befehle.', r: R.DIM }];

const sag = (t, r = R.TEXT) => { zeilen.push({ t: String(t), r }); $('melder').textContent = String(t); };
const LISTEN = { neu: 'neu', woche: 'neu', meine: 'meine', mir: 'meine', arbeit: 'arbeit', bugs: 'bugs', bug: 'bugs',
  fällig: 'faellig', faellig: 'faellig', überfällig: 'faellig', beschlüsse: 'beschluss', beschluss: 'beschluss' };
const FARBE = { vollfarbe: 'rgb', bunt: 'rgb', bernstein: 'amber', gelb: 'amber', grün: 'green', gruen: 'green', rot: 'red', weiß: 'white', weiss: 'white' };
const nummer = s => { const m = /(?:\/r\/|#|^)(\d{1,7})$/.exec(s.trim()); return m ? +m[1] : null; };

async function zeigeListe(id) {
  g.gehe('#' + id);
  const l = await g.geladen(id);
  if (!l) return;
  if (l.fehler) return sag(g.erklaere(l.fehler).filter(x => typeof x === 'string').join(' '), R.ROT);
  sag(`${g.name(id)}: ${g.zahl(l.total)} Records`, R.GRUEN);
}
async function zeigeSuche(text, alsAql) {
  const l = await g.geladen(g.suche(text, alsAql));
  if (!l) return;
  if (l.fehler) return sag(g.erklaere(l.fehler).filter(x => typeof x === 'string').join(' '), R.ROT);
  sag(l.total ? `${g.zahl(l.total)} Treffer, oben auf der Wand` : 'Keine Treffer. Viele Titel sind englisch.', l.total ? R.GRUEN : R.GELB);
}
async function zeigeRecord(nr) {
  g.gehe('#r-' + nr);
  const r = await g.recordDa(nr);
  if (r?.fehler) return sag(g.erklaere(r.fehler).filter(x => typeof x === 'string').join(' '), R.ROT);
  if (r?.item) sag(`#${nr} ${g.titel(r.item)}`, R.GRUEN);
}
function offenerRecord() {
  const i = g.record()?.item;
  if (!i) sag('Dafür muss oben ein Record offen sein, zum Beispiel mit seiner Nummer.', R.GELB);
  return i;
}

// Das Seitenmenü von Atlas: Jeder Punkt lässt sich einfach hinschreiben, deutsch, englisch oder als Weg.
const glatt = s => s.toLowerCase().replace(/^https?:\/\/[^/]+/, '').replace(/[\s_/-]/g, '');
const MENUE = Object.entries(window.MENUE).flatMap(([gruppe, liste]) => liste.map(([weg, name, mehr = '', aql]) =>
  ({ gruppe, weg, name, aql, admin: gruppe === 'Admin', worte: mehr.split(' ').filter(Boolean) })));
const MENUEWORT = new Map(MENUE.flatMap(p => [p.name, p.weg, ...p.worte].map(w => [glatt(w), p])));
const punkt = text => MENUEWORT.get(glatt(text.replace(/^admin[\s/]+(?=\S)/i, ''))) || MENUEWORT.get(glatt(text));
const SELBST = { '/new': 'anlegen', '/repository-sources': 'code', '/admin/agents': 'agenten' };       // dafür hat die Wand eigene Seiten
async function zeigeMenue(p, inAtlas) {
  if (!inAtlas && SELBST[p.weg]) return finde(SELBST[p.weg])[3]('');
  if (!inAtlas && p.aql) {
    const l = await g.geladen(g.suche(p.aql, true, p.name));
    if (!l) return;
    if (l.fehler) return sag(g.erklaere(l.fehler).filter(x => typeof x === 'string').join(' '), R.ROT);
    return sag(`${p.name}: ${g.zahl(l.total)} Records. Die Seite in Atlas öffnet „atlas ${p.name.toLowerCase()}“.`, R.GRUEN);
  }
  if (p.admin && !g.rechte()) return sag('Atlas hat noch nicht geantwortet, deine Rechte sind noch unbekannt.', R.GELB);
  if (p.admin && !g.admin()) {
    const wo = (g.rechte()?.memberships || []).filter(m => m.role === 'admin').map(m => m.tenant);
    return sag(`„${p.name}“ ist nur für Admins. ${wo.length ? `Admin bist du in: ${wo.join(', ')}. Wechseln mit „bereich ${wo[0]}“.` : 'Dein Token ist in keinem Bereich Admin.'}`, R.GELB);
  }
  const url = /^https:/.test(p.weg) ? p.weg : g.adresse + p.weg;
  g.oeffne(url);
  zeilen.push({ t: `${p.name}: ${url.replace('https://', '')}`, r: R.LINK, url });
  sag('Öffnet sich in einem neuen Browser-Tab. Falls nicht, hier die Zeile anklicken.', R.DIM);
}

// Repository der offenen Seite und der Stand, der dort gezeigt wird
function repoHier() {
  const s = g.ansicht().s, m = s?.merk;
  if (!m?.repo) { sag('Dafür muss oben ein Repository oder eine Datei offen sein, zum Beispiel mit „code kontor“.', R.GELB); return null; }
  return { repo: m.repo, stand: m.w === 'datei' ? m.stand : m.w === 'diff' ? m.bis : s.stand?.id };
}
async function grep(repo, stand, wort) {
  const s = await g.code.sucheIn(repo, stand, wort);
  if (!s) return sag('Für dieses Repository ist noch kein Stand importiert.', R.GELB);
  if (s.fehler) throw s.fehler;
  sag(s.hits.length || s.namen ? `${s.hits.length}${s.next ? ' oder mehr' : ''} Treffer im Text, ${g.zahl(s.namen)} Dateinamen` : 'Nichts gefunden.', s.hits.length || s.namen ? R.GRUEN : R.GELB);
}

// Name, Form in der Hilfe, Erklärung, Ausführung. Die Reihenfolge ist die der Hilfe.
const BEFEHLE = [
  ['neu', 'neu, meine, arbeit, bugs, fällig, beschlüsse', 'Eine dieser Listen auf die Wand holen', () => zeigeListe('neu')],
  ['öffne', '1234', 'Record mit dieser Nummer öffnen', a => nummer(a) ? zeigeRecord(nummer(a)) : sag('Welche Nummer? Beispiel: öffne 1234', R.GELB), ['zeig', 'oeffne', 'record']],
  ['kurz', 'kurz 1234', 'Kurzfassung hier in der Konsole', async a => {
    const nr = nummer(a) || (a ? null : offenerRecord()?.ref);
    if (!nr) return a && sag('Welche Nummer? Beispiel: kurz 1234', R.GELB);
    const i = await g.meta(nr);
    zeilen.push({ t: `#${i.ref} ${g.titel(i)}`, r: R.H2, ref: i.ref });
    sag([i.kind, i.status, i.project, i.assignee && 'bei ' + i.assignee, i.due && 'fällig ' + g.tag(i.due, true)].filter(Boolean).join(' · '), R.DIM);
    sag(i.summary || 'Keine Kurzfassung vorhanden.');
  }],
  ['bezüge', 'bezüge', 'Verknüpfte Records des offenen Records', () => {
    const i = offenerRecord();
    if (!i) return;
    if (!i.relations?.length) return sag('Keine Verknüpfungen.');
    for (const v of i.relations) zeilen.push({ t: `#${v.ref} ${v.kind} · ${v.title}`, r: R.LINK, ref: v.ref });
  }, ['bezuege', 'links']],
  ['suche', 'suche lampe', 'In Titeln suchen, sonst in Kurzfassungen', a => a ? zeigeSuche(a, false) : sag('Wonach? Beispiel: suche lampe', R.GELB), ['such', 'finde']],
  ['aql', 'aql kind = bug AND priority >= 2', 'Abfrage in der Sprache von Atlas', a => a ? zeigeSuche(a, true) : sag('Beispiel: aql kind = bug AND status = new', R.GELB)],
  ['zähle', 'zähle bugs', 'Nur die Anzahl, auch mit Wort oder AQL', async a => {
    if (!a) return sag('Was? Beispiel: zähle bugs', R.GELB);
    sag(`${g.zahl(await g.zaehle(LISTEN[a.toLowerCase()], a))} Records`, R.GRUEN);
  }, ['zaehle', 'wieviele', 'anzahl']],
  ['tabelle', 'tabelle, tabelle bugs', 'Was oben steht als Tabelle zum Bearbeiten; auch mit Wort, AQL oder Nummer für deren Unterpunkte', async a => {
    const nr = nummer(a), liste = LISTEN[a.toLowerCase()];
    const t = g.oeffneSeite(!a ? g.tabelleHier() : liste ? g.listeAlsTabelle(liste) : nr ? g.unterpunkte(nr) : { w: 'tabelle', text: a, aql: +g.istAql(a), name: a });
    await t.s.lade(t);
    if (t.s.fehler) throw t.s.fehler;
    sag(t.s.total ? `${g.zahl(t.s.total)} Records als Tabelle. Oben eine Zelle anklicken, Enter ändert sie.` : nr ? `Record #${nr} hat keine Unterpunkte.` : 'Keine Treffer.', t.s.total ? R.GRUEN : R.GELB);
  }, ['spreadsheet', 'sheet', 'excel', 'table']],
  ['zeitstrahl', 'zeitstrahl, zeitstrahl 2027', 'Roadmap als Balken über die Zeit; mit Nummer oder einem Wort aus dem Titel', async a => {
    const hier = offenRoadmap(), nr = nummer(a);
    const auf = async merk => {
      const t = g.oeffneSeite(merk);
      await t.s.lade(t);
      if (t.s.fehler) throw t.s.fehler;
      sag(`${g.zahl(t.s.epics.length)} Epics auf dem Zeitstrahl.`, R.GRUEN);
    };
    if (!a && hier) return auf(hier);
    const { rows } = await g.frage(`kind = roadmap${nr ? ` AND ref = ${nr}` : ''} ORDER BY updated DESC`, 100, false, true), w = a.toLowerCase();
    if (nr && !rows.length) return sag(`Record #${nr} ist keine Roadmap.`, R.GELB);
    const passt = nr || !a ? rows : rows.filter(r => `${g.titel(r)} ${r.title} ${r.project}`.toLowerCase().includes(w));
    if (passt.length === 1) return auf(g.strahlVon(passt[0]));
    for (const r of passt) zeilen.push({ t: `#${r.ref} ${g.titel(r)}`, r: R.LINK, tu: () => fuehreAus('zeitstrahl ' + r.ref) });
    sag(passt.length ? 'Welche Roadmap? Eine anklicken.' : a ? `Keine Roadmap mit „${a}“.` : 'Es gibt noch keine Roadmap.', passt.length ? R.DIM : R.GELB);
  }, ['roadmap', 'strahl', 'strahlen', 'timeline', 'gantt']],
  ['projekt', 'projekt flux-client', 'Neuestes aus einem Projekt', a => /^[\w.-]+$/.test(a) ? zeigeSuche(`project = ${a}`, true) : sag('Beispiel: projekt flux-client', R.GELB)],
  ['bereich', 'bereich alle', 'Arbeitsbereich wechseln', a => {
    const alle = g.bereiche();
    if (!a) return sag('Bereiche: alle, ' + alle.join(', '));
    const b = a.toLowerCase() === 'alle' ? '' : alle.find(x => x.toLowerCase().startsWith(a.toLowerCase()));
    if (b === undefined) return sag(`Den Bereich „${a}“ gibt es nicht. Möglich: alle, ${alle.join(', ')}`, R.GELB);
    g.setzeBereich(b);
    sag(`Bereich: ${b || 'alle'}`, R.GRUEN);
  }],
  ['tabs', 'tabs', 'Offene Tabs auflisten', () => {
    for (const t of g.tabs()) zeilen.push({ t: `${t.nr}  ${t.ref ? '#' + t.ref + ' ' : ''}${t.name}`, r: t.an ? R.GRUEN : R.LINK, tu: t.tu });
  }],
  ['tab', 'tab 2', 'Zu diesem Tab wechseln', a => {
    const t = g.tabs().find(x => String(x.nr) === a || (x.ref && x.ref === nummer(a)));
    if (!t) return sag(a ? `Tab ${a} gibt es nicht. „tabs“ zeigt alle.` : 'Welcher? Beispiel: tab 2', R.GELB);
    t.tu();
  }],
  ['zu', 'zu, zu 2, zu alle', 'Tab schließen, ohne Zahl den offenen', a => {
    if (/^alles?$/i.test(a)) { const n = g.schliesseAlle(); return sag(n ? `${n} ${n === 1 ? 'Tab' : 'Tabs'} geschlossen` : 'Es war kein Tab offen.', R.GRUEN); }
    const t = g.tabs().find(x => a ? String(x.nr) === a || (x.ref && x.ref === nummer(a)) : x.an);
    if (!t) return sag(`Tab ${a} gibt es nicht. „tabs“ zeigt alle.`, R.GELB);
    const name = t.name.length > 45 ? t.name.slice(0, 44) + '…' : t.name;
    const weg = t.zu();
    sag(weg === 'entwurf' ? 'Dort steht ein Entwurf. Bitte oben entscheiden.' : weg ? `Geschlossen: ${name}` : 'Die Listen bleiben immer offen.', weg === 'entwurf' ? R.GELB : R.GRUEN);
  }, ['schließe', 'schliesse']],
  ['zurück', 'zurück', 'Dorthin, wo der Tab geöffnet wurde', () => g.zurueck(), ['zurueck']],
  ['weiter', 'weiter, hoch, anfang', 'Auf der Wand blättern', () => { if (!g.blaettere(1)) sag('Hier ist das Ende.', R.DIM); }, ['runter']],
  ['hoch', null, '', () => g.blaettere(-1)],
  ['anfang', null, '', () => g.blaettere(0)],
  ['anlegen', 'anlegen bug Titel', 'Neuen Record beginnen, Art und Titel freiwillig', a => {
    const [, wort, rest] = /^(\S*)\s*(.*)$/s.exec(a), art = g.schreiben.arten.includes(wort.toLowerCase());
    g.schreiben.anlegen({ kind: art ? wort.toLowerCase() : '', titel: art ? rest : a });
    sag('Oben steht das Formular.', R.GRUEN);
  }, ['erstelle']],
  ['bearbeiten', 'bearbeiten', 'Offenen Record bearbeiten', () => { if (offenerRecord()) { g.schreiben.bearbeiten(g.ansicht()); sag('Oben steht das Formular.', R.GRUEN); } }, ['edit']],
  ...[['status', 'status in-progress', 'Status ändern, ohne Wort zeigt er die Auswahl', 'status', []], ['zuständig', 'zuständig mir', 'Auch ein Name oder niemand', 'person', ['zustaendig', 'zuweisen']],
    ['prio', 'prio high', 'low, normal oder high', 'prio', ['priorität']], ['frist', 'frist 24.12.', 'Auch morgen, +7 oder keine', 'frist', []], ['titel', 'titel Neuer Titel', 'Titel ändern', 'titel', []],
    ['tag', 'tag sicherheit', 'Schlagwort ergänzen', 'tag', []], ['kommentar', 'kommentar Geprüft.', 'Kommentar schreiben', 'kommentar', []], ['zeit', 'zeit 1h 30m Notiz', 'Arbeitszeit buchen', 'zeit', []],
  ].map(([wort, form, was, id, sonst]) => [wort, form, was, async a => {
    const b = await g.schreiben.befehl(id, a);
    if (b.fehler) return sag(b.fehler, R.GELB);
    zeilen.push({ t: b.kopf, r: R.H2 }, { t: b.zeile, r: R.TEXT });
    sag('Enter führt es aus, Esc bricht ab.', R.GELB);
    wartet = b;
  }, sonst]),
  ['verlauf', 'verlauf', 'Änderungen und Anhänge des offenen Records', () => { if (offenerRecord()) g.verlauf(); }],
  ['ähnlich', 'ähnlich', 'Ähnliche Records suchen', () => { if (offenerRecord()) g.aehnlich(); }, ['aehnlich', 'ähnliche']],
  ['code', 'code, code kontor', 'Repositories, mit Name gleich eins öffnen, mit Wort dahinter darin suchen', async a => {
    const [, name, wort] = /^(\S*)\s*(.*)$/s.exec(a);
    if (!name) { g.oeffneSeite({ w: 'code' }); return sag(`${(await g.code.holeRepos()).length} Repositories`, R.GRUEN); }
    const r = await g.code.findeRepo(name);
    if (!r) return sag(`Kein Repository mit „${name}“. Es gibt: ${g.code.repos().map(x => x.name).join(', ')}`, R.GELB);
    if (wort) return grep(r.id, null, wort);
    g.oeffneSeite({ w: 'repo', repo: r.id });
    sag(r.name, R.GRUEN);
  }, ['repo']],
  ['grep', 'grep wort', 'Im offenen Repository suchen', a => {
    const m = repoHier();
    if (m) return a ? grep(m.repo, m.stand, a) : sag('Wonach? Beispiel: grep login', R.GELB);
  }],
  ['datei', 'datei server.ts', 'Datei im offenen Repository öffnen', async a => {
    const m = repoHier();
    if (!m) return;
    if (!a) return sag('Welche? Beispiel: datei server.ts', R.GELB);
    const { stand, items } = await g.code.dateien(m.repo, m.stand), w = a.toLowerCase(), alle = items.map(f => f.path), auf = pfad => g.oeffneSeite({ w: 'datei', repo: m.repo, stand, pfad });
    const gleich = alle.filter(p => p.toLowerCase() === w || p.toLowerCase().endsWith('/' + w)), passt = gleich.length ? gleich : alle.filter(p => p.toLowerCase().includes(w));
    if (!passt.length) return sag(`Keine Datei mit „${a}“.`, R.GELB);
    if (passt.length === 1) { auf(passt[0]); return sag(passt[0], R.GRUEN); }
    for (const p of passt.slice(0, 12)) zeilen.push({ t: p, r: R.LINK, tu: () => auf(p) });
    sag(`${g.zahl(passt.length)} Dateien passen${passt.length > 12 ? ', hier die ersten 12' : ''}. Eine anklicken.`, R.DIM);
  }],
  ['zeile', 'zeile 120', 'In der offenen Datei zu dieser Zeile springen', async a => {
    const s = g.ansicht().s;
    if (!s?.springe) return sag('Dafür muss oben eine Datei offen sein.', R.GELB);
    if (!/^\d+$/.test(a) || !await s.springe(+a)) return sag(`Welche Zeile? 1 bis ${g.zahl(s.anzahl)}`, R.GELB);
    sag(`Zeile ${a}`, R.GRUEN);
  }],
  ['agenten', 'agenten', 'Freigaben, Aufträge, Abläufe und deine Agenten', async () => {
    g.oeffneSeite({ w: 'agenten' });
    const d = await g.agenten.hole();
    if (d.fehler.auftraege) throw d.fehler.auftraege;
    sag(d.freigaben.length ? `${d.freigaben.length} ${d.freigaben.length === 1 ? 'Auftrag wartet' : 'Aufträge warten'} auf deine Freigabe.` : 'Gerade wartet nichts auf dich.', d.freigaben.length ? R.GELB : R.GRUEN);
  }, ['agents', 'freigaben', 'abläufe', 'ablaeufe', 'flows']],
  ['agent', 'agent pm', 'Einen Agenten ansehen', async a => {
    if (!a) return finde('agenten')[3]('');
    const d = await g.agenten.hole(), w = a.toLowerCase(), alle = g.agenten.alle().filter(x => `${x.name} ${x.identity}`.toLowerCase().includes(w));
    if (d.fehler.agenten) throw d.fehler.agenten;
    const x = alle.find(y => y.status === 'active') || alle[0];
    if (!x) return sag(`Kein Agent mit „${a}“.`, R.GELB);
    g.oeffneSeite({ w: 'agent', id: x.id });
    sag(`${x.name} (${x.identity})`, R.GRUEN);
  }],
  ['ablauf', 'ablauf normal', 'Einen Agenten-Ablauf starten, erst kommt ein Formular', async a => {
    const d = await g.agenten.hole();
    if (d.fehler.ablaeufe) throw d.fehler.ablaeufe;
    const los = d.ablaeufe.filter(x => x.entrySteps?.length), passt = a ? los.filter(x => x.name.toLowerCase().includes(a.toLowerCase())) : los;
    const auf = x => { const t = g.oeffneSeite({ w: 'agenten' }); setTimeout(() => g.agenten.starte(t, x), 80); sag('Oben steht das Formular.', R.GRUEN); };
    if (passt.length === 1) return auf(passt[0]);
    for (const x of passt) zeilen.push({ t: x.name, r: R.LINK, tu: () => { auf(x); zeige('antwort'); } });
    sag(passt.length ? 'Welchen? Einen anklicken.' : a ? `Kein startbarer Ablauf mit „${a}“.` : 'Es gibt keinen Ablauf, den du starten darfst.', passt.length ? R.DIM : R.GELB);
  }, ['flow']],
  ['outline', 'outline, outline umfang', 'Überschriften ein- und ausblenden, mit Wort hinspringen', a => {
    if (!a) return sag(g.gliederung.schalte() ? 'Outline an' : 'Outline aus', R.GRUEN);
    const i = g.gliederung.punkte().findIndex(p => p.text.toLowerCase().includes(a.toLowerCase()));
    if (i < 0) return sag(`Keine Überschrift mit „${a}“.`, R.GELB);
    g.gliederung.springe(i);
    sag(g.gliederung.punkte()[i].text, R.GRUEN);
  }, ['gliederung', 'inhalt']],
  ['menü', 'menü', 'Seitenmenü von Atlas, jeder Punkt ist auch ein Befehl: licenses, rollen …', () => {
    for (const gruppe of Object.keys(window.MENUE)) {
      const teil = MENUE.filter(p => p.gruppe === gruppe);
      if (gruppe === 'Admin' && !g.admin()) continue;
      zeilen.push({ t: gruppe, r: R.H2 }, { reihe: teil.map(p => ({ t: p.name, r: p.aql || SELBST[p.weg] ? R.GRUEN : R.LINK, tu: () => fuehreAus(p.name.toLowerCase() !== SELBST[p.weg] && (finde(p.name.toLowerCase()) || LISTEN[p.name.toLowerCase()]) ? 'atlas ' + p.name.toLowerCase() : p.name.toLowerCase()) })) });
    }
    sag('Grün erscheint hier auf der Wand, Blau öffnet Atlas.', R.DIM);
  }, ['menue', 'menu', 'sidemenu']],
  ['atlas', 'atlas meetings', 'Menüpunkt immer in Atlas selbst öffnen', a => {
    const p = a ? punkt(a) : { weg: '', name: 'Atlas' };
    return p ? zeigeMenue(p, true) : sag(`Den Menüpunkt „${a}“ gibt es nicht. „menü“ zeigt alle.`, R.GELB);
  }],
  ['rechte', 'rechte', 'Was dein Token darf, je Bereich', () => {
    const p = g.rechte();
    if (!p) return sag('Noch keine Antwort von Atlas.', R.GELB);
    for (const m of p.memberships || []) {
      const ab = p.roles?.[m.tenant]?.refused || [], arten = ab.map(x => /^edit (\S+)/.exec(x)?.[1]).filter(Boolean), wege = ab.filter(x => /^move /.test(x)).length;
      zeilen.push({ t: `${m.tenant}: ${m.role === 'admin' ? 'Admin' : m.role}`, r: m.role === 'admin' ? R.GRUEN : R.TEXT });
      if (arten.length) zeilen.push({ t: `  Trotzdem gesperrt: ${arten.join(', ')}${wege ? ` und ${wege} Statuswechsel` : ''}`, r: R.ORANGE });
    }
    sag(g.admin() ? 'Admin-Punkte gehen direkt, ohne „admin“ davor.' : 'Admin-Punkte sind mit diesem Token gesperrt.', R.DIM);
  }, ['rights', 'wer']],
  ['farbe', 'farbe bernstein', 'vollfarbe, bernstein, grün, rot, weiß', a => {
    const f = FARBE[a.toLowerCase()];
    if (!f) return sag('Möglich: vollfarbe, bernstein, grün, rot, weiß', R.GELB);
    g.setzeFarbe(f);
  }],
  ['pixel', 'pixel +', 'Größer mit +, kleiner mit -', a => g.pixel(/-|−|klein/.test(a) ? -1 : 1), ['schrift', 'größe', 'groesse']],
  ['vollbild', 'vollbild', 'Ganzer Bildschirm, blättert selbst; nochmal beendet es', () => g.vollbild()],
  ['leeren', 'leeren', 'Konsole leeren', () => { zeilen.length = 0; hoehe = 0; }, ['clear', 'cls']],
  ['hilfe', 'hilfe', 'Diese Übersicht', () => { for (const b of BEFEHLE) if (b[1]) zeilen.push({ t: b[1], r: R.CYAN, was: b[2] }); }, ['help', '?']],
];
const offenRoadmap = () => { const t = g.ansicht(), i = t.record?.item; return t.s?.merk.w === 'strahl' ? t.s.merk : i?.kind === 'roadmap' ? g.strahlVon(i) : null; };
const finde = w => BEFEHLE.find(b => b[0] === w || b[4]?.includes(w));

async function fuehreAus(roh) {
  const text = roh.trim(), offen = wartet;
  wartet = null;
  if (!text) {
    if (!offen) return;
    tut = true;
    zeilen.push({ t: '> ja', r: R.H2, befehl: true });
    zeige(true);
    const e = await offen.tu();
    sag(e.fehler || 'Gespeichert.', e.fehler ? R.ROT : R.GRUEN);
    tut = false;
    return zeige('antwort');
  }
  if (offen) sag('Nicht ausgeführt.', R.DIM);
  zeilen.push({ t: '> ' + text, r: R.H2, befehl: true });
  if (verlauf.at(-1) !== text) verlauf.push(text);
  while (verlauf.length > 50) verlauf.shift();
  stelle = verlauf.length;
  g.merke.setze('verlauf', JSON.stringify(verlauf));
  tut = true;
  zeige(true);
  try {
    const [, wort, rest] = /^(\S+)\s*(.*)$/s.exec(text), w = wort.toLowerCase(), b = finde(w);
    if (b && !(/^[=~<>!]/.test(rest))) await b[3](rest.trim());
    else if (LISTEN[w] && !rest) await zeigeListe(LISTEN[w]);
    else if (/^admin$/i.test(text)) { zeilen.push({ reihe: MENUE.filter(p => p.admin).map(p => ({ t: p.name, r: R.LINK, tu: () => fuehreAus(p.name.toLowerCase()) })) }); sag(g.admin() ? 'Ohne „admin“ davor geht es genauso.' : 'Nur für Admins, dein Token ist hier keiner.', R.DIM); }
    else if (punkt(text)) await zeigeMenue(punkt(text));
    else if (nummer(text)) await zeigeRecord(nummer(text));
    else await zeigeSuche(text, g.istAql(text));           // Unbekanntes ist einfach eine Suche
  } catch (e) { sag(g.erklaere(e).filter(x => typeof x === 'string').join(' '), R.ROT); }
  tut = false;
  while (zeilen.length > 200) zeilen.shift();
  zeige('antwort');
}

// Vervollständigen mit Tab: Befehle, Listen, Farben, Bereiche, Projekte aus den geladenen Zeilen
function ergaenze() {
  const v = eingabe.value.slice(0, eingabe.selectionStart), m = /^(\S+)\s+(\S*)$/.exec(v);
  const worte = [...BEFEHLE.map(b => b[0]), ...MENUE.filter(p => !p.admin || g.admin()).flatMap(p => [p.name.toLowerCase(), ...p.worte]).filter(x => !/\s/.test(x)), 'meine', 'arbeit', 'bugs', 'fällig', 'beschlüsse'];
  const wahl = m ? { farbe: ['vollfarbe', 'bernstein', 'grün', 'rot', 'weiß'], bereich: ['alle', ...g.bereiche()],
    atlas: MENUE.map(p => p.name.toLowerCase()), code: g.code.repos().map(x => x.name), agent: g.agenten.alle().map(x => x.identity), projekt: g.projekte(), tabelle: ['neu', 'meine', 'arbeit', 'bugs', 'fällig', 'beschlüsse'], zähle: ['neu', 'meine', 'arbeit', 'bugs', 'fällig', 'beschlüsse'] }[m[1].toLowerCase()] || [] : worte;
  const teil = (m ? m[2] : v).toLowerCase(), passt = [...new Set(wahl)].filter(x => x.toLowerCase().startsWith(teil));
  if (!teil || !passt.length) return false;
  let gleich = passt[0];
  for (const p of passt) while (!p.startsWith(gleich)) gleich = gleich.slice(0, -1);
  const neu = v.slice(0, v.length - teil.length) + gleich + (passt.length === 1 ? ' ' : '');
  if (passt.length > 1 && gleich.length <= teil.length) zeilen.push({ t: passt.join('  '), r: R.DIM });
  eingabe.value = neu + eingabe.value.slice(eingabe.selectionStart);
  eingabe.setSelectionRange(neu.length, neu.length);
  return true;
}

// ---------------------------------------------------------------- Darstellung
let dran = false, hoehe = 0;
function streck() {                               // höchstens zwei Fünftel des Fensters, in niedrigen Fenstern auch in Ruhe weniger
  const fenster = innerHeight / tafel.css, h = Math.round(Math.max(39, Math.min(hoehe || RUHE, fenster * (hoehe > RUHE ? 0.4 : 0.25))));
  $('konsole').style.height = h * tafel.css + 'px';
}
function zeige(ansEnde) {
  if (!tafel.cols) return;
  const b = new Blatt(tafel.voll, tafel.voll < 220 ? 5 : 9), fw = F.s.w, breit = Math.floor(b.breite / fw);
  b.y = 4;
  for (const z of zeilen) {
    const y0 = b.y;
    if (z.befehl) b.letzter = y0;
    if (z.reihe) {                                // mehrere Wörter nebeneinander, jedes anklickbar
      let x = b.x;
      for (const w of z.reihe) {
        const lang = w.t.length * fw;
        if (x > b.x && x + lang > b.x + b.breite) { x = b.x; b.y += 17; }
        b.wort(x, w.t, w.r);
        b.ziele.push({ x: x - 3, y: b.y - 1, w: lang + 6, h: 16, name: w.t, tu: w.tu });
        x += lang + 2 * fw;
      }
      b.y += 18;
      continue;
    }
    if (z.was !== undefined) {                    // Hilfe: Befehl links, Erklärung daneben oder darunter
      const links = breit >= 60 && z.t.length <= 20 ? 22 : 0;
      b.text(b.x, zellen(z.t, stil(z.r)).slice(0, breit));
      if (!links) b.y += 14;
      b.zeilen(b.x + (links || 2) * fw, umbruch(zellen(z.was, stil(R.TEXT)), breit - (links || 2)));
    } else if (z.ref || z.tu || z.url) {
      b.zeilen(b.x, gekuerzt(zellen(z.t, stil(z.r)), breit, 2));
      b.ziele.push({ x: 0, y: y0 - 1, w: b.cols, h: b.y - y0, ref: z.ref, tu: z.tu, ...(z.url && { link: z.url, aussen: true }), name: z.t });
    } else b.zeilen(b.x, umbruch(zellen(z.t, stil(z.r)), breit));
  }
  // Eingabezeile mit Cursor, umgebrochen nach Zeichen, damit der Cursor genau passt
  const an = document.activeElement === eingabe, text = ('> ' + eingabe.value).replace(/\s/g, ' '), von = eingabe.selectionStart + 2, bis = eingabe.selectionEnd + 2;
  const platz = i => [b.x + (i % breit) * fw, b.y + Math.floor(i / breit) * 15];
  [...text, ' '].forEach((ch, i) => {
    const [x, y] = platz(i), gewaehlt = i >= von && i < bis, cursor = !tut && i === bis && von === bis && (blink || !an);
    if (gewaehlt) b.feld(x, y, fw, 13, R.ZEILE);
    if (cursor && an) b.feld(x, y + 1, fw, 12, R.H2);
    else if (cursor) b.feld(x, y + 11, fw, 1, R.DIM);
    b.text(x, zellen(sauber(ch) || '?', stil(cursor && an ? R.AUS : i < 2 ? R.H2 : R.BOLD)), 's', y);
  });
  b.y = platz(text.length)[1] + 13;
  if (tut) b.feld(b.x + (text.length + 1) * fw, b.y - 7, 12, 5, blink ? R.H1 : R.ZEILE);
  blatt = b;
  hoch = b.y + 5;
  if (ansEnde === 'antwort' || !hoehe) {          // wächst mit der letzten Antwort und bleibt so bis zum nächsten Befehl
    const neu = Math.max(RUHE, hoch - (b.letzter ?? hoch) + 2);
    if (neu !== hoehe) { hoehe = neu; streck(); tafel.groesse($('konsole').clientWidth, $('konsole').clientHeight, g.punkt()); }
  }
  const leer = Math.round($('konsole').clientHeight / tafel.css) - hoch;
  if (leer > 0) {                                 // die Eingabezeile steht immer ganz unten
    for (const o of b.ops) { o.y += leer; o.y1 += leer; }
    for (const z of b.ziele) z.y += leer;
    hoch += leer;
  }
  unter = -1;
  g.legeZiele(b, $('koninhalt'), tafel.css, (nr, f) => { unter = nr; fokus = f; plane(); });
  $('koninhalt').style.height = Math.max(hoch * tafel.css, roll.clientHeight) + 'px';
  if (ansEnde) zuletzt = ansEnde;
  if (ansEnde) {                                  // passt die Antwort nicht ins Feld, beginnt die Anzeige an ihrem Anfang
    const anfang = (b.letzter - 2) * tafel.css, lang = roll.scrollHeight - roll.clientHeight;
    roll.scrollTop = ansEnde === 'antwort' && anfang < lang ? anfang : lang;
  }
  plane();
}
function plane() { if (!dran) { dran = true; requestAnimationFrame(male); } }
function male() {
  dran = false;
  if (!blatt) return;
  const dy = Math.round(roll.scrollTop / tafel.css);
  tafel.leeren();
  tafel.unter(blatt.ziele[unter], dy);
  tafel.rein(blatt.ops, dy);
  if (fokus) tafel.umrande(blatt.ziele[unter], dy);
  tafel.lauf(dy, hoch);
  tafel.zeigen();
}

eingabe.addEventListener('keydown', e => {
  const alt = ueber => { eingabe.value = ueber; eingabe.setSelectionRange(ueber.length, ueber.length); };
  if (e.isComposing) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (tut) return;
    const v = eingabe.value;
    eingabe.value = '';
    fuehreAus(v);
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    if (stelle === verlauf.length) entwurf = eingabe.value;
    stelle = Math.max(0, Math.min(verlauf.length, stelle + (e.key === 'ArrowUp' ? -1 : 1)));
    alt(verlauf[stelle] ?? entwurf);
  } else if (e.key === 'Tab' && !e.shiftKey && eingabe.value) { if (ergaenze()) e.preventDefault(); }
  else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); g.blaettere(e.key === 'PageDown' ? 1 : -1); }
  else if (e.key === 'Escape') {
    e.stopPropagation();
    if (wartet) { wartet = null; sag('Abgebrochen.', R.DIM); } else if (eingabe.value) eingabe.value = ''; else eingabe.blur();
  } else if (e.key.toLowerCase() === 'l' && e.ctrlKey) { e.preventDefault(); zeilen.length = 0; }
  else { blink = true; return; }
  blink = true;
  zeige(true);
});
for (const art of ['input', 'focus', 'blur', 'select']) eingabe.addEventListener(art, () => { blink = true; zeige(art === 'input'); });
document.addEventListener('selectionchange', () => { if (document.activeElement === eingabe) zeige(); });
roll.addEventListener('scroll', plane, { passive: true });
roll.addEventListener('click', e => { if (!e.target.closest('.ziel')) eingabe.focus({ preventScroll: true }); });
setInterval(() => {
  if (document.hidden || !(tut || document.activeElement === eingabe)) return;
  blink = !blink;
  const oben = roll.scrollTop;
  zeige();
  roll.scrollTop = oben;
}, 530);

return {
  // was die Wand selbst zeigen kann, für den Knopf „Menü“ in der Leiste
  menue: () => [{ name: 'Tabelle', sag: 'Was gerade zu sehen ist als Tabelle', tu: () => g.oeffneSeite(g.tabelleHier()) }, { name: 'Zeitstrahl', sag: 'Eine Roadmap als Zeitstrahl', tu: () => fuehreAus('zeitstrahl') }, { name: 'Code', tu: () => g.oeffneSeite({ w: 'code' }) }, { name: 'Agenten', tu: () => g.oeffneSeite({ w: 'agenten' }) },
    ...MENUE.filter(p => p.aql && (!p.admin || g.admin())).map(p => ({ name: p.name, tu: () => g.suche(p.aql, true, p.name) })),
    { name: 'Alle Punkte', sag: 'Alle Menüpunkte von Atlas in der Konsole zeigen', tu: () => fuehreAus('menü') }],
  fokus: () => eingabe.focus({ preventScroll: true }),
  farbe: f => { tafel.farbe(f); plane(); },
  groesse: punkt => {
    const messe = () => tafel.groesse($('konsole').clientWidth, $('konsole').clientHeight, punkt);
    messe(); streck(); messe();                   // erst die LED-Größe bestimmen, dann die Höhe in ganzen LEDs
    zeige(zuletzt);
  },
};
};
