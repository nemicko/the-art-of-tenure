import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_RADIUS, enemyKind, enemyObstacles } from '../shared/enemies.js';
import { FACTION, generateLevel } from '../shared/levelGenerator.js';
import { PLAYER_RADIUS, hitsObstacle, isBlocked, movePlayer, spawnPosition } from '../shared/movement.js';

function levelFrom(rows) {
  return { width: rows[0].length, height: rows.length, tiles: rows, entities: [] };
}

const ROOM = levelFrom([
  '############',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '############',
]);

const ENEMY = { x: 6.5, y: 3.5, radius: 0.4 };

function run(start, dir, seconds, obstacles, fps = 60) {
  let position = start;
  for (let i = 0; i < seconds * fps; i++) {
    position = movePlayer(ROOM, position, dir, 1 / fps, { obstacles });
  }
  return position;
}

test('the player cannot walk through an enemy', () => {
  const end = run({ x: 1.5, y: 3.5 }, { x: 1, y: 0 }, 4, [ENEMY]);
  const touching = ENEMY.x - (ENEMY.radius + PLAYER_RADIUS);
  assert.ok(Math.abs(end.x - touching) < 0.01, `x = ${end.x}, expected about ${touching}`);
  assert.ok(!hitsObstacle([ENEMY], end.x, end.y));
});

test('without obstacles the same walk goes straight through that spot', () => {
  const end = run({ x: 1.5, y: 3.5 }, { x: 1, y: 0 }, 1.5, []);
  assert.ok(end.x > ENEMY.x);
});

test('the player slides around an enemy when pushing past it', () => {
  const end = run({ x: 1.5, y: 3.4 }, { x: 0.98, y: 0.2 }, 4, [ENEMY]);
  assert.ok(end.x > ENEMY.x + 0.5, `x = ${end.x}`);
  assert.ok(!hitsObstacle([ENEMY], end.x, end.y));
});

test('a big time step cannot jump over an enemy', () => {
  const end = movePlayer(ROOM, { x: 4.5, y: 3.5 }, { x: 1, y: 0 }, 1, { obstacles: [ENEMY] });
  assert.ok(end.x < ENEMY.x, `x = ${end.x}`);
});

test('an enemy next to a wall does not push the player into the wall', () => {
  const corner = { x: 10.2, y: 5.2, radius: 0.45 };
  let position = { x: 9.3, y: 4.2 };
  for (let i = 0; i < 300; i++) {
    position = movePlayer(ROOM, position, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, 1 / 60, { obstacles: [corner] });
    assert.ok(!isBlocked(ROOM, position.x, position.y), `step ${i}`);
    assert.ok(!hitsObstacle([corner], position.x, position.y), `step ${i}`);
  }
});

test('enemies are solid circles at the AI spawns, sized by kind', () => {
  for (let i = 0; i < 30; i++) {
    const level = generateLevel(`enemies-${i}`);
    const spawns = level.entities.filter((e) => e.faction === FACTION.AI);
    const obstacles = enemyObstacles(level);
    assert.equal(obstacles.length, spawns.length);
    obstacles.forEach((o, index) => {
      assert.equal(o.x, spawns[index].x + 0.5);
      assert.equal(o.y, spawns[index].y + 0.5);
      assert.equal(o.radius, ENEMY_RADIUS[enemyKind(spawns[index])]);
    });
  }
});

test('no enemy sits on the human spawn', () => {
  for (let i = 0; i < 200; i++) {
    const level = generateLevel(`clear-${i}`);
    const start = spawnPosition(level);
    assert.ok(!hitsObstacle(enemyObstacles(level), start.x, start.y), `enemy on spawn for clear-${i}`);
  }
});

test('a random walk among the enemies never enters a wall or an enemy', () => {
  for (let i = 0; i < 20; i++) {
    const level = generateLevel(`crowd-${i}`);
    const obstacles = enemyObstacles(level);
    let position = spawnPosition(level);
    let state = i + 7;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let step = 0; step < 1500; step++) {
      const angle = random() * Math.PI * 2;
      position = movePlayer(level, position, { x: Math.cos(angle), y: Math.sin(angle) }, 0.05, { obstacles });
      assert.ok(!isBlocked(level, position.x, position.y), `crowd-${i} step ${step}: wall`);
      assert.ok(!hitsObstacle(obstacles, position.x, position.y), `crowd-${i} step ${step}: enemy`);
    }
  }
});
