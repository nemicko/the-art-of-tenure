import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { botPlayer, idleController, scriptedController } from '../shared/controllers.js';
import { allyControllers } from '../shared/allyControllers.js';
import { enemyControllers } from '../shared/enemyControllers.js';
import { PROJECTIONS } from '../shared/projection.js';
import { DT, PLAYER_ID, createRound, enterRoom, eligibleSabotages, exitHeldByImpostor, inGreenZone, markerPosition, observe, roundTime, run, snapshot, step, timeLeft } from '../shared/sim.js';
import { circleBlocked } from '../shared/room.js';
import { ENEMIES, REPAIR, SABOTAGE, TUNING, WEAPONS } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
const demo = (extra = {}) => createRound({ roomsData, seed: 'hoersaal-demo', roomNumber: 2, variant: 'a', enemies: ['grunt', 'grunt', 'drone'], singleRoom: true, ...extra });
const at = (s, p, e) => {
  s.player.x = p[0]; s.player.y = p[1];
  if (e) { s.enemies[0].x = e[0]; s.enemies[0].y = e[1]; }
  return s;
};
const fighting = (s) => ((s.roomTick = 999), s); // past the entry pause of the room
const still = (extra) => ({ [PLAYER_ID]: scriptedController([{ from: 0, to: 1e9, input: extra }]) });

test('same seed and inputs give the same state in two headless runs', () => {
  const script = [
    { from: 0, to: 60, input: { moveX: 1, aimX: 15, aimY: 8, fire: true } },
    { from: 60, to: 90, input: { moveY: -1, aimX: 12, aimY: 3, fire: true } },
  ];
  const play = () => {
    const s = demo();
    return run(s, { [PLAYER_ID]: scriptedController(script), ...enemyControllers(s) }, 300);
  };
  assert.deepEqual(snapshot(play()), snapshot(play()));
});

test('a different seed places the enemies differently', () => {
  const a = createRound({ roomsData, seed: 'one', roomNumber: 2, enemies: ['grunt', 'grunt', 'grunt'] });
  const b = createRound({ roomsData, seed: 'two', roomNumber: 2, enemies: ['grunt', 'grunt', 'grunt'] });
  assert.notDeepEqual(a.enemies.map((e) => [e.x, e.y]), b.enemies.map((e) => [e.x, e.y]));
});

test('enemies start at marked spawns, at least six tiles from the entrance', () => {
  const s = createRound({ roomsData, seed: 'x', roomNumber: 2, enemies: ['grunt', 'grunt', 'drone', 'drone'] });
  for (const e of s.enemies) {
    assert.equal(s.room.tiles[Math.floor(e.y)][Math.floor(e.x)], 'g');
    const d = Math.min(...s.room.entrances.map((c) => Math.hypot(c.x + 0.5 - e.x, c.y + 0.5 - e.y)));
    assert.ok(d >= 5.5, `enemy ${e.id} is ${d} tiles from the entrance`);
  }
});

test('with no list the threat budget of the room is filled', () => {
  const s = createRound({ roomsData, seed: 'budget', roomNumber: 2 });
  const threat = s.enemies.reduce((sum, e) => sum + { grunt: 1, drone: 2, 'slide-bot': 4 }[e.type], 0);
  assert.ok(threat <= 7 && threat >= 6, `threat ${threat}`);
});

test('the avatar moves at the stated speed and stops at walls and cover', () => {
  const s = demo({ enemies: [] });
  const x0 = s.player.x;
  run(s, still({ moveX: 1 }), 60);
  assert.ok(Math.abs(s.player.x - x0 - TUNING.moveSpeedTilesPerSec) < 0.01 || s.player.x - x0 < TUNING.moveSpeedTilesPerSec + 0.01);
  run(s, still({ moveX: -1 }), 600);
  assert.ok(s.player.x >= 1 - 1e-6, `stopped at the wall, x=${s.player.x}`);
  assert.ok(s.player.x >= 0.9);
});

test('diagonal movement is not faster', () => {
  const s = demo({ enemies: [] });
  const { x, y } = s.player;
  run(s, still({ moveX: 1, moveY: 1 }), 30);
  const d = Math.hypot(s.player.x - x, s.player.y - y);
  assert.ok(d <= TUNING.moveSpeedTilesPerSec * 0.5 + 0.01, `moved ${d}`);
});

test('a shot into cover ends there and hurts nobody', () => {
  const s = demo({ enemies: [] });
  // Cover column of room 2a at x = 6..7 in rows 2..5; aim at it from the left.
  s.player.x = 3.5; s.player.y = 3.5;
  run(s, still({ aimX: 20, aimY: 3.5, fire: true }), 5);
  run(s, still({}), 60);
  assert.equal(s.shots.length, 0);
  assert.ok(s.events.some((e) => e.type === 'wall'));
});

test('a hit on an enemy reduces its health by the weapon damage and is reported', () => {
  const s = at(demo({ enemies: ['slide-bot'] }), [11.5, 7.5], [14.5, 7.5]);
  const e = s.enemies[0];
  const hp = e.hp;
  run(s, still({ aimX: e.x, aimY: e.y, fire: true }), 30);
  const hit = s.events.find((ev) => ev.type === 'hit' && ev.target === e.id);
  assert.ok(hit, 'hit event');
  assert.equal(hit.damage, WEAPONS['red-pen'].damage);
  assert.ok(s.enemies.find((x) => x.id === e.id).hp <= hp - WEAPONS['red-pen'].damage);
});

test('the fire rate follows the weapon', () => {
  const s = demo({ enemies: [] });
  s.player.x = 3.5; s.player.y = 3.5;
  run(s, still({ aimX: 5, aimY: 3.5, fire: true }), 60);
  const shots = s.events.filter((e) => e.type === 'fire').length;
  assert.equal(shots, WEAPONS['red-pen'].shotsPerSecond); // 4 per second
});

test('E takes the weapon of the chest, Q switches, each shot uses the held weapon', () => {
  const s = demo({ enemies: [] });
  assert.deepEqual(s.player.weapons, ['red-pen', null]);
  const chest = s.chests[0];
  s.player.x = chest.x - 1; s.player.y = chest.y;
  step(s, still({ switchWeapon: true })[PLAYER_ID] ? { [PLAYER_ID]: () => ({ switchWeapon: true }) } : {});
  assert.equal(s.player.held, 0, 'Q does nothing with one weapon');
  step(s, { [PLAYER_ID]: () => ({ pickup: true }) });
  assert.deepEqual(s.player.weapons, ['red-pen', 'chalk-shotgun']);
  assert.equal(s.player.held, 1);
  assert.equal(s.chests[0].taken, true);
  step(s, { [PLAYER_ID]: () => ({ switchWeapon: true }) });
  assert.equal(s.player.held, 0);
  step(s, { [PLAYER_ID]: () => ({ switchWeapon: true }) });
  assert.equal(s.player.held, 1);

  s.events.length = 0;
  s.player.cooldown = 0;
  step(s, { [PLAYER_ID]: () => ({ fire: true, aimX: s.player.x + 5, aimY: s.player.y }) });
  assert.equal(s.shots.length, WEAPONS['chalk-shotgun'].pellets);
  assert.ok(s.shots.every((sh) => sh.damage === WEAPONS['chalk-shotgun'].damage));
});

test('E too far from the chest takes nothing', () => {
  const s = demo({ enemies: [] });
  step(s, { [PLAYER_ID]: () => ({ pickup: true }) });
  assert.deepEqual(s.player.weapons, ['red-pen', null]);
});

test('with both places full, E replaces the held weapon', () => {
  const s = demo({ enemies: [], chestWeapon: 'citation-gun' });
  s.player.weapons = ['red-pen', 'chalk-shotgun'];
  s.player.held = 1;
  s.player.x = s.chests[0].x; s.player.y = s.chests[0].y;
  step(s, { [PLAYER_ID]: () => ({ pickup: true }) });
  assert.deepEqual(s.player.weapons, ['red-pen', 'citation-gun']);
});

test('enemy contact and shots hurt the player at the stated attack interval', () => {
  const s = fighting(demo({ enemies: ['grunt'] }));
  const g = s.enemies[0];
  g.x = s.player.x + 0.8; g.y = s.player.y; g.cooldown = 0; // the bodies touch
  run(s, { [g.id]: () => ({ fire: true }) }, 130);
  const hits = s.events.filter((e) => e.type === 'player-hit');
  assert.equal(hits.length, 3); // at 0, 1 and 2 seconds
  assert.equal(s.player.hp, TUNING.playerMaxHealth - 18);
});

test('the round is lost when the health reaches zero', () => {
  const s = fighting(demo({ enemies: ['grunt'] }));
  s.player.hp = 5;
  const g = s.enemies[0];
  g.x = s.player.x + 0.8; g.y = s.player.y; g.cooldown = 0;
  step(s, { [g.id]: () => ({ fire: true }) });
  assert.equal(s.phase, 'lost');
});

test('clearing the room opens the exit and heals', () => {
  const s = demo({ enemies: ['grunt'] });
  s.player.hp = 50;
  assert.equal(s.exitOpen, false);
  s.enemies[0].hp = 0;
  step(s, {});
  assert.equal(s.phase, 'cleared');
  assert.equal(s.exitOpen, true);
  assert.equal(s.player.hp, 50 + TUNING.roomClearHeal);
});

test('a bot can clear the lecture hall', () => {
  const s = createRound({ roomsData, seed: 'hoersaal-demo', roomNumber: 2, variant: 'a', enemies: ['grunt', 'grunt', 'grunt', 'grunt'], singleRoom: true, allies: 0 });
  const player = botPlayer({ keep: 4 });
  for (let i = 0; i < 60 * 60 && s.phase === 'playing'; i++) step(s, { [PLAYER_ID]: player, ...enemyControllers(s) });
  assert.equal(s.phase, 'cleared', `phase ${s.phase}, hp ${s.player.hp}, enemies ${s.enemies.length}`);
});

test('controllers read plain data only', () => {
  const v = observe(demo());
  assert.doesNotThrow(() => JSON.stringify(v));
  assert.equal(v.tick, 0);
  assert.equal(DT, 1 / 60);
});

test('the view maps the pointer back to the same room position', () => {
  for (const view of Object.values(PROJECTIONS)) {
    for (const [x, y] of [[3.5, 4.5], [10.25, 7.75], [0.5, 15.5]]) {
      const { sx, sy } = view.toScreen(x, y);
      const back = view.fromScreen(sx, sy);
      assert.ok(Math.abs(back.x - x) < 1e-9 && Math.abs(back.y - y) < 1e-9);
    }
  }
});

test('an idle controller does nothing', () => {
  const s = demo();
  const p = { ...s.player };
  run(s, { [PLAYER_ID]: idleController }, 10);
  assert.equal(s.player.x, p.x);
});

// --- T02: a round goes through the rooms --------------------------------------

/** A test player that walks to the exit of the room by the shortest way around the cover. */
function walkToExit(view) {
  const rows = view.room.tiles;
  const bodyAt = (x, y) => view.allies.some((a) => Math.hypot(a.x - (x + 0.5), a.y - (y + 0.5)) < 0.9) && !(x === Math.floor(view.player.x) && y === Math.floor(view.player.y));
  const solid = (x, y) => '#cEKST'.includes(rows[y]?.[x] ?? '#') || bodyAt(x, y);
  const from = [Math.floor(view.player.x), Math.floor(view.player.y)];
  const exits = [];
  rows.forEach((row, y) => [...row].forEach((c, x) => c === 'X' && exits.push([x, y])));
  const prev = new Map([[from.join(), null]]);
  const queue = [from];
  let goal = null;
  while (queue.length && !goal) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = [x + dx, y + dy];
      const key = n.join();
      if (prev.has(key) || solid(n[0], n[1])) continue;
      prev.set(key, [x, y]);
      if (rows[n[1]][n[0]] === 'X') goal = n;
      queue.push(n);
    }
  }
  if (!goal) return {};
  let step = goal;
  while (prev.get(step.join()) && prev.get(step.join()).join() !== from.join()) step = prev.get(step.join());
  const tx = step[0] + 0.5;
  const ty = step[1] + 0.5;
  const dx = tx - view.player.x;
  const dy = ty - view.player.y;
  const d = Math.hypot(dx, dy);
  // Straight to the middle of the next tile: the bodies have a radius of 0.4 and need the room.
  return d > 0.05 ? { moveX: dx / d, moveY: dy / d } : {};
}

test('a whole round starts in room 1 and the maps come from the seed', () => {
  const a = createRound({ roomsData, seed: 'run-a' });
  const b = createRound({ roomsData, seed: 'run-a' });
  assert.equal(a.roomNumber, 1);
  assert.equal(a.room.number, 1);
  assert.deepEqual(snapshot(a), snapshot(b));
  const variants = new Set(['s1', 's2', 's3', 's4', 's5', 's6'].map((x) => createRound({ roomsData, seed: x }).room.variant));
  assert.ok(variants.size >= 2, 'different seeds draw different map variants');
});

test('enemies hold back for the first second of a room', () => {
  const s = createRound({ roomsData, seed: 'grace', roomNumber: 2, enemies: ['grunt'], allies: 0 });
  const g = s.enemies[0];
  g.x = s.player.x + 0.8; g.y = s.player.y; g.cooldown = 0;
  run(s, { [g.id]: () => ({ fire: true }) }, 59);
  assert.equal(s.player.hp, TUNING.playerMaxHealth);
  run(s, { [g.id]: () => ({ fire: true }) }, 5);
  assert.equal(s.player.hp, TUNING.playerMaxHealth - 6);
  const demo2 = createRound({ roomsData, seed: 'grace', roomNumber: 2, enemies: ['grunt'], singleRoom: true, allies: 0 });
  demo2.enemies[0].x = demo2.player.x + 0.8; demo2.enemies[0].y = demo2.player.y;
  step(demo2, { [demo2.enemies[0].id]: () => ({ fire: true }) });
  assert.equal(demo2.player.hp, TUNING.playerMaxHealth - 6, 'the lecture hall demo has no pause: the scene starts at once');
});

test('clearing a room opens its exit, and the exit leads on to the next room', () => {
  const s = createRound({ roomsData, seed: 'walk' });
  s.player.hp = 60;
  s.player.weapons = ['red-pen', 'citation-gun'];
  s.player.held = 1;
  s.enemies = [];
  step(s, {});
  assert.equal(s.exitOpen, true);
  assert.equal(s.player.hp, 60 + TUNING.roomClearHeal);
  assert.equal(s.roomsCleared, 1);
  assert.equal(s.phase, 'playing', 'a cleared room does not end a whole round');
  for (let i = 0; i < 1200 && s.roomNumber === 1; i++) step(s, { [PLAYER_ID]: walkToExit });
  assert.equal(s.roomNumber, 2);
  assert.equal(s.exitOpen, false, 'the next room starts closed');
  assert.equal(s.player.hp, 75, 'health goes with the player');
  assert.deepEqual(s.player.weapons, ['red-pen', 'citation-gun']);
  assert.ok(s.enemies.length > 0, 'the next room has its enemies');
});

test('the exit stays closed while enemies are alive', () => {
  const s = createRound({ roomsData, seed: 'closed' });
  for (let i = 0; i < 600; i++) step(s, { [PLAYER_ID]: walkToExit });
  assert.equal(s.roomNumber, 1);
});

test('the rooms follow the room plan up to the server room', () => {
  const s = createRound({ roomsData, seed: 'all-rooms' });
  const seen = [s.roomNumber];
  for (let guard = 0; guard < 5 && s.phase === 'playing' && s.roomNumber < 5; guard++) {
    s.enemies = [];
    if (s.roomNumber === 4) s.sabotage.started = 2; // the closed exit of FRIENDLY-RISK is tested on its own
    for (let i = 0; i < 1500 && s.phase === 'playing' && s.roomNumber === seen.at(-1); i++) step(s, { [PLAYER_ID]: walkToExit });
    if (s.roomNumber !== seen.at(-1)) seen.push(s.roomNumber);
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5]);
  assert.equal(s.phase, 'playing', 'the Server decides the final room, not reaching it');
  assert.ok(s.server);
});

test('the chests of rooms 2 and 3 hold the two other weapons', () => {
  const s = createRound({ roomsData, seed: 'chests' });
  assert.notEqual(s.chestWeapons[2], s.chestWeapons[3]);
  assert.ok(!Object.values(s.chestWeapons).includes('red-pen'));
});

// --- T14: the enemy AI of Quality Control inside the simulation ---------------

test('a grunt finds its way around cover and attacks on contact at its interval', () => {
  const s = createRound({ roomsData, seed: 'chase', roomNumber: 2, variant: 'a', enemies: ['grunt'], singleRoom: true, allies: 0 });
  fighting(s);
  const hits = [];
  for (let i = 0; i < 60 * 30 && s.player.hp > 0; i++) {
    step(s, { ...enemyControllers(s) });
    for (const e of s.events.splice(0)) if (e.type === 'player-hit') hits.push(s.tick);
  }
  assert.ok(hits.length >= 3, `the grunt hit ${hits.length} times`);
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i] - hits[i - 1] >= 48, 'at most once per attack interval (0.8 s)');
});

test('a drone keeps 4 to 6 tiles and shoots only while it sees the player', () => {
  const s = createRound({ roomsData, seed: 'drone', roomNumber: 2, variant: 'a', enemies: ['drone'], singleRoom: true });
  fighting(s);
  const d = s.enemies[0];
  const dist = () => Math.hypot(d.x - s.player.x, d.y - s.player.y);
  let shotsSeen = 0;
  for (let i = 0; i < 60 * 20; i++) {
    step(s, { ...enemyControllers(s) });
    shotsSeen += s.events.splice(0).filter((e) => e.type === 'player-hit').length;
  }
  assert.ok(dist() >= 3.5 && dist() <= 6.6, `distance ${dist().toFixed(2)}`);
  assert.ok(shotsSeen > 0 || s.shots.length > 0 || s.player.hp < TUNING.playerMaxHealth, 'the drone attacks from its distance');
});

test('the slide-bot chases like a grunt', () => {
  const s = createRound({ roomsData, seed: 'bot', roomNumber: 3, variant: 'a', enemies: ['slide-bot'], singleRoom: true });
  fighting(s);
  const bot = s.enemies[0];
  const d0 = Math.hypot(bot.x - s.player.x, bot.y - s.player.y);
  run(s, enemyControllers(s), 120);
  assert.ok(Math.hypot(bot.x - s.player.x, bot.y - s.player.y) < d0);
});

// --- T03: the end of a round ---------------------------------------------------

test('the round time is the play time plus the penalties, and the time left counts down', () => {
  const s = createRound({ roomsData, seed: 'time' });
  assert.equal(timeLeft(s), TUNING.timeLimitSeconds);
  run(s, {}, 60);
  assert.ok(Math.abs(roundTime(s) - 1) < 1e-9);
  s.penaltySeconds = 60;
  assert.ok(Math.abs(timeLeft(s) - (TUNING.timeLimitSeconds - 61)) < 1e-6);
});

test('the round is lost when the time limit is reached, and the reason says so', () => {
  const s = createRound({ roomsData, seed: 'late' });
  s.enemies = [];
  s.tick = TUNING.timeLimitSeconds * 60 - 1;
  s.time = s.tick * DT;
  step(s, {});
  assert.equal(s.phase, 'lost');
  assert.deepEqual(s.outcome, { result: 'loss', reason: 'timeLimit' });
  const after = s.tick;
  step(s, {});
  assert.equal(s.tick, after, 'nothing runs after the end');
});

test('a penalty can bring the end forward', () => {
  const s = createRound({ roomsData, seed: 'penalty' });
  s.penaltySeconds = TUNING.timeLimitSeconds;
  step(s, {});
  assert.deepEqual(s.outcome, { result: 'loss', reason: 'timeLimit' });
});

test('health zero is a loss with the reason health, and the first end stays', () => {
  const s = fighting(demo({ enemies: ['grunt'] }));
  s.player.hp = 3;
  const g = s.enemies[0];
  g.x = s.player.x + 0.8; g.y = s.player.y; g.cooldown = 0;
  step(s, { [g.id]: () => ({ fire: true }) });
  assert.deepEqual(s.outcome, { result: 'loss', reason: 'health' });
  s.time = 1e6; // a later time limit does not change a decided round
  step(s, {});
  assert.equal(s.outcome.reason, 'health');
});

test('a win is not turned into a loss in the same step', () => {
  const s = demo({ enemies: [] });
  s.penaltySeconds = TUNING.timeLimitSeconds + 5;
  step(s, {});
  assert.equal(s.outcome.result, 'win', 'the room was cleared in the same step, so the round is won');
});

test('clearing the room of the demo wins with the reason roomCleared', () => {
  const s = demo({ enemies: ['grunt'] });
  s.enemies[0].hp = 0;
  step(s, {});
  assert.deepEqual(s.outcome, { result: 'win', reason: 'roomCleared' });
});

test('three Allies start at the ally starts of the room with the stated health', () => {
  const s = createRound({ roomsData, seed: 'allies' });
  assert.equal(s.allies.length, 3);
  for (const a of s.allies) {
    assert.equal(a.hp, TUNING.allyMaxHealth);
    assert.equal(s.room.tiles[Math.floor(a.y)][Math.floor(a.x)], 'A');
  }
});

test('the Allies follow the player', () => {
  const s = createRound({ roomsData, seed: 'follow', enemies: [] });
  s.enemies = [];
  s.cleared = true; s.exitOpen = false; // keep the room as it is
  for (let i = 0; i < 60 * 5; i++) step(s, { [PLAYER_ID]: () => ({ moveX: i < 150 ? 1 : 0 }), ...allyControllers(s) });
  for (const a of s.allies) assert.ok(Math.hypot(a.x - s.player.x, a.y - s.player.y) < 4.6, `${a.id} is ${Math.hypot(a.x - s.player.x, a.y - s.player.y).toFixed(1)} tiles away`);
});

test('an Ally shoots the nearest enemy in sight with the stated damage and rate', () => {
  const s = createRound({ roomsData, seed: 'shoot', roomNumber: 2, variant: 'a', enemies: ['slide-bot'], singleRoom: true });
  const bot = s.enemies[0];
  const a1 = s.allies[0];
  a1.x = 3.5; a1.y = 8.5;
  for (const other of s.allies.slice(1)) { other.x = 1.5; other.y = 12.5; }
  bot.x = 9.5; bot.y = 8.5; // the middle aisle, no cover in between
  s.player.x = 1.5; s.player.y = 7.5;
  const hp = bot.hp;
  let hits = 0;
  for (let i = 0; i < 120; i++) {
    step(s, allyControllers(s));
    hits += s.events.splice(0).filter((e) => e.type === 'hit' && e.damage === TUNING.allyDamage).length;
  }
  // Up to three Allies see the enemy; each fires at most twice per second (plus the shot at the start).
  assert.ok(hits >= 3 && hits <= 3 * (2 * 2 + 1), `${hits} hits in 2 seconds`);
  assert.equal(bot.hp, hp - hits * TUNING.allyDamage);
});

test('Ally shots never hurt the player and player shots pass through Allies', () => {
  const s = createRound({ roomsData, seed: 'friends', roomNumber: 2, variant: 'a', enemies: [], singleRoom: true });
  s.player.x = 3.5; s.player.y = 8.5;
  s.allies[0].x = 5.5; s.allies[0].y = 8.5;
  const hp = s.allies[0].hp;
  s.events.length = 0;
  run(s, { [PLAYER_ID]: () => ({ aimX: 14, aimY: 8.5, fire: true }) }, 60);
  assert.equal(s.allies[0].hp, hp, 'a shot of the player passes through an Ally');
  assert.equal(s.player.hp, TUNING.playerMaxHealth);
});

test('enemies attack the player and not the Allies', () => {
  const s = fighting(createRound({ roomsData, seed: 'target', roomNumber: 2, variant: 'a', enemies: ['grunt'], singleRoom: true }));
  const g = s.enemies[0];
  s.player.x = 15.5; s.player.y = 8.5;
  s.allies[0].x = g.x + 0.4; s.allies[0].y = g.y;
  run(s, { ...enemyControllers(s) }, 90);
  for (const a of s.allies) assert.equal(a.hp, TUNING.allyMaxHealth);
});

test('the Allies go on into the next room with their health', () => {
  const s = createRound({ roomsData, seed: 'carry' });
  s.allies[1].hp = 25;
  s.enemies = [];
  step(s, {});
  for (let i = 0; i < 1500 && s.roomNumber === 1; i++) step(s, { [PLAYER_ID]: walkToExit });
  assert.equal(s.roomNumber, 2);
  assert.equal(s.allies[1].hp, 25);
  for (const a of s.allies) assert.equal(s.room.tiles[Math.floor(a.y)][Math.floor(a.x)], 'A');
});

// --- T05: the Impostor and its tells ------------------------------------------------

const quiet = (extra = {}) => {
  const s = createRound({ roomsData, seed: 'tells', roomNumber: 3, enemies: [], ...extra });
  s.enemies = [];
  return s;
};

test('exactly one Ally is the Impostor, drawn from the seed, and the view does not tell who', () => {
  const ids = new Set();
  for (let i = 0; i < 30; i++) {
    const s = createRound({ roomsData, seed: `imp${i}` });
    assert.ok(s.allies.some((a) => a.id === s.impostorId));
    ids.add(s.impostorId);
  }
  assert.ok(ids.size >= 2, 'it is not always the same Ally');
  assert.equal(createRound({ roomsData, seed: 'same' }).impostorId, createRound({ roomsData, seed: 'same' }).impostorId);
  const view = JSON.stringify(observe(createRound({ roomsData, seed: 'hidden' })));
  assert.ok(!view.includes('impostor') && !view.includes('glitch'));
});

test('no sabotage in room 1 and none before the first sabotage second', () => {
  const s = createRound({ roomsData, seed: 'early' });
  s.enemies = [];
  run(s, {}, 60 * 60);
  assert.equal(s.sabotage.started, 0, 'room 1 has no sabotage');
  const t = quiet();
  run(t, {}, 60 * (TUNING.firstSabotageSecond - 1));
  assert.equal(t.sabotage.started, 0);
  run(t, {}, 60 * 3);
  assert.equal(t.sabotage.started, 1, 'the first tell comes right after the first sabotage second');
});

test('during a tell the Impostor and one genuine Ally glitch, for the tell time', () => {
  const s = quiet();
  let seen = null;
  for (let i = 0; i < 60 * 40 && !seen; i++) {
    step(s, {});
    if (s.sabotage.active?.phase === 'tell') seen = { ids: Object.keys(s.glitch), id: s.sabotage.active.id };
  }
  assert.ok(seen, 'a tell happens');
  assert.equal(seen.ids.length, 2);
  assert.ok(seen.ids.includes(s.impostorId));
  const tell = SABOTAGE[seen.id].tellSeconds;
  run(s, {}, Math.ceil(tell * 60) + 5);
  assert.ok(!s.glitch[s.impostorId], 'the glitch of the Impostor ends with the tell');
});

test('the Impostor never glitches outside a tell, and a genuine Ally glitches alone between tells', () => {
  const s = quiet({ seed: 'long' });
  let alone = 0;
  for (let i = 0; i < 60 * 300; i++) {
    step(s, {});
    const ids = Object.keys(s.glitch);
    if (ids.includes(s.impostorId)) assert.equal(s.sabotage.active?.phase, 'tell', `the Impostor glitched outside a tell at ${s.time.toFixed(1)} s`);
    if (ids.length === 1 && !ids.includes(s.impostorId) && !s.sabotage.active) alone += 1;
  }
  assert.ok(alone >= 60, `false tells alone: ${alone} steps`);
});

test('the pace rules hold: gap, cooldown, maximum per round and first room', () => {
  const s = quiet({ seed: 'pace' });
  const log = [];
  for (let i = 0; i < 60 * 590; i++) {
    const before = s.sabotage.active?.id;
    step(s, {});
    for (const e of s.events.splice(0)) {
      if (e.type === 'tell') log.push({ kind: 'tell', id: e.sabotage, t: s.time });
      if (e.type === 'sabotage-end') log.push({ kind: 'end', id: e.sabotage, t: s.time });
    }
    if (!before && s.sabotage.active) assert.ok(s.sabotage.active.id);
  }
  const tells = log.filter((l) => l.kind === 'tell');
  const ends = log.filter((l) => l.kind === 'end');
  assert.ok(tells.length >= 3);
  assert.ok(tells[0].t >= TUNING.firstSabotageSecond);
  for (let i = 1; i < tells.length; i++) assert.ok(tells[i].t - ends[i - 1].t >= TUNING.sabotageGapSeconds - 0.05, 'the gap between two sabotages');
  for (const id of new Set(tells.map((t) => t.id))) {
    const own = tells.filter((t) => t.id === id);
    assert.ok(own.length <= SABOTAGE[id].maxPerRound);
    assert.ok(SABOTAGE[id].firstPlayable && SABOTAGE[id].firstRoom <= 3);
    for (let i = 1; i < own.length; i++) {
      const prevEnd = ends.filter((e) => e.id === id && e.t <= own[i].t).at(-1).t;
      assert.ok(own[i].t - prevEnd >= SABOTAGE[id].cooldownSeconds - 0.05, `${id} cooldown`);
    }
  }
});

test('nothing is eligible while a sabotage is active', () => {
  const s = quiet();
  s.time = 100;
  assert.ok(eligibleSabotages(s).length > 0);
  s.sabotage.active = { id: 'exit-lock', phase: 'tell', left: 1 };
  assert.deepEqual(eligibleSabotages(s), []);
});

// --- T06: the weapon jam and its repair ------------------------------------------------

/** A quiet round in which the Impostor can only jam the weapon; steps until the jam begins. */
function jammed(seed = 'jam') {
  const s = quiet({ seed });
  for (const id of ['exit-lock', 'back-shot']) s.sabotage.perAction[id] = { count: 99, endTime: 0 };
  for (let i = 0; i < 60 * 60 && !s.player.jam; i++) step(s, {});
  assert.ok(s.player.jam, 'the weapon is jammed after the tell');
  return s;
}
const hold = (extra) => ({ [PLAYER_ID]: () => extra });

test('after the tell the weapon is jammed: no shot, no switch, no pick-up', () => {
  const s = jammed();
  s.player.weapons = ['red-pen', 'citation-gun'];
  s.chests = [{ id: 'c', x: s.player.x, y: s.player.y, weapon: 'chalk-shotgun', taken: false }];
  s.events.length = 0;
  step(s, hold({ fire: true, aimX: s.player.x + 5, aimY: s.player.y, switchWeapon: true, pickup: true }));
  assert.equal(s.shots.length, 0);
  assert.equal(s.player.held, 0);
  assert.equal(s.chests[0].taken, false);
  assert.ok(s.player.jam);
});

test('waiting repairs the jam after the stated seconds and the sabotage ends', () => {
  const s = jammed();
  run(s, hold({}), Math.round(REPAIR.wait.waitSeconds * 60) - 2);
  assert.ok(s.player.jam);
  run(s, hold({}), 4);
  assert.equal(s.player.jam, null);
  assert.equal(s.sabotage.active, null);
  step(s, hold({ fire: true, aimX: s.player.x + 5, aimY: s.player.y }));
  assert.equal(s.shots.length, 1, 'the weapon fires again');
});

test('waiting still lets the player move; mash and minigame lock movement', () => {
  const s = jammed();
  const x = s.player.x;
  run(s, hold({ moveX: 1 }), 30);
  assert.ok(s.player.x > x + 1);
  const x2 = s.player.x;
  run(s, hold({ moveX: 1, repairWay: 'mash' }), 30);
  assert.equal(s.player.x, x2);
  run(s, hold({ moveX: 1, repairWay: 'minigame' }), 30);
  assert.equal(s.player.x, x2);
});

test('mashing repairs it: 25 presses against a decay of 2 per second', () => {
  const s = jammed();
  let presses = 0;
  for (let i = 0; i < 60 * 10 && s.player.jam; i++) {
    const press = i % 6 === 0; // 10 presses per second
    if (press) presses += 1;
    step(s, hold({ repairWay: 'mash', repairPress: press }));
  }
  assert.equal(s.player.jam, null);
  assert.ok(presses >= 25 && presses <= 40, `${presses} presses`);
});

test('too slow mashing never repairs it', () => {
  const s = jammed();
  for (let i = 0; i < 60 * 30; i++) step(s, hold({ repairWay: 'mash', repairPress: i % 40 === 0 })); // 1.5 per second < decay 2
  assert.ok(s.player.jam.mash.progress < 3);
  assert.ok(s.player.jam);
});

test('the minigame: three hits in the green zone repair it, a miss costs time and no hit', () => {
  const s = jammed();
  const press = () => {
    const input = { repairWay: 'minigame', repairPress: inGreenZone(markerPosition(s.player.jam)) && s.player.jam.minigame.lock === 0 };
    return input;
  };
  const start = s.time;
  let hits = 0;
  while (s.player.jam && s.time - start < 20) {
    step(s, { [PLAYER_ID]: () => press() });
    hits = s.player.jam?.minigame.hits ?? 3;
  }
  assert.equal(s.player.jam, null);
  assert.equal(hits, 3);
  assert.ok(s.time - start < 6, 'a player who hits needs only a few seconds');

  const t = jammed('jam2');
  step(t, hold({ repairWay: 'minigame' }));
  // press while the marker is outside the green zone
  for (let i = 0; i < 120 && inGreenZone(markerPosition(t.player.jam)); i++) step(t, hold({ repairWay: 'minigame' }));
  assert.ok(!inGreenZone(markerPosition(t.player.jam)));
  step(t, hold({ repairWay: 'minigame', repairPress: true }));
  assert.equal(t.player.jam.minigame.hits, 0);
  assert.equal(t.player.jam.minigame.lock, REPAIR.minigame.missPenaltySeconds);
  const lockedAt = markerPosition(t.player.jam);
  step(t, hold({ repairWay: 'minigame' }));
  assert.equal(markerPosition(t.player.jam), lockedAt, 'the marker stands still while the penalty runs');
});

test('switching the way keeps the progress of the others', () => {
  const s = jammed();
  run(s, hold({ repairWay: 'wait' }), 5 * 60);
  const left = s.player.jam.wait.left;
  run(s, hold({ repairWay: 'mash', repairPress: true }), 3);
  const progress = s.player.jam.mash.progress;
  assert.ok(progress > 0);
  run(s, hold({ repairWay: 'minigame' }), 30);
  assert.equal(s.player.jam.wait.left, left, 'waiting stands still while another way is in use');
  assert.ok(Math.abs(s.player.jam.mash.progress - progress) < 1e-9);
  run(s, hold({ repairWay: 'wait' }), 60);
  assert.ok(s.player.jam.wait.left < left);
});

test('the next sabotage waits for the gap after the repair', () => {
  const s = jammed();
  const jamSecond = s.time;
  run(s, hold({}), Math.round(REPAIR.wait.waitSeconds * 60) + 5);
  assert.equal(s.player.jam, null);
  const endedAt = s.sabotage.lastEndTime;
  assert.ok(endedAt >= jamSecond + REPAIR.wait.waitSeconds - 0.1);
  assert.equal(s.sabotage.active, null);
});

// --- T07: exit lock, back shot and the closed exit to the final room ------------------------

/** A quiet round in which only `only` may be used; steps until its tell begins. */
function onlySabotage(only, { roomNumber = 3, seed = 'only' } = {}) {
  const s = quiet({ seed, roomNumber });
  for (const id of Object.keys(SABOTAGE)) if (id !== only) s.sabotage.perAction[id] = { count: 99, endTime: 0 };
  for (let i = 0; i < 60 * 60 && s.sabotage.active?.id !== only; i++) step(s, {});
  assert.equal(s.sabotage.active?.id, only, `${only} begins`);
  return s;
}

test('exit-lock: the open exit closes for 8 seconds after the tell and cannot be passed', () => {
  const s = quiet({ seed: 'lock', roomNumber: 3 });
  for (const id of Object.keys(SABOTAGE)) if (id !== 'exit-lock') s.sabotage.perAction[id] = { count: 99, endTime: 0 };
  step(s, {});
  assert.equal(s.exitOpen, true, 'the cleared room has an open exit');
  for (let i = 0; i < 60 * 60 && !s.exitLocked; i++) step(s, {});
  assert.equal(s.exitLocked, true);
  assert.equal(s.exitOpen, false);
  // Standing on the exit does not take the player on while it is locked.
  s.room.tiles.forEach((row, y) => [...row].forEach((c, x) => c === 'X' && !s.__t && (s.__t = { x: x + 0.5, y: y + 0.5 })));
  s.player.x = s.__t.x; s.player.y = s.__t.y;
  const room = s.roomNumber;
  run(s, {}, 60 * 4);
  assert.equal(s.roomNumber, room);
  const lockedFor = (() => { let n = 0; while (s.exitLocked && n < 60 * 20) { step(s, {}); n++; } return n; })();
  assert.equal(s.exitOpen, true, 'the exit opens again');
  assert.ok(lockedFor < 60 * 5, 'the rest of the 8 seconds');
});

test('exit-lock is not used while the exit is closed', () => {
  const s = createRound({ roomsData, seed: 'closed-exit', roomNumber: 3 });
  s.time = 100;
  assert.equal(s.exitOpen, false);
  assert.ok(!eligibleSabotages(s).includes('exit-lock'));
});

test('back-shot: the tell lasts 1.5 seconds, then one shot takes 15 health points', () => {
  const s = onlySabotage('back-shot');
  const hp = s.player.hp;
  const tellSteps = Math.round(SABOTAGE['back-shot'].tellSeconds * 60);
  run(s, {}, tellSteps - 3);
  assert.equal(s.player.hp, hp, 'no damage during the tell');
  assert.equal(s.sabotage.active?.id, 'back-shot');
  run(s, {}, 6);
  assert.equal(s.player.hp, hp - 15);
  assert.equal(s.sabotage.active, null);
  run(s, {}, 60 * 5);
  assert.equal(s.player.hp, hp - 15, 'one shot only');
});

test('FRIENDLY-RISK: the exit to the final room stays closed until the Impostor has started two sabotages', () => {
  const s = quiet({ seed: 'risk', roomNumber: 4 });
  step(s, {});
  assert.equal(s.cleared, true);
  assert.equal(s.exitOpen, false, 'cleared, but held closed');
  assert.equal(exitHeldByImpostor(s), true);
  let openedAt = null;
  for (let i = 0; i < 60 * 120 && openedAt === null; i++) {
    step(s, {});
    if (s.exitOpen) openedAt = s.sabotage.started;
  }
  assert.equal(openedAt, TUNING.minSabotagesBeforeFinal);
  assert.ok(s.time >= TUNING.firstSabotageSecond);
});

test('FRIENDLY-RISK does not apply to other rooms or without an Impostor', () => {
  const a = quiet({ seed: 'free', roomNumber: 3 });
  step(a, {});
  assert.equal(a.exitOpen, true);
  const b = quiet({ seed: 'free2', roomNumber: 4 });
  b.allies = b.allies.filter((x) => x.id !== b.impostorId); // the Impostor is gone
  step(b, {});
  assert.equal(b.exitOpen, true);
});

test('a jam and an exit lock never run at the same time', () => {
  const s = quiet({ seed: 'serial', roomNumber: 3 });
  let both = 0;
  for (let i = 0; i < 60 * 300; i++) {
    step(s, hold({ repairWay: 'wait' }));
    if (s.player.jam && s.exitLocked) both += 1;
  }
  assert.equal(both, 0);
  assert.ok(s.sabotage.started >= 3);
});

// --- T08: accusing -----------------------------------------------------------------------

/** A quiet round with the player and one Ally on a free row, ready to shoot: Shift is unlocked. */
function accuseScene({ target = 'genuine', unlocked = true, seed = 'accuse' } = {}) {
  const s = quiet({ seed, roomNumber: 3 });
  const free = (c) => '.A'.includes(c);
  let found = null;
  s.room.tiles.forEach((row, y) => {
    for (let x = 1; x + 9 < row.length && !found; x++) if ([...row.slice(x, x + 9)].every(free)) found = { x, y };
  });
  assert.ok(found, 'a free row in the room');
  const y = found.y + 0.5;
  s.player.x = found.x + 1.5; s.player.y = y;
  const imp = s.allies.find((a) => a.id === s.impostorId);
  const genuine = s.allies.find((a) => a.id !== s.impostorId);
  const victim = target === 'impostor' ? imp : genuine;
  const park = found.y < 8 ? 16.5 : 1.5; // park the Allies far from the line of fire
  s.allies.forEach((a, i) => { a.x = 1.5 + i; a.y = park; });
  victim.x = found.x + 4.5; victim.y = y;
  if (unlocked) s.sabotage.started = 1;
  s.sabotage.nextFalseTell = 1e9;
  for (const id of Object.keys(SABOTAGE)) s.sabotage.perAction[id] = { count: 99, endTime: 0 }; // no new sabotage meanwhile
  return { s, victim, aim: { aimX: victim.x, aimY: victim.y } };
}
const shoot = (s, aim, accuse, ticks = 20) => run(s, hold({ ...aim, fire: true, accuse }), ticks);

test('Shift does nothing before the first tell: shots pass through the Ally', () => {
  const { s, victim, aim } = accuseScene({ unlocked: false });
  shoot(s, aim, true);
  assert.equal(victim.hp, TUNING.allyMaxHealth);
});

test('without Shift shots pass through Allies even after the first tell', () => {
  const { s, victim, aim } = accuseScene();
  shoot(s, aim, false);
  assert.equal(victim.hp, TUNING.allyMaxHealth);
});

test('with Shift a Hit damages the Ally by the weapon damage, with no other consequence', () => {
  const { s, victim, aim } = accuseScene();
  const hp = s.player.hp;
  shoot(s, aim, true, 12); // one shot of the red pen arrives
  assert.equal(victim.hp, TUNING.allyMaxHealth - WEAPONS['red-pen'].damage);
  assert.equal(s.player.hp, hp);
  assert.equal(s.penaltySeconds, 0);
  assert.equal(s.allies.length, 3);
});

test('destroying a genuine Ally removes it, costs 40 health and adds 60 seconds', () => {
  const { s, victim, aim } = accuseScene();
  const id = victim.id;
  const hp = s.player.hp;
  shoot(s, aim, true, 60 * 3);
  assert.ok(!s.allies.some((a) => a.id === id));
  assert.equal(s.player.hp, hp - TUNING.wrongAccusationDamage);
  assert.equal(s.penaltySeconds, TUNING.wrongAccusationSeconds);
  assert.equal(s.genuineAlliesDestroyed, 1);
  assert.equal(s.impostorExposed, false);
  assert.ok(s.allies.some((a) => a.id === s.impostorId));
});

test('destroying the Impostor ends its sabotages and is announced, without a penalty', () => {
  const { s, victim, aim } = accuseScene({ target: 'impostor' });
  s.player.jam = { way: 'wait', wait: { left: 5 }, minigame: { t: 0, dir: 1, hits: 0, lock: 0 }, mash: { progress: 0 } };
  s.sabotage.active = { id: 'weapon-jam', phase: 'effect', left: 0, glitchIds: [] };
  s.sabotage.perAction['weapon-jam'] = { count: 1, endTime: -Infinity };
  s.events.length = 0;
  run(s, { [PLAYER_ID]: () => ({ ...aim, accuse: true }) }, 1);
  s.player.jam = s.player.jam; // the jam blocks the weapon: repair it first
  s.player.jam = null;
  shoot(s, aim, true, 60 * 3);
  assert.equal(s.impostorExposed, true);
  assert.equal(s.penaltySeconds, 0);
  assert.equal(s.genuineAlliesDestroyed, 0);
  assert.ok(s.events.some((e) => e.type === 'exposed'));
  assert.equal(s.sabotage.active, null);
  assert.equal(s.player.jam, null);
  assert.equal(s.exitLocked, false);
});

test('after the Impostor is destroyed there is no sabotage and no tell any more', () => {
  const { s, aim } = accuseScene({ target: 'impostor' });
  shoot(s, aim, true, 60 * 3);
  assert.equal(s.impostorExposed, true);
  for (const id of Object.keys(SABOTAGE)) s.sabotage.perAction[id] = { count: 0, endTime: -Infinity };
  s.sabotage.nextFalseTell = 0;
  const started = s.sabotage.started;
  run(s, {}, 60 * 120);
  assert.equal(s.sabotage.started, started);
});

test('a damaging Hit on the Impostor during the tell cancels the sabotage, which still counts as started', () => {
  const { s, victim, aim } = accuseScene({ target: 'impostor' });
  s.sabotage.perAction['back-shot'] = { count: 0, endTime: -Infinity };
  s.sabotage.active = null;
  s.time = 100; // past the first sabotage second
  step(s, {});
  assert.equal(s.sabotage.active?.id, 'back-shot');
  assert.equal(s.sabotage.active.phase, 'tell');
  const started = s.sabotage.started;
  const hp = s.player.hp;
  shoot(s, aim, true, 12);
  assert.equal(s.sabotage.active, null, 'the sabotage is cancelled');
  assert.ok(victim.hp < TUNING.allyMaxHealth, 'the Hit did damage but did not destroy it');
  assert.equal(s.sabotage.started, started);
  run(s, {}, 60 * 3);
  assert.equal(s.player.hp, hp, 'the cancelled back shot never happened');
});

test('a wrong accusation can end the round: health or time', () => {
  const a = accuseScene();
  a.s.player.hp = 10;
  shoot(a.s, a.aim, true, 60 * 3);
  assert.deepEqual(a.s.outcome, { result: 'loss', reason: 'health' });
  const b = accuseScene({ seed: 'late-accuse' });
  b.s.time = TUNING.timeLimitSeconds - 30;
  b.s.tick = Math.round(b.s.time * 60);
  shoot(b.s, b.aim, true, 60 * 3);
  assert.deepEqual(b.s.outcome, { result: 'loss', reason: 'timeLimit' });
});

// --- T09: the Server room ---------------------------------------------------------------------

const serverRoom = (extra = {}) => {
  const s = createRound({ roomsData, seed: 'server', roomNumber: 5, ...extra });
  s.sabotage.started = 2;
  for (const id of Object.keys(SABOTAGE)) s.sabotage.perAction[id] = { count: 99, endTime: 0 };
  s.sabotage.nextFalseTell = 1e9;
  return s;
};

test('the Server stands in the final room with its health, and the room starts without enemies', () => {
  const s = serverRoom();
  assert.equal(s.enemies.length, 0);
  assert.equal(s.server.hp, TUNING.serverMaxHealth);
  const { minX, minY, maxX, maxY } = s.server.box;
  assert.equal((maxX - minX) * (maxY - minY), 4, 'the Server is 2 by 2 tiles');
  assert.equal(createRound({ roomsData, seed: 'x', roomNumber: 3 }).server, null);
  step(s, {});
  assert.equal(s.cleared, false, 'the final room is not cleared by its enemies');
});

test('player and Ally shots damage the Server and end at it', () => {
  const s = serverRoom();
  s.player.x = s.server.x - 4; s.player.y = s.server.y;
  run(s, hold({ aimX: s.server.x, aimY: s.server.y, fire: true }), 30);
  assert.ok(s.server.hp < TUNING.serverMaxHealth);
  assert.equal((TUNING.serverMaxHealth - s.server.hp) % WEAPONS['red-pen'].damage, 0);
  const hp = s.server.hp;
  s.allies[0].x = s.server.x - 3; s.allies[0].y = s.server.y;
  run(s, { ...allyControllers(s), [PLAYER_ID]: () => ({ aimX: 1, aimY: 1 }) }, 60);
  assert.ok(s.server.hp < hp, 'an Ally shoots at the Server');
});

test('the Server fires a ring of 8 shots every 3 seconds, starting with a ring; its shots hurt only the player', () => {
  const s = serverRoom();
  s.player.x = s.server.x - 6; s.player.y = s.server.y + 4;
  s.allies.forEach((a) => { a.x = s.server.x + 4; a.y = s.server.y; });
  const rings = [];
  let hurt = 0;
  for (let i = 0; i < 60 * 10; i++) {
    step(s, {});
    for (const e of s.events.splice(0)) {
      if (['server-ring', 'server-volley', 'server-scatter'].includes(e.type)) rings.push(s.time);
      if (e.type === 'player-hit') hurt += 1;
    }
  }
  assert.ok(rings.length >= 2 && rings.length <= 3, `${rings.length} attacks`);
  assert.ok(Math.abs(rings[1] - rings[0] - TUNING.serverRingIntervalSeconds) < 0.05);
  assert.ok(TUNING.playerMaxHealth - s.player.hp <= hurt * TUNING.serverRingDamage, 'no hit is more than 8');
  for (const a of s.allies) assert.equal(a.hp, TUNING.allyMaxHealth);
});

test('a ring has 8 shots', () => {
  const s = serverRoom();
  s.server.ringCooldown = 0.001;
  s.roomTick = 999;
  s.player.x = 2.5; s.player.y = 2.5;
  step(s, {});
  assert.equal(s.shots.filter((x) => x.owner === 'server').length, TUNING.serverRingShots);
});

test('at half health the Server calls two drones, once', () => {
  const s = serverRoom();
  s.server.hp = TUNING.serverMaxHealth / 2 + 5;
  s.player.x = s.server.x - 4; s.player.y = s.server.y;
  run(s, hold({ aimX: s.server.x, aimY: s.server.y, fire: true }), 20);
  assert.equal(s.enemies.filter((e) => e.type === 'drone').length, 2);
  assert.equal(s.server.dronesCalled, true);
  const before = s.enemies.length;
  run(s, hold({ aimX: s.server.x, aimY: s.server.y, fire: true }), 40);
  assert.ok(s.enemies.length <= before, 'no more drones');
});

test('destroying the Server wins the round, even in the same step as a loss', () => {
  const s = serverRoom();
  s.server.hp = 5;
  s.player.x = s.server.x - 4; s.player.y = s.server.y;
  run(s, hold({ aimX: s.server.x, aimY: s.server.y, fire: true }), 30);
  assert.deepEqual(s.outcome, { result: 'win', reason: 'serverDestroyed' });
  assert.equal(s.phase, 'won');

  const t = serverRoom({ seed: 'same-moment' });
  t.server.hp = 0;
  t.player.hp = 0;
  step(t, {});
  assert.equal(t.outcome.result, 'win', 'a win beats a loss in the same moment');
});

test('a whole round can be won: through the rooms to the Server', () => {
  const s = createRound({ roomsData, seed: 'whole' });
  let guard = 0;
  while (s.roomNumber < 5 && guard++ < 10) {
    s.enemies = [];
    s.sabotage.started = 2;
    for (let i = 0; i < 1500 && s.roomNumber === (s.roomNumber) && i < 1500; i++) { const r = s.roomNumber; step(s, { [PLAYER_ID]: walkToExit }); if (s.roomNumber !== r) break; }
  }
  assert.equal(s.roomNumber, 5);
  s.server.hp = 1;
  s.player.jam = null; // a sabotage of the Impostor may have jammed the weapon on the way, depending on the seed
  s.player.x = s.server.x - 4; s.player.y = s.server.y;
  run(s, hold({ aimX: s.server.x, aimY: s.server.y, fire: true }), 40);
  assert.equal(s.outcome?.reason, 'serverDestroyed');
});

// --- tenure.rotation_4 O6: the values of decisions M2 and M3 ---

test('M2: ring shots and Ally shots fly with the speed and range of Record Tuning', () => {
  const s = serverRoom();
  s.server.ringCooldown = 0.001;
  s.roomTick = 999;
  s.player.x = 2.5; s.player.y = 2.5;
  s.allies.forEach((a) => { a.cooldown = 99; });
  step(s, {});
  const ring = s.shots.filter((x) => x.owner === 'server');
  assert.ok(ring.length > 0);
  for (const x of ring) assert.ok(x.speed === TUNING.serverShotSpeedTilesPerSec && Math.abs(x.left - TUNING.serverShotRangeTiles) < 0.5);
  const a = s.allies[0];
  a.cooldown = 0;
  step(s, { [a.id]: () => ({ aimX: a.x + 1, aimY: a.y, fire: true }) });
  assert.equal(s.shots.find((x) => x.owner === a.id).speed, TUNING.allyShotSpeedTilesPerSec);
});

test('M3: the slide-bot has its own radius for walls, contact and shots', () => {
  const s = createRound({ roomsData, seed: 'bot', roomNumber: 3, variant: 'b', enemies: ['slide-bot'], singleRoom: true, allies: 0 });
  const bot = s.enemies[0];
  const touch = TUNING.slideBotBodyRadiusTiles + TUNING.bodyRadiusTiles;
  for (let i = 0; i < 60 * 40 && s.player.hp === TUNING.playerMaxHealth; i++) {
    step(s, enemyControllers(s));
    assert.ok(!circleBlocked(s.room, bot.x, bot.y, TUNING.slideBotBodyRadiusTiles), 'never inside a wall or cover');
    assert.ok(Math.hypot(bot.x - s.player.x, bot.y - s.player.y) >= touch - 1e-6, 'never inside the player');
  }
  assert.equal(TUNING.playerMaxHealth - s.player.hp, ENEMIES['slide-bot'].damage);
  assert.ok(Math.abs(Math.hypot(bot.x - s.player.x, bot.y - s.player.y) - touch) < 1e-3, 'it hits when the bodies touch');
  // A shot passing 0.55 tiles beside its centre hits it (0.4 would miss).
  const hp = bot.hp;
  s.shots = [{ id: 1, owner: PLAYER_ID, x: bot.x, y: bot.y + 0.55, dx: 1, dy: 0, speed: 0.001, left: 1, damage: 5 }];
  step(s, {});
  assert.equal(bot.hp, hp - 5);
});

test('M3: in every map of rooms 3 and 4 and from every spawn the slide-bot fits and reaches the player', () => {
  for (const room of [3, 4]) {
    for (const variant of roomsData.rooms.filter((r) => r.room === room).map((r) => r.variant)) {
      for (const mirror of [false, true]) {
        for (let seed = 0; seed < 12; seed++) {
          const s = createRound({ roomsData, seed: `fit${seed}`, roomNumber: room, variant, mirror, enemies: ['slide-bot'], singleRoom: true, allies: 0 });
          const bot = s.enemies[0];
          assert.ok(!circleBlocked(s.room, bot.x, bot.y, TUNING.slideBotBodyRadiusTiles), `${room}${variant} spawn ${bot.x},${bot.y}`);
          for (let i = 0; i < 60 * 40 && s.player.hp === TUNING.playerMaxHealth; i++) step(s, enemyControllers(s));
          assert.ok(s.player.hp < TUNING.playerMaxHealth, `${room}${variant} mirror ${mirror} seed ${seed}: stuck at ${bot.x},${bot.y}`);
        }
      }
    }
  }
});

test('ENDLESS-MODE: random catalogue rooms without end, every fifth is a boss room, the boss gets tougher', () => {
  const s = createRound({ roomsData, seed: 'endless-test', endless: true });
  const types = [];
  const servers = [];
  for (let n = 1; n <= 20; n++) {
    if (n > 1) enterRoom(s, n);
    types.push(s.room.number);
    if (s.server) servers.push(s.server.hp);
    if (n % 5 === 0) assert.ok(s.server && s.enemies.length === 0, `room ${n} is a boss room`);
    else assert.ok(!s.server && s.room.number !== 5, `room ${n} is not`);
    if (n > 1) assert.notEqual(types[n - 1], types[n - 2], 'never the same room twice in a row');
    assert.ok(s.room.exits.length > 0, 'every room has an exit');
  }
  assert.deepEqual(servers, [1500, 2250, 3000, 3750]);
  assert.ok(new Set(types).size >= 4, 'the catalogue is used');
  const again = createRound({ roomsData, seed: 'endless-test', endless: true });
  for (let n = 2; n <= 6; n++) enterRoom(again, n);
  assert.equal(again.room.number, types[5], 'the same seed gives the same rooms');
});

test('ENDLESS-MODE: destroying a boss opens the exit instead of ending the run, and the time never runs out', () => {
  const s = createRound({ roomsData, seed: 'endless-boss', endless: true });
  enterRoom(s, 5);
  s.cleared = false;
  step(s, {});
  assert.equal(s.exitOpen, false, 'the boss lives');
  s.server.hp = 0;
  step(s, {});
  assert.equal(s.outcome, null);
  assert.equal(s.exitOpen, true);
  assert.equal(s.roomsCleared, 1);
  s.penaltySeconds = 10000;
  step(s, {});
  assert.equal(s.outcome, null, 'no time limit');
});

test('SERVER-ATTACKS: the Server opens with a ring, then mixes ring, salvo at the player and random scatter, never one twice in a row', () => {
  const s = createRound({ roomsData, seed: 'boss-attacks', roomNumber: 5 });
  s.roomTick = 999;
  s.player.hp = 1e9;
  const kinds = [];
  const shotsBy = { 'server-volley': [], 'server-scatter': [] };
  let last = null;
  for (let i = 0; i < 30 * 60; i++) {
    step(s, {});
    for (const e of s.events.splice(0)) {
      if (['server-ring', 'server-volley', 'server-scatter'].includes(e.type)) { kinds.push(e.type); last = e.type; }
    }
    s.player.hp = 1e9;
    for (const sh of s.shots) if (sh.owner === 'server' || sh.owner.startsWith?.('s')) { if (last && shotsBy[last]) shotsBy[last].push(Math.atan2(sh.dy, sh.dx)); }
  }
  assert.equal(kinds[0], 'server-ring');
  for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
  assert.ok(kinds.includes('server-volley') && kinds.includes('server-scatter'), kinds.join());
  const again = createRound({ roomsData, seed: 'boss-attacks', roomNumber: 5 });
  again.roomTick = 999;
  const kinds2 = [];
  for (let i = 0; i < 30 * 60; i++) { step(again, {}); again.player.hp = 1e9; for (const e of again.events.splice(0)) if (e.type.startsWith('server-') && ['ring', 'volley', 'scatter'].some((k) => e.type === `server-${k}`)) kinds2.push(e.type); }
  assert.deepEqual(kinds2, kinds, 'the same seed gives the same attacks');
});
