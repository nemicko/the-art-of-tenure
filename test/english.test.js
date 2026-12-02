import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// All player-facing text is English (design/HANDOFF.md, decisions of rotation 3). Comments may be in any language.
const GERMAN = /[äöüßÄÖÜ]|\b(Raum|Räume|Waffe|Waffen|Spieler|Gegner|Kollege|Kollegen|Runde|Ergebnis|Rangliste|nicht|und|oder|Zeichen|Schlüssel|Verbindung|Fehler|Ausgang|Eingang|Spiel|Zurück|gespeichert|erledigt|Sieg|Niederlage|zufällig|Gesundheit|Beitreten|Imposter|Warten|Tastenspam|Leertaste|Reparieren|Neustart|Bewegen|Zielen|Feuern|Aufnehmen|Wechseln|Beschuldigen|Kamera|Namen|Weiter|Nochmal|Speichern)\b/;

const strip = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
const dir = (d) => readdirSync(new URL(`../${d}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`);

// The level viewer of the scaffold (flatRenderer, props) and the tests are not part of the round.
const FILES = ['client/index.html', ...dir('client/src').filter((f) => !/(flatRenderer|props)\.js$/.test(f)), ...dir('shared').filter((f) => !/levelGenerator|levelFormat/.test(f)), ...dir('server')];

test('no German text in the client, the shared rules and the server', () => {
  const found = [];
  for (const file of FILES) {
    strip(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).split('\n').forEach((line, i) => {
      const m = line.match(GERMAN);
      if (m) found.push(`${file}:${i + 1}: "${m[0]}" in ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(found, []);
});
