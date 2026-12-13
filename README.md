# Atlas LED

Atlas, die Wissensbasis von aj-atlas.com, als LED-Wand. Es gibt zwei Teile, jeder läuft für sich:

1. **Der Viewer.** Eine Seite, die Atlas live zeigt und bearbeitet. Tabs, Listen, Records, Tabellen, Zeitstrahl, Knöpfe und Konsole bestehen aus gezeichneten Leuchtpunkten.
2. **Der Skill.** Claude Code macht aus einem Atlas-Dokument oder jedem anderen Markdown ein Bild im LED-Look.

![Der Viewer mit dem Zeitstrahl einer erfundenen Roadmap: Balken je Vorhaben, darunter Konsole und Leiste](bild.jpg)

Im Quelltext stehen keine Inhalte aus Atlas. Die Roadmap auf dem Bild ist ausgedacht.

## 1. Der Viewer

Die Seite hat keinen Build und keine Pakete. Sie fragt Atlas über den Connector dessen, der sie ansieht, und das geht nur als Artifact auf claude.ai. Du brauchst also ein Konto bei Atlas und in claude.ai einen Connector, der genau `Atlas` heißt. Bitte dann Claude Code im geklonten Ordner:

> Veröffentliche diese Seite als Artifact. Gib ihr die Fähigkeit `ui` und für den Connector `Atlas` die Werkzeuge, die in der README stehen. `skill/`, `werkzeug/`, `README.md`, `LICENSE` und die Bilder gehören nicht dazu.

<details>
<summary>Die Werkzeuge des Connectors</summary>

Lesen: `atlas_whoami`, `atlas_query`, `atlas_get`, `atlas_similar`, `atlas_project_list`, `atlas_code_repos`, `atlas_code_versions`, `atlas_code_files`, `atlas_code_read`, `atlas_code_search`, `atlas_code_compare`, `atlas_code_drafts`, `atlas_agent_list`, `atlas_my_agent_jobs`, `atlas_flow_list`

Schreiben: `atlas_update`, `atlas_create`, `atlas_comment`, `atlas_flow_start`, `atlas_agent_job_approve`, `atlas_agent_block`

</details>

### Was geht

| Bereich | Umfang |
|---|---|
| Listen und Suche | neue, eigene und fällige Records, Suche nach Wort, Nummer oder AQL |
| Records | lesen mit Outline, bearbeiten, anlegen, kommentieren, Zeit buchen, verknüpfen, archivieren |
| Tabelle | Records als Zeilen, Zellen direkt ändern, sortieren, kopieren; höchstens 200 Zeilen, keine Formeln |
| Zeitstrahl | eine Roadmap als Balken mit Bahnen, Fortschritt, Stichtagen und Heute-Linie; zoomen, Start und Ende ändern |
| Code | Repositories, Dateien, Suche, ältere Stände, Änderungen, Entwürfe; nur lesen |
| Agenten | Freigaben, Aufträge, Abläufe, eigene Agenten; freigeben, starten, sperren |
| Konsole | das Seitenmenü von Atlas und alles oben als Befehl, `hilfe` zeigt die Liste |

Nicht enthalten: Löschen, Massenänderungen, Signieren, Agenten anlegen, Token.

**Schreiben.** Nur nach einem Klick auf den Knopf oder einem bestätigten Befehl, nur geänderte Felder, nie von selbst ein zweites Mal. Vor dem Speichern prüft die Seite, ob jemand anderes den Record inzwischen geändert hat. Bleibt die Antwort aus, liest sie nach, statt neu zu senden.

**Zeitstrahl.** Welche Epics dazugehören, bestimmt die Roadmap in Atlas. Die Termine stehen dort nur am einzelnen Epic, darum liest die Seite sie nach, zuerst 40 Stück. Epics ohne eingetragene Termine stehen ohne Balken da. Atlas leitet solche Balken aus den Unterpunkten ab, die Seite rät nicht.

**Admin.** Die Konsole richtet sich nach den Rechten des Tokens. Eine geöffnete Atlas-Seite richtet sich nach der Anmeldung im Browser.

### Tasten

| Taste | Wirkung |
|---|---|
| `/` und `k` | in die Suche, in die Konsole |
| `1` bis `9`, Pfeil links und rechts | Tab wechseln |
| `x` | Tab schließen |
| `n`, `e`, `c`, `o` | neuer Record, bearbeiten, Kommentar, Outline |
| Pfeil hoch und runter | Liste, Tabelle und Zeitstrahl durchgehen |
| `+` und `-` | Pixelgröße, auf dem Zeitstrahl der Ausschnitt |
| `0` | auf dem Zeitstrahl wieder alles zeigen |
| `Enter`, `Tab`, `Strg` oder `Cmd` + `C` | in der Tabelle: Zelle ändern, speichern und weiter, Zelle kopieren |
| `Esc` | zurück |

### Was wo steht

| Datei | Aufgabe |
|---|---|
| `index.html`, `stil.css` | Aufbau und Anordnung: Tabs, Wand, Konsole, Leiste |
| `led.js` | Pixelschrift, Markdown-Umbruch, Zeichnen der LEDs, Farben |
| `app.js` | Atlas-Abfragen, Listen, Record-Ansicht, Verwaltung der Tabs, Vollbild |
| `reiter.js`, `leiste.js`, `konsole.js` | Tabs, Suche und Knöpfe, Befehle |
| `menue.js` | Seitenmenü von Atlas als Befehle, Stand 13.12.2026, von Hand nachführen |
| `gliederung.js` | Outline: Überschriften, aktueller Abschnitt, Lesefortschritt |
| `formular.js`, `schreiben.js` | Eingabefelder aus LEDs und alles, was Records verändert |
| `tabelle.js` | Tabelle mit änderbaren Zellen |
| `strahl.js` | Zeitstrahl einer Roadmap |
| `code.js`, `agenten.js` | Repositories und Agenten |
| `ledfont.js` | Pixelschrift, gebaut mit `werkzeug/schrift_bauen.py` |

Wer hier weiterbaut:

- Alles Sichtbare ist aus LEDs gezeichnet, die echten Bedienelemente liegen unsichtbar darüber.
- Konsole und Leiste bleiben immer sichtbar, auch im Vollbild. Nichts bewegt sich ungefragt.
- `baue()` läuft bei jedem Tastendruck und jeder Antwort. Darin nie etwas laden.
- Im Browser gemerkt werden nur Einstellungen, eingegebene Befehle und die offenen Tabs mit Nummer, Name, Suchtext oder Dateipfad. Texte aus Records nicht.

## 2. Der Skill

![Ein kurzes Dokument über ein Baumhaus als LED-Bild](bild-skill.jpg)

```bash
git clone https://github.com/MarcelWeissgerberIT/atlas-led.git
mkdir -p ~/.claude/skills
cp -r atlas-led/skill/atlas-led-screen ~/.claude/skills/
```

Danach in Claude Code zum Beispiel „mach aus /r/123 ein LED-Bild“. Für Records braucht Claude Code den Atlas-Connector, für eigene Markdown-Dateien nicht. Gezeichnet wird mit Python 3, Pillow und numpy:

```bash
python3 -m pip install pillow numpy
```

Ohne Claude geht es auch:

```bash
python3 skill/atlas-led-screen/scripts/led_render.py text.md -o text-led.png --title "Titel" --theme rgb
```

Farben, Breite, Laufschrift und pixelgenaue Ausgabe für echte LED-Panels beschreibt [SKILL.md](skill/atlas-led-screen/SKILL.md).

## Lizenz

Viewer und Skill stehen unter der [MIT-Lizenz](LICENSE). Ausgenommen ist die Pixelschrift in `ledfont.js` und `ledfont.json.gz`: Sie ist aus DejaVu Sans Mono erzeugt, dafür gilt [LICENSE-DejaVu.txt](LICENSE-DejaVu.txt).

Die Schrift neu bauen:

```bash
python3 werkzeug/schrift_bauen.py skill/atlas-led-screen/assets/ledfont.json.gz ledfont.js
```
