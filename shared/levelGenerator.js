// Seed-based level generation: rooms joined by corridors on a tile grid.
// Pure function of (seed, options) so client, server and CLI agree.
// Bump GENERATOR_VERSION whenever the output for an existing seed changes.

import { createRng, hashSeed, normalizeSeed } from './rng.js';

export const GENERATOR_VERSION = 2; // 2: smaller levels (36x36, up to 7 rooms)

export const TILE = Object.freeze({
  WALL: '#',
  FLOOR: '.',
  COVER: 'c',
});

export const TILE_TYPES = Object.freeze({
  [TILE.WALL]: 'wall',
  [TILE.FLOOR]: 'floor',
  [TILE.COVER]: 'cover',
});

export const FACTION = Object.freeze({
  HUMAN: 'human',
  AI: 'ai',
});

// PROVISIONAL (Group 4 · Development): level layout, cover and spawn counts are
// placeholders until Game Design (Group 5) defines them in tenure.gameplay.
const DEFAULTS = Object.freeze({
  width: 36,
  height: 36,
  maxRooms: 7,
  roomMinSize: 5,
  roomMaxSize: 9,
  corridorWidth: 2,
  coverPerRoom: 3,
  aiSpawnsPerRoom: [1, 3],
});

export function generateLevel(seedInput, options = {}) {
  const seed = normalizeSeed(seedInput);
  const opts = { ...DEFAULTS, ...options };
  const { width, height } = opts;
  if (width < 16 || height < 16 || width > 256 || height > 256) {
    throw new RangeError('Level width and height must be between 16 and 256.');
  }

  const rng = createRng(hashSeed(seed));
  const grid = Array.from({ length: height }, () => Array(width).fill(TILE.WALL));

  const rooms = placeRooms(rng, opts);
  for (const room of rooms) carveRect(grid, room.x, room.y, room.width, room.height);
  for (let i = 1; i < rooms.length; i++) {
    carveCorridor(grid, rng, center(rooms[i - 1]), center(rooms[i]), opts.corridorWidth);
  }

  const humanSpawn = center(rooms[0]);
  const entities = [{ type: 'spawn', faction: FACTION.HUMAN, ...humanSpawn }];

  for (const room of rooms) placeCover(grid, rng, room, opts.coverPerRoom, humanSpawn);

  const taken = new Set([key(humanSpawn)]);
  for (const room of rooms.slice(1)) {
    const count = rng.int(opts.aiSpawnsPerRoom[0], opts.aiSpawnsPerRoom[1]);
    for (let i = 0; i < count; i++) {
      const spot = randomFloorIn(grid, rng, room, taken);
      if (!spot) break;
      taken.add(key(spot));
      entities.push({ type: 'spawn', faction: FACTION.AI, ...spot });
    }
  }

  return {
    seed,
    generatorVersion: GENERATOR_VERSION,
    width,
    height,
    legend: { ...TILE_TYPES },
    tiles: grid.map((row) => row.join('')),
    rooms: rooms.map(({ x, y, width: w, height: h }) => ({ x, y, width: w, height: h })),
    entities,
  };
}

function placeRooms(rng, opts) {
  const rooms = [];
  const attempts = opts.maxRooms * 8;
  for (let i = 0; i < attempts && rooms.length < opts.maxRooms; i++) {
    const w = rng.int(opts.roomMinSize, opts.roomMaxSize);
    const h = rng.int(opts.roomMinSize, opts.roomMaxSize);
    const room = {
      x: rng.int(1, opts.width - w - 2),
      y: rng.int(1, opts.height - h - 2),
      width: w,
      height: h,
    };
    if (!rooms.some((other) => overlaps(room, other, 2))) rooms.push(room);
  }
  if (rooms.length === 0) {
    // Cannot happen with sane options, but a level always needs one room.
    rooms.push({ x: 1, y: 1, width: opts.width - 2, height: opts.height - 2 });
  }
  return rooms;
}

function overlaps(a, b, margin) {
  return (
    a.x - margin < b.x + b.width &&
    a.x + a.width + margin > b.x &&
    a.y - margin < b.y + b.height &&
    a.y + a.height + margin > b.y
  );
}

function carveRect(grid, x, y, w, h) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) grid[yy][xx] = TILE.FLOOR;
  }
}

/** L-shaped corridor; randomly horizontal-first or vertical-first. */
function carveCorridor(grid, rng, from, to, thickness) {
  const height = grid.length;
  const width = grid[0].length;
  const carve = (x, y) => {
    for (let dy = 0; dy < thickness; dy++) {
      for (let dx = 0; dx < thickness; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx > 0 && cy > 0 && cx < width - 1 && cy < height - 1) grid[cy][cx] = TILE.FLOOR;
      }
    }
  };
  const horizontal = (x1, x2, y) => {
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) carve(x, y);
  };
  const vertical = (y1, y2, x) => {
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) carve(x, y);
  };
  if (rng.chance(0.5)) {
    horizontal(from.x, to.x, from.y);
    vertical(from.y, to.y, to.x);
  } else {
    vertical(from.y, to.y, from.x);
    horizontal(from.x, to.x, to.y);
  }
}

/**
 * Cover goes inside the room, never on its outer ring, and is only kept if
 * every floor tile stays reachable from the human spawn.
 */
function placeCover(grid, rng, room, amount, spawn) {
  if (room.width < 5 || room.height < 5) return;
  for (let i = 0; i < amount; i++) {
    const x = rng.int(room.x + 2, room.x + room.width - 3);
    const y = rng.int(room.y + 2, room.y + room.height - 3);
    if (grid[y][x] !== TILE.FLOOR || (x === spawn.x && y === spawn.y)) continue;
    grid[y][x] = TILE.COVER;
    if (!allFloorReachable(grid, spawn)) grid[y][x] = TILE.FLOOR;
  }
}

export function allFloorReachable(grid, start) {
  const height = grid.length;
  const width = grid[0].length;
  let floorCount = 0;
  for (const row of grid) for (const tile of row) if (tile === TILE.FLOOR) floorCount++;

  const seen = new Set([key(start)]);
  const stack = [start];
  while (stack.length) {
    const { x, y } = stack.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const k = `${nx},${ny}`;
      if (seen.has(k) || grid[ny][nx] !== TILE.FLOOR) continue;
      seen.add(k);
      stack.push({ x: nx, y: ny });
    }
  }
  return seen.size === floorCount;
}

function randomFloorIn(grid, rng, room, taken) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const spot = {
      x: rng.int(room.x, room.x + room.width - 1),
      y: rng.int(room.y, room.y + room.height - 1),
    };
    if (grid[spot.y][spot.x] === TILE.FLOOR && !taken.has(key(spot))) return spot;
  }
  return null;
}

function center(room) {
  return {
    x: room.x + Math.floor(room.width / 2),
    y: room.y + Math.floor(room.height / 2),
  };
}

function key({ x, y }) {
  return `${x},${y}`;
}
