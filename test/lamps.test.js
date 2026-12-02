import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAMP_RADIUS, lampsForLevel } from '../shared/lamps.js';
import { TILE, generateLevel } from '../shared/levelGenerator.js';

test('every room gets at least one and at most three lamps', () => {
  for (let i = 0; i < 200; i++) {
    const level = generateLevel(`lamps-${i}`);
    const lamps = lampsForLevel(level);
    level.rooms.forEach((room, index) => {
      const count = lamps.filter((lamp) => lamp.room === index).length;
      assert.ok(count >= 1 && count <= 3, `${count} lamps in room ${index} of lamps-${i}`);
    });
  }
});

test('a lamp hangs on a wall and lights the floor in front of it', () => {
  for (let i = 0; i < 100; i++) {
    const level = generateLevel(`wall-${i}`);
    for (const lamp of lampsForLevel(level)) {
      assert.equal(level.tiles[lamp.y][lamp.x], TILE.WALL);
      assert.equal(level.tiles[lamp.y + lamp.dy][lamp.x + lamp.dx], TILE.FLOOR);
      assert.equal(lamp.lightX, lamp.x + lamp.dx + 0.5);
      assert.equal(lamp.lightY, lamp.y + lamp.dy + 0.5);
      assert.equal(Math.abs(lamp.dx) + Math.abs(lamp.dy), 1);
    }
  }
});

test('lamps sit at the room they belong to', () => {
  const level = generateLevel('belongs');
  for (const lamp of lampsForLevel(level)) {
    const room = level.rooms[lamp.room];
    assert.ok(lamp.lightX >= room.x && lamp.lightX <= room.x + room.width, `x ${lamp.lightX}`);
    assert.ok(lamp.lightY >= room.y && lamp.lightY <= room.y + room.height, `y ${lamp.lightY}`);
  }
});

test('the same level always gets the same lamps, with unique ids and places', () => {
  const level = generateLevel('same');
  const first = lampsForLevel(level);
  assert.deepEqual(first, lampsForLevel(level));
  assert.deepEqual(first.map((lamp) => lamp.id), first.map((_, index) => index));
  assert.equal(new Set(first.map((lamp) => `${lamp.x},${lamp.y}`)).size, first.length);
});

test('a lamp reaches a few tiles, more than the glow around the player', () => {
  assert.ok(LAMP_RADIUS >= 4 && LAMP_RADIUS <= 8);
});
