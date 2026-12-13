// Eingabefelder und Formulare aus LEDs. Getippt wird in ein unsichtbares Textfeld, das immer an der Schreibmarke liegt;
// Umbruch, Markierung und Schreibmarke zeichnet die Wand. So funktionieren Rückgängig, Einfügen und Handy-Tastaturen wie gewohnt.
// app.js ruft window.baueFormulare(griff) auf: { neu, zeichne, css, roll, sag, kopf }, kopf = Höhe einer stehenden Kopfzeile.
window.baueFormulare = g => {
'use strict';
const { R, F, Blatt, stil, zellen, sauber, umbruch } = window.LED;
const FW = F.s.w, ZH = 15;                        // Zeichenbreite und Zeilenhöhe in LEDs
let blink = true;

// Ein Feld je UTF-16-Einheit, damit Position im Text und Position auf der Wand immer zusammenpassen
const zeichen = c => /[\ud800-\udbff]/.test(c) ? '?' : /[\udc00-\udfff]/.test(c) ? ' ' : [...(sauber(c) || '?')][0];
// Text in Zeilen [von, bis, Anfang des Absatzes] zerlegen, an Wortgrenzen, höchstens n Zeichen
function zerlege(text, n) {
  const aus = [];
  let ab = 0;
  for (const absatz of text.split('\n')) {
    const ende = ab + absatz.length;
    let i = ab;
    while (ende - i > n) {
      const k = text.lastIndexOf(' ', i + n), bis = k > i ? k + 1 : i + n;
      aus.push([i, bis, ab]);
      i = bis;
    }
    aus.push([i, ende, ab]);
    ab = ende + 1;
  }
  return aus;
}

class Feld {
  // d: id, name, wert, mehr (mehrzeilig), hinweis, vorschlag (Liste oder Funktion), liste (durch Komma getrennt)
  constructor(form, d) {
    Object.assign(this, { form, hinweis: '', vorschlag: [], ...d });
    const ta = this.ta = document.createElement('textarea'), fl = this.flaeche = document.createElement('div');
    ta.className = 'schreibfeld'; fl.className = 'schreibflaeche';
    ta.rows = 1; ta.spellcheck = false; ta.value = d.wert || '';
    this.anfang = ta.value;
    ta.feld = this;
    ta.setAttribute('aria-label', d.name + (d.hinweis ? ', ' + d.hinweis : ''));
    if (!d.mehr) ta.setAttribute('autocapitalize', 'off');
    ta.addEventListener('input', () => {
      if (!this.mehr && /\n/.test(ta.value)) ta.value = ta.value.replace(/\s*\n\s*/g, ' ');
      this.spalte = null; blink = true; this.fehler = '';
      g.neu(); this.sicht();
    });
    for (const art of ['focus', 'blur']) ta.addEventListener(art, () => { blink = true; g.neu(); });
    ta.addEventListener('keydown', e => this.taste(e));
    fl.addEventListener('mousedown', e => this.zeiger(e));
  }
  get an() { return document.activeElement === this.ta; }
  get kopf() { return this.ta.selectionDirection === 'backward' ? this.ta.selectionStart : this.ta.selectionEnd; }
  get anker() { return this.ta.selectionDirection === 'backward' ? this.ta.selectionEnd : this.ta.selectionStart; }
  setze(kopf, anker = kopf) { this.ta.setSelectionRange(Math.min(kopf, anker), Math.max(kopf, anker), kopf < anker ? 'backward' : 'forward'); }
  ort(i) {                                        // Textstelle → [Zeile, Spalte]
    let z = this.zeilen.length - 1;
    while (z > 0 && this.zeilen[z][0] > i) z--;
    return [z, i - this.zeilen[z][0]];
  }
  stelle(z, s) {                                  // [Zeile, Spalte] → Textstelle
    z = Math.max(0, Math.min(this.zeilen.length - 1, z));
    const [von, bis] = this.zeilen[z], weich = this.zeilen[z + 1]?.[0] === bis;      // umgebrochen, nicht abgesetzt
    return von + Math.max(0, Math.min(bis - von - (weich ? 1 : 0), s));
  }
  taste(e) {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.form.sende(); return; }
    if (e.key === 'Enter' && !this.mehr) { e.preventDefault(); if (this.form.enter) this.form.sende(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) { this.spalte = null; return; }
    const [z, s] = this.ort(this.kopf), seite = Math.max(3, Math.floor(g.roll.clientHeight / g.css() / ZH) - 2);
    const hoch = { ArrowUp: -1, ArrowDown: 1, PageUp: -seite, PageDown: seite }[e.key];
    let ziel = null;
    if (hoch) {
      this.spalte ??= s;
      ziel = z + hoch < 0 ? 0 : z + hoch >= this.zeilen.length ? this.ta.value.length : this.stelle(z + hoch, this.spalte);
    } else {
      this.spalte = null;
      if (e.key === 'Home') ziel = this.zeilen[z][0];
      if (e.key === 'End') ziel = this.stelle(z, 1e6);
    }
    if (ziel === null) return;
    e.preventDefault();
    this.setze(ziel, e.shiftKey ? this.anker : ziel);
    this.sicht();
  }
  zeiger(e) {
    if (e.button) return;
    e.preventDefault();
    const bei = ev => {
      const o = this.flaeche.getBoundingClientRect(), c = g.css();
      return this.stelle(Math.floor(((ev.clientY - o.top) / c - 4) / ZH), Math.round(((ev.clientX - o.left) / c - 5) / FW));
    };
    const i = bei(e), t = this.ta.value;
    this.spalte = null;
    this.ta.focus({ preventScroll: true });
    if (e.detail === 2) {                         // Doppelklick wählt das Wort, dreifach den Absatz
      let a = i, b = i;
      while (a > 0 && /[\p{L}\p{N}_]/u.test(t[a - 1])) a--;
      while (b < t.length && /[\p{L}\p{N}_]/u.test(t[b])) b++;
      return this.setze(b, a);
    }
    if (e.detail > 2) return this.setze((t.indexOf('\n', i) + 1 || t.length + 1) - 1, t.lastIndexOf('\n', i - 1) + 1);
    const anker = e.shiftKey ? this.anker : i;
    this.setze(i, anker);
    const zieh = ev => this.setze(bei(ev), anker);
    addEventListener('mousemove', zieh);
    addEventListener('mouseup', () => removeEventListener('mousemove', zieh), { once: true });
  }
  sicht() {                                       // die Zeile mit der Schreibmarke im Bild halten
    const c = g.css(), y = (this.y + this.ort(this.kopf)[0] * ZH) * c, r = g.roll, unten = (this.fehler ? 44 : 26) * c, oben = (24 + g.kopf()) * c;
    if (y < r.scrollTop + oben) r.scrollTop = y - oben;
    else if (y + unten > r.scrollTop + r.clientHeight) r.scrollTop = y + unten - r.clientHeight;
  }
  auswahl() {                                     // passende Vorschläge zum Getippten
    const roh = this.ta.value, wert = (this.liste ? roh.split(',').pop() : roh).trim().toLowerCase();
    const alle = (typeof this.vorschlag === 'function' ? this.vorschlag() : this.vorschlag).map(v => Array.isArray(v) ? v : [v, v]);
    const gleich = alle.some(v => v[1].toLowerCase() === wert || v[0].toLowerCase() === wert);
    const passt = !wert || gleich || (!this.liste && roh === this.anfang) ? alle : alle.filter(v => v[0].toLowerCase().includes(wert));
    return (passt.length ? passt : this.liste ? [] : alle).slice(0, 12);
  }
  nimm(wert) {
    const ta = this.ta;
    if (!this.liste) ta.value = wert;
    else {
      const teile = ta.value.split(',').map(s => s.trim()), letztes = teile.pop(), da = teile.filter(Boolean);
      if (letztes && !wert.toLowerCase().includes(letztes.toLowerCase())) da.push(letztes);
      ta.value = da.includes(wert) ? da.filter(x => x !== wert).join(', ') : [...da, wert].join(', ');
    }
    this.fehler = '';
    if (this.form.enter && matchMedia('(hover: hover)').matches) this.ta.focus({ preventScroll: true });      // damit Enter gleich sendet
    g.neu();
  }
  baue(b) {
    const { an, ta } = this, text = ta.value, n = Math.max(6, Math.floor((b.breite - 10) / FW)), neu = text !== this.anfang;
    b.wort(b.x, this.name, an ? R.H2 : R.H3);
    if (neu) b.wort(b.x + (this.name.length + 1) * FW, '•', R.ACCENT);
    b.y += ZH;
    this.zeilen = zerlege(text, n);
    if (this.form.ganz) {                         // Felder und Überschriften des Textes für die Outline
      const hin = i => () => { this.ta.focus({ preventScroll: true }); this.setze(i); };
      b.kopfe.push({ y: b.y - ZH, stufe: 0, text: this.name, tu: hin(text.length * !this.mehr), r: neu ? R.H2 : R.TEXT });
      let code = false, vor = -1;
      if (this.mehr) this.zeilen.forEach(([von, , abs], i) => {
        if (abs === vor) return;
        vor = abs;
        const zeile = text.slice(abs, (text.indexOf('\n', abs) + 1 || text.length + 1) - 1), m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(zeile);
        if (/^\s*(```|~~~)/.test(zeile)) code = !code;
        else if (m && !code) b.kopfe.push({ y: b.y + 4 + i * ZH, stufe: m[1].length, ein: 1, text: m[2].replace(/[*_`]/g, ''), tu: hin(von) });
      });
    }
    const zahl = Math.max(this.zeilen.length, this.mehr ? 5 : 1), h = zahl * ZH + 6;
    Object.assign(this, { x: b.x + 5, y: b.y + 4, rahmen: [b.x, b.y, b.breite, h] });
    b.rahmen(b.x, b.y, b.breite, h, this.fehler ? R.ROT : an ? R.H2 : R.DIM);
    if (!text && !an) b.wort(this.x, this.hinweis.slice(0, n), R.DIM, 's', this.y);
    let rolle = R.TEXT, ab = -1;
    this.zeilen.forEach(([von, bis, abs], i) => {
      if (this.mehr && abs !== ab) {              // Überschriften und Zitate im Rohtext leicht absetzen
        const kopf = text.slice(abs, abs + 8);
        rolle = /^#{1,6}\s/.test(kopf) ? R.H2 : /^\s*>/.test(kopf) ? R.QUOTE : /^\s*```/.test(kopf) ? R.CODE : R.TEXT;
        ab = abs;
      }
      const st = stil(this.mehr ? rolle : R.BOLD);
      b.text(this.x, [...Array(bis - von)].map((_, k) => [zeichen(text[von + k]), st]), 's', this.y + i * ZH);
    });
    b.y += h + 3;
    if (this.fehler) { b.zeilen(b.x, umbruch(zellen(this.fehler, stil(R.ROT)), Math.floor(b.breite / FW))); b.y += 1; }
    const wahl = this.auswahl(), teile = this.liste ? text.split(',').map(s => s.trim()) : [text];
    let x = b.x;
    wahl.forEach(([name, wert], i) => {
      const w = Blatt.knopfbreite(name);
      if (x > b.x && x + w > b.x + b.breite) { x = b.x; b.y += 21; }
      b.knopf(x, b.y, name, { id: `${this.id}-${i}`, hoch: 18, sag: `${this.name}: ${name}`, an: teile.includes(wert), tu: () => this.nimm(wert) });
      x += w + 4;
    });
    b.y += wahl.length ? 25 : 5;
  }
  lege(c) {                                       // die echten Elemente über die gezeichneten legen
    const [x, y, w, h] = this.rahmen, z = this.ort(this.kopf)[0];
    Object.assign(this.flaeche.style, { left: x * c + 'px', top: y * c + 'px', width: w * c + 'px', height: h * c + 'px' });
    Object.assign(this.ta.style, { left: x * c + 'px', top: (this.y + z * ZH) * c + 'px', width: w * c + 'px', height: ZH * c + 'px' });
  }
  unten(tafel, dy) {                              // Markierung, kommt unter den Text
    const a = this.ta.selectionStart, e = this.ta.selectionEnd;
    if (!this.an || a === e) return;
    this.zeilen.forEach(([von, bis], i) => {
      const l = Math.max(a, von), r = Math.min(e, bis), y = this.y + i * ZH;
      if (l < r || (l === r && a <= von && e > bis)) tafel.rein([{ t: 'r', x: this.x + (l - von) * FW, y: y - 1, y1: y + 14, w: Math.max(3, (r - l) * FW), r: R.ZEILE, sx: 1, sy: 1 }], dy);
    });
  }
  oben(tafel, dy) {                               // Schreibmarke, kommt über den Text
    if (!this.an || !blink || this.ta.selectionStart !== this.ta.selectionEnd) return;
    const i = this.kopf, [z, s] = this.ort(i), x = this.x + s * FW, y = this.y + z * ZH, c = this.ta.value[i];
    tafel.rein([{ t: 'r', x, y: y + 1, y1: y + 13, w: FW, r: R.H2, sx: 1, sy: 1 },
      ...(c && c !== '\n' ? [{ t: 't', x, y, y1: y + 13, f: F.s, zs: [[zeichen(c), stil(R.AUS)]] }] : [])], dy);
  }
}

class Formular {
  // d: titel, text, felder, knopf, senden(form), weg(); abbruch benennt den zweiten Knopf, enter sendet schon mit Enter,
  // fluechtig heißt: Getipptes ist kein Entwurf, der vor dem Schließen gerettet werden müsste
  constructor(d) {
    Object.assign(this, { text: '', felder: [], ...d, laeuft: false, meldung: null, frage: null });
    this.felder = d.felder.map(f => new Feld(this, f));
  }
  feld(id) { return this.felder.find(f => f.id === id); }
  wert(id) { return this.feld(id).ta.value.trim(); }
  anders(id) { const f = this.feld(id); return f.ta.value !== f.anfang; }
  geaendert() { return !this.fluechtig && this.felder.some(f => f.ta.value !== f.anfang); }
  start(id) {                                     // erst zeichnen, dann die Schreibmarke ins erste Feld
    const f = id ? this.feld(id) : this.felder[0];
    if (!f) return;
    f.ta.focus({ preventScroll: true });
    f.setze(f.ta.value.length);
    f.sicht();
  }
  fehlt(id, text) { const f = this.feld(id); f.fehler = text; g.sag(`${f.name}: ${text}`); g.neu(); f.ta.focus({ preventScroll: true }); f.sicht(); }
  frag(text, knoepfe) { this.frage = { text, knoepfe }; g.neu(); this.zeigeUnten(); }
  zeigeUnten() { const c = g.css(), r = g.roll; if (this.unten * c > r.scrollTop + r.clientHeight || this.fuss * c < r.scrollTop) r.scrollTop = this.unten * c - r.clientHeight; }
  abbrechen() {
    if (!this.geaendert()) return this.weg();
    this.frag('Den Entwurf verwerfen?', [['Verwerfen', () => this.weg()], ['Weiter schreiben', () => { this.frage = null; g.neu(); }]]);
  }
  async sende() {
    if (this.laeuft) return;
    this.frage = this.meldung = null;
    await this.senden(this);
  }
  baue(b) {
    const breit = Math.floor(b.breite / FW), absatz = (t, r, gr = 's') => b.zeilen(b.x, umbruch(zellen(t, stil(r)), Math.floor(b.breite / F[gr].w)), gr);
    if (this.titel) absatz(this.titel, R.H2, 'm');
    if (this.text) absatz(this.text, R.DIM);
    b.y += 4;
    for (const f of this.felder) f.baue(b);
    this.fuss = b.y;
    if (this.meldung) { absatz(this.meldung.t, this.meldung.r); b.y += 3; }
    if (this.laeuft) { b.warten = b.y + 8; b.y += 26; }
    else {
      if (this.frage) { absatz(this.frage.text, R.ORANGE); b.y += 3; }
      const knoepfe = this.frage ? this.frage.knoepfe.map(([name, tu]) => ({ id: 'f-' + name, name, tu }))
        : [{ id: 'senden', name: this.knopf, an: true, r: R.GRUEN, tu: () => this.sende() }, { id: 'abbrechen', name: this.abbruch || 'Abbrechen', tu: () => this.abbrechen() }];
      let x = b.x;
      for (const { name, an, ...k } of knoepfe) {
        const w = Blatt.knopfbreite(name);
        if (x > b.x && x + w > b.x + b.breite) { x = b.x; b.y += 24; }
        b.knopf(x, b.y, name, { hoch: 20, ...(an && { an }), ...k });
        x += w + 6;
      }
      if (!this.frage && x + 18 * FW < b.x + b.breite && breit > 50 && matchMedia('(hover: hover)').matches) b.wort(x + 4, this.enter ? 'oder Enter' : /Mac|iP/.test(navigator.platform) ? 'oder Cmd + Enter' : 'oder Strg + Enter', R.DIM, 's', b.y + 3);
      b.y += 26;
    }
    this.unten = b.y;
    b.formular = this;
    b.dazu = this.felder.flatMap(f => [f.flaeche, f.ta]);
  }
  lege(c) { for (const f of this.felder) f.lege(c); }
  unterText(tafel, dy) { for (const f of this.felder) f.unten(tafel, dy); }
  ueberText(tafel, dy) { for (const f of this.felder) f.oben(tafel, dy); }
}

const aktives = () => document.activeElement?.classList?.contains('schreibfeld');
document.addEventListener('selectionchange', () => { if (aktives()) { blink = true; document.activeElement.feld.lege(g.css()); g.zeichne(); } });
setInterval(() => { if (!document.hidden && aktives()) { blink = !blink; g.zeichne(); } }, 530);
return { Formular, zerlege };
};
