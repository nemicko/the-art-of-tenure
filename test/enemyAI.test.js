import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CONTROLLERS, DRONE_RULES, ENEMY, droneController, gruntController,
  hasLineOfSight, isSolid, nextStepToward,
} from '../shared/enemyAI.js';
import { createScene, step } from './support/enemyHarness.js';

const STAND = Object.freeze({ x: 0, y: 0 });
const IDLE = Object.freeze({ move: STAND, aim: STAND, attack: false });
const OPEN = ['............'];

test('ENEMY matches every frozen row of tenure.gameplay Record Enemy', () => {
  const intent = readFileSync(
    new URL('../aim/tenure/gameplay/tenure.gameplay.aim', import.meta.url), 'utf8',
  );
  const section = intent.match(/^## Record: Enemy\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1];
  assert.ok(section, 'Record Enemy must exist');
  const rows = {};
  let current;
  for (const line of section.split(/\r?\n/)) {
    const row = line.match(/^- \*\*([\w-]+)\*\*/);
    if (row) {
      assert.equal(Object.hasOwn(rows, row[1]), false, 'duplicate Enemy row');
      current = rows[row[1]] = {};
    }
    const field = line.match(/^  - (\w+): (.+)$/);
    if (field) {
      const [, key, value] = field;
      assert.equal(Object.hasOwn(current, key), false, 'duplicate Enemy field');
      current[key] = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
    }
  }
  assert.deepEqual(ENEMY, rows);
  assert.ok(Object.isFrozen(ENEMY));
  for (const row of Object.values(ENEMY)) assert.ok(Object.isFrozen(row));
});

test('solid tiles include room obstacles and out-of-bounds cells', () => {
  const tiles = ['#cEXKST.PAg'];
  for (let col = 0; col < 7; col++) assert.equal(isSolid(tiles, col, 0), true);
  for (let col = 7; col < 11; col++) assert.equal(isSolid(tiles, col, 0), false);
  for (const [col, row] of [[-1, 0], [11, 0], [0, -1], [0, 1]]) {
    assert.equal(isSolid(tiles, col, row), true);
  }
});

test('sight is symmetric across floor, walls, cover and diagonal segments', () => {
  const tiles = ['.....', '..#..', '..c..', '.....'];
  const cases = [
    [{ x: 0.5, y: 0.5 }, { x: 4.5, y: 0.5 }, true],
    [{ x: 0.5, y: 1.5 }, { x: 4.5, y: 1.5 }, false],
    [{ x: 0.5, y: 2.5 }, { x: 4.5, y: 2.5 }, false],
    [{ x: 1.5, y: 3.5 }, { x: 3.5, y: 1.5 }, false],
    [{ x: 0.5, y: 2.5 }, { x: 2.5, y: 0.5 }, true],
    [{ x: 2.5, y: 0.5 }, { x: 2.5, y: 1 }, false],
    [{ x: 2.5, y: 1.5 }, { x: 2.5, y: 1.5 }, false],
    [{ x: 0.5, y: 0.5 }, { x: -0.5, y: 0.5 }, false],
  ];
  for (const [a, b, clear] of cases) {
    assert.equal(hasLineOfSight(tiles, a, b), clear);
    assert.equal(hasLineOfSight(tiles, b, a), clear);
  }
});

test('pathfinding takes a deterministic shortest route around cover', () => {
  const tiles = ['.....', '..c..', '..c..'];
  const from = { x: 1.5, y: 2.5 };
  const to = { x: 3.5, y: 2.5 };
  assert.equal(hasLineOfSight(tiles, from, to), false);
  let current = from;
  for (const direction of [
    { x: 0, y: -1 }, { x: 0, y: -1 }, { x: 1, y: 0 },
    { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 1 },
  ]) {
    assert.deepEqual(nextStepToward(tiles, current, to), direction);
    current = { x: current.x + direction.x, y: current.y + direction.y };
  }
  assert.deepEqual(current, to);
});

test('pathfinding aims at the next tile centre or directly at a same-tile target', () => {
  assert.deepEqual(
    nextStepToward(OPEN, { x: 0.75, y: 0.75 }, { x: 3.5, y: 0.5 }),
    { x: 3 / Math.sqrt(10), y: -1 / Math.sqrt(10) },
  );
  assert.deepEqual(nextStepToward(OPEN, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.5 }), { x: 1, y: 0 });
  assert.deepEqual(nextStepToward(OPEN, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }), STAND);
  assert.deepEqual(nextStepToward(['.#.'], { x: 0.5, y: 0.5 }, { x: 2.5, y: 0.5 }), STAND);
});

test('Grunt pursues the player in the Lecture hall and deals 5 damage every 30 contact steps', () => {
  const scene = createScene({ seed: 'lecture-hall', room: 2, variant: 'a', enemies: ['grunt'] });
  const [grunt] = scene.enemies;
  const distance = () => Math.hypot(grunt.x - scene.player.x, grunt.y - scene.player.y);
  for (let i = 0; i < 20; i++) {
    const before = distance();
    step(scene, IDLE);
    assert.ok(distance() < before, `Grunt did not close the gap at step ${scene.step}`);
    assert.equal(scene.log.length, 0);
  }
  while (scene.step < 300) {
    const eventCount = scene.log.length;
    step(scene, IDLE);
    if (scene.log.length > eventCount) assert.ok(distance() <= 0.7);
  }
  assertAttackCadence(scene, 'grunt', 'contact', 5, ENEMY.grunt.attackSeconds * 30);
});

test('Drone retreats below 4 tiles, holds at 4–6 and approaches above 6 when it sees the player', () => {
  assert.deepEqual(DRONE_RULES, { keepMinTiles: 4, keepMaxTiles: 6, fireRangeTiles: 8 });
  assert.ok(Object.isFrozen(DRONE_RULES));
  const self = { id: 'enemy-1', type: 'drone', x: 0.5, y: 0.5 };
  for (const [distance, moveX, attack] of [
    [3, -1, true], [4, 0, true], [5, 0, true], [6, 0, true],
    [7, 1, true], [8, 1, true], [8.25, 1, false],
  ]) {
    const player = { x: self.x + distance, y: self.y };
    assert.deepEqual(droneController({ step: 0, tiles: OPEN, self, player }), {
      move: { x: moveX, y: 0 }, aim: player, attack,
    }, `distance ${distance}`);
  }
});

test('Drone routes around cover without firing when the player is hidden', () => {
  const tiles = ['.......', '...c...'];
  const self = { id: 'enemy-1', type: 'drone', x: 2.5, y: 1.5 };
  const player = { x: 5.5, y: 1.5 };
  assert.deepEqual(droneController({ step: 0, tiles, self, player }), {
    move: { x: 0, y: -1 }, aim: player, attack: false,
  });
});

test('Drone deals 6 damage every 45 steps in sustained sight in the Lecture hall', () => {
  const scene = createScene({ seed: 'lecture-hall', room: 2, variant: 'a', enemies: ['drone'] });
  while (scene.step < 360) step(scene, IDLE);
  assertAttackCadence(scene, 'drone', 'shot', 6, ENEMY.drone.attackSeconds * 30);
});

function assertAttackCadence(scene, type, kind, expectedDamage, intervalSteps) {
  const events = scene.log.filter((event) => event.type === type);
  assert.ok(events.length >= 3, `expected repeated ${type} attacks`);
  for (const [index, event] of events.entries()) {
    assert.deepEqual(event, { step: event.step, enemyId: scene.enemies[0].id, type, kind, damage: expectedDamage });
    if (index > 0) assert.equal(event.step - events[index - 1].step, intervalSteps);
  }
  assert.equal(scene.player.health, 100 - events.length * expectedDamage);
}

test('REPEATABLE: equal Lecture hall seeds and scripted inputs repeat logs and final state', () => {
  const settings = { room: 2, variant: 'b', enemies: ['grunt', 'drone', 'grunt'] };
  const run = () => {
    const scene = createScene({ ...settings, seed: 'alpha' });
    const pattern = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
    for (let tick = 0; tick < 600; tick++) {
      step(scene, { ...IDLE, move: pattern[Math.floor(tick / 30) % pattern.length] });
    }
    return scene;
  };
  const first = run();
  const second = run();
  assert.ok(first.log.length > 0, 'must replay actual attacks');
  assert.deepEqual(first.log, second.log);
  assert.deepEqual(first, second);

  const a = createScene({ ...settings, seed: 'alpha' });
  const b = createScene({ ...settings, seed: 'beta' });
  const positions = (scene) => scene.enemies.map(({ x, y }) => [x, y]);
  assert.notDeepEqual(positions(a), positions(b));
  for (const scene of [a, b]) {
    assert.equal(new Set(positions(scene).map(String)).size, settings.enemies.length);
    for (const [x, y] of positions(scene)) assert.equal(scene.tiles[y - 0.5][x - 0.5], 'g');
  }
});

test('Controllers give repeatable input without mutating frozen observations', () => {
  assert.deepEqual(CONTROLLERS, { grunt: gruntController, drone: droneController });
  for (const [type, controller] of Object.entries(CONTROLLERS)) {
    const obs = Object.freeze({
      step: 12,
      tiles: Object.freeze([...OPEN]),
      self: Object.freeze({ id: 'enemy-1', type, x: 0.5, y: 0.5 }),
      player: Object.freeze({ x: 7.5, y: 0.5 }),
    });
    const before = structuredClone(obs);
    const expected = { move: { x: 1, y: 0 }, aim: { x: 7.5, y: 0.5 }, attack: true };
    assert.deepEqual(controller(obs), expected);
    assert.deepEqual(controller(obs), expected);
    assert.deepEqual(obs, before);
  }
});
