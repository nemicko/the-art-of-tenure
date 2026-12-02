import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { PLAYER_ID, createRound, run, startSabotage, step } from '../shared/sim.js';
import { SABOTAGE, TUNING } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
const quiet = (extra = {}) => {
  const s = createRound({ roomsData, seed: 'tm', roomNumber: 3, ...extra });
  s.enemies = [];
  return s;
};
const hold = (extra) => ({ [PLAYER_ID]: () => extra });

test('a tester chooses the Impostor, and it changes nothing else about the round', () => {
  const a = createRound({ roomsData, seed: 'same-seed', testMode: true });
  const b = createRound({ roomsData, seed: 'same-seed', testMode: true, impostorId: a.impostorId === 'a1' ? 'a2' : 'a1' });
  assert.notEqual(a.impostorId, b.impostorId);
  assert.deepEqual(a.enemies.map((e) => [e.type, e.x, e.y]), b.enemies.map((e) => [e.type, e.x, e.y]), 'same enemies');
  assert.equal(a.room.variant, b.room.variant);
  assert.throws(() => createRound({ roomsData, seed: 'x', impostorId: 'a9' }));
  assert.equal(a.testMode, true);
  assert.equal(createRound({ roomsData, seed: 'x' }).testMode, false);
});

test('a sabotage starts on demand, before the first sabotage second and in the middle of the pace rules', () => {
  const s = quiet({ testMode: true });
  assert.ok(s.time < TUNING.firstSabotageSecond);
  assert.equal(startSabotage(s, 'back-shot'), null);
  assert.equal(s.sabotage.active.id, 'back-shot');
  assert.equal(s.sabotage.started, 1);
  assert.equal(startSabotage(s, 'weapon-jam'), 'sabotage-in-progress', 'one at a time');
});

test('what cannot happen now says why', () => {
  const s = createRound({ roomsData, seed: 'why', roomNumber: 3 });
  assert.equal(startSabotage(s, 'exit-lock'), 'not-applicable-now', 'the exit is closed');
  assert.equal(startSabotage(s, 'blackout'), 'unknown-or-not-in-first-playable');
  s.allies = s.allies.filter((a) => a.id !== s.impostorId);
  assert.equal(startSabotage(s, 'back-shot'), 'no-impostor');
});

test('the log lists id, room and the round time of the tell, the effect and the end', () => {
  const s = quiet({ testMode: true });
  run(s, {}, 60 * 3);
  assert.equal(startSabotage(s, 'back-shot'), null);
  const tellAt = s.sabotageLog[0].tell;
  assert.ok(Math.abs(tellAt - 3) < 0.05);
  run(s, {}, Math.round((SABOTAGE['back-shot'].tellSeconds + 0.5) * 60));
  const [e] = s.sabotageLog;
  assert.equal(e.sabotage, 'back-shot');
  assert.equal(e.room, 3);
  assert.ok(Math.abs(e.effect - (tellAt + SABOTAGE['back-shot'].tellSeconds)) < 0.05);
  assert.equal(e.status, 'ended');
  assert.ok(e.end >= e.effect);
});

test('the log shows a cancelled tell and the end of a weapon jam by repair', () => {
  const s = quiet({ testMode: true });
  startSabotage(s, 'weapon-jam');
  s.sabotageLog[0].status = 'tell';
  // cancel it by hand through the Impostor being hit during the tell
  s.allies.find((a) => a.id === s.impostorId).hp = 60;
  const impostor = s.allies.find((a) => a.id === s.impostorId);
  impostor.x = s.player.x + 3; impostor.y = s.player.y;
  s.sabotage.started = 1;
  run(s, hold({ aimX: impostor.x, aimY: impostor.y, fire: true, accuse: true }), 12);
  assert.equal(s.sabotageLog[0].status, 'cancelled');
  assert.ok(s.sabotageLog[0].end >= s.sabotageLog[0].tell);

  const t = quiet({ testMode: true, seed: 'tm2' });
  startSabotage(t, 'weapon-jam');
  run(t, hold({ repairWay: 'wait' }), 60 * 14);
  const [e] = t.sabotageLog;
  assert.equal(e.status, 'ended');
  assert.ok(e.effect !== null && e.end - e.effect >= 11.5, 'the jam lasted until it was repaired');
});

test('the server offers test mode only when it was started with it, and then stores no results', async () => {
  for (const testMode of [false, true]) {
    const db = openDatabase(':memory:');
    const server = createApp({ db, version: 't', testMode }).listen(0);
    await new Promise((r) => server.once('listening', r));
    const url = `http://127.0.0.1:${server.address().port}`;
    const config = await (await fetch(`${url}/api/config`)).json();
    assert.equal(config.testMode, testMode);
    const send = (path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const a = await (await send('/api/aliases', { alias: 'Tester One' })).json();
    const res = await send('/api/results', { id: 'tm-result-1', alias: a.alias, key: a.key, outcome: 'loss', lossReason: 'health', roundSeconds: 10, roomsCleared: 0, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'abc', generatorVersion: 1, version: 'v' });
    if (testMode) {
      assert.equal(res.status, 403);
      assert.equal((await res.json()).check, 'test-mode');
      assert.equal((await (await fetch(`${url}/api/leaderboard`)).json()).results.length, 0);
    } else assert.equal(res.status, 201);
    server.close();
    db.close();
  }
});
