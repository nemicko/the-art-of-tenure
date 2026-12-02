/**
 * Enemy Controllers consume an observation for one simulation step:
 * { step, tiles, self: { id, type, x, y }, player: { x, y } }.
 * The room grid is an array of strings. x is the column, y is the row, and
 * tile centres are (col + 0.5, row + 0.5). #, c, E, X, K, S and T are solid
 * for movement and sight. E and X represent closed doors during combat.
 *
 * A Controller returns the same input shape as a human Controller:
 * { move: { x, y }, aim: { x, y }, attack }. move is a unit direction or
 * (0, 0) to stand, aim is a tile point, and attack expresses an intent to
 * attack this step. The rules apply speed, collisions, contact, attack
 * intervals and damage.
 *
 * Example observation and input for a Grunt:
 * { step: 12, tiles: ['...'], self: { id: 'enemy-1', type: 'grunt', x: 0.5, y: 0.5 },
 *   player: { x: 2.5, y: 0.5 } }
 * -> { move: { x: 1, y: 0 }, aim: { x: 2.5, y: 0.5 }, attack: true }
 */

// Source: tenure.gameplay#Record:Enemy.
export const ENEMY = Object.freeze({
  grunt: Object.freeze({
    attack: 'contact',
    health: 20,
    damage: 5,
    attackSeconds: 1.0,
    speedTilesPerSec: 3,
    threat: 1,
    firstRoom: 1,
  }),
  drone: Object.freeze({
    attack: 'shot',
    health: 30,
    damage: 6,
    attackSeconds: 1.5,
    speedTilesPerSec: 2.5,
    threat: 2,
    firstRoom: 2,
  }),
  'slide-bot': Object.freeze({
    attack: 'contact',
    health: 100,
    damage: 15,
    attackSeconds: 1.5,
    speedTilesPerSec: 1.5,
    threat: 4,
    firstRoom: 3,
  }),
});

// proposed by Quality Control in tenure.gameplay DRONE-DISTANCE / DRONE-SIGHT, pending Game Design
export const DRONE_RULES = Object.freeze({ keepMinTiles: 4, keepMaxTiles: 6, fireRangeTiles: 8 });

export function isSolid(tiles, col, row) {
  const tile = tiles[row]?.[col];
  return tile === undefined || '#cEXKST'.includes(tile);
}

export function hasLineOfSight(tiles, a, b) {
  // Traverse from the same endpoint in either call order.
  if (a.x > b.x || (a.x === b.x && a.y > b.y)) [a, b] = [b, a];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const rowStep = Math.sign(dy);
  let col = Math.floor(a.x);
  let row = Math.floor(a.y);
  const endCol = Math.floor(b.x);
  const endRow = Math.floor(b.y);

  while (true) {
    if (isSolid(tiles, col, row)) return false;
    if (col === endCol && row === endRow) return true;

    // At an exact corner the segment enters the diagonal cell directly.
    const tCol = col === endCol ? Infinity : (col + 1 - a.x) / dx;
    const tRow = row === endRow ? Infinity : (row + (rowStep > 0 ? 1 : 0) - a.y) / dy;
    if (tCol <= tRow) col++;
    if (tRow <= tCol) row += rowStep;
  }
}

function direction(x, y) {
  const length = Math.hypot(x, y);
  return length === 0 ? { x: 0, y: 0 } : { x: x / length, y: y / length };
}

export function nextStepToward(tiles, from, to) {
  const fromCol = Math.floor(from.x);
  const fromRow = Math.floor(from.y);
  const toCol = Math.floor(to.x);
  const toRow = Math.floor(to.y);

  if (isSolid(tiles, fromCol, fromRow) || isSolid(tiles, toCol, toRow)) return { x: 0, y: 0 };
  if (fromCol === toCol && fromRow === toRow) return direction(to.x - from.x, to.y - from.y);

  // Reverse BFS. The first discovery of the origin gives its next tile.
  // Expand north, east, south, west in that order to break ties.
  const neighbours = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const visited = tiles.map((row) => new Uint8Array(row.length));
  const queue = [[toCol, toRow]];
  visited[toRow][toCol] = 1;
  for (let index = 0; index < queue.length; index++) {
    const [col, row] = queue[index];
    for (const [dc, dr] of neighbours) {
      const nextCol = col + dc;
      const nextRow = row + dr;
      if (isSolid(tiles, nextCol, nextRow) || visited[nextRow][nextCol]) continue;
      if (nextCol === fromCol && nextRow === fromRow) {
        return direction(col + 0.5 - from.x, row + 0.5 - from.y);
      }
      visited[nextRow][nextCol] = 1;
      queue.push([nextCol, nextRow]);
    }
  }
  return { x: 0, y: 0 };
}

export function gruntController({ tiles, self, player }) {
  return {
    move: nextStepToward(tiles, self, player),
    aim: { x: player.x, y: player.y },
    attack: true,
  };
}

export function droneController({ tiles, self, player }) {
  const dx = self.x - player.x;
  const dy = self.y - player.y;
  const distance = Math.hypot(dx, dy);
  const visible = hasLineOfSight(tiles, self, player);
  let move = { x: 0, y: 0 };
  if (!visible || distance > DRONE_RULES.keepMaxTiles) {
    move = nextStepToward(tiles, self, player);
  } else if (distance < DRONE_RULES.keepMinTiles) {
    move = direction(dx, dy);
  }
  return {
    move,
    aim: { x: player.x, y: player.y },
    attack: visible && distance <= DRONE_RULES.fireRangeTiles,
  };
}

export const CONTROLLERS = Object.freeze({ grunt: gruntController, drone: droneController });
