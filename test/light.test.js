import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AMBIENT_RADIUS, FLASHLIGHT, castRay, lightPolygon } from '../shared/light.js';

function levelFrom(rows) {
  return { width: rows[0].length, height: rows.length, tiles: rows, entities: [] };
}

// Two rooms next to each other, divided by a wall in column 5.
const DIVIDED = levelFrom([
  '############',
  '#....#.....#',
  '#....#.....#',
  '#....#.....#',
  '#....#.....#',
  '############',
]);

const OPEN = levelFrom([
  '###############',
  '#.............#',
  '#.............#',
  '#.............#',
  '#.............#',
  '#.............#',
  '#.............#',
  '#.............#',
  '###############',
]);

test('a ray stops at the first wall', () => {
  const distance = castRay(DIVIDED, 1.5, 2.5, 0, 20);
  assert.ok(distance > 3.5 && distance < 3.8, `distance = ${distance}`);
});

test('a ray in the open runs its whole length', () => {
  assert.equal(castRay(OPEN, 3.5, 4.5, 0, 4), 4);
});

test('a ray that leaves the level stops at the border', () => {
  const distance = castRay(OPEN, 3.5, 4.5, Math.PI, 50);
  assert.ok(distance < 3.5 + 0.3, `distance = ${distance}`);
});

test('cover does not stop light', () => {
  const level = levelFrom(['#######', '#..c..#', '#######']);
  assert.ok(castRay(level, 1.5, 1.5, 0, 3) > 2.9);
});

test('the flashlight does not shine through a wall into the next room', () => {
  const rim = lightPolygon(DIVIDED, 1.5, 2.5, -FLASHLIGHT.layers[0].halfAngle, FLASHLIGHT.layers[0].halfAngle, FLASHLIGHT.range, 36);
  assert.equal(rim.length, 37);
  for (const point of rim) assert.ok(point.x < 6, `light reached x = ${point.x}`);
});

test('without a wall the flashlight reaches its full range', () => {
  const rim = lightPolygon(OPEN, 1.5, 4.5, -0.3, 0.3, FLASHLIGHT.range, 12);
  const middle = rim[6];
  assert.ok(Math.abs(Math.hypot(middle.x - 1.5, middle.y - 4.5) - FLASHLIGHT.range) < 1e-9);
});

test('the glow around the player is a closed ring and stays within its radius', () => {
  const rim = lightPolygon(OPEN, 7.5, 4.5, 0, Math.PI * 2, AMBIENT_RADIUS, 72);
  assert.equal(rim.length, 73);
  assert.ok(Math.abs(rim[0].x - rim[72].x) < 1e-9 && Math.abs(rim[0].y - rim[72].y) < 1e-9);
  for (const point of rim) {
    assert.ok(Math.hypot(point.x - 7.5, point.y - 4.5) <= AMBIENT_RADIUS + 1e-9);
  }
});

test('the flashlight layers get narrower and brighter towards the middle', () => {
  const { layers } = FLASHLIGHT;
  for (let i = 1; i < layers.length; i++) {
    assert.ok(layers[i].halfAngle < layers[i - 1].halfAngle);
    assert.ok(layers[i].strength > layers[i - 1].strength);
    assert.ok(layers[i].reach >= layers[i - 1].reach);
  }
});
