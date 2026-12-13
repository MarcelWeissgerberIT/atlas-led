---
name: atlas-led-screen
description: Wandelt ein Atlas-Dokument (oder jeden Atlas-Record mit Text, auch beliebiges Markdown) in ein Bild im LED-Screen-Look um – leuchtende Punktmatrix, feste Breite, Höhe wächst mit dem Inhalt, nichts wird gekürzt. Immer verwenden bei „Atlas-Dokument als LED-Screen", „LED-Wand", „LED-Bild", „LED-Laufschrift", „Punktmatrix-Anzeige", „mach aus /r/123 ein LED-Bild", „Doc als LED-Display rendern", auch wenn nur „als LED" oder „im LED-Look" gesagt wird oder ein Bild für ein echtes LED-Panel gebraucht wird (pixelgenau, 1 Pixel = 1 LED).
---

# Atlas → LED-Screen

Macht aus einem Atlas-Dokument ein PNG, das wie eine LED-Wand aussieht. Die Breite ist fest (LED-Raster), die Höhe ergibt sich aus dem Inhalt: ein kurzes Dokument wird ein kurzes Bild, ein langes ein langes. Das Rendern übernimmt `scripts/led_render.py` – nicht selbst nachbauen, das Skript deckt Umbruch, Tabellen, Umlaute und den LED-Look bereits ab.

## Ablauf

1. **Dokument holen.**
   - Ref oder Link (`#123`, `/r/123`): `atlas_get` mit `ref`, `parts: ["body"]`, `includeConstraints: "none"`.
   - Titel oder Stichwort: `atlas_search` (`q`, ggf. `kind: "doc"`), dann `atlas_get`. Bei mehreren passenden Treffern kurz nachfragen, welcher gemeint ist – ein falsches Dokument als Bild ist ärgerlicher als eine Rückfrage.
   - Funktioniert für jede Record-Art mit Body (doc, decision, feature, bug …). Liegt der Text schon als Markdown vor (Datei, Chat), Schritt 1 überspringen.
2. **Body unverändert in eine Datei schreiben** (`<slug>.md`). Nicht kürzen, nicht zusammenfassen, nicht umformulieren: Atlas ist die Quelle, das Bild soll genau diesen Stand zeigen. Der Titel kommt nicht in die Datei, sondern über `--title`.
3. **Rendern:**
   ```bash
   python3 <skill>/scripts/led_render.py <slug>.md -o <slug>-led.png \
     --title "<Titel des Records>" \
     --meta "<projekt> · #<ref> · <kind> · Stand <JJJJ-MM-TT aus updatedAt>"
   ```
   Das Skript gibt eine JSON-Zeile aus: Dateien, Pixelmaße, LED-Raster, ggf. `hint`.
4. **Kurz prüfen:** Bild ansehen (bei sehr langen Bildern reicht der Anfang). Titel lesbar, Text vollständig, keine leere Fläche.
5. **Ausliefern:** das PNG als Datei an den Nutzer senden, dazu eine Zeile mit Maßen und Theme.
   - Enthält die Ausgabe einen `hint` (eine Seite länger als 8000 px), zeigt der Chat meist nur eine verkleinerte Kopie. Dann zuerst prüfen, ob `--cols 320 --pitch 4` das Bild unter 8000 px bringt (mehr Text pro Zeile, deutlich kürzer). Reicht das nicht: das eine lange Bild zusätzlich als `.zip` senden (volle Auflösung) und sagen, dass die Vorschau verkleinert ist. Teile mit `--max-height 8000` nur, wenn der Nutzer Einzelbilder will – gewünscht ist ein Bild in voller Inhaltslänge.

Mehrere Dokumente (z. B. ein Doc mit Kindern): entweder je Dokument ein Bild, oder die Bodies in einer Datei hintereinander, jedes mit `# Titel` davor.

## Optionen

| Option | Standard | Wirkung |
|---|---|---|
| `--theme` | `amber` | `amber`, `rgb` (bunte LED-Wand: Überschriften cyan/gelb/grün), `green`, `red`, `white`, `blue` |
| `--cols` | `240` | LEDs pro Zeile. Weniger = größere Schrift (160 ≈ 24 Zeichen/Zeile), mehr = mehr Text pro Zeile (320 ≈ 51) |
| `--pitch` | `5` | Bildpixel pro LED. Bildbreite = `cols × pitch` |
| `--layout ticker` | `page` | Laufschrift: eine Zeile, feste Höhe `--rows` (Standard 32), Breite wächst mit dem Inhalt |
| `--raw` | aus | Pixelgenau: 1 Pixel = 1 LED, schwarzer Grund, kein Glow – zum Einspielen auf ein echtes LED-Panel. `--cols` (bzw. `--rows` beim Ticker) auf die Panelauflösung setzen; `--raw-scale N` vergrößert ganzzahlig |
| `--max-height` | `0` | Teilt in mehrere Bilder mit höchstens so vielen Pixeln Höhe, immer an Zeilengrenzen (`name-01.png`, …) |
| `--footer` | – | kleine zentrierte Zeile am Ende |
| `--show-urls` | aus | Linkziele hinter dem Linktext ausgeben (ein Bild kann man nicht anklicken) |
| `--no-glow` | aus | ohne Lichtschein; deutlich kleinere Datei |

Ohne besonderen Wunsch die Standardwerte nehmen. Nennt der Nutzer ein Format oder ein Ziel, daraus ableiten: Handy/Story → `--cols 160`; viel Text, Desktop → `--cols 320 --pitch 4`; echtes Panel → `--raw` mit dessen Auflösung; „Laufschrift"/„Ticker" → `--layout ticker`.

## Was dargestellt wird

Überschriften (drei Größen), Absätze, Listen (verschachtelt, nummeriert, Checkboxen), Zitate, Codeblöcke, Tabellen, Trennlinien, fett/kursiv/durchgestrichen/Code/Links. Fett und kursiv erscheinen als hellere bzw. andere Farbe – bei 6 LEDs Zeichenbreite wäre ein fetter Schnitt schlecht lesbar.

Grenzen, die man dem Nutzer nennen sollte, wenn sie zutreffen:
- **Bilder und Anhänge** im Dokument werden nicht gezeichnet; an ihrer Stelle steht `[Bild: Alt-Text]`.
- **Emoji** und Zeichen außerhalb der Schrift (z. B. CJK) fallen weg; Umlaute, Akzente, Pfeile, Rahmenzeichen und gängige Symbole sind enthalten.
- **Breite Tabellen**, die nicht ins Raster passen, werden zeilenweise als „Spalte: Wert" ausgegeben – vollständig, aber ohne Tabellenform. Mehr `--cols` hilft.

## Dateien

- `scripts/led_render.py` – Renderer (braucht nur Pillow und numpy).
- `assets/ledfont.json.gz` – gebackene Pixelschrift (DejaVu Sans Mono, Lizenz in `assets/LICENSE-DejaVu.txt`).
- `scripts/build_font.py` – nur nötig, um die Schrift neu zu backen (andere Größe oder Schriftart).
