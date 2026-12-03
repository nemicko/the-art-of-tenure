# Texturen einbauen

Für das Team, das die Grafiken liefert. Das Spiel braucht **keine Codeänderung**: PNG ablegen, im Manifest eintragen, fertig. Fehlt eine Textur, zeichnet das Spiel seinen Platzhalter.

## So geht es

1. PNG nach `client/assets/textures/` legen, zum Beispiel `player.png`.
2. In [`manifest.json`](manifest.json) bei dem Schlüssel `"file": "player.png"` eintragen (statt `null`).
3. Prüfen: `npm test` (Test `test/assets.test.js` prüft Manifest, Dateien und Größen) und `http://localhost:8080/?demo=1` ansehen.
4. Mehrere Bilder einer Animation liegen **nebeneinander** in einer Datei (ein Streifen). In `flat` stehen `frame` (Größe eines Bildes in Pixeln), `frames` (Anzahl) und `fps` (Bilder pro Sekunde, 0 = steht).

## Regeln

- PNG mit Transparenz, **Pixelart ohne Weichzeichnen** (das Spiel skaliert mit harten Pixeln).
- `"file"` ist die Datei der flachen Ansicht. Ist sie `null` oder fehlt, zeichnet das Spiel den Platzhalter. Die Bildgröße richtet sich nach `flat` im Manifest. Das Spiel kennt nur die flache 2D-Ansicht (FLAT-VIEW).
- Eine Kachel ist **32×32** Pixel, gerade von oben. Hohe Dinge (Deckung, Kiste, Kaffeemaschine) haben einen Rahmen von 32×48: Der Fuß steht auf der unteren Kachel, `anchor` ist `[0, 1/3]`.
- Stil nach `Style ServerRoom` (`aim/tenure/tenure.aim`) und dem Foto `docs/look/server-room-practice-range.jpg`: Spieler und Kollegen warm (Orange, Creme), Maschinen kalt (Cyan, Teal), **Rot nur für Bedrohungen**, Amber für Schilder und Warnstreifen.
- `anchor` ist der Punkt des Bildes, der auf der Position im Raum liegt, als Bruchteil von Breite und Höhe. Bei Figuren sind das die Füße.

## Schlüssel

Erzeugt aus `manifest.json` (`node design/assets-preview/export-textures.mjs` schreibt die Dateien und das Manifest). Eine Zeile je Schlüssel: Rahmen in Pixeln × Anzahl der Bilder.

| Schlüssel | Art | Rahmen × Bilder | Inhalt |
| --- | --- | --- | --- |
| `player` | figure | 32×32 × 2 | Der Spieler (Fakultätsmitglied): warme Orange- und Cremetöne. |
| `ally` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. |
| `grunt` | figure | 32×32 × 2 | Gegner Auto-Grader: kalte Cyan-Töne. |
| `drone` | figure | 32×32 × 4 | Gegner Chatbot-Drohne: kalte Töne, schwebt. |
| `slide-bot` | figure | 48×48 × 2 | Gegner Folien-Roboter: groß und schwer. |
| `server` | figure | 64×64 × 4 | Der Server im Raum 5, belegt 2 x 2 Kacheln. |
| `shot-player` | projectile | 8×8 × 2 | Schuss des Spielers (warm, gelb). |
| `shot-enemy` | projectile | 8×8 × 3 | Schuss eines Gegners (rot: nur für Bedrohungen). |
| `floor` | tile | 32×32 × 1 | Bodenkachel, dunkles Blaugrün mit hellerem Raster. Flach 32x32, isometrisch eine 64x32-Raute. |
| `wall-back` | tile | 32×32 × 1 | Rückwand von vorn gesehen (ein Band), flache Ansicht. Eine Kachel, kachelbar nach links und rechts. |
| `wall-side` | tile | 32×32 × 1 | Seiten- und Vorderwand: eine niedrige Kante. |
| `desk` | tile | 32×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. |
| `chest` | tile | 32×48 × 1 | Waffenkiste. Eine Kachel. |
| `door-exit-closed` | tile | 32×32 × 1 | Ausgang, geschlossen (Rot nur als Warnung). Eine Kachel. |
| `door-exit-open` | tile | 32×32 × 1 | Ausgang, offen (Amber). Eine Kachel. |
| `door-entrance` | tile | 32×32 × 1 | Eingang, hinter dem Spieler geschlossen. Eine Kachel. |
| `ally-1` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 1, Vorschlag der Grafik) |
| `ally-2` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 2, Vorschlag der Grafik) |
| `ally-3` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 3, Vorschlag der Grafik) |
| `player-walk` | figure | 32×32 × 4 | player: walking cycle. Falls back to the plain 'player' texture. |
| `player-shoot` | figure | 32×32 × 3 | player: shooting or attacking. Falls back to the plain 'player' texture. |
| `player-logout` | figure | 32×32 × 7 | player: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'player' texture. |
| `ally-1-walk` | figure | 32×32 × 4 | ally-1: walking cycle. Falls back to the plain 'ally-1' texture. |
| `ally-1-shoot` | figure | 32×32 × 3 | ally-1: shooting or attacking. Falls back to the plain 'ally-1' texture. |
| `ally-1-logout` | figure | 32×32 × 7 | ally-1: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'ally-1' texture. |
| `ally-2-walk` | figure | 32×32 × 4 | ally-2: walking cycle. Falls back to the plain 'ally-2' texture. |
| `ally-2-shoot` | figure | 32×32 × 3 | ally-2: shooting or attacking. Falls back to the plain 'ally-2' texture. |
| `ally-2-logout` | figure | 32×32 × 7 | ally-2: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'ally-2' texture. |
| `ally-3-walk` | figure | 32×32 × 4 | ally-3: walking cycle. Falls back to the plain 'ally-3' texture. |
| `ally-3-shoot` | figure | 32×32 × 3 | ally-3: shooting or attacking. Falls back to the plain 'ally-3' texture. |
| `ally-3-logout` | figure | 32×32 × 7 | ally-3: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'ally-3' texture. |
| `grunt-walk` | figure | 32×32 × 4 | grunt: walking cycle. Falls back to the plain 'grunt' texture. |
| `grunt-shoot` | figure | 32×32 × 3 | grunt: shooting or attacking. Falls back to the plain 'grunt' texture. |
| `grunt-logout` | figure | 32×32 × 5 | grunt: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'grunt' texture. |
| `drone-walk` | figure | 32×32 × 4 | drone: walking cycle. Falls back to the plain 'drone' texture. |
| `drone-shoot` | figure | 32×32 × 3 | drone: shooting or attacking. Falls back to the plain 'drone' texture. |
| `drone-logout` | figure | 32×32 × 5 | drone: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'drone' texture. |
| `slide-bot-walk` | figure | 48×48 × 4 | slide-bot: walking cycle. Falls back to the plain 'slide-bot' texture. |
| `slide-bot-shoot` | figure | 48×48 × 3 | slide-bot: shooting or attacking. Falls back to the plain 'slide-bot' texture. |
| `slide-bot-logout` | figure | 48×48 × 5 | slide-bot: dissolving into warm pixels when defeated (LOG-OUT). Falls back to the plain 'slide-bot' texture. |
| `cover-1` | tile | 32×48 × 1 | Cover look of room 1 (kitchen counter, seats, shelf, desk, rack). Falls back to 'desk'. |
| `cover-2` | tile | 32×32 × 1 | Cover look of room 2 (kitchen counter, seats, shelf, desk, rack). Falls back to 'desk'. |
| `cover-3` | tile | 32×48 × 1 | Cover look of room 3 (kitchen counter, seats, shelf, desk, rack). Falls back to 'desk'. |
| `cover-4` | tile | 32×48 × 1 | Cover look of room 4 (kitchen counter, seats, shelf, desk, rack). Falls back to 'desk'. |
| `cover-5` | tile | 32×48 × 1 | Cover look of room 5 (kitchen counter, seats, shelf, desk, rack). Falls back to 'desk'. |
| `ally-1-tell` | figure | 32×32 × 6 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 1, Vorschlag der Grafik) (ally-1-tell, aus den Modellen der Grafik) |
| `ally-2-tell` | figure | 32×32 × 6 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 2, Vorschlag der Grafik) (ally-2-tell, aus den Modellen der Grafik) |
| `ally-3-tell` | figure | 32×32 × 6 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (Typ 3, Vorschlag der Grafik) (ally-3-tell, aus den Modellen der Grafik) |
| `coffee-machine` | tile | 32×48 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (coffee-machine, aus den Modellen der Grafik) |
| `server-damaged` | figure | 64×64 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (server-damaged, aus den Modellen der Grafik) |
| `sign-1` | tile | 160×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (sign-1, aus den Modellen der Grafik) |
| `sign-2` | tile | 160×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (sign-2, aus den Modellen der Grafik) |
| `sign-3` | tile | 160×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (sign-3, aus den Modellen der Grafik) |
| `sign-4` | tile | 160×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (sign-4, aus den Modellen der Grafik) |
| `sign-5` | tile | 160×32 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (sign-5, aus den Modellen der Grafik) |
| `chest-empty` | tile | 32×48 × 1 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (chest-empty, aus den Modellen der Grafik) |
| `weapon-chalk-shotgun` | icon | 24×16 × 1 | Waffe als Symbol (Glücksrad der Waffenkiste, Seitenansicht) |
| `weapon-citation-gun` | icon | 24×16 × 1 | Waffe als Symbol (Glücksrad der Waffenkiste, Seitenansicht) |
| `weapon-beer-bottle` | icon | 24×16 × 1 | Goldene Bierflasche (Seltenheit Gold) als Symbol |
| `player-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (player-hit, aus den Modellen der Grafik) |
| `ally-1-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (ally-1-hit, aus den Modellen der Grafik) |
| `ally-2-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (ally-2-hit, aus den Modellen der Grafik) |
| `ally-3-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (ally-3-hit, aus den Modellen der Grafik) |
| `grunt-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (grunt-hit, aus den Modellen der Grafik) |
| `grunt-spawn` | figure | 32×32 × 8 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (grunt-spawn, aus den Modellen der Grafik) |
| `drone-hit` | figure | 32×32 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (drone-hit, aus den Modellen der Grafik) |
| `drone-spawn` | figure | 32×32 × 6 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (drone-spawn, aus den Modellen der Grafik) |
| `slide-bot-hit` | figure | 48×48 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (slide-bot-hit, aus den Modellen der Grafik) |
| `slide-bot-spawn` | figure | 48×48 × 9 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (slide-bot-spawn, aus den Modellen der Grafik) |
| `fx-flash-red-pen` | figure | 10×10 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-flash-red-pen, aus den Modellen der Grafik) |
| `fx-flash-chalk-shotgun` | figure | 10×10 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-flash-chalk-shotgun, aus den Modellen der Grafik) |
| `fx-flash-citation-gun` | figure | 10×10 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-flash-citation-gun, aus den Modellen der Grafik) |
| `fx-impact-wall` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-wall, aus den Modellen der Grafik) |
| `fx-impact-enemy` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-enemy, aus den Modellen der Grafik) |
| `fx-impact-person` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-person, aus den Modellen der Grafik) |
| `chest-open` | tile | 32×48 × 3 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (chest-open, aus den Modellen der Grafik) |
| `door-exit-opening` | figure | 32×32 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (door-exit-opening, aus den Modellen der Grafik) |
| `health-pack` | prop | 16×16 × 2 | Gesundheitspaket (Kaffeetasse mit Plus): heilt den Spieler (HEALTH-PACK) |
| `weapon-red-pen` | icon | 24×16 × 1 | Roter Stift als Symbol (in der Hand des Spielers) |
| `shot-ally` | figure | 8×8 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (shot-ally, aus den Modellen der Grafik) |
| `fx-shot-back` | figure | 8×8 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-shot-back, aus den Modellen der Grafik) |
| `fx-impact-wall-ink` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-wall-ink, aus den Modellen der Grafik) |
| `fx-impact-wall-chalk` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-wall-chalk, aus den Modellen der Grafik) |
| `fx-impact-wall-card` | figure | 10×10 × 3 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (fx-impact-wall-card, aus den Modellen der Grafik) |
| `cat-idle` | figure | 16×16 × 2 | Katze (Haustier) steht (PET-CAT) |
| `cat-walk` | figure | 16×16 × 4 | Katze (Haustier) rennt (PET-CAT) |
| `server-ring` | figure | 64×64 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (server-ring, aus den Modellen der Grafik) |
| `server-call` | figure | 64×64 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (server-call, aus den Modellen der Grafik) |
| `server-hit` | figure | 64×64 × 2 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (server-hit, aus den Modellen der Grafik) |
| `server-destroyed` | figure | 64×64 × 6 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (server-destroyed, aus den Modellen der Grafik) |
| `weapon-red-pen-jammed` | figure | 48×48 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (weapon-red-pen-jammed, aus den Modellen der Grafik) |
| `weapon-chalk-shotgun-jammed` | figure | 48×48 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (weapon-chalk-shotgun-jammed, aus den Modellen der Grafik) |
| `weapon-citation-gun-jammed` | figure | 48×48 × 4 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (weapon-citation-gun-jammed, aus den Modellen der Grafik) |
| `coffee-hit` | tile | 32×48 × 6 | Deckung (Tisch, Regal): Oberseite mit kurzer Vorderseite. Eine Kachel. (coffee-hit, aus den Modellen der Grafik) |
| `decor-notes` | figure | 64×32 × 1 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (decor-notes, aus den Modellen der Grafik) |
| `decor-poster` | figure | 192×32 × 1 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (decor-poster, aus den Modellen der Grafik) |
| `decor-graffiti` | figure | 128×32 × 1 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (decor-graffiti, aus den Modellen der Grafik) |
| `floor-b` | figure | 32×32 × 1 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (floor-b, aus den Modellen der Grafik) |
| `floor-worn` | figure | 32×32 × 1 | Ein Kollege (Ally): warme Farben, gleiche Figur für echte Allies und den Imposter. (floor-worn, aus den Modellen der Grafik) |

Das Spiel ignoriert Schlüssel, die es nicht kennt.
