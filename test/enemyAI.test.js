import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CONTROLLERS, DRONE_RULES, ENEMY, blocksMove, blocksSight, droneController, gruntController,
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

test('movement and sight have separate blockers and both stop at the room boundary', () => {
  const tiles = ['#cEXKST.PAg'];
  assert.equal(isSolid, blocksMove);
  for (let col = 0; col < tiles[0].length; col++) {
    assert.equal(blocksMove(tiles, col, 0), col < 7);
    assert.equal(blocksSight(tiles, col, 0), col < 2 || col === 6, 'walls, cover and the chest (T) block sight (SIGHT)');
  }
  for (const [col, row] of [[-1, 0], [11, 0], [0, -1], [0, 1]]) {
    assert.equal(blocksMove(tiles, col, row), true);
    assert.equal(blocksSight(tiles, col, row), true);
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

test('a ray cannot pass through an exact diagonal corner between two blockers', () => {
  const a = { x: 0.5, y: 0.5 };
  const b = { x: 1.5, y: 1.5 };
  assert.equal(hasLineOfSight(['.#', '#.'], a, b), false);
  assert.equal(hasLineOfSight(['.#', 'c.'], a, b), false);
  assert.equal(hasLineOfSight(['.#', 'c.'], b, a), false);
  assert.equal(hasLineOfSight(['#.', '.c'], { x: 0.5, y: 1.5 }, { x: 1.5, y: 0.5 }), false);
  assert.equal(hasLineOfSight(['.#', '..'], a, b), true);
});

test('doorways do not block sight and can be route endpoints', () => {
  const a = { x: 0.5, y: 0.5 };
  const b = { x: 7.5, y: 0.5 };
  assert.equal(hasLineOfSight(['.EXKS...'], a, b), true);
  assert.equal(hasLineOfSight(['.EXKST..'], a, b), false, 'a chest blocks sight like cover (SIGHT, PICKUP)');
  assert.deepEqual(nextStepToward(['E..X'], a, { x: 3.5, y: 0.5 }), { x: 1, y: 0 });
  assert.deepEqual(nextStepToward(['.E.'], a, { x: 2.5, y: 0.5 }), STAND);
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
  const distance = () => distanceBetween(grunt, scene.player);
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
  const self = { id: 'enemy-1', type: 'drone', x: 2.5, y: 0.5 };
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

test('Drone can separate from a player at the exact same position', () => {
  const self = { id: 'enemy-1', type: 'drone', x: 2.5, y: 1.5 };
  const tiles = ['.....', '.....', '.....'];
  const obs = { step: 0, tiles, self, player: { x: self.x, y: self.y } };
  const input = droneController(obs);
  assert.deepEqual(input.move, { x: 1, y: 0 });
  assert.equal(input.attack, true);
  assert.deepEqual(droneController(obs), input);
});

test('Drone stays and attacks when no retreat probe can increase separation', () => {
  const tiles = ['#####', '#...#', '##..#', '#...#', '#####'];
  const self = { id: 'enemy-1', type: 'drone', x: 1.25, y: 1.25 };
  const player = { x: 1.5, y: 1.5 };
  assert.deepEqual(droneController({ step: 0, tiles, self, player }), {
    move: STAND, aim: player, attack: true,
  });
});

test('Drone retreat maintains sight without reversing at the reported Lecture hall cover edge', () => {
  const scene = droneScene('a', { x: 8.5, y: 1.5 }, { x: 11.5, y: 3.5 });
  const [drone] = scene.enemies;
  const seesPlayer = () => hasLineOfSight(scene.tiles, drone, scene.player);
  assert.equal(seesPlayer(), false);
  while (scene.step < 30 && !seesPlayer()) step(scene, IDLE);
  assert.equal(seesPlayer(), true);
  const startDistance = distanceBetween(drone, scene.player);
  assert.ok(startDistance < DRONE_RULES.keepMinTiles);
  let previousMove = STAND;
  for (let tick = 0; tick < 50; tick++) {
    const before = { x: drone.x, y: drone.y };
    step(scene, IDLE);
    const move = { x: drone.x - before.x, y: drone.y - before.y };
    assert.equal(seesPlayer(), true, `lost sight on step ${scene.step}`);
    assert.ok(move.x * previousMove.x + move.y * previousMove.y >= 0, `reversed on step ${scene.step}`);
    if (move.x !== 0 || move.y !== 0) previousMove = move;
  }
  assert.ok(distanceBetween(drone, scene.player) > startDistance);
});

for (const variant of ['a', 'b']) {
  test(`Lecture hall ${variant}: Drone moves around seats without firing until it sees the player`, () => {
    const scene = variant === 'a'
      ? droneScene(variant, { x: 7.5, y: 4.5 }, { x: 5.5, y: 4.5 })
      : droneScene(variant, { x: 7.5, y: 5.5 }, { x: 7.5, y: 7.5 });
    const [drone] = scene.enemies;
    const seesPlayer = () => hasLineOfSight(scene.tiles, drone, scene.player);
    assert.equal(seesPlayer(), false);
    while (scene.step < 120 && !seesPlayer()) {
      const before = { x: drone.x, y: drone.y };
      step(scene, IDLE);
      assert.ok(distanceBetween(drone, before) > 0, `Drone stalled on step ${scene.step}`);
      assert.equal(scene.log.length, 0);
    }
    assert.equal(seesPlayer(), true);
  });

  test(`Lecture hall ${variant}: Drone waits for range, settles at 4–6 tiles and fires every 45 steps`, () => {
    const scene = droneScene(variant, { x: 15.5, y: 7.5 }, { x: 1.5, y: 7.5 });
    const [drone] = scene.enemies;
    const distance = () => distanceBetween(drone, scene.player);
    assert.equal(hasLineOfSight(scene.tiles, drone, scene.player), true);
    assert.ok(distance() > DRONE_RULES.fireRangeTiles);
    while (scene.step < 180 && distance() > DRONE_RULES.fireRangeTiles) {
      step(scene, IDLE);
      assert.equal(scene.log.length, 0);
    }
    while (scene.step < 180 && distance() > DRONE_RULES.keepMaxTiles) step(scene, IDLE);
    assert.ok(distance() >= DRONE_RULES.keepMinTiles && distance() <= DRONE_RULES.keepMaxTiles);
    const holdPosition = { x: drone.x, y: drone.y };
    for (let tick = 0; tick < 180; tick++) {
      step(scene, IDLE);
      assert.equal(distanceBetween(drone, holdPosition), 0);
    }
    assertAttackCadence(scene, 'drone', 'shot', 6, ENEMY.drone.attackSeconds * 30);
  });

  test(`Lecture hall ${variant}: Drone retreats for multiple steps when the player advances`, () => {
    const scene = droneScene(variant, { x: 10.5, y: 7.5 }, { x: 5.5, y: 7.5 });
    const [drone] = scene.enemies;
    const advance = { ...IDLE, move: { x: 1, y: 0 } };
    const initialX = scene.player.x;
    let retreatSteps = 0;
    for (let tick = 0; tick < 16; tick++) {
      const before = drone.x;
      step(scene, advance);
      assert.ok(drone.x >= before);
      assert.equal(hasLineOfSight(scene.tiles, drone, scene.player), true);
      if (drone.x > before) retreatSteps++;
    }
    assert.ok(scene.player.x > initialX);
    assert.ok(retreatSteps >= 3, `expected sustained retreat, observed ${retreatSteps} steps`);
  });

  test(`Lecture hall ${variant}: Grunts reach contact from every marked spawn`, () => {
    const { tiles } = createScene({ seed: 'all-spawns', variant, enemies: [] });
    const spawnCount = tiles.join('').split('g').length - 1;
    assert.ok(spawnCount > 0);
    const scene = createScene({ seed: 'all-spawns', variant, enemies: Array(spawnCount).fill('grunt') });
    const contacted = new Set();
    while (scene.step < 450 && contacted.size < spawnCount) {
      const eventsBefore = scene.log.length;
      step(scene, IDLE);
      for (const event of scene.log.slice(eventsBefore)) {
        assert.equal(event.kind, 'contact');
        contacted.add(event.enemyId);
      }
    }
    assert.deepEqual(contacted, new Set(scene.enemies.map((enemy) => enemy.id)));
  });
}

function droneScene(variant, dronePosition, playerPosition) {
  const scene = createScene({ seed: 'lecture-hall', room: 2, variant, enemies: ['drone'] });
  Object.assign(scene.enemies[0], dronePosition);
  Object.assign(scene.player, playerPosition);
  return scene;
}

function distanceBetween(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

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
