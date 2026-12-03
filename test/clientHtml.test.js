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
  for (const id of ['round-flat', 'repair-panel', 'round-overlay']) assert.ok(stage.includes(`id="${id}"`), `#${id} is in the stage`);
});

test('the views only draw: no renderer writes into the state of the round', () => {
  const code = readFileSync(new URL('../client/src/roundRenderer.js', import.meta.url), 'utf8');
  assert.ok(!/state(\.\w+)+\s*=[^=]/.test(code), 'the renderer assigns to a property of the state');
  assert.ok(!/state\.__/.test(code));
});

test('there is only the flat view: no view switch and no isometric canvas in the round screen', () => {
  const round = html.slice(html.indexOf('<section id="round-screen"'));
  assert.ok(!round.includes('data-round-view') && !round.includes('round-iso'));
  const code = readFileSync(new URL('../client/src/roundRenderer.js', import.meta.url), 'utf8');
  assert.ok(!/iso/i.test(code.replace(/ISO/g, '')) || !/'iso'/.test(code), 'no isometric branch in the renderer');
});

test('every property a client class reads through `this` is defined somewhere in that class', () => {
  // A leftover `this.canvases` after a refactoring leaves a blank page; this catches that kind of mistake without a browser.
  for (const file of ['round.js', 'lobby.js', 'net.js', 'roundRenderer.js', 'assets.js']) {
    const code = readFileSync(new URL(`../client/src/${file}`, import.meta.url), 'utf8');
    const used = new Set([...code.matchAll(/\bthis\.(\w+)/g)].map((m) => m[1]));
    const defined = new Set([
      ...[...code.matchAll(/\bthis\.(\w+)\s*(?:\?\?)?=(?!=)/g)].map((m) => m[1]),
      ...[...code.matchAll(/^ {2}(?:async |static |get |set )?(\w+)\s*\(/gm)].map((m) => m[1]),
      ...[...code.matchAll(/^ {2}(\w+)\s*=/gm)].map((m) => m[1]),
    ]);
    // Hooks such as this.onLeaveOnline?.() are set by the module that creates the object.
    const missing = [...used].filter((n) => !defined.has(n) && !/^on[A-Z]/.test(n));
    assert.deepEqual(missing, [], `${file} reads this.${missing.join(', this.')} but never defines it`);
  }
});

test('landing: the start screen has the two choices and no level viewer (LANDING)', () => {
  const start = html.slice(html.indexOf('<section id="name-screen"'), html.indexOf('<section id="round-screen"'));
  const mains = [...start.matchAll(/<button id="([^"]+)"[^>]*class="[^"]*start-main[^"]*"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2].trim()]);
  assert.deepEqual(mains, [['start-run', 'Single player'], ['start-online', 'Multiplayer']]);
  for (const id of ['game-flat', 'level-screen', 'seed-form', 'download-json', 'download-xml']) assert.ok(!ids.includes(id), `#${id} is gone`);
  const main = readFileSync(new URL('../client/src/main.js', import.meta.url), 'utf8');
  assert.match(main, /\$\('start-run'\)\.addEventListener\('click', \(\) => openRound\('run'\)\)/);
  assert.match(main, /\$\('start-online'\)\.addEventListener\([\s\S]*?lobby\.open\(\)/);
  assert.match(main, /\$\('start-round'\)\.addEventListener\('click', \(\) => openRound\('demo'\)\)/, 'the lecture hall demo stays a secondary link');
  for (const file of ['main.js', 'api.js', 'lobby.js']) {
    const code = readFileSync(new URL(`../client/src/${file}`, import.meta.url), 'utf8');
    assert.ok(!/createLevel|seed-form|download-json|level-screen|api\/levels|api\/players/.test(code), `${file} has no level viewer`);
  }
});
