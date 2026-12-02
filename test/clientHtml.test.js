import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// client/index.html and the code that addresses it must agree: no id twice, and
// every id the code looks up exists (this is the kind of mistake that leaves a
// blank page, e.g. a missing element in $('...') stops the whole round).
const html = readFileSync(new URL('../client/index.html', import.meta.url), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test('no id appears twice in index.html', () => {
  const dup = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  assert.deepEqual(dup, []);
});

test('every id the client code looks up exists in index.html', () => {
  for (const file of ['round.js', 'main.js']) {
    const code = readFileSync(new URL(`../client/src/${file}`, import.meta.url), 'utf8');
    const used = new Set();
    for (const m of code.matchAll(/\$\('([^']+)'\)/g)) used.add(m[1]);
    for (const m of code.matchAll(/\$\(`([^`$]*)\$\{[^}]*\}([^`]*)`\)/g)) {
      // templates like hud-weapon-${i}: check the prefix exists at least once
      const prefix = m[1];
      assert.ok(ids.some((id) => id.startsWith(prefix)), `${file}: no element starts with "${prefix}"`);
    }
    for (const id of used) assert.ok(ids.includes(id), `${file} uses #${id}, which index.html does not have`);
  }
});

test('the round screen is there once, with its canvases and the repair panel inside the stage', () => {
  assert.equal((html.match(/<section id="round-screen"/g) ?? []).length, 1);
  const round = html.slice(html.indexOf('<section id="round-screen"'));
  const stage = round.slice(round.indexOf('<div class="stage">'));
  for (const id of ['round-flat', 'round-iso', 'repair-panel', 'round-overlay']) assert.ok(stage.includes(`id="${id}"`), `#${id} is in the stage`);
});

test('the views only draw: no renderer writes into the state of the round', () => {
  const code = readFileSync(new URL('../client/src/roundRenderer.js', import.meta.url), 'utf8');
  assert.ok(!/state(\.\w+)+\s*=[^=]/.test(code), 'the renderer assigns to a property of the state');
  assert.ok(!/state\.__/.test(code));
});
