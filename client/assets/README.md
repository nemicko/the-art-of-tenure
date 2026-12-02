# Texturen einbauen

Für das Team, das die Grafiken liefert. Das Spiel braucht **keine Codeänderung**: PNG ablegen, im Manifest eintragen, fertig. Fehlt eine Textur, zeichnet das Spiel seinen Platzhalter.

## So geht es

1. PNG nach `client/assets/textures/` legen, zum Beispiel `player.png`.
2. In [`manifest.json`](manifest.json) bei dem Schlüssel `"file": "player.png"` eintragen (statt `null`).
3. Prüfen: `npm test` (Test `test/assets.test.js` prüft Manifest, Dateien und Größen) und `http://localhost:8080/?demo=1` ansehen.
4. Mehrere Bilder einer Animation liegen **nebeneinander** in einer Datei (ein Streifen). In `flat`/`iso` stehen `frame` (Größe eines Bildes in Pixeln), `frames` (Anzahl) und `fps` (Bilder pro Sekunde, 0 = steht).

## Regeln

- PNG mit Transparenz, **Pixelart ohne Weichzeichnen** (das Spiel skaliert mit harten Pixeln).
- Jede Ansicht hat ihre eigene Datei: `"file"` gilt für die **flache** Ansicht, `"fileIso"` (zum Eintragen neben `"file"`) für die **isometrische**. Ist eine von beiden `null` oder fehlt, zeichnet das Spiel in dieser Ansicht den Platzhalter. Die Bildgröße richtet sich nach `flat` beziehungsweise `iso` im Manifest.
- Flache Ansicht: eine Kachel ist **32×32** Pixel, gerade von oben. Isometrische Ansicht: eine Kachel ist eine **64×32**-Raute (2:1).
- Stil nach `Style ServerRoom` (`aim/tenure/tenure.aim`) und dem Foto `docs/look/server-room-practice-range.jpg`: Spieler und Kollegen warm (Orange, Creme), Maschinen kalt (Cyan, Teal), **Rot nur für Bedrohungen**, Amber für Schilder und Warnstreifen.
- `anchor` ist der Punkt des Bildes, der auf der Position im Raum liegt, als Bruchteil von Breite und Höhe. Bei Figuren sind das die Füße.

## Schlüssel

| Schlüssel | Art | Flach (Pixel) | Isometrisch (Pixel) | Inhalt |
| --- | --- | --- | --- | --- |
| `player` | figure | 32×32 | 32×48 | Der Spieler (Fakultätsmitglied): warme Orange- und Cremetöne. |
| `ally` | figure | 32×32 | 32×48 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. |
| `grunt` | figure | 32×32 | 32×48 | Gegner Auto-Grader: kalte Cyan-Töne. |
| `drone` | figure | 32×32 | 32×48 | Gegner Chatbot-Drohne: kalte Töne, schwebt. |
| `slide-bot` | figure | 48×48 | 48×64 | Gegner Folien-Roboter: groß und schwer. |
| `server` | figure | 64×64 | 64×96 | Der Server im Raum 5, belegt 2 x 2 Kacheln. |
| `shot-player` | projectile | 8×8 | 8×8 | Schuss des Spielers (warm, gelb). |
| `shot-enemy` | projectile | 8×8 | 8×8 | Schuss eines Gegners (rot: nur für Bedrohungen). |
| `floor` | tile | 32×32 | 64×32 | Bodenkachel, dunkles Blaugrün mit hellerem Raster. Flach 32x32, isometrisch eine 64x32-Raute. |
| `wall-back` | tile | 32×32 | 64×64 | Rückwand von vorn gesehen (ein Band), flache Ansicht. Eine Kachel, kachelbar nach links und rechts. |
| `wall-side` | tile | 32×32 | 64×64 | Seiten- und Vorderwand: eine niedrige Kante. |
| `desk` | tile | 32×32 | 64×48 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. |
| `chest` | tile | 32×32 | 64×48 | Waffenkiste. Eine Kachel. |
| `door-exit-closed` | tile | 32×32 | 64×32 | Ausgang, geschlossen (Rot nur als Warnung). Eine Kachel. |
| `door-exit-open` | tile | 32×32 | 64×32 | Ausgang, offen (Amber). Eine Kachel. |
| `door-entrance` | tile | 32×32 | 64×32 | Eingang, hinter dem Spieler geschlossen. Eine Kachel. |

Weitere Schlüssel kommen mit späteren Aufgaben (siehe `docs/tasks/`). Das Spiel ignoriert Schlüssel, die es nicht kennt.
