# Controller-Vertrag (Vorschlag von Development)

Vorschlag für den Vertrag, den Architect, Development und QA vereinbaren. Er beschreibt, was `shared/sim.js` heute tut. Die verbindliche Regel gehört in `tenure#Requirements[ACTOR-CONTROL]` und `[SHARED-RULES]`, sobald der Architect ihn bestätigt.

## Ein Schritt

Ein Controller ist eine Funktion `(view, actorId) => input`. `view = observe(state)` ist reine Daten (JSON), ohne Funktionen und ohne Zufallsgenerator. Der Schritt dauert fest `1/60` Sekunde (`DT`). Die Uhr und die Bildrate spielen keine Rolle.

```js
view  = { tick, time, phase, exitOpen,
          room: { number, width, height, tiles },
          player:  { x, y, hp, weapons: ['red-pen', null], held, cooldown, aimX, aimY },
          enemies: [{ id, type, x, y, hp, cooldown }],
          chests:  [{ id, x, y, weapon, taken }],
          shots:   [{ id, owner, x, y, dx, dy, damage, left }] }

input = { moveX, moveY,      // -1..1, wird normiert
          aimX, aimY,        // Zielpunkt in Kachelkoordinaten
          fire,              // gehaltene Taste
          pickup,            // E, nur in diesem Schritt
          switchWeapon,      // Q, nur in diesem Schritt
          repairWay,         // 'minigame' | 'wait' | 'mash' (nur bei blockierter Waffe)
          repairPress,       // Leertaste, nur in diesem Schritt (T06)
          accuse }           // Shift gehalten: Schüsse dürfen Allies treffen (T08)
```

Ein Akteur handelt nur über diese Eingabe. Der Avatar hat den Controller des Menschen (Tastatur und Maus), Gegner haben Computer-Controller. Die Simulation behandelt beide gleich: Geschwindigkeit, Angriffstakt, Schaden und Reichweite kommen aus den Records `Tuning`, `Weapon` und `Enemy`.

## Beispiel für einen Schritt

Der Avatar steht bei (3.5, 3.5) und hält den Rotstift. Ein Grunt steht bei (6.5, 3.5).

```js
input = { moveX: 0, moveY: 0, aimX: 6.5, aimY: 3.5, fire: true }
```

Der Rotstift hat eine Feuerrate von 4 pro Sekunde, also schießt er im Schritt 0, 15, 30, … einen Schuss mit Schaden 10. Ein Schuss fliegt mit 20 Kacheln pro Sekunde, endet an der ersten Wand oder Deckung oder am ersten gültigen Ziel (Radius 0,4).

## Koordinaten

Position und Ziel liegen in Kacheln (`x` nach rechts, `y` nach unten, Mitte der Kachel `(x+0.5, y+0.5)`). `shared/projection.js` bildet sie in beiden Ansichten auf den Bildschirm ab und zurück:

| Ansicht | Bildschirm aus Raumposition | Raumposition aus Bildschirm |
| --- | --- | --- |
| flach | `sx = x·32`, `sy = y·32` | `x = sx/32`, `y = sy/32` |
| isometrisch | `sx = (x−y)·32`, `sy = (x+y)·16` | `x = (sx/32 + sy/16)/2`, `y = (sy/16 − sx/32)/2` |

Der Zeiger zielt auf den Boden. Eine Ansicht zeichnet nur den Zustand und ändert nichts an der Runde.

## Zufall und Wiederholung

Alle zufälligen Entscheidungen kommen aus dem Seed (`shared/rng.js`): Gegnerplätze und Streuung der Kreide-Schrotflinte. Gleicher Seed, gleiche Startkonfiguration und gleiche Eingaben je Schritt ergeben gleichen Zustand (`snapshot(state)`). `test/sim.test.js` prüft das bildschirmlos.

## Offen

- Architect: Vertrag bestätigen oder ändern und in `ACTOR-CONTROL` übernehmen.
- Game Design: Testszene festlegen. Bis dahin nutzt `shared/demoScene.js` Raum 2, Variante a, Seed `hoersaal-demo`, Kreide-Schrotflinte in der Kiste und 3 Grunts mit 2 Drones.
- QA: Die Controller von QA (`shared/enemyAI.js`) laufen in der Simulation über den Adapter `shared/enemyControllers.js` (QA-Eingabe `{ move, aim, attack }` wird zu `{ moveX, moveY, aimX, aimY, fire }`). Der Folien-Roboter hat noch keinen eigenen Controller und jagt wie ein Grunt.
