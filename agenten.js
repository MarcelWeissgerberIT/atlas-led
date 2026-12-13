// Agenten in Atlas: was auf eine Freigabe wartet, Aufträge, Abläufe und die Agenten selbst.
// Verändert wird nur per Knopf mit Rückfrage: einen Auftrag freigeben oder ablehnen, einen Ablauf starten, einen Agenten sperren.
// app.js ruft window.baueAgenten(griff) auf, Seiten wie in code.js.
window.baueAgenten = g => {
'use strict';
const { R, F, stil, zellen, umbruch, gekuerzt, lese } = window.LED;
const FW = F.s.w, { kopf, ueber, wartet } = g.code;
const breit = b => Math.floor(b.breite / FW);
const zeileAus = (b, teile) => b.zeilen(b.x, umbruch(teile.filter(t => t && t[0]).flatMap(([s, r], i) => [...(i ? zellen(' · ', stil(R.DIM)) : []), ...zellen(String(s), stil(r ?? R.DIM))]), breit(b)));

// ------------------------------------------------------------------- Holen
const da = { agenten: null, vorschlaege: [], auftraege: null, freigaben: [], ablaeufe: null, stand: 0, fehler: {} }, bereiche = new Map();
let lauf = null;
function hole(frisch) {
  if (!frisch && da.stand && Date.now() - da.stand < 60000) return Promise.resolve(da);
  return lauf ||= (async () => {
    const teil = async (id, tool, nimm) => { try { nimm((await g.ruf(tool, {}, frisch)).p); delete da.fehler[id]; } catch (e) { da.fehler[id] = e; } g.neu(); };
    try {
      await Promise.all([
        teil('auftraege', 'atlas_my_agent_jobs', p => { da.auftraege = p.jobs || []; da.freigaben = p.approvals || []; }),
        teil('ablaeufe', 'atlas_flow_list', p => { da.ablaeufe = p.flows || []; }),
      ]);
      await teil('agenten', 'atlas_agent_list', p => { da.agenten = p.agents || []; da.vorschlaege = p.proposals || []; });
      da.stand = Date.now();
    } finally { lauf = null; }
    return da;
  })();
}
async function holeBereich(tenant) {
  bereiche.set(tenant, { laedt: true });
  g.neu();
  try { bereiche.set(tenant, { agenten: (await g.ruf('atlas_agent_list', { scope: 'tenant', tenant }, true)).p.agents || [] }); } catch (e) { bereiche.set(tenant, { fehler: e }); }
  g.neu();
}
const alle = () => [...(da.agenten || []), ...[...bereiche.values()].flatMap(x => x.agenten || [])];
const finde = id => alle().find(a => a.id === id);

// ------------------------------------------------------------------ Senden
// Öffnet ein Formular genau dort, wo geklickt wurde
function frage(t, bei, d) {
  if (t.form?.geaendert()) return t.form.frag('Hier ist noch ein Entwurf offen. Verwerfen?', [['Verwerfen', () => { t.form = null; frage(t, bei, d); }], ['Weiter schreiben', () => { t.form.frage = null; g.neu(); }]]);
  t.bei = bei; t.meldung = null;
  t.form = new g.Formular({ weg: () => { t.form = null; g.neu(); }, ...d });
  g.neu();
  if (t.form.felder.length) t.form.start(); else t.form.zeigeUnten();
}
async function sende(t, f, tool, ein, text) {
  f.laeuft = true;
  g.neu(); f.zeigeUnten();
  try {
    const p = await g.schicke(tool, ein);
    t.form = null;
    t.meldung = { t: typeof text === 'function' ? text(p) : text, r: R.GRUEN };
    g.sag(t.meldung.t);
    g.oben(); g.neu();
    return p;
  } catch (e) {
    f.laeuft = false;
    f.meldung = { t: g.warum(e), r: R.ROT };
    g.sag(f.meldung.t);
    g.neu(); f.zeigeUnten();
  } finally { da.stand = 0; hole(true); }          // danach immer nachsehen, wie es in Atlas wirklich steht
}
const meldung = (b, t) => { if (t.meldung) { g.absatz(b, t.meldung.t, t.meldung.r); b.y += 4; } };
const formular = (b, t, bei) => { if (t.form && t.bei === bei) { b.y += 3; t.form.baue(b); b.y += 3; return true; } };

function starte(t, f) {
  const schritte = f.entrySteps || [];
  if (!f.projects) g.holeProjekte();
  frage(t, 'ablauf-' + f.id, {
    titel: 'Ablauf starten', knopf: 'Starten', text: `${f.name}. Atlas legt dem ersten Agenten einen Auftrag in den Posteingang und sagt seinem Besitzer Bescheid.`,
    felder: [
      { id: 'auftrag', name: 'Auftrag', mehr: true, hinweis: 'Was soll passieren?' },
      { id: 'record', name: 'Record', hinweis: 'Nummer, zum Beispiel 1234', vorschlag: () => g.offene().map(x => [`#${x.ref}`, String(x.ref)]) },
      { id: 'projekt', name: 'Oder neuer Record im Projekt', hinweis: 'nur ohne Nummer', vorschlag: () => f.projects || g.projektWahl() },
      ...(schritte.length > 1 ? [{ id: 'schritt', name: 'Einstieg', wert: '', hinweis: 'bitte wählen', vorschlag: schritte.map(s => [s.agentName || s.id, s.id]) }] : []),
    ],
    senden(x) {
      const request = x.wert('auftrag'), roh = x.wert('record'), nr = +(/(\d{1,7})$/.exec(roh)?.[1] || 0), projekt = x.wert('projekt');
      if (!request) return x.fehlt('auftrag', 'Was soll der Agent tun?');
      if (request.length > 4000) return x.fehlt('auftrag', 'Höchstens 4.000 Zeichen.');
      if (roh && !nr) return x.fehlt('record', 'Hier gehört eine Nummer hin.');
      if (!nr && !projekt) return x.fehlt('record', 'Um welchen Record geht es? Oder unten ein Projekt nennen.');
      if (nr && projekt) return x.fehlt('projekt', 'Nur eins von beiden: Nummer oder Projekt.');
      if (schritte.length > 1 && !schritte.some(s => s.id === x.wert('schritt'))) return x.fehlt('schritt', 'Bitte einen Einstieg wählen.');
      return sende(t, x, 'atlas_flow_start', { flow: f.id, request, ...(nr ? { subject: nr } : { project: projekt }), ...(schritte.length > 1 && { step: x.wert('schritt') }) },
        p => `Gestartet: ${f.name}${p?.subject?.ref ? `, Record #${p.subject.ref}` : ''}${p?.agent?.owner ? `. Los geht es, sobald ${p.agent.owner} den Agenten in Claude startet` : ''}.`);
    },
  });
}
function entscheide(t, j, ja) {
  frage(t, 'freigabe-' + j.id, { titel: ja ? 'Auftrag freigeben' : 'Auftrag ablehnen', knopf: ja ? 'Freigeben' : 'Ablehnen',
    text: ja ? `${j.toAgent} bekommt den Auftrag zu #${j.subject?.ref}. Dein Name wird vermerkt.` : 'Der Auftrag wird gestrichen. Das lässt sich hier nicht zurücknehmen.',
    felder: [{ id: 'grund', name: 'Grund', hinweis: ja ? 'freiwillig' : 'Pflicht' }],
    senden(x) {
      if (!ja && !x.wert('grund')) return x.fehlt('grund', 'Ohne Grund nimmt Atlas das nicht an.');
      if (x.wert('grund').length > 500) return x.fehlt('grund', 'Höchstens 500 Zeichen.');
      return sende(t, x, 'atlas_agent_job_approve', { job: j.id, decision: ja ? 'approve' : 'reject', ...(x.wert('grund') && { reason: x.wert('grund') }) }, ja ? 'Freigegeben' : 'Abgelehnt');
    } });
}
function sperre(t, a, tenant, blocked) {
  frage(t, 'sperre-' + tenant, { titel: blocked ? `In ${tenant} sperren` : `In ${tenant} freischalten`, knopf: blocked ? 'Sperren' : 'Freischalten',
    text: blocked ? `${a.name} kommt ab der nächsten Anfrage nicht mehr an diesen Bereich. Andere Bereiche bleiben, wie sie sind. Den Grund sieht der Besitzer.` : `${a.name} darf in diesem Bereich wieder arbeiten.`,
    felder: blocked ? [{ id: 'grund', name: 'Grund', hinweis: 'Pflicht' }] : [],
    async senden(x) {
      if (blocked && !x.wert('grund')) return x.fehlt('grund', 'Der Besitzer soll sehen, warum.');
      if (blocked && x.wert('grund').length > 500) return x.fehlt('grund', 'Höchstens 500 Zeichen.');
      const p = await sende(t, x, 'atlas_agent_block', { id: a.id, tenant, blocked, ...(blocked && { reason: x.wert('grund') }) }, blocked ? `Gesperrt in ${tenant}` : `Freigeschaltet in ${tenant}`);
      if (p && bereiche.has(tenant)) holeBereich(tenant);
    } });
}

// -------------------------------------------------------------- Seite: Übersicht
const zustand = a => a.status === 'revoked' ? ['widerrufen', R.ROT] : (a.tenants || []).length && a.tenants.every(x => x.status !== 'active') ? ['gesperrt', R.ROT] : a.activeTokens === 0 ? ['ohne Token', R.ORANGE] : [a.status === 'active' ? 'aktiv' : a.status, R.GRUEN];
const benutzt = a => (a.tokens || []).map(x => x.lastUsedAt).filter(Boolean).sort().at(-1);
function agentzeile(b, a) {
  const y0 = b.y, [w, r] = zustand(a), n = breit(b);
  b.y += 3;
  b.wort(b.x + b.breite - w.length * FW, w, r);
  b.zeilen(b.x, gekuerzt(zellen(a.name || a.identity, stil(R.BOLD)), n - w.length - 2, 2));
  const wann = benutzt(a);
  b.zeilen(b.x, gekuerzt(zellen([a.identity, a.role, a.readOnly && 'liest nur', wann && 'zuletzt ' + g.tag(wann, true)].filter(Boolean).join(' · '), stil(R.DIM)), n, 2));
  if (a.description) b.zeilen(b.x, gekuerzt(zellen(a.description, stil(R.TEXT)), n, 2));
  b.ziele.push({ x: 0, y: y0, w: b.cols, h: b.y - y0, zeile: true, name: `Agent ${a.name}, ${w}`, tu: () => g.oeffne({ w: 'agent', id: a.id }), mitte: () => g.oeffne({ w: 'agent', id: a.id }, true) });
  b.linie(b.x, b.breite, R.DIM, 1, 3);
}
function auftragskopf(b, j) {
  const wort = { ready: ['wartet auf den Agenten', R.GELB], claimed: ['in Arbeit', R.CYAN] }[j.status], an = j.toAgent || j.agent?.name || j.agent?.identity;
  g.absatz(b, j.flow?.name || 'Ablauf', R.H3);
  zeileAus(b, [wort, [`von ${j.fromAgent || 'unbekannt'}`], [an && `an ${an}`], [j.toStep || j.step ? `Schritt ${j.toStep || j.step}` : ''], [j.outcome && ({ passed: 'bestanden', failed: 'nicht bestanden' }[j.outcome] || j.outcome), j.outcome === 'failed' ? R.ROT : R.GRUEN], [j.createdAt && `${g.tag(j.createdAt, true)} ${g.uhr(j.createdAt)}`]]);
  if (j.subject) g.zeile(b, { ...j.subject, updated: j.createdAt });
  for (const x of [j.request, j.note]) if (x?.text) {   // was freigegeben werden soll, steht immer ganz da, der Rest klappt per Klick auf
    const y0 = b.y, ganz = umbruch(zellen(x.text, stil(R.QUOTE)), breit(b) - 2), kurz = !j.toAgent && !x.auf && ganz.length > 6;
    b.y += 2;
    b.zeilen(b.x + 2 * FW, kurz ? ganz.slice(0, 5) : ganz);
    if (kurz) b.zeilen(b.x + 2 * FW, [zellen(`noch ${ganz.length - 5} Zeilen`, stil(R.LINK))]);
    if (kurz || x.auf) b.ziele.push({ x: 0, y: y0, w: b.cols, h: b.y - y0, zeile: true, name: kurz ? 'Ganzen Text zeigen' : 'Text einklappen', tu: () => { x.auf = !x.auf; g.neu(); } });
    b.feld(b.x + 1, y0 + 2, 2, b.y - y0 - 4, R.QUOTE);
    b.y += 2;
  }
}
const seiteAgenten = () => ({
  merk: { w: 'agenten' }, name: 'Agenten', rolle: R.MAGENTA, liste: true, alt: false,
  get adresse() { return g.admin() ? '/admin/agents' : '/me/agents'; },
  async lade(t, frisch) {
    await hole(frisch);
    const id = /^freigabe-(.*)/.exec(t.bei || '')?.[1];      // inzwischen anderswo entschieden
    if (t.form && !t.form.laeuft && id && !da.fehler.auftraege && !da.freigaben.some(j => j.id === id)) { t.form = null; t.meldung = { t: 'Dieser Auftrag wartet nicht mehr auf dich.', r: R.GELB }; g.neu(); }
  },
  baue(b, t) {
    const a = da.agenten, f = da.freigaben.length;
    kopf(b, 'Agenten', [[a && `${a.filter(x => x.status === 'active').length} aktiv`], [f && `${f} ${f === 1 ? 'Freigabe' : 'Freigaben'} offen`, R.GELB], [da.stand && 'Stand ' + g.uhr(da.stand)]]);
    g.knopfreihe(b, [
      { id: 'a-laeufe', name: 'Läufe', sag: 'Die letzten Läufe aller Agenten', tu: () => g.suche('kind = run', true, 'Agenten-Läufe') },
      { id: 'a-frisch', name: 'Auffrischen', tu: () => hole(true) },
    ]);
    meldung(b, t);
    b.kopfe.push({ y: b.y, stufe: 0, text: 'Freigaben', r: f ? R.GELB : undefined });
    const fehler = id => da.fehler[id] && (g.meldung(b, da.fehler[id], () => hole(true)), true);

    ueber(b, f ? `Wartet auf deine Freigabe (${f})` : 'Freigaben', f ? R.GELB : R.H2);
    if (!fehler('auftraege')) {
      if (!da.auftraege) wartet(b);
      else if (!f) g.absatz(b, 'Gerade wartet nichts auf dich.', R.DIM);
      for (const j of da.freigaben) {
        auftragskopf(b, j);
        if (!formular(b, t, 'freigabe-' + j.id)) { b.y += 3; g.knopfreihe(b, [{ id: 'ja-' + j.id, name: 'Freigeben', r: R.GRUEN, tu: () => entscheide(t, j, true) }, { id: 'nein-' + j.id, name: 'Ablehnen', tu: () => entscheide(t, j, false) }]); }
        b.linie(b.x, b.breite, R.DIM, 1, 3); b.y += 3;
      }
      if (da.auftraege?.length) {
        b.kopfe.push({ y: b.y + 8, stufe: 0, text: 'Aufträge' });
        ueber(b, `Aufträge deiner Agenten (${da.auftraege.length})`);
        for (const j of da.auftraege) { auftragskopf(b, j); b.y += 4; }
        g.absatz(b, 'Ein Agent arbeitet erst, wenn du ihn in deiner Claude-Sitzung startest.', R.DIM);
      }
    }
    b.kopfe.push({ y: b.y + 8, stufe: 0, text: 'Abläufe' });
    ueber(b, `Abläufe${da.ablaeufe ? ` (${da.ablaeufe.length})` : ''}`);
    if (!fehler('ablaeufe')) {
      if (!da.ablaeufe) wartet(b);
      else if (!da.ablaeufe.length) g.absatz(b, 'Es gibt keinen Ablauf, den du starten darfst.', R.DIM);
      for (const x of da.ablaeufe || []) {
        const los = x.entrySteps?.length;
        g.absatz(b, x.name, R.H3);
        zeileAus(b, [[x.workspace], [x.projects ? x.projects.join(', ') : 'alle Projekte'], los ? [`beginnt bei ${x.entrySteps.map(s => s.agentName || s.agent).join(' oder ')}`] : ['kein Einstieg, so nicht startbar', R.ORANGE]]);
        if (!formular(b, t, 'ablauf-' + x.id) && los) { b.y += 3; g.knopfreihe(b, [{ id: 'los-' + x.id, name: 'Starten', sag: `Ablauf starten: ${x.name}`, tu: () => starte(t, x) }]); }
        b.linie(b.x, b.breite, R.DIM, 1, 3); b.y += 3;
      }
    }
    b.kopfe.push({ y: b.y + 8, stufe: 0, text: 'Deine Agenten' });
    ueber(b, 'Deine Agenten');
    if (!fehler('agenten')) {
      if (!a) wartet(b);
      else {
        const weg = a.filter(x => x.status !== 'active');
        for (const x of a) if (x.status === 'active' || this.alt) agentzeile(b, x);
        if (!a.length) g.absatz(b, 'Du hast noch keinen Agenten.', R.DIM);
        if (weg.length) g.knopf(b, this.alt ? 'Widerrufene ausblenden' : `Widerrufene zeigen (${weg.length})`, () => { this.alt = !this.alt; g.neu(); });
        for (const v of da.vorschlaege) { b.y += 4; g.absatz(b, `Vorschlag: ${v.name || v.agent?.name || 'neuer Agent'}`, R.GELB); if (v.description || v.reason) g.absatz(b, v.description || v.reason); g.absatz(b, 'Annehmen geht in Atlas selbst.', R.DIM); }
      }
    }
    const admin = g.adminIn();
    if (!admin.length) return;
    b.kopfe.push({ y: b.y + 8, stufe: 0, text: 'Alle je Bereich' });
    ueber(b, 'Alle Agenten je Bereich');
    g.knopfreihe(b, admin.map(n => ({ id: 'bereich-' + n, name: n, an: this.bereich === n, klappt: true, tu: () => { this.bereich = this.bereich === n ? null : n; if (this.bereich && !bereiche.get(n)?.agenten) holeBereich(n); else g.neu(); } })));
    const x = this.bereich && bereiche.get(this.bereich);
    if (!x) return g.absatz(b, 'Als Admin siehst du hier auch die Agenten der anderen.', R.DIM);
    if (x.laedt) return wartet(b);
    if (x.fehler) return g.meldung(b, x.fehler, () => holeBereich(this.bereich));
    const nachPerson = new Map();
    for (const y of x.agenten) if (y.status === 'active' || this.alt) nachPerson.set(y.owner || 'ohne Besitzer', [...(nachPerson.get(y.owner || 'ohne Besitzer') || []), y]);
    for (const [person, liste] of [...nachPerson].sort((p, q) => p[0].localeCompare(q[0]))) { b.y += 5; g.absatz(b, `${person} (${liste.length})`, R.H3); b.linie(b.x, b.breite, R.H3, 1, 2); for (const y of liste) agentzeile(b, y); }
  },
});

// ------------------------------------------------------------- Seite: ein Agent
const seiteAgent = merk => ({
  merk, rolle: R.MAGENTA,
  get name() { return finde(merk.id)?.name || 'Agent'; },
  get adresse() { return g.admin() ? '/admin/agents' : '/me/agents'; },
  async lade() { if (!finde(merk.id)) await hole(); },
  baue(b, t) {
    const a = finde(merk.id), ueberschrift = s => { b.kopfe.push({ y: b.y + 8, stufe: 0, text: s.replace(/ \(.*/, '') }); ueber(b, s); };
    if (!a) {
      kopf(b, 'Agent', []);
      if (da.fehler.agenten) return g.meldung(b, da.fehler.agenten, () => hole(true));
      return da.agenten ? g.absatz(b, 'Diesen Agenten finde ich nicht unter deinen. Agenten anderer öffnest du über die Übersicht.', R.DIM) : wartet(b);
    }
    const [w, r] = zustand(a), id = String(a.identity || '').replace(/["\\]/g, '');
    kopf(b, a.name || id, [[w, r], [id], [a.role], [a.readOnly && 'liest nur'], [a.owner && 'gehört ' + a.owner], [a.createdAt && 'seit ' + g.tag(a.createdAt, true)]]);
    g.knopfreihe(b, [
      { id: 'a-laeufe', name: 'Läufe', sag: `Läufe von ${a.name}`, tu: () => g.suche(`kind = run AND createdBy = "${id}"`, true, `Läufe ${a.name}`) },
      { id: 'a-records', name: 'Records', sag: `Records von ${a.name}`, tu: () => g.suche(`createdBy = "${id}" AND kind NOT IN (run, run-event)`, true, `Von ${a.name}`) },
      { id: 'a-alle', name: 'Alle Agenten', tu: () => g.oeffne({ w: 'agenten' }) },
    ]);
    meldung(b, t);
    if (a.description) { g.absatz(b, a.description); b.y += 4; }
    ueberschrift(`Bereiche (${(a.tenants || []).length})`);
    const admin = a.status === 'active' ? g.adminIn() : [];
    for (const x of a.tenants || []) {
      const ok = x.status === 'active';
      zeileAus(b, [[x.tenantSlug, R.TEXT], [ok ? 'aktiv' : 'gesperrt', ok ? R.GRUEN : R.ROT], [!ok && x.blockedBy && `von ${x.blockedBy}`], [!ok && x.blockReason]]);
      if (!formular(b, t, 'sperre-' + x.tenantSlug) && admin.includes(x.tenantSlug)) { b.y += 2; g.knopfreihe(b, [{ id: 'sp-' + x.tenantSlug, name: ok ? 'Sperren' : 'Freischalten', sag: `${a.name} in ${x.tenantSlug} ${ok ? 'sperren' : 'freischalten'}`, tu: () => sperre(t, a, x.tenantSlug, ok) }]); }
    }
    g.absatz(b, a.projects?.length ? `Nur in den Projekten ${a.projects.join(', ')}.` : 'In allen Projekten dieser Bereiche.', R.DIM);
    ueberschrift(a.tools ? `Werkzeuge (${a.tools.length})` : 'Werkzeuge');
    g.absatz(b, a.tools ? a.tools.map(x => x.replace(/^atlas_/, '')).join(', ') : 'Alle, keine Einschränkung.');
    if (a.tokens?.length) {
      ueberschrift(`Token (${a.activeTokens ?? 0} gültig)`);
      for (const x of a.tokens) {
        const aus = x.revokedAt ? ['widerrufen', R.DIM] : new Date(x.expiresAt) < Date.now() ? ['abgelaufen', R.ORANGE] : ['gültig bis ' + g.tag(x.expiresAt, true), R.GRUEN];
        if (x.revokedAt && !this.alt) continue;
        g.absatz(b, x.label || 'Token');
        zeileAus(b, [aus, [x.lastUsedAt ? `zuletzt ${g.tag(x.lastUsedAt, true)} ${g.uhr(x.lastUsedAt)}` : 'nie benutzt'], [x.lastClient]]);
        b.y += 3;
      }
      const n = a.tokens.filter(x => x.revokedAt).length;
      if (n) g.knopf(b, this.alt ? 'Widerrufene ausblenden' : `Widerrufene zeigen (${n})`, () => { this.alt = !this.alt; g.neu(); });
    }
    if (a.systemPrompt) { ueberschrift('Anweisung'); b.gliedern = true; b.bloecke(lese(a.systemPrompt)); b.gliedern = false; }
  },
  vorlesen() { return finde(merk.id)?.systemPrompt || ''; },
});

return {
  seiten: { agenten: [seiteAgenten, () => 'agenten'], agent: [seiteAgent, m => 'agent-' + m.id.slice(0, 8)] },
  hole, alle, starte, daten: da,
};
};
