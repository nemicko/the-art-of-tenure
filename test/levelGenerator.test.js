import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACTION, TILE, allFloorReachable, generateLevel } from '../shared/levelGenerator.js';
import { levelFromJSON, levelToJSON, levelToXML } from '../shared/levelFormat.js';

test('same seed gives the same level', () => {
  assert.deepEqual(generateLevel('faculty-42'), generateLevel('faculty-42'));
});

test('different seeds give different levels', () => {
  assert.notDeepEqual(generateLevel('alpha').tiles, generateLevel('beta').tiles);
});

test('invalid seeds are refused', () => {
  for (const seed of ['', '   ', 'has space', 'x'.repeat(65), '<script>']) {
    assert.throws(() => generateLevel(seed), RangeError, `seed ${JSON.stringify(seed)}`);
  }
});

test('levels are well formed for many seeds', () => {
  for (let i = 0; i < 200; i++) {
    const level = generateLevel(`seed-${i}`);
    assert.equal(level.tiles.length, level.height);
    for (const row of level.tiles) assert.equal(row.length, level.width);

    // Outer border is wall.
    assert.ok(!level.tiles[0].includes(TILE.FLOOR));
    assert.ok(!level.tiles.at(-1).includes(TILE.FLOOR));
    for (const row of level.tiles) {
      assert.equal(row[0], TILE.WALL);
      assert.equal(row.at(-1), TILE.WALL);
    }

    const humans = level.entities.filter((e) => e.faction === FACTION.HUMAN);
    assert.equal(humans.length, 1);
    for (const e of level.entities) assert.equal(level.tiles[e.y][e.x], TILE.FLOOR);

    const grid = level.tiles.map((row) => [...row]);
    assert.ok(allFloorReachable(grid, humans[0]), `unreachable floor for seed-${i}`);
  }
});

test('levels are compact but never empty', () => {
  for (let i = 0; i < 200; i++) {
    const level = generateLevel(`size-${i}`);
    assert.equal(level.width, 36);
    assert.equal(level.height, 36);
    assert.ok(level.rooms.length >= 3 && level.rooms.length <= 7, `${level.rooms.length} rooms for size-${i}`);
    const enemies = level.entities.filter((e) => e.faction === FACTION.AI);
    assert.ok(enemies.length >= 2, `${enemies.length} AI spawns for size-${i}`);
  }
});

test('JSON round trip keeps the level', () => {
  const level = generateLevel('roundtrip');
  assert.deepEqual(levelFromJSON(levelToJSON(level)), level);
});

test('XML export contains every row and entity', () => {
  const level = generateLevel('xml-check');
  const xml = levelToXML(level);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<level seed="xml-check" generatorVersion="\d+" width="36" height="36">/);
  assert.equal((xml.match(/<row /g) ?? []).length, level.height);
  assert.equal((xml.match(/<entity /g) ?? []).length, level.entities.length);
  assert.ok(xml.trimEnd().endsWith('</level>'));
});
