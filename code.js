// Code aus den Repositories, die Atlas importiert hat: Übersicht, Ordner, Dateien, Suche, Stände und Änderungen. Hier wird nur gelesen.
// app.js ruft window.baueCode(griff) auf. Jede Seite ist ein Objekt { merk, name, rolle, baue(b, t), lade(t) } in einem eigenen Tab.
window.baueCode = g => {
'use strict';
const { R, F, stil, zellen, umbruch, gekuerzt, sauber, lese, inline } = window.LED;
const FW = F.s.w, BLOCK = 2000;                   // mehr Zeilen liefert Atlas nicht auf einmal
const kurz = c => String(c || '').slice(0, 7);
const datei = p => p.split('/').pop();
const groesse = n => n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB` : `${(n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
const quer = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };

// -------------------------------------------------------------------- Holen
let repos = null, reposAb = 0, reposLauf = null;
async function holeRepos(frisch) {
  if (repos && !frisch && Date.now() - reposAb < 300000) return repos;
  return reposLauf ||= (async () => {
    try {
      const aus = [];
      for (let offset = 0; offset !== null;) {
        const { p } = await g.ruf('atlas_code_repos', offset ? { offset } : {}, frisch);
        aus.push(...(p.items || []));
        offset = p.next ?? null;
      }
      reposAb = Date.now();
      return (repos = aus);
    } finally { reposLauf = null; }
  })();
}
async function holeRepo(id) {
  const r = (await holeRepos()).find(x => x.id === id);
  if (!r) throw { code: 'tool_error', message: 'Dieses Repository gibt es nicht, oder du darfst es nicht lesen.' };
  return r;
}
const staende = new Map();
async function holeStaende(repo) {
  if (!staende.has(repo)) {
    const aus = [];
    for (let offset = 0; offset !== null && aus.length < 200;) {
      const { p } = await g.ruf('atlas_code_versions', { repo, ...(offset && { offset }) });
      aus.push(...(p.items || []));
      offset = p.next ?? null;
    }
    staende.set(repo, aus);
  }
  return staende.get(repo);
}
// Ein Stand ändert sich nie mehr: Seine Dateiliste wird einmal geladen, Seite für Seite, und bleibt im Speicher.
const listen = new Map();
// Scheitert das, bleibt der Fehler stehen, bis jemand es ausdrücklich nochmal will. Sonst fragte jeder Neuaufbau der Wand wieder an.
function holeDateien(repo, snapshot, nochmal) {
  let l = listen.get(snapshot);
  if (l && !(nochmal && l.fehler)) return l;
  l = { items: [], laedt: true };
  listen.set(snapshot, l);
  l.fertig = (async () => {
    try {
      for (let offset = 0; offset !== null;) {
        const { p } = await g.ruf('atlas_code_files', { repo, snapshot, ...(offset && { offset }) });
        l.items.push(...(p.items || []));
        offset = p.next ?? null;
        g.neu();
      }
    } catch (e) { l.fehler = e; }
    l.laedt = false;
    g.neu();
  })();
  return l;
}

// ----------------------------------------------------------- Farben im Code
const WORTE = new Set(('abstract and as async await base bool boolean break byte case catch char class const continue decimal def default defer del delete do double elif else enum export extends extern false final finally fixed float fn for foreach from func function get global go if impl implements import in init int interface internal is lambda let lock long match mod module mut namespace new nil none None not null nonlocal object operator or out override package params partial pass private protected pub public raise readonly record ref return sealed self select set short sizeof static string struct super switch template this throw trait true True False try type typeof uint undefined union unsafe use using val var virtual void volatile where while with yield').split(' '));
const SQLWORTE = /^(select|from|where|insert|into|values|update|set|delete|create|table|alter|add|column|drop|index|unique|primary|key|foreign|references|not|null|default|and|or|join|left|right|inner|on|group|order|by|limit|as|if|exists|constraint|begin|commit|cascade)$/i;
const ZEICHENKETTE = '"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?', REST = '|\\b(?<n>\\d[\\w.]*)|(?<w>[A-Za-z_$][\\w$]*)';
const MUSTER = {
  c: new RegExp(`(?<k>//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))|(?<z>${ZEICHENKETTE}|\`(?:\\\\[\\s\\S]|[^\`\\\\])*\`?)${REST}`, 'g'),
  raute: new RegExp(`(?<k>(?<![^\\s])#[^\\n]*)|(?<z>"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|${ZEICHENKETTE})${REST}`, 'g'),
  sql: new RegExp(`(?<k>--[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))|(?<z>'(?:''|[^'])*'?)${REST}`, 'g'),
  xml: /(?<k><!--[\s\S]*?(?:-->|$))|(?<z>"[^"\n]*"|'[^'\n]*'(?=[\s/>]))|(?<w><\/?[\w:.-]+)|\b(?<a>[\w:.-]+)(?==["'])/g,
  md: /(?<k>^\s{0,3}>[^\n]*)|(?<h>^#{1,6}\s[^\n]*)|(?<z>`[^`\n]+`)/gm,
};
const ENDUNG = [[/\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|cs|java|kt|kts|go|rs|c|h|cc|cpp|hpp|swift|php|css|scss|less|json|jsonc|proto|gradle|dart|scala)$/i, 'c'],
  [/\.(py|rb|sh|bash|zsh|ya?ml|toml|ps1|psm1|conf|ini|env|tf|r|pl|make|mk|dockerignore|gitignore|editorconfig)$|(^|\/)(Dockerfile|Makefile|Caddyfile|Gemfile)[^/]*$/i, 'raute'],
  [/\.(xml|html?|props|targets|csproj|vbproj|sln[xf]?|resx|xaml|svg|vue|svelte|razor|cshtml|config|nuspec|wxs)$/i, 'xml'], [/\.sql$/i, 'sql'], [/\.(md|mdx|markdown)$/i, 'md']];
const familie = pfad => ENDUNG.find(([m]) => m.test(pfad))?.[1];
const FARBE = { k: R.DIM, z: R.CODE, n: R.ORANGE, h: R.H2, a: R.H2 };
// Quelltext → je Zeile eine Liste farbiger Zellen
function faerbe(text, pfad) {
  const fam = familie(pfad), zeilen = [[]];
  const rein = (s, r) => s.split('\n').forEach((teil, i) => {
    if (i) zeilen.push([]);
    const ziel = zeilen[zeilen.length - 1];
    if (teil) for (const z of zellen(teil.replace(/\r$/, ''), stil(r))) if (z[0] !== '\n') ziel.push(z);
  });
  let pos = 0;
  if (fam) for (const m of text.matchAll(MUSTER[fam])) {
    const q = m.groups;
    let r = null;
    if (q.w === undefined) r = FARBE[Object.keys(FARBE).find(k => q[k] !== undefined)];
    else if (fam === 'xml') r = R.CYAN;
    else if (fam === 'sql' ? SQLWORTE.test(q.w) : WORTE.has(q.w)) r = R.MAGENTA;
    else if (text[m.index + q.w.length] === '(') r = R.CYAN;
    if (r === null) continue;
    rein(text.slice(pos, m.index), R.TEXT);
    rein(m[0], r);
    pos = m.index + m[0].length;
  }
  rein(text.slice(pos), R.TEXT);
  return zeilen;
}
// Was in die Outline gehört: Klassen, Funktionen, Methoden, in Markdown die Überschriften
const MARKEN = [
  /^(?<ein>\s*)(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|enum|type)\s+(?<n>[\w$]+)/,
  /^(?<ein>)(?:export\s+)?(?:const|let|var)\s+(?<n>[\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|[\w$]+\s*=>|function\b|class\b)/,
  /^(?<ein>\s*)(?:(?:public|private|protected|internal|static|sealed|abstract|partial|readonly|final|data|open)\s+)*(?:class|interface|record|struct|enum|trait|object)\s+(?<n>\w+)/,
  /^(?<ein>\s+)(?:(?:public|private|protected|internal|static|virtual|override|async|abstract|sealed|final|extern|new)\s+)+(?:[\w<>\[\],.?]+\s+)*(?<n>\w+)\s*(?:<[\w, ]+>)?\(/,
  /^(?<ein>\s*)(?:async\s+)?(?:def|class)\s+(?<n>\w+)/, /^(?<ein>\s*)(?:pub(?:\([\w]+\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl|mod)\s+(?<n>\w+)/, /^(?<ein>)func\s+(?:\([^)]*\)\s*)?(?<n>\w+)/,
  /^(?<ein>)create\s+(?:or\s+replace\s+)?(?:table|view|function|index|type)\s+(?:if\s+not\s+exists\s+)?(?<n>[\w".]+)/i,
];
function marken(text, pfad, von) {
  const fam = familie(pfad), aus = [];
  if (!fam || fam === 'xml' || /\.(json|css|scss|less|ya?ml|toml)$/i.test(pfad)) return aus;
  let code = false;
  text.split('\n').forEach((z, i) => {
    if (aus.length >= 300 || z.length > 400) return;
    if (fam === 'md') {
      if (/^\s*(```|~~~)/.test(z)) code = !code;
      const m = !code && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(z);
      if (m) aus.push({ zeile: von + i, stufe: m[1].length, text: m[2].replace(/[*_`]/g, '') });
      return;
    }
    for (const re of MARKEN) {
      const m = re.exec(z);
      if (m && !WORTE.has(m.groups.n)) { aus.push({ zeile: von + i, stufe: m.groups.ein ? 2 : 1, text: m.groups.n }); break; }
    }
  });
  return aus;
}

// ------------------------------------------------------------------ Bausteine
const kopf = (b, titel, stuecke) => {
  const gross = b.breite >= 300 && titel.length <= 60;
  g.absatz(b, titel, R.H1, gross ? 'l' : b.breite >= 170 ? 'm' : 's');
  b.y += 2;
  const st = stuecke.filter(s => s && s[0]);
  if (st.length) b.zeilen(b.x, umbruch(st.flatMap(([s, r], k) => [...(k ? zellen(' · ', stil(R.DIM)) : []), ...zellen(String(s), stil(r ?? R.DIM)).map(z => z[0] === ' ' ? [' ', z[1]] : z)]), Math.floor(b.breite / FW)));
  b.linie(b.x, b.breite, R.ACCENT, 2);
  b.y += 6;
};
const wartet = b => { b.warten ||= b.y + 8; b.y += 34; };      // das oberste Lauflicht zählt
// Eine anklickbare Zeile: links der Name, rechts eine Angabe
function reihe(b, text, rolle, rechts, tu, { vor = '', vorRolle = R.DIM, sag, zeilen = 2 } = {}) {
  const n = Math.floor(b.breite / FW), y0 = b.y, platz = n - vor.length - (rechts ? rechts.length + 2 : 0);
  b.y += 2;
  if (vor) b.wort(b.x, vor, vorRolle);
  if (rechts) b.wort(b.x + b.breite - rechts.length * FW, rechts, R.DIM);
  b.zeilen(b.x + vor.length * FW, gekuerzt(Array.isArray(text) ? text : zellen(text, stil(rolle)), Math.max(8, platz), zeilen));
  b.y += 1;
  if (tu) b.ziele.push({ x: 0, y: y0, w: b.cols, h: b.y - y0, zeile: true, name: sag || [Array.isArray(text) ? text.map(z => z[0]).join('') : text, rechts].filter(Boolean).join(', '), tu });
}
const ueber = (b, s, r = R.H2) => { b.y += 8; g.absatz(b, s, r, 'm'); b.linie(b.x, b.breite, r, 1, 2); b.y += 3; };

// ------------------------------------------------------------- Seite: Übersicht
const uebersicht = () => ({
  merk: { w: 'code' }, name: 'Code', rolle: R.CODE, adresse: '/repository-sources', liste: true,
  async lade(t, frisch) {
    try { await holeRepos(frisch); t.fehler = null; } catch (e) { t.fehler = e; }
    g.neu();
  },
  baue(b, t) {
    kopf(b, 'Code', [[repos && `${repos.length} Repositories in Atlas`], [repos && 'nur zum Lesen']]);
    if (t.fehler) return g.meldung(b, t.fehler, () => { t.fehler = null; g.neu(); this.lade(t, true); });
    if (!repos) return wartet(b);
    if (!repos.length) return g.absatz(b, 'Kein Repository, das du lesen darfst.', R.DIM);
    for (const r of [...repos].sort((a, c) => String(c.newest?.readyAt || '').localeCompare(a.newest?.readyAt || ''))) {
      const y0 = b.y;
      b.y += 3;
      const wann = r.newest ? g.tag(r.newest.readyAt, true) : 'noch leer';
      b.wort(b.x + b.breite - wann.length * FW, wann, R.DIM);
      b.zeilen(b.x, gekuerzt(zellen(r.name, stil(r.newest ? R.CODE : R.DIM)), Math.floor(b.breite / FW) - wann.length - 2, 2));
      b.zeilen(b.x, gekuerzt(zellen([r.tenant, r.branch, r.newest && kurz(r.newest.commit)].filter(Boolean).join(' · '), stil(R.DIM)), Math.floor(b.breite / FW), 2));
      b.y += 1;
      if (r.newest) b.ziele.push({ x: 0, y: y0, w: b.cols, h: b.y - y0, zeile: true, name: `Repository ${r.name}, Stand ${wann}`, tu: () => g.oeffne({ w: 'repo', repo: r.id }), mitte: () => g.oeffne({ w: 'repo', repo: r.id }, true) });
      b.linie(b.x, b.breite, R.DIM, 1, 3);
    }
  },
});

// ------------------------------------------------------------- Seite: Repository
// sicht: baum, staende, aenderungen, entwuerfe. Eine Suche liegt darüber, solange ihr Formular offen ist.
const repository = merk => ({
  merk, rolle: R.CODE, adresse: '/repository-sources', liste: true, sicht: 'baum', pfad: '', r: null, stand: null,
  get name() { return this.r?.name || repos?.find(x => x.id === merk.repo)?.name || 'Code'; },
  async lade(t) {
    if (this.r) return;
    try {
      this.r = await holeRepo(merk.repo);
      this.stand = this.r.newest;
      if (this.stand) holeDateien(merk.repo, this.stand.id);
      t.fehler = null;
    } catch (e) { t.fehler = e; }
    g.neu();
  },
  get dateien() { return this.stand ? holeDateien(merk.repo, this.stand.id) : { items: [] }; },
  geh(pfad) { this.sicht = 'baum'; this.pfad = pfad; g.oben(); g.neu(true); },
  hoch(t) {                                       // Esc: erst Suche zu, dann eine Ebene höher, dann zurück zum vorigen Tab
    if (t.form) { t.form = null; this.treffer = null; } else if (this.sicht !== 'baum') this.sicht = 'baum'; else if (this.pfad) this.pfad = this.pfad.replace(/[^/]*\/$/, ''); else return false;
    g.oben(); g.neu(true);
    return true;
  },
  zeige(sicht) { this.sicht = this.sicht === sicht ? 'baum' : sicht; if (this.treffer) { this.treffer = null; g.tab(this).form = null; } g.neu(true); },
  oeffne(pfad, zeile, bis, hinten) { g.oeffne({ w: 'datei', repo: merk.repo, stand: this.stand.id, pfad, ...(zeile && { zeile, bis: bis || zeile }) }, hinten); },
  suchform(t, wort = '', start = true) {
    if (t.form) { t.form = null; this.treffer = null; return g.neu(true); }
    t.form = new g.Formular({ titel: 'Im Code suchen', knopf: 'Suchen', abbruch: 'Schließen', enter: true, fluechtig: true,
      felder: [{ id: 'wort', name: 'Wort', wert: wort, hinweis: 'genau dieser Text, Groß und Klein egal' }, { id: 'ort', name: 'Nur in', wert: this.pfad, hinweis: 'ganzes Repository' }],
      weg: () => { t.form = null; this.treffer = null; g.neu(true); },
      senden: f => f.wert('wort') ? this.suche(f.wert('wort'), f.wert('ort')) : f.fehlt('wort', 'Wonach?') });
    g.neu();
    if (start) t.form.start('wort');
  },
  // Dateinamen kommen aus der geladenen Liste, der Text aus der Suche von Atlas
  async suche(wort, ort = '', weiter) {
    const alt = weiter && this.treffer, s = this.treffer = alt || { wort, ort, hits: [], next: 0 };
    s.laedt = true; s.fehler = null;
    g.neu();
    try {
      const { p } = await g.ruf('atlas_code_search', { repo: merk.repo, snapshot: this.stand.id, query: wort.slice(0, 200), ...(ort && { prefix: ort }), ...(s.next && { offset: s.next }) });
      s.hits.push(...(p.hits || []));
      s.next = p.next ?? null;
    } catch (e) { s.fehler = e; }
    s.laedt = false;
    if (this.treffer === s) { g.neu(!alt); if (!alt && g.vorn(this)) g.rolle(s.y - 4); }      // gleich zu den Treffern, das Formular steht darüber
    g.sag(s.fehler ? 'Suche fehlgeschlagen' : `${s.hits.length}${s.next ? ' oder mehr' : ''} Treffer für ${wort}`);
    return s;
  },
  namen(wort, ort = '') { const w = wort.toLowerCase(); return this.dateien.items.filter(f => f.path.startsWith(ort) && f.path.toLowerCase().includes(w)).sort((a, c) => !datei(a.path).toLowerCase().includes(w) - !datei(c.path).toLowerCase().includes(w) || a.path.length - c.path.length); },
  async aendere(von, bis) {
    const a = this.aenderung = { von, bis, items: [], laedt: true };
    this.sicht = 'aenderungen';
    g.oben(); g.neu(true);
    try {
      for (let offset = 0; offset !== null;) {
        const { p } = await g.ruf('atlas_code_compare', { repo: merk.repo, from: von.id, to: bis.id, ...(offset && { offset }) });
        a.items.push(...(p.items || []));
        offset = p.next ?? null;
      }
    } catch (e) { a.fehler = e; }
    a.laedt = false;
    g.neu();
    return a;
  },
  async mehr(was, hole) {                         // Stände und Entwürfe erst holen, wenn jemand sie sehen will
    this.zeige(was);
    if (this.sicht !== was || (this[was] && !this[was].fehler)) return;
    this[was] = { laedt: true };
    g.neu();
    try { this[was] = { items: await hole() }; } catch (e) { this[was] = { fehler: e }; }
    g.neu();
  },
  zeigeStaende() { return this.mehr('staende', () => holeStaende(merk.repo)); },
  zeigeEntwuerfe() { return this.mehr('entwuerfe', async () => (await g.ruf('atlas_code_drafts', { repo: merk.repo })).p.items || []); },

  baue(b, t) {
    const { r, stand } = this;
    kopf(b, this.name, r ? [[stand && 'Stand ' + g.tag(stand.readyAt, true)], [stand && stand.id !== r.newest?.id && 'nicht der neueste', R.ORANGE], [stand?.branch || r.branch], [stand && kurz(stand.commit)],
      [!this.dateien.laedt && !this.dateien.fehler && `${g.zahl(this.dateien.items.length)} Dateien`], [r.tenant], [r.modelProcessing === false && 'nicht für Sprachmodelle', R.ORANGE]] : []);
    if (t.fehler) return g.meldung(b, t.fehler, () => { t.fehler = null; g.neu(); this.lade(t); });
    if (!r) return wartet(b);
    if (!stand) return g.absatz(b, 'Für dieses Repository ist noch kein Stand importiert.', R.DIM);
    g.knopfreihe(b, [
      { id: 'c-suche', name: 'Suchen', an: !!t.form, klappt: true, tu: () => this.suchform(t) },
      { id: 'c-staende', name: 'Stände', an: this.sicht === 'staende' || this.sicht === 'aenderungen', klappt: true, tu: () => { if (this.sicht === 'aenderungen') this.sicht = 'baum'; this.zeigeStaende(); } },
      { id: 'c-entwuerfe', name: 'Entwürfe', sag: 'Anforderungen, die Agenten aus dem Code abgeleitet haben', an: this.sicht === 'entwuerfe', klappt: true, tu: () => this.zeigeEntwuerfe() },
      ...(r.projects || []).slice(0, 3).map(p => ({ id: 'c-p-' + p, name: 'Projekt ' + p, sag: `Records im Projekt ${p}`, tu: () => g.suche(`project = ${p}`, true, p) })),
    ]);
    if (t.form) { t.form.baue(b); if (!this.treffer) { b.linie(b.x, b.breite, R.DIM, 1, 3); b.y += 4; } }
    if (this.treffer) return this.baueTreffer(b);
    if (this.sicht === 'staende') return this.baueStaende(b);
    if (this.sicht === 'aenderungen') return this.baueAenderungen(b);
    if (this.sicht === 'entwuerfe') return this.baueEntwuerfe(b);
    this.baueBaum(b);
  },
  baueBaum(b) {
    const l = this.dateien, { pfad } = this, ordner = new Map(), hier = [];
    let x = b.x;                                  // der Weg hierher, jede Stufe anklickbar
    for (const [i, teil] of ['', ...pfad.split('/').filter(Boolean)].entries()) {
      const ziel = pfad.split('/').slice(0, i).map(s => s + '/').join(''), name = i ? teil : this.name, letzter = ziel === pfad, w = name.length * FW;
      if (x > b.x && x + w > b.x + b.breite) { x = b.x; b.y += 16; }
      b.wort(x, name, letzter ? R.H2 : R.LINK);
      if (!letzter) b.ziele.push({ id: 'weg-' + i, x: x - 2, y: b.y - 2, w: w + 4, h: 17, name: `Ordner ${name}`, tu: () => this.geh(ziel) });
      x += w + 2;
      if (!letzter) { b.wort(x + 1, '/', R.DIM); x += FW + 4; }
    }
    b.y += 17;
    b.linie(b.x, b.breite, R.H2, 1, 2);
    b.y += 2;
    for (const f of l.items) {
      if (!f.path.startsWith(pfad)) continue;
      const rest = f.path.slice(pfad.length), k = rest.indexOf('/');
      if (k < 0) hier.push(f); else { const o = rest.slice(0, k); ordner.set(o, (ordner.get(o) || 0) + 1); }
    }
    if (pfad) reihe(b, '..', R.LINK, '', () => this.geh(pfad.replace(/[^/]*\/$/, '')), { sag: 'Eine Ebene höher' });
    for (const [o, n] of ordner) {
      const z = [...zellen(o, stil(R.H3)), ...zellen('/', stil(R.DIM))];
      const viele = n === 1 ? '1 Datei' : `${g.zahl(n)} Dateien`;
      reihe(b, z, null, viele, () => this.geh(`${pfad}${o}/`), { sag: `Ordner ${o}, ${viele}` });
    }
    for (const f of hier) {
      reihe(b, datei(f.path), R.TEXT, groesse(f.bytes || 0), () => this.oeffne(f.path));
      b.ziele.at(-1).mitte = () => this.oeffne(f.path, 0, 0, true);
    }
    if (l.laedt) { b.y += 4; g.absatz(b, l.items.length ? `${g.zahl(l.items.length)} Dateien geladen, es kommen noch mehr.` : '', R.DIM); wartet(b); }
    else if (l.fehler) g.meldung(b, l.fehler, () => { holeDateien(merk.repo, this.stand.id, true); g.neu(); });
    else if (!ordner.size && !hier.length) g.absatz(b, 'Hier liegt nichts.', R.DIM);
  },
  baueTreffer(b) {
    const s = this.treffer;
    s.y = b.y;
    const w = s.wort.toLowerCase(), namen = this.namen(s.wort, s.ort), n = Math.floor(b.breite / FW);
    if (namen.length) {
      ueber(b, `Dateien (${g.zahl(namen.length)})`);
      for (const f of namen.slice(0, 12)) reihe(b, f.path, R.TEXT, '', () => this.oeffne(f.path));
      if (namen.length > 12) g.absatz(b, `${g.zahl(namen.length - 12)} weitere. Ein längeres Wort grenzt ein.`, R.DIM);
    }
    if (s.hits.length) ueber(b, `Im Text (${g.zahl(s.hits.length)}${s.next ? ', es gibt mehr' : ''})`);
    let vor = '';
    for (const h of s.hits) {
      if (h.path !== vor) { b.y += vor ? 5 : 0; vor = h.path; reihe(b, h.path, R.H3, '', () => this.oeffne(h.path)); }
      const links = String(h.line).padStart(5) + ' ', text = sauber(h.text.trim()).replace(/\n/g, ' '), i = text.toLowerCase().indexOf(w), ab = Math.max(0, i - Math.max(0, n * 2 - links.length * 2 - w.length >> 1));
      const teil = (ab ? '…' : '') + text.slice(ab), k = teil.toLowerCase().indexOf(w);
      reihe(b, k < 0 ? zellen(teil, stil(R.TEXT)) : [...zellen(teil.slice(0, k), stil(R.TEXT)), ...zellen(teil.slice(k, k + w.length), stil(R.H2)), ...zellen(teil.slice(k + w.length), stil(R.TEXT))], null, '',
        () => this.oeffne(h.path, h.line), { vor: links, sag: `${datei(h.path)}, Zeile ${h.line}: ${text.slice(0, 120)}` });
    }
    if (s.laedt) return wartet(b);
    if (s.fehler) return g.meldung(b, s.fehler, () => this.suche(s.wort, s.ort, true));
    if (!s.hits.length) { b.y += 6; g.absatz(b, namen.length ? 'Im Text kommt das Wort nicht vor.' : 'Nichts gefunden.', R.DIM); }
    if (s.next) { b.y += 4; g.knopf(b, 'Mehr Treffer', () => this.suche(s.wort, s.ort, true)); }
  },
  baueStaende(b) {
    const s = this.staende;
    ueber(b, 'Importierte Stände');
    if (!s || s.laedt) return wartet(b);
    if (s.fehler) return g.meldung(b, s.fehler, () => { this.sicht = 'baum'; this.zeigeStaende(); });
    s.items.forEach((v, i) => {
      const davor = s.items[i + 1], da = v.id === this.stand.id;
      b.y += 2;
      b.zeilen(b.x, umbruch([...zellen(`${g.tag(v.readyAt, true)} ${g.uhr(v.readyAt)}`, stil(da ? R.GRUEN : R.TEXT)), ...zellen(` · ${kurz(v.commit)} · ${v.branch} · ${g.zahl(v.fileCount)} Dateien`, stil(R.DIM))], Math.floor(b.breite / FW)));
      b.y += 1;
      g.knopfreihe(b, [
        { id: 'st-' + i, name: da ? 'Wird gezeigt' : 'Zeigen', an: da, r: R.GRUEN, sag: `Stand vom ${g.tag(v.readyAt, true)} zeigen`, tu: () => { this.stand = v; this.sicht = 'baum'; this.treffer = null; holeDateien(merk.repo, v.id); g.oben(); g.neu(true); } },
        davor && { id: 'ae-' + i, name: 'Was ist neu?', sag: `Änderungen gegenüber dem ${g.tag(davor.readyAt, true)}`, tu: () => this.aendere(davor, v) },
      ]);
      b.linie(b.x, b.breite, R.DIM, 1, 3);
    });
    if (s.items.length < 2) g.absatz(b, 'Es gibt erst einen Stand, also noch nichts zum Vergleichen.', R.DIM);
  },
  baueAenderungen(b) {
    const a = this.aenderung, ART = { added: ['+', R.GRUEN, 'neu'], modified: ['~', R.GELB, 'geändert'], removed: ['-', R.ROT, 'entfernt'], excluded: ['x', R.DIM, 'ausgeschlossen'] };
    ueber(b, `Änderungen vom ${g.tag(a.von.readyAt)} zum ${g.tag(a.bis.readyAt)}`);
    if (a.fehler) return g.meldung(b, a.fehler, () => this.aendere(a.von, a.bis));
    const zahlen = Object.entries(ART).map(([k, [, r, n]]) => [a.items.filter(f => f.change === k).length, r, n]).filter(x => x[0]);
    b.zeilen(b.x, umbruch(zahlen.flatMap(([z, r, n], i) => [...(i ? zellen(' · ', stil(R.DIM)) : []), ...zellen(`${g.zahl(z)} ${n}`, stil(r))]), Math.floor(b.breite / FW)));
    b.y += 2;
    for (const f of a.items) {
      const [z, r] = ART[f.change] || ['?', R.DIM], k = f.path.lastIndexOf('/') + 1;
      reihe(b, [...zellen(f.path.slice(0, k), stil(R.DIM)), ...zellen(f.path.slice(k), stil(R.TEXT))], null, '', f.change === 'excluded' ? null : () => g.oeffne({ w: 'diff', repo: merk.repo, von: a.von.id, bis: a.bis.id, pfad: f.path, art: f.change }), { vor: z + ' ', vorRolle: r, zeilen: 3, sag: `${f.path}, ${ART[f.change]?.[2] || f.change}` });
    }
    if (a.laedt) wartet(b); else if (!a.items.length) g.absatz(b, 'Beide Stände sind gleich.', R.DIM);
  },
  baueEntwuerfe(b) {
    const s = this.entwuerfe, WORT = { open: ['offen', R.GELB], accepted: ['angenommen', R.GRUEN], rejected: ['abgelehnt', R.ROT] };
    ueber(b, 'Entwürfe aus dem Code');
    if (!s || s.laedt) return wartet(b);
    if (s.fehler) return g.meldung(b, s.fehler, () => { this.sicht = 'baum'; this.zeigeEntwuerfe(); });
    if (!s.items.length) return g.absatz(b, 'Noch hat kein Agent hier eine Anforderung vorgeschlagen.', R.DIM);
    s.items.forEach((d, i) => {
      const [w, r] = WORT[d.status] || [d.status, R.DIM];
      reihe(b, d.title || 'Ohne Titel', R.BOLD, '', () => { d.auf = !d.auf; g.neu(); }, { zeilen: 4 });
      b.zeilen(b.x, umbruch([...zellen(w, stil(r)), ...zellen(` · ${d.proposedBy || 'unbekannt'} · ${g.tag(d.createdAt, true)}`, stil(R.DIM)), ...(d.reviewNeeded ? zellen(' · Code hat sich geändert, neu prüfen', stil(R.ORANGE)) : [])], Math.floor(b.breite / FW)));
      const refs = [d.feature?.ref && `Feature /r/${d.feature.ref}`, (d.review?.requirement?.ref || d.requirement?.ref) && `Anforderung /r/${d.review?.requirement?.ref || d.requirement.ref}`].filter(Boolean).join(' · ');
      if (refs) b.zeilen(b.x, umbruch(inline(refs, stil(R.DIM)), Math.floor(b.breite / FW)));
      if (d.auf) { b.y += 5; b.bloecke(lese(d.text)); b.y += 5; belege(b, d.citations, `e${i}`); }
      b.y += 3;
      b.linie(b.x, b.breite, R.DIM, 1, 3);
    });
    b.y += 4;
    g.absatz(b, 'Annehmen und ablehnen geht in Atlas selbst.', R.DIM);
  },
});

// Code-Stellen, auf die sich ein Record oder Entwurf beruft
function belege(b, liste) {
  for (const c of liste || []) {
    if (!c?.path || !c.repo || !c.snapshot) continue;
    const [von, bis] = c.lines || [], k = c.path.lastIndexOf('/') + 1;
    reihe(b, [...zellen(c.path.slice(0, k), stil(R.DIM)), ...zellen(c.path.slice(k), stil(R.CODE))], null, von ? `${von} bis ${bis || von}` : '', () => g.oeffne({ w: 'datei', repo: c.repo, stand: c.snapshot, pfad: c.path, ...(von && { zeile: von, bis: bis || von }) }),
      { sag: `Code-Beleg ${c.path}${von ? `, Zeile ${von} bis ${bis || von}` : ''}` });
  }
}

// ------------------------------------------------------------------ Seite: Datei
const dateiseite = merk => ({
  merk, name: datei(merk.pfad), rolle: R.CODE, adresse: '/repository-sources', von: 1, bis: 0, anzahl: 0, block: BLOCK, text: '', zellen: [], marken: [], lage: null,
  roh: !/\.(md|mdx|markdown)$/i.test(merk.pfad) || !!merk.zeile, ziel: merk.zeile || 0,
  async hole(startLine, endLine) {
    const lies = async () => (await g.ruf('atlas_code_read', { repo: merk.repo, snapshot: merk.stand, path: merk.pfad, startLine, endLine: Math.min(endLine, startLine + this.block - 1) })).p;
    try { return await lies(); } catch (e) {
      if (e?.code !== 'response_too_large' || this.block < BLOCK) throw e;
      this.block = 300;                           // sehr lange Zeilen: ab jetzt in kleinen Stücken
      return lies();
    }
  },
  nimm(text, von, bis) { Object.assign(this, { text, von, bis, zellen: faerbe(text.replace(/\n$/, ''), merk.pfad), marken: marken(text, merk.pfad, von), lage: null }); },
  async lade(t) {
    holeRepo(merk.repo).then(r => { this.r = r; g.neu(); }).catch(() => {});
    if (this.bis || this.laedt) return;
    this.laedt = true; t.fehler = null;
    g.neu();
    try {
      let ab = this.ziel > 1500 ? this.ziel - 100 : 1, p = await this.hole(ab, ab + BLOCK - 1);
      if (this.ziel > p.endLine && this.ziel <= p.lineCount) { ab = Math.max(1, this.ziel - 100); p = await this.hole(ab, ab + BLOCK - 1); }
      this.anzahl = p.lineCount || 0;
      this.nimm(p.text || '', p.startLine || ab, p.endLine || 0);
      g.sag(`${this.name} geöffnet, ${this.anzahl} Zeilen`);
    } catch (e) { t.fehler = e; }
    this.laedt = false;
    g.neu();
    if (this.ziel >= this.von && this.ziel <= this.bis) this.springe(this.ziel);      // sonst fehlt sie noch, dann nicht im Kreis laden
  },
  async mehr(t, davor) {
    if (this.laedt) return;
    this.laedt = true; t.fehler = null;
    g.neu();
    try {
      if (davor) {
        const ab = Math.max(1, this.von - BLOCK);
        let text = '', n = ab;
        while (n < this.von) { const p = await this.hole(n, this.von - 1); if (!(p.endLine >= n)) break; text += p.text; n = p.endLine + 1; }
        if (n === this.von) { const alt = this.von; this.nimm(text + this.text, ab, this.bis); this.ziel = alt; }
      } else {
        const p = await this.hole(this.bis + 1, this.bis + BLOCK);
        if (p.endLine > this.bis) this.nimm(this.text + (this.text.endsWith('\n') ? '' : '\n') + p.text, this.von, p.endLine);
      }
    } catch (e) { t.fehler = e; }
    this.laedt = false;
    g.neu();
    if (davor && !t.fehler) this.springe(this.ziel, false);
  },
  async springe(zeile, hell = true) {             // lädt nach, wenn die Zeile noch fehlt
    if (hell) { this.ziel = zeile; if (!(merk.zeile <= zeile && zeile <= merk.bis)) merk.bis = merk.zeile = zeile; }
    if (!this.roh) { this.roh = true; g.neu(); }
    if (zeile < this.von || zeile > this.bis) {
      if (zeile > this.anzahl || zeile < 1) return false;
      this.bis = 0; this.ziel = zeile;
      await this.lade(g.tab(this));
      return true;
    }
    const y = this.lage?.ys[zeile - this.von];
    if (y !== undefined && g.vorn(this)) g.rolle(this.lage.y0 + y - 34);
    return true;
  },
  vorlesen() { return this.text; },
  baue(b, t) {
    kopf(b, this.name, [[this.r?.name, R.CODE], [this.r && merk.stand !== this.r.newest?.id && 'älterer Stand', R.ORANGE], [merk.pfad.includes('/') && merk.pfad.slice(0, merk.pfad.lastIndexOf('/'))], [this.anzahl && `${g.zahl(this.anzahl)} Zeilen`]]);
    const md = familie(merk.pfad) === 'md';
    g.knopfreihe(b, [
      { id: 'd-repo', name: 'Ordner', sag: 'Den Ordner im Repository zeigen', tu: () => zeigeOrdner(merk) },
      { id: 'd-suche', name: 'Suchen', sag: 'Im Repository suchen', tu: () => zeigeOrdner(merk, true) },
      md && { id: 'd-roh', name: 'Quelltext', an: this.roh, tu: () => { this.roh = !this.roh; g.neu(true); } },
    ]);
    if (t.fehler && !this.bis) return g.meldung(b, t.fehler, () => this.lade(t));
    if (!this.bis) return this.laedt || !this.anzahl && !this.text && this.laedt !== false ? wartet(b) : g.absatz(b, 'Die Datei ist leer.', R.DIM);
    if (this.von > 1) { if (!this.laedt) g.knopf(b, `Zeilen davor laden (ab ${g.zahl(this.von)})`, () => this.mehr(t, true)); b.y += 2; }
    if (md && !this.roh) { b.gliedern = true; b.bloecke(lese(this.text)); b.gliedern = false; } else this.baueZeilen(b);
    b.y += 4;
    if (this.laedt) wartet(b);
    else if (t.fehler) g.meldung(b, t.fehler, () => this.mehr(t));
    else if (this.bis < this.anzahl) g.knopf(b, `Weiter laden (bis Zeile ${g.zahl(this.bis)} von ${g.zahl(this.anzahl)})`, () => this.mehr(t));
  },
  // Das Zerlegen großer Dateien dauert, darum bleibt die Lage der Zeilen gemerkt, bis sich Breite oder Inhalt ändern
  baueZeilen(b) {
    const breit = String(this.bis).length, rand = (breit + 1) * FW + 3, n = Math.max(8, Math.floor((b.breite - rand) / FW));
    if (this.lage?.n !== n || this.lage.x !== b.x) {
      const ops = [], ys = [];
      let y = 0;
      this.zellen.forEach((zs, i) => {
        ys.push(y);
        const nr = String(this.von + i);
        ops.push({ t: 't', x: b.x + (breit - nr.length) * FW, y, y1: y + 13, f: F.s, zs: zellen(nr, stil(R.DIM)), nr: this.von + i });
        for (let k = 0; k === 0 || k < zs.length; k += n) { if (zs.length) ops.push({ t: 't', x: b.x + rand, y, y1: y + 13, f: F.s, zs: zs.slice(k, k + n) }); y += 15; }
      });
      this.lage = { n, x: b.x, ops, ys, hoehe: y };
    }
    const { ops, ys, hoehe } = this.lage, y0 = this.lage.y0 = b.y, [a, e] = merk.zeile ? [merk.zeile, merk.bis || merk.zeile] : [0, 0];
    if (a && e >= this.von && a <= this.bis) {     // die gemeinte Stelle leuchtet
      const oben = ys[Math.max(0, a - this.von)], unten = e < this.bis ? ys[e + 1 - this.von] : hoehe;
      b.feld(b.x - 2, y0 + oben - 1, b.breite + 4, unten - oben, R.ZEILE);
      b.feld(b.x - 5, y0 + oben - 1, 2, unten - oben, R.H2);
    }
    for (const o of ops) b.ops.push({ ...o, y: o.y + y0, y1: o.y1 + y0 });
    b.feld(b.x + rand - 5, y0, 1, hoehe, R.DIM, 1, 3);
    for (const m of this.marken) b.kopfe.push({ y: y0 + ys[m.zeile - this.von], stufe: m.stufe, text: m.text });
    b.y += hoehe;
  },
});
// Vom Code zurück in seinen Ordner, im Tab des Repositorys und beim selben Stand
async function zeigeOrdner(merk, suchen) {
  const t = g.oeffne({ w: 'repo', repo: merk.repo }), s = t.s;
  await s.lade(t);
  if (!s.r) return;
  if (s.stand?.id !== merk.stand) { const v = (await holeStaende(merk.repo).catch(() => [])).find(x => x.id === merk.stand); if (v) { s.stand = v; holeDateien(merk.repo, v.id); } }
  s.treffer = null; t.form = null;
  s.geh(merk.pfad.includes('/') ? merk.pfad.slice(0, merk.pfad.lastIndexOf('/') + 1) : '');
  if (suchen) setTimeout(() => s.suchform(t), 80);
}

// ----------------------------------------------------- Seite: Änderung einer Datei
const diffseite = merk => ({
  merk, name: '± ' + datei(merk.pfad), rolle: R.GELB, adresse: '/repository-sources', text: '', next: 0,
  async lade(t) {
    holeRepo(merk.repo).then(async r => { this.r = r; this.st = await holeStaende(merk.repo); g.neu(); }).catch(() => {});
    if (this.laedt || this.text || this.next === null) return;
    return this.mehr(t);
  },
  async mehr(t) {
    this.laedt = true; t.fehler = null;
    g.neu();
    try {
      const { p } = await g.ruf('atlas_code_compare', { repo: merk.repo, from: merk.von, to: merk.bis, path: merk.pfad, ...(this.next && { offset: this.next }) });
      this.text += p.diff || '';
      this.next = p.next ?? null;
    } catch (e) { t.fehler = e; }
    this.laedt = false;
    g.neu();
  },
  vorlesen() { return this.text; },
  baue(b, t) {
    const wann = id => { const v = this.st?.find(x => x.id === id); return v && g.tag(v.readyAt, true); };
    kopf(b, datei(merk.pfad), [[this.r?.name, R.CODE], [merk.pfad.includes('/') && merk.pfad.slice(0, merk.pfad.lastIndexOf('/'))], [wann(merk.von) && `${wann(merk.von)} bis ${wann(merk.bis)}`]]);
    g.knopfreihe(b, [merk.art !== 'removed' && { id: 'd-auf', name: 'Ganze Datei', tu: () => g.oeffne({ w: 'datei', repo: merk.repo, stand: merk.bis, pfad: merk.pfad }) }, merk.art !== 'added' && { id: 'd-alt', name: 'Wie vorher', sag: 'Datei im älteren Stand', tu: () => g.oeffne({ w: 'datei', repo: merk.repo, stand: merk.von, pfad: merk.pfad }) }]);
    const zeilen = this.text.replace(/\n$/, '').split('\n'), breit = 5, n = Math.max(8, Math.floor(b.breite / FW) - breit - 1);
    let alt = 0, neu = 0;
    if (this.text) for (const z of zeilen) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(z);
      if (m) {
        alt = +m[1]; neu = +m[2];
        if (b.y > b.rand + 60) b.y += 5;
        b.kopfe.push({ y: b.y, stufe: 1, text: `Zeile ${neu}${m[3] ? ': ' + m[3] : ''}` });
        b.zeilen(b.x, gekuerzt(zellen(`Zeile ${neu}${m[3] ? '  ' + m[3] : ''}`, stil(R.CYAN)), n, 1));
        b.linie(b.x, b.breite, R.CYAN, 1, 3); b.y += 2;
        continue;
      }
      const art = z[0], r = art === '+' ? R.GRUEN : art === '-' ? R.ROT : R.TEXT, nr = art === '-' ? alt++ : art === '\\' ? '' : neu++;
      if (art === ' ') alt++;
      const zs = zellen(z, stil(r)).filter(c => c[0] !== '\n');
      b.wort(b.x, String(nr).padStart(breit), art === '+' || art === '-' ? r : R.DIM);
      for (let k = 0; k === 0 || k < zs.length; k += n) b.zeilen(b.x + (breit + 1) * FW, [zs.slice(k, k + n)]);
    }
    if (this.laedt) return wartet(b);
    if (t.fehler) return g.meldung(b, t.fehler, () => this.mehr(t));
    if (!this.text && this.next === null) g.absatz(b, 'Kein Unterschied im Text.', R.DIM);
    if (this.next) g.knopf(b, 'Weiter laden', () => this.mehr(t));
  },
});

// Für die Konsole: Repository nach Namen finden, darin suchen, Dateiliste eines Stands
async function findeRepo(wort) {
  const alle = await holeRepos(), w = wort.toLowerCase(), klein = alle.map(r => [r, r.name.toLowerCase()]);
  return (klein.find(x => x[1] === w) || klein.find(x => x[1].startsWith(w)) || klein.find(x => x[1].includes(w)))?.[0] || null;
}
async function sucheIn(repo, stand, wort) {
  const t = g.oeffne({ w: 'repo', repo }), { s } = t;
  await s.lade(t);
  if (t.fehler) throw t.fehler;
  if (stand && s.stand?.id !== stand) { const v = (await holeStaende(repo)).find(x => x.id === stand); if (v) s.stand = v; }
  if (!s.stand) return null;
  Object.assign(s, { pfad: '', sicht: 'baum', treffer: null });
  t.form = null;
  s.suchform(t, wort, false);
  await s.dateien.fertig;
  return { ...await s.suche(wort), namen: s.namen(wort).length };
}
async function dateien(repo, stand) {
  const id = stand || (await holeRepo(repo)).newest?.id;
  if (!id) return { stand: null, items: [] };
  const l = holeDateien(repo, id, true);
  await l.fertig;
  if (l.fehler) throw l.fehler;
  return { stand: id, items: l.items };
}

const SEITEN = { code: [uebersicht, () => 'code'], repo: [repository, m => 'repo-' + m.repo.slice(0, 8)], datei: [dateiseite, m => 'datei-' + quer(m.repo + m.stand + m.pfad)], diff: [diffseite, m => 'diff-' + quer(m.repo + m.von + m.bis + m.pfad)] };
return { seiten: SEITEN, holeRepos, findeRepo, sucheIn, dateien, repos: () => repos || [], belege, kopf, reihe, ueber, wartet, faerbe, marken };
};
