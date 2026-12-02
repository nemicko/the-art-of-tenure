# Hörsaal-Demo: Szene und Gegnerbeispiele

Übergabe von Game Design für `tenure.hoersaal_demo.game_design#Output:SceneHandoff`. Alle Regeln und Werte, auf die sich diese Seite stützt, stehen im [Gameplay-Intent](../../aim/tenure/gameplay/tenure.gameplay.aim). Diese Seite wählt nur die Szene und rechnet Beispiele vor. Den Startzustand gibt es auch maschinenlesbar in [scene.json](scene.json).

**Koordinaten.** Kacheln werden als `(x, y)` angegeben: x ist die Spalte, y die Zeile der Karte, so wie sie in `design/rooms/rooms.json` steht, und `(0, 0)` liegt oben links. Eine Figur steht auf der Mitte ihrer Kachel, also bei `(x + 0.5, y + 0.5)`. Abstände werden zwischen diesen Mittelpunkten in Kacheln gemessen. Falls der Controller-Vertrag des Architect andere Koordinaten festlegt, gelten seine, und diese Seite wird umgerechnet.

## Die Szene

| Was | Festlegung | Regel |
| --- | --- | --- |
| Raum | 2, Hörsaal, Variante **a** (Sitzreihen mit Mittelgang), nicht gespiegelt | `Record:RoomPlan[2]`, ROOM-MAPS |
| Seed | `hoersaal-demo`, wie in `shared/demoScene.js` von Development (PR #14) | RANDOM-FROM-SEED |
| Spieler | Start auf (1, 7), Gesundheit 100, hält den Rotstift | ARRIVAL, WEAPON-CHOICE, `Record:Tuning[playerMaxHealth]` |
| Kiste | (18, 2), enthält die **chalk-shotgun** | WEAPON-CHOICE, PICKUP |
| Grunts | (15, 5), (16, 8), (15, 12) | `Record:Enemy[grunt]`, GRUNT-CHASE |
| Drones | (18, 4), (18, 11) | `Record:Enemy[drone]`, DRONE-DISTANCE, DRONE-SIGHT |
| Bedrohung | 3 × 1 + 2 × 2 = 7 = Budget von Raum 2 | ROOM-ORDER |
| Türen | Der Eingang (0, 7)/(0, 8) ist zu Beginn geschlossen. Der Ausgang (21, 7)/(21, 8) öffnet erst, wenn alle Gegner besiegt sind. | LEVEL-CURVE, ROOM-LOCK |
| Nicht in der Demo | Allies, Impostor und Sabotagen. Die Ally-Startfelder bleiben leerer Boden. | DEMO-SCOPE |

```
   0123456789012345678901
 0 ######################
 1 #....................#
 2 #.....c..c..c.....T..#     T  Kiste mit chalk-shotgun
 3 #.....c..c..c........#
 4 #.....c..c..c.....D..#     D  Drone
 5 #.....c..c..c..G.....#     G  Grunt
 6 #....................#
 7 EP...................X     P  Spieler, Rotstift
 8 E...............G....X
 9 #....................#
10 #.....c..c..c........#
11 #.....c..c..c.....D..#
12 #.....c..c..c..G.....#
13 #.....c..c..c........#
14 #....................#
15 ######################
```

**Warum diese Wahl.** Die chalk-shotgun ist das Gegenstück zum Rotstift (6 Schrot aus kurzer Distanz gegen einen präzisen Einzelschuss), deshalb ist der Wechsel mit Q sofort spürbar. Die Kiste steht hinter den Gegnern auf der Bühne. Wer sie holen will, muss also kämpfen, und im selben Durchlauf sieht man beide Gegnerarten. Die Variante a hat freie Gänge (Zeilen 1, 6 bis 9 und 14) und Sitzreihen, hinter denen die Drone in Deckung verschwindet.

**Ablauf in einem Durchlauf.**
1. Grunt 2 kommt die Zeile 8 entlang direkt auf den Spieler zu.
2. Die Drones fliegen näher, bis sie 4 bis 6 Kacheln entfernt sind und Sicht haben, und feuern dann.
3. Der Spieler kämpft sich über den Mittelgang zur Kiste, nimmt mit E die chalk-shotgun auf und wechselt mit Q.

## Beispiele für Quality Control

Jedes Beispiel startet in Raum 2a ohne Spiegelung. Im Raum sind nur die genannten Figuren, der Spieler gibt keine Eingaben, und die Zeit läuft ab dem ersten Simulationsschritt. Erwartete Zeitpunkte gelten auf einen Simulationsschritt genau, weil die Schrittweite beim Architect liegt. Werte: Körperradius 0,4. Grunt: 3 Kacheln/s, Schaden 5, alle 1,0 s. Drone: 2,5 Kacheln/s, Schaden 6, alle 1,5 s, Abstand 4 bis 6, Reichweite 8, Zielen 0,5 s, Schussgeschwindigkeit 6 Kacheln/s.

### G1: Grunt nähert sich und greift bei Kontakt an

- **Start:** Spieler auf (6, 8), ein Grunt auf (16, 8), Abstand 10. Zeile 8 ist dazwischen frei.
- **Erwartet:**
  - Der Grunt läuft geradeaus die Zeile 8 entlang nach links.
  - Kontakt entsteht bei einem Abstand von 0,8, nach (10 − 0,8) / 3 = **3,07 s**.
  - Ab dem Kontakt bleibt der Grunt stehen. Die Gesundheit des Spielers fällt auf 95 bei 3,07 s, auf 90 bei 4,07 s und auf 85 bei 5,07 s.
  - Bei 10,0 s sind es 7 Treffer, die Gesundheit ist **65**.
- **Regeln:** GRUNT-CHASE, BODY, `Record:Enemy[grunt]`.

### G2: Grunt ohne Sicht

- **Start:** Spieler auf (10, 3), Grunt auf (14, 3). Die Sitzreihe (12, 2) bis (12, 5) steht dazwischen.
- **Erwartet:**
  - Der Grunt läuft auch ohne Sicht los.
  - Er betritt keine Deckungskachel und geht um die Reihe herum über die nähere Lücke, Zeile 1.
  - Danach greift er wie in G1 an.
- **Regeln:** GRUNT-CHASE.

### D1: Drone vor der Deckung, im richtigen Abstand

- **Start:** Spieler auf (6, 7), Drone auf (11, 7), Abstand 5. Zeile 7 ist frei, die Drone hat also Sicht.
- **Erwartet:**
  - Die Drone bleibt auf (11, 7) stehen.
  - Sie zielt sichtbar 0,5 s und feuert dann. Danach feuert sie alle 1,5 s: bei 0,5 s, 2,0 s, 3,5 s und so weiter.
  - Jeder Schuss trifft nach (5 − 0,4) / 6 = 0,77 s, also bei 1,27 s, 2,77 s usw. Die Gesundheit sinkt jeweils um 6.
  - Bei 10,0 s sind 6 Schüsse eingeschlagen, die Gesundheit ist **64**.
- **Regeln:** DRONE-DISTANCE, DRONE-SIGHT, SIGHT.

### D2: Drone zu nah

- **Start:** Spieler auf (6, 7), Drone auf (8, 7), Abstand 2.
- **Erwartet:**
  - Die Drone fliegt geradeaus vom Spieler weg.
  - Nach 0,8 s erreicht sie Abstand 4 bei (10, 7) und bleibt dort.
  - Weil sie die ganze Zeit Sicht hat, feuert sie trotzdem bei 0,5 s. Dieser Schuss trifft bei 0,98 s.
- **Regeln:** DRONE-DISTANCE, DRONE-SIGHT.

### D3: Drone zu weit weg

- **Start:** Spieler auf (2, 7), Drone auf (19, 7), Abstand 17.
- **Erwartet:**
  - Die Drone fliegt auf den Spieler zu.
  - Bei 3,6 s ist der Spieler in Reichweite 8. Sie zielt und feuert bei 4,1 s im Flug.
  - Bei 4,4 s ist sie auf Abstand 6, bei (8, 7), und bleibt dort stehen.
- **Regeln:** DRONE-DISTANCE, DRONE-SIGHT.

### D4: Drone hinter der Deckung

- **Start:** Spieler auf (10, 3), Drone auf (14, 3), Abstand 4. Die Linie zwischen beiden kreuzt die Deckungskachel (12, 3), also keine Sicht.
- **Erwartet:**
  - Solange die Linie eine Deckung kreuzt, zielt die Drone nicht und feuert nicht.
  - Sie fliegt auf dem kürzesten Weg auf den Spieler zu, ohne eine Deckung zu betreten.
  - Der erste Schuss fällt genau 0,5 s nach dem ersten Schritt mit Sicht.
  - Verliert sie die Sicht während des Zielens, bricht das Zielen ab und es fällt kein Schuss.
  - Schüsse des Spielers in Richtung der Drone enden an (12, 3). Die Drone behält ihre 30 Gesundheit.
- **Regeln:** SIGHT, DRONE-DISTANCE, DRONE-SIGHT, MOVE-AIM-FIRE.

### W1: Waffe aufnehmen und wechseln (für Development)

- **Kiste:** Vom Spieler auf (17, 2) hat die Kiste den Abstand 1,0 ≤ 1,5. E nimmt die chalk-shotgun und hält sie. Ein zweites E hat keine Wirkung. Vom Spieler auf (16, 2), Abstand 2,0, passiert bei E nichts.
- **Wechsel:** Q wechselt zwischen Rotstift und chalk-shotgun.
- **Feuern:**
  - Die chalk-shotgun feuert 6 Schrote gleichzeitig, mit −15°, −9°, −3°, +3°, +9° und +15° zur Zielrichtung.
  - Jeder Schrot fliegt 14 Kacheln/s und höchstens 5 Kacheln weit. Jeder trifft mit Schaden 8.
  - Der Rotstift schießt einzeln: 14 Kacheln/s, 12 Kacheln weit, Schaden 10. Ein Grunt (20) fällt nach 2 Treffern.
- **Regeln:** PICKUP, WEAPON-CHOICE, SHOT-FLIGHT, `Record:Weapon`.

## Offene Entscheidungen

| Frage | Rolle |
| --- | --- |
| Festlegen, wie die Szene im Testmodus geladen wird (scene.json oder eigener Startzustand) | Architect, Quality Control |
| Koordinaten und Schrittweite im Controller-Vertrag. Diese Seite nimmt Kachelmitten und Sekunden an. | Architect |
| Wie ein kürzester Weg Ecken behandelt (diagonal an Deckung vorbei oder nicht). Bis zur Entscheidung prüft G2 nur, dass kein Deckungsfeld betreten wird. | Game Design, mit Quality Control |
| Körpergröße von slide-bot und Server | Game Design, später |
