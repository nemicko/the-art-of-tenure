import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateLevel } from '../shared/levelGenerator.js';
import {
  MOVE_SPEED,
  MOVE_SPEED_PX_PER_SEC,
  PLAYER_RADIUS,
  TILE_PX,
  inputToDirection,
  isBlocked,
  movePlayer,
  spawnPosition,
} from '../shared/movement.js';

/** Builds a level from rows of tiles; '#' wall, '.' floor, 'c' cover. */
function levelFrom(rows) {
  return { width: rows[0].length, height: rows.length, tiles: rows, entities: [] };
}

const ROOM = levelFrom([
  '############',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '############',
]);

function run(level, start, dir, seconds, fps = 60) {
  let position = start;
  for (let i = 0; i < seconds * fps; i++) position = movePlayer(level, position, dir, 1 / fps);
  return position;
}

test('speed is 160 px/s with 32 px tiles, so 5 tiles per second', () => {
  assert.equal(MOVE_SPEED_PX_PER_SEC, 160);
  assert.equal(TILE_PX, 32);
  assert.equal(MOVE_SPEED, 5);
});

test('keys map straight onto the screen axes of the top-down view', () => {
  assert.deepEqual(inputToDirection(['up']), { x: 0, y: -1 });
  assert.deepEqual(inputToDirection(['down']), { x: 0, y: 1 });
  assert.deepEqual(inputToDirection(['left']), { x: -1, y: 0 });
  assert.deepEqual(inputToDirection(['right']), { x: 1, y: 0 });
});

test('diagonal input is normalised so it is not faster', () => {
  const { x, y } = inputToDirection(['up', 'right']);
  assert.ok(Math.abs(x - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(y + Math.SQRT1_2) < 1e-9);
});

test('input is always a unit vector, opposite keys cancel out', () => {
  assert.deepEqual(inputToDirection([]), { x: 0, y: 0 });
  assert.deepEqual(inputToDirection(['up', 'down']), { x: 0, y: 0 });
  assert.deepEqual(inputToDirection(['left', 'right', 'bogus']), { x: 0, y: 0 });
  for (const keys of [['up'], ['down', 'left'], ['up', 'left', 'right'], ['right']]) {
    const { x, y } = inputToDirection(keys);
    assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-9, keys.join('+'));
  }
});

test('one second on open floor covers 5 tiles', () => {
  const end = run(ROOM, { x: 1.5, y: 2.5 }, { x: 1, y: 0 }, 1);
  assert.ok(Math.abs(end.x - 6.5) < 1e-6, `x = ${end.x}`);
  assert.equal(end.y, 2.5);
});

test('no input does not move', () => {
  assert.deepEqual(movePlayer(ROOM, { x: 3.5, y: 2.5 }, { x: 0, y: 0 }, 0.05), { x: 3.5, y: 2.5 });
});

test('a wall stops the player flush against it', () => {
  const end = run(ROOM, { x: 1.5, y: 2.5 }, { x: 1, y: 0 }, 5);
  assert.ok(end.x < 11 - PLAYER_RADIUS + 1e-3 && end.x > 11 - PLAYER_RADIUS - 1e-3, `x = ${end.x}`);
  assert.ok(!isBlocked(ROOM, end.x, end.y));
});

test('the player slides along a wall on a diagonal move', () => {
  const dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
  const end = run(ROOM, { x: 9.5, y: 1.5 }, dir, 1);
  assert.ok(Math.abs(end.x - (11 - PLAYER_RADIUS)) < 1e-3, `x = ${end.x}`);
  assert.ok(end.y > 3, `y = ${end.y}`); // kept moving south along the east wall
});

test('cover blocks like a wall', () => {
  const level = levelFrom(['#######', '#..c..#', '#######']);
  const end = run(level, { x: 1.5, y: 1.5 }, { x: 1, y: 0 }, 2);
  assert.ok(end.x < 3, `x = ${end.x}`);
});

test('a large time step cannot jump through a wall', () => {
  const end = movePlayer(ROOM, { x: 10.5, y: 2.5 }, { x: 1, y: 0 }, 1);
  assert.ok(end.x < 11, `x = ${end.x}`);
});

test('the start position is the middle of the human spawn and walkable', () => {
  for (let i = 0; i < 50; i++) {
    const level = generateLevel(`move-${i}`);
    const start = spawnPosition(level);
    const spawn = level.entities.find((e) => e.faction === 'human');
    assert.deepEqual(start, { x: spawn.x + 0.5, y: spawn.y + 0.5 });
    assert.ok(!isBlocked(level, start.x, start.y), `spawn blocked for move-${i}`);
  }
});

test('a long random walk never ends up inside a wall', () => {
  for (let i = 0; i < 30; i++) {
    const level = generateLevel(`walk-${i}`);
    let position = spawnPosition(level);
    let state = i + 1;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let step = 0; step < 1500; step++) {
      const angle = random() * Math.PI * 2;
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      position = movePlayer(level, position, dir, 0.05);
      assert.ok(!isBlocked(level, position.x, position.y), `walk-${i} step ${step}`);
    }
  }
});
