// Checks the room maps against the gameplay rules. Run: node design/rooms/check.js
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { legend, rooms } = JSON.parse(readFileSync(new URL('./rooms.json', import.meta.url), 'utf8'));
const budget = { 1: 4, 2: 7, 3: 10, 4: 13, 5: 2 }; // 5: the two drones of the Server
const solid = new Set(['#', 'c', 'S', 'K', 'T']);

for (const { room, variant, tiles } of rooms) {
  const id = `${room}${variant}`;
  const at = [];
  tiles.forEach((row, y) => {
    assert.equal(row.length, tiles[0].length, `${id}: row ${y} has another width`);
    [...row].forEach((ch, x) => {
      assert(ch in legend, `${id}: unknown tile ${ch}`);
      const edge = x === 0 || y === 0 || x === row.length - 1 || y === tiles.length - 1;
      if (edge) assert('#EX'.includes(ch), `${id}: open edge at ${x},${y}`);
      at.push({ ch, x, y });
    });
  });
  const all = (ch) => at.filter((t) => t.ch === ch);
  const expected = { P: room === 1 ? 1 : 0, E: room === 1 ? 0 : 2, X: room === 5 ? 0 : 2,
    A: 3, K: room === 1 ? 1 : 0, T: room === 2 || room === 3 ? 1 : 0, S: room === 5 ? 4 : 0 };
  for (const [ch, n] of Object.entries(expected)) assert.equal(all(ch).length, n, `${id}: count of ${ch}`);
  assert(all('g').length >= budget[room], `${id}: too few enemy spawns`);

  const start = all(room === 1 ? 'P' : 'E')[0];
  for (const g of all('g')) assert(Math.hypot(g.x - start.x, g.y - start.y) >= 6, `${id}: spawn too close ${g.x},${g.y}`);

  const seen = new Set([`${start.x},${start.y}`]);
  const stack = [start];
  while (stack.length) {
    const { x, y } = stack.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ch = tiles[y + dy]?.[x + dx];
      const key = `${x + dx},${y + dy}`;
      if (!ch || seen.has(key)) continue;
      if (solid.has(ch)) { if ('SKT'.includes(ch)) seen.add(key); continue; }
      seen.add(key);
      stack.push({ x: x + dx, y: y + dy });
    }
  }
  for (const t of at) if (!'#c'.includes(t.ch) && !(t.ch === 'S')) assert(seen.has(`${t.x},${t.y}`), `${id}: unreachable ${t.ch} at ${t.x},${t.y}`);
  assert(all('S').length === 0 || all('S').some((t) => seen.has(`${t.x},${t.y}`)), `${id}: Server unreachable`);
}
for (let n = 1; n <= 5; n++) assert(rooms.filter((r) => r.room === n).length >= 2, `room ${n} needs two variants`);
console.log(`${rooms.length} room maps ok`);
