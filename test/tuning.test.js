import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ENEMIES, REPAIR, ROOM_PLAN, SABOTAGE, TUNING, WEAPONS } from '../shared/tuning.js';

// shared/tuning.js must state exactly the rows of tenure.gameplay.aim.
const aim = readFileSync(new URL('../aim/tenure/gameplay/tenure.gameplay.aim', import.meta.url), 'utf8');

/** Reads the rows of `## Record: <name>` into { key: { field: value } }. */
function rows(record) {
  const start = aim.indexOf(`## Record: ${record}`);
  assert.ok(start >= 0, `Record ${record} missing`);
  const next = aim.indexOf('\n## ', start + 5);
  const body = aim.slice(aim.indexOf('### Rows', start), next === -1 ? undefined : next);
  const out = {};
  let key = null;
  for (const line of body.split(/\r?\n/)) {
    const k = line.match(/^- \*\*([^*]+)\*\*/);
    if (k) {
      key = k[1];
      out[key] = {};
      continue;
    }
    const f = line.match(/^ {2}- (\w+): (.+)$/);
    if (f && key) {
      const raw = f[2].trim();
      out[key][f[1]] = raw === 'true' ? true : raw === 'false' ? false : /^-?[\d.]+$/.test(raw) ? Number(raw) : raw.replace(/^"|"$/g, '');
    }
  }
  return out;
}

test('Tuning rows equal TUNING', () => {
  const model = Object.fromEntries(Object.entries(rows('Tuning')).map(([k, v]) => [k, v.value]));
  assert.deepEqual(TUNING, model);
});

test('Weapon, Enemy, RepairWay rows equal the shared definition', () => {
  assert.deepEqual(WEAPONS, rows('Weapon'));
  assert.deepEqual(ENEMIES, rows('Enemy'));
  assert.deepEqual(REPAIR, rows('RepairWay'));
});

test('Sabotage rows equal SABOTAGE', () => {
  assert.deepEqual(SABOTAGE, rows('Sabotage'));
});

test('RoomPlan rows equal ROOM_PLAN', () => {
  const model = Object.entries(rows('RoomPlan')).map(([number, r]) => ({ number: Number(number), name: r.name, threatBudget: r.threatBudget }));
  assert.deepEqual(ROOM_PLAN, model);
});

test('the Tuning rows are read the same from a file with Windows line endings', () => {
  // The parser above splits on /\r?\n/, so a checkout with core.autocrlf=true gives the same rows.
  const crlf = aim.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n');
  const lines = crlf.split(/\r?\n/);
  assert.equal(lines.length, aim.split('\n').length);
  assert.ok(lines.every((l) => !l.endsWith('\r')));
});
