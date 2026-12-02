# Aufgaben für das spielbare Spiel

Kleine Aufgaben, die nacheinander abgearbeitet werden. Jede Aufgabe hat eine eigene Datei mit Abnahmekriterium und einem Übergabeblock. Wer eine Aufgabe fertig hat, trägt sie in der Tabelle als **fertig** ein, füllt den Übergabeblock aus und nimmt die nächste offene.

Die Quelle der Ideen ist die Datei [`Anforderungen`](../../Anforderungen) (Game Design Doc ROOT ACCESS). Was ein Spiel muss, steht verbindlich in den `.aim`-Dateien unter `aim/`. Eine Aufgabe, die ein neues Verhalten braucht, das dort fehlt, legt zuerst die Anforderung in der zuständigen Intent-Datei an. Danach wird gebaut.

## Reihenfolge

| Nr. | Phase | Aufgabe | Hängt ab von | Status |
| --- | --- | --- | --- | --- |
| [T01](T01.md) | A Grundlage | Textur-Pipeline: Platz, Manifest, Lader mit Platzhalter-Rückfall | – | **fertig** |
| [T02](T02.md) | A Grundlage | Mehrere Räume: Ausgang → nächster Raum, Heilung, Raumname | T01 (nicht zwingend) | **fertig** |
| [T14](T14.md) | A Grundlage | Gegner-KI von Quality Control einbauen | T02 | **fertig** |
| [T03](T03.md) | A Grundlage | Runde als Ganzes: Zeitlimit, Sieg, Niederlage, Ergebnis-Bildschirm | T02 | **fertig** |
| [T04](T04.md) | B Kollegen und Imposter | Kollegen: drei Allies folgen und schießen | T02 | **fertig** |
| [T05](T05.md) | B Kollegen und Imposter | Imposter und Tells: ein versteckter Ally, Glitch, falsche Tells | T04 | **fertig** |
| [T06](T06.md) | B Kollegen und Imposter | Sabotage 1: weapon-jam mit Reparatur (Minigame, Warten, Tastenspam) | T05 | **fertig** |
| [T07](T07.md) | B Kollegen und Imposter | Sabotage 2: exit-lock und back-shot | T06 | **fertig** |
| [T08](T08.md) | B Kollegen und Imposter | Beschuldigen: Shift, Imposter erledigen, falsche Anklage | T05 | **fertig** |
| [T09](T09.md) | C Finale | Server-Raum: Server, Ringschüsse, Drohnen bei halber Gesundheit | T02 | **fertig** |
| [T10](T10.md) | C Finale | Ergebnisse speichern und Rangliste | T03, T08 | **fertig** |
| [T11](T11.md) | C Finale | Testmodus für Quality Control | T08, T09 | **fertig** |
| [T12](T12.md) | C Finale | Sound und Hinweiston der Tells | T07 | **fertig** |
| [T13](T13.md) | C Finale | Isometrische Ansicht: alle neuen Dinge auch dort | T09 | **fertig, überholt durch T16** |
| [T15](T15.md) | A Grundlage | Alle Texte auf Englisch (X4) | T16 | **fertig** |
| [T16](T16.md) | A Grundlage | Nur 2D: isometrische Ansicht und Umschalter entfernen (X3) | – | **fertig** |
| [T17](T17.md) | B Kollegen und Imposter | Neue Regeln in der Simulation (D4) mit den Rechenbeispielen als Tests | T16 | **fertig** (D4 offener Befund) |
| [T18](T18.md) | B Kollegen und Imposter | Texturen im Renderer: Schüsse, Server, Zustände, Deckung je Raum, Ausloggen (X1, X2, X6 bis X8) | T16, Game Design für X5 und X7 | **fertig** (Streifen von Game Design stehen aus) |
| [T19](T19.md) | A Grundlage | Test unter Windows: Zeilenenden in `test/tuning.test.js` (D6) | – | **fertig** |
| [T20](T20.md) | D ROOT ACCESS (Mehrspieler) | [Architect zuerst] Mehrspieler: Server entscheidet, Verbindung, Lobby (T20a bis T20d) | T01 bis T14 | **fertig** |
| [T21](T21.md) | D ROOT ACCESS (Mehrspieler) | Terminals und SI-Netz: Hacken, Körper bleibt stehen | T20 | offen |
| [T22](T22.md) | D ROOT ACCESS (Mehrspieler) | Scanner und Schleusen-Abstimmung | T20 | offen |
| [T23](T23.md) | D ROOT ACCESS (Mehrspieler) | PvE-Director und Items (Dual-Use) | T20 | offen |

## Regeln für jede Aufgabe

1. Neuer Branch `development/<nr>-<kurzname>` von `main`.
2. Die Simulation (`shared/sim.js`) bleibt bildschirmlos und deterministisch. Neue Werte stehen in `shared/tuning.js` und werden von `test/tuning.test.js` gegen die `.aim`-Datei geprüft.
3. Zu jeder Regel gibt es einen Test (`npm test`). Die Darstellung wird im Browser angesehen.
4. Texturen sind nie fest im Code: Jede Figur und Kachel geht über `client/src/assets.js` und hat einen Platzhalter (siehe [T01](T01.md) und `client/assets/README.md`).
5. Am Ende füllt die Person den Übergabeblock der Aufgabe aus und ändert die Zeile in dieser Tabelle.

## Texturen von einem anderen Team

Fertige Grafiken kommen in `client/assets/textures/`. Das Manifest `client/assets/manifest.json` sagt, welche Datei zu welchem Schlüssel gehört. Die Anleitung für das Texturen-Team steht in [`client/assets/README.md`](../../client/assets/README.md).
