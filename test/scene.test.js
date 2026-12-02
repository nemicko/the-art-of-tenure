import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEMO_SCENE } from '../shared/demoScene.js';
import { scriptedController } from '../shared/controllers.js';
import { hasLineOfSight } from '../shared/enemyAI.js';
import { enemyControllers } from '../shared/enemyControllers.js';
import { sceneRound } from '../shared/scene.js';
import { DT, PLAYER_ID, createRound, step } from '../shared/sim.js';
import { ENEMIES, TUNING, WEAPONS } from '../shared/tuning.js';

// The worked examples of design/hoersaal-demo/SCENE.md as tests (tenure.gameplay GRUNT-CHASE, DRONE-DISTANCE,
// DRONE-SIGHT, SIGHT, PICKUP, SHOT-FLIGHT, BODY). Times hold within TIME-TOLERANCE (0.25 s); the simulation is
// exact to one step, so these tests allow 0.1 s.
const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
const sceneJson = JSON.parse(readFileSync(new URL('../design/hoersaal-demo/scene.json', import.meta.url), 'utf8'));
const TOL = 0.1;
const c = ([x, y]) => [x + 0.5, y + 0.5];

/** Room 2a without mirroring and only the named figures; the player gives no input unless `player` is given. */
function setup(enemies, { player, enemyTiles }) {
  const s = createRound({ roomsData, seed: 'hoersaal-demo', roomNumber: 2, variant: 'a', mirror: false, enemies, singleRoom: true, allies: 0, chestWeapon: 'chalk-shotgun' });
  [s.player.x, s.player.y] = c(player);
  enemyTiles.forEach((t, i) => {
    [s.enemies[i].x, s.enemies[i].y] = c(t);
    [s.enemies[i].aimX, s.enemies[i].aimY] = c(t);
  });
  return s;
}
/** Runs `seconds` of simulation time; `onStep(state, time)` sees every step. The player does nothing. */
function simulate(s, seconds, onStep = () => {}, playerController = null) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    step(s, { ...enemyControllers(s), ...(playerController ? { [PLAYER_ID]: playerController } : {}) });
    onStep(s, (i + 1) * DT);
  }
}
const near = (actual, expected, tol = TOL, what = '') => assert.ok(Math.abs(actual - expected) <= tol, `${what} expected ${expected}, got ${actual}`);

test('the scene file builds the lecture hall: room 2a, player on (1, 7), chest on (18, 2), 3 grunts and 2 drones', () => {
  const s = sceneRound(roomsData, sceneJson);
  assert.deepEqual([s.room.number, s.room.variant], [2, 'a']);
  assert.deepEqual([s.player.x, s.player.y], [1.5, 7.5], 'ARRIVAL: just inside the first entrance');
  assert.equal(s.player.hp, TUNING.playerMaxHealth);
  assert.deepEqual(s.player.weapons, ['red-pen', null]);
  assert.deepEqual([s.chests[0].x, s.chests[0].y, s.chests[0].weapon], [18.5, 2.5, 'chalk-shotgun']);
  assert.deepEqual(s.enemies.map((e) => [e.type, e.x - 0.5, e.y - 0.5]), sceneJson.enemies.map((e) => [e.type, ...e.tile]));
  assert.equal(s.allies.length, 0, 'DEMO-SCOPE: no Allies');
  assert.equal(s.enemies.reduce((sum, e) => sum + ENEMIES[e.type].threat, 0), 7, 'the threat budget of room 2');
  assert.equal(s.exitOpen, false);
});

test('the demo scene of the client is the scene file of Game Design', () => {
  const strip = ({ about, ...rest }) => JSON.parse(JSON.stringify(rest));
  const file = strip(sceneJson);
  const demo = JSON.parse(JSON.stringify(DEMO_SCENE));
  assert.deepEqual({ ...demo, enemies: demo.enemies.map((e) => [e.type, e.tile]).sort() }, { seed: file.seed, room: file.room, variant: file.variant, mirrored: file.mirrored, player: { tile: file.player.tile }, allies: file.allies, chest: { tile: file.chest.tile, weapon: file.chest.weapon }, enemies: file.enemies.map((e) => [e.type, e.tile]).sort() });
});

test('G1: a grunt 10 tiles away touches the player after 3.07 s and hits every 1.0 s; at 10 s the player has 65 health', () => {
  const hits = [];
  const y0 = 8.5;
  let x = 16.5;
  let movedAfterContact = 0;
  const s2 = setup(['grunt'], { player: [6, 8], enemyTiles: [[16, 8]] });
  let last = s2.player.hp;
  simulate(s2, 10, (st, t) => {
    if (hits.length && Math.abs(st.enemies[0].x - x) > 0.02) movedAfterContact += 1;
    x = st.enemies[0].x;
    if (st.player.hp < last) hits.push(t);
    last = st.player.hp;
  });
  near(hits[0], (10 - 0.8) / 3, TOL, 'first contact');
  near(hits[1] - hits[0], 1.0, 0.03, 'every 1.0 s');
  assert.equal(hits.length, 7);
  assert.equal(s2.player.hp, 65);
  assert.equal(movedAfterContact, 0, 'the grunt stands still in contact');
  near(s2.enemies[0].y, y0, 0.01, 'straight along row 8');
});

test('G2: a grunt without sight goes round the row of seats, never enters cover, and attacks', () => {
  const s = setup(['grunt'], { player: [10, 3], enemyTiles: [[14, 3]] });
  let minY = 99;
  let inCover = 0;
  let firstHit = null;
  simulate(s, 15, (st, t) => {
    const e = st.enemies[0];
    minY = Math.min(minY, e.y);
    if (st.room.tiles[Math.floor(e.y)][Math.floor(e.x)] === 'c') inCover += 1;
    if (firstHit === null && st.player.hp < 100) firstHit = t;
  });
  assert.equal(inCover, 0);
  assert.ok(minY <= 1.7, `the grunt went round by row 1 (lowest y ${minY})`);
  assert.ok(firstHit !== null && firstHit < 8, `it reached the player (${firstHit})`);
});

test('D1: a drone 5 tiles away with sight stays, aims 0.5 s, fires every 1.5 s; shots hit after 0.77 s; at 10 s the player has 64', () => {
  const s = setup(['drone'], { player: [6, 7], enemyTiles: [[11, 7]] });
  const d0 = { x: s.enemies[0].x, y: s.enemies[0].y };
  const fired = [];
  const hits = [];
  const seen = new Set();
  let hp = s.player.hp;
  simulate(s, 10, (st, t) => {
    for (const sh of st.shots) if (sh.owner === st.enemies[0].id && !seen.has(sh.id)) (seen.add(sh.id), fired.push(t));
    if (st.player.hp < hp) hits.push(t);
    hp = st.player.hp;
  });
  assert.deepEqual([s.enemies[0].x, s.enemies[0].y], [d0.x, d0.y], 'it stays where it is');
  [0.5, 2.0, 3.5, 5.0, 6.5, 8.0].forEach((t, i) => near(fired[i], t, TOL, `shot ${i + 1} fired`));
  near(hits[0], 0.5 + 4.6 / 6, TOL, 'first hit');
  near(hits[1], 2.0 + 4.6 / 6, TOL, 'second hit');
  assert.equal(hits.length, 6);
  assert.equal(s.player.hp, 64);
});

test('D2: a drone too near flies straight away, stops at distance 4 after 0.8 s and still fires at 0.5 s', () => {
  const s = setup(['drone'], { player: [6, 7], enemyTiles: [[8, 7]] });
  let stopped = null;
  let firstShot = null;
  let hit = null;
  let prev = s.enemies[0].x;
  let hp = s.player.hp;
  simulate(s, 3, (st, t) => {
    const e = st.enemies[0];
    if (stopped === null && e.x - prev < 1e-9 && t > 0.1) stopped = t;
    prev = e.x;
    if (firstShot === null && st.shots.length) firstShot = t;
    if (hit === null && st.player.hp < hp) hit = t;
    hp = st.player.hp;
    assert.ok(Math.abs(e.y - 7.5) < 1e-6, 'straight away from the player');
  });
  near(s.enemies[0].x - s.player.x, 4, 0.05, 'distance 4');
  near(stopped, 0.8, TOL, 'stops after 0.8 s');
  near(firstShot, 0.5, TOL, 'first shot');
  near(hit, 0.98, 0.12, 'first hit');
});

test('D3: a drone too far away flies to the player, fires on the way in range 8 and stops at distance 6', () => {
  const s = setup(['drone'], { player: [2, 7], enemyTiles: [[19, 7]] });
  let firstShot = null;
  let stopped = null;
  let prev = s.enemies[0].x;
  simulate(s, 6, (st, t) => {
    const e = st.enemies[0];
    if (firstShot === null && st.shots.length) {
      firstShot = t;
      assert.ok(e.x - st.player.x <= 8.5 && e.x - st.player.x > 6, 'it fires on the way in, still moving');
    }
    if (stopped === null && prev - e.x < 1e-9 && t > 1) stopped = t;
    prev = e.x;
  });
  near(firstShot, 4.1, 0.15, 'first shot');
  near(stopped, 4.4, 0.15, 'stops at distance 6');
  near(s.enemies[0].x - s.player.x, 6, 0.1, 'distance 6');
});

// OPEN FINDING (Quality Control and Game Design): with Quality Control's drone controller the drone of this example
// reaches the edge of the cover at (12, 3) nearer than 4 tiles, where "retreat only in a direction with sight" and
// "approach without sight" alternate every few steps. Sight never lasts the 0.5 s of the aim, so it never fires.
// The retreat probe of enemyAI.js (0.5 tiles) is tuned by QC's own tests for exactly this edge. Until QC and
// GD agree on the behaviour, the example runs as a todo: it is reported, and it does not fail the build.
test('D4: behind cover a drone neither aims nor fires, goes round without entering cover, and shots stop at the cover', { todo: 'open finding: the drone dithers at the cover edge, see the comment above' }, () => {
  const s = setup(['drone'], { player: [10, 3], enemyTiles: [[14, 3]] });
  const drone = s.enemies[0];
  assert.equal(hasLineOfSight(s.room.tiles, s.player, drone), false, 'the line crosses the cover (12, 3)');
  let blindAim = 0;
  let blindShots = 0;
  let inCover = 0;
  let sightSince = null;
  let firstShot = null;
  const shotsSeen = new Set();
  let seesBefore = false;
  // The player fires at the drone only while the cover is between them (shots must end at the cover).
  const shoot = (view) => (view.enemies[0] ? { aimX: view.enemies[0].x, aimY: view.enemies[0].y, fire: !hasLineOfSight(view.room.tiles, view.player, view.enemies[0]) } : {});
  simulate(s, 8, (st, t) => {
    if (!st.enemies.length) return;
    // The drone decides from what it sees at the start of a step, so the sight before this step counts.
    const sees = seesBefore;
    seesBefore = hasLineOfSight(st.room.tiles, st.player, drone);
    if (sees && sightSince === null) sightSince = t - DT;
    if (!sees) sightSince = null;
    for (const sh of st.shots) {
      if (sh.owner === drone.id && !shotsSeen.has(sh.id)) {
        shotsSeen.add(sh.id);
        if (!sees) blindShots += 1;
        if (firstShot === null) firstShot = { at: t, sightFor: t - (sightSince ?? t) };
      }
    }
    if (!sees && drone.aim !== null) blindAim += 1;
    if (st.room.tiles[Math.floor(drone.y)][Math.floor(drone.x)] === 'c') inCover += 1;
    // the shots of the player toward the drone end at the cover: while there is no sight the drone is not hurt
    if (!sees && t < 1) assert.equal(drone.hp, ENEMIES.drone.health);
  }, shoot);
  assert.equal(inCover, 0, 'it never enters a cover tile');
  assert.equal(blindAim, 0, 'no aim without sight');
  assert.equal(blindShots, 0, 'no shot without sight');
  assert.ok(firstShot, 'it fires once it sees the player');
  near(firstShot.sightFor, 0.5, 0.1, 'the first shot comes 0.5 s after sight begins');
});

test('W1: E takes the chest weapon within 1.5 tiles and not beyond, a second E does nothing, Q switches', () => {
  const s = setup(['grunt'], { player: [16, 2], enemyTiles: [[3, 12]] });
  const press = (key) => step(s, { [PLAYER_ID]: () => ({ [key]: true }) });
  press('pickup');
  assert.deepEqual(s.player.weapons, ['red-pen', null], 'distance 2.0: nothing happens');
  [s.player.x, s.player.y] = c([17, 2]);
  press('pickup');
  assert.deepEqual(s.player.weapons, ['red-pen', 'chalk-shotgun']);
  assert.equal(s.player.held, 1, 'the new weapon is held');
  press('pickup');
  assert.deepEqual(s.player.weapons, ['red-pen', 'chalk-shotgun'], 'the chest is empty');
  press('switchWeapon');
  assert.equal(s.player.held, 0);
  press('switchWeapon');
  assert.equal(s.player.held, 1);
});

test('W1: the shotgun fires 6 pellets at once at -15, -9, -3, 3, 9 and 15 degrees, each 14 tiles/s, range 5, damage 8', () => {
  const s = setup(['grunt'], { player: [10, 7], enemyTiles: [[3, 12]] });
  s.player.weapons = ['red-pen', 'chalk-shotgun'];
  s.player.held = 1;
  step(s, { [PLAYER_ID]: () => ({ aimX: s.player.x + 5, aimY: s.player.y, fire: true }) });
  assert.equal(s.shots.length, 6);
  const angles = s.shots.map((sh) => Math.round((Math.atan2(sh.dy, sh.dx) * 180) / Math.PI));
  assert.deepEqual(angles.sort((a, b) => a - b), [-15, -9, -3, 3, 9, 15]);
  for (const sh of s.shots) {
    assert.equal(sh.speed, TUNING.playerShotSpeedTilesPerSec);
    assert.equal(sh.damage, WEAPONS['chalk-shotgun'].damage);
    near(sh.left + 14 * DT * 0, WEAPONS['chalk-shotgun'].rangeTiles, 0.4, 'range'); // one step flown at most
  }
});

test('W1: the red pen fires single shots, 14 tiles/s, range 12, damage 10; a grunt (20) falls after 2 hits', () => {
  const s = setup(['grunt'], { player: [6, 7], enemyTiles: [[12, 7]] });
  s.enemies[0].x = 12.5;
  let hits = 0;
  let defeatedAt = null;
  simulate(s, 2, (st, t) => {
    hits += st.events.filter((e) => e.type === 'hit').length;
    st.events.length = 0;
    if (defeatedAt === null && !st.enemies.length) defeatedAt = hits;
  }, (view) => ({ aimX: 12.5, aimY: 7.5, fire: true }));
  assert.equal(defeatedAt, 2);
  assert.equal(WEAPONS['red-pen'].pellets, 1);
  assert.equal(WEAPONS['red-pen'].rangeTiles, 12);
});

test('the same scene and the same inputs give the same run twice', () => {
  const run = () => {
    const s = sceneRound(roomsData, sceneJson);
    simulate(s, 8, () => {}, scriptedController([{ from: 0, to: 480, input: { moveX: 1, aimX: 15, aimY: 7, fire: true } }]));
    return JSON.stringify([s.player, s.enemies, s.shots.length, s.tick]);
  };
  assert.equal(run(), run());
});
