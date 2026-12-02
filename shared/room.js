// A room of a round: the map variant from design/rooms/rooms.json and the
// geometry rules on its tile grid (tenure.gameplay ROOM-MAPS, HIT-RULE).
// Positions are tile units: the centre of tile (x, y) is (x + 0.5, y + 0.5),
// x grows to the right and y downwards. Pure functions, no clock, no random.

export const TILE_CHARS = Object.freeze({
  WALL: '#',
  FLOOR: '.',
  COVER: 'c',
  ENTRANCE: 'E',
  EXIT: 'X',
  PLAYER_START: 'P',
  ALLY_START: 'A',
  ENEMY_SPAWN: 'g',
  CHEST: 'T',
  COFFEE_MACHINE: 'K',
  SERVER: 'S',
});

/** Finds the map variant of a room, or throws. `data` is the parsed rooms.json. */
export function loadRoom(data, number, variant) {
  const found = data.rooms.find((r) => r.room === number && r.variant === variant);
  if (!found) throw new RangeError(`No map variant ${number}${variant} in the room data.`);
  const tiles = [...found.tiles];
  const width = tiles[0].length;
  if (tiles.some((row) => row.length !== width)) throw new RangeError(`Map ${number}${variant} is not rectangular.`);
  const cells = (char) => {
    const out = [];
    tiles.forEach((row, y) => [...row].forEach((c, x) => c === char && out.push({ x, y })));
    return out;
  };
  return Object.freeze({
    number,
    variant,
    idea: found.idea,
    width,
    height: tiles.length,
    tiles: Object.freeze(tiles),
    entrances: cells(TILE_CHARS.ENTRANCE),
    exits: cells(TILE_CHARS.EXIT),
    spawns: cells(TILE_CHARS.ENEMY_SPAWN),
    chests: cells(TILE_CHARS.CHEST),
    allyStarts: cells(TILE_CHARS.ALLY_START),
    playerStarts: cells(TILE_CHARS.PLAYER_START),
  });
}

export function tileAt(room, tx, ty) {
  return room.tiles[ty]?.[tx] ?? TILE_CHARS.WALL;
}

/**
 * True when the tile stops bodies and shots. The entrance is closed behind the
 * player, and the exit is closed until the room is cleared (ROOM-LOCK).
 */
export function isSolidTile(room, tx, ty, exitOpen = false) {
  const c = tileAt(room, tx, ty);
  if (c === TILE_CHARS.EXIT) return !exitOpen;
  return (
    c === TILE_CHARS.WALL ||
    c === TILE_CHARS.COVER ||
    c === TILE_CHARS.ENTRANCE ||
    c === TILE_CHARS.COFFEE_MACHINE ||
    c === TILE_CHARS.CHEST || // a chest counts as cover (PICKUP)
    c === TILE_CHARS.SERVER
  );
}

/** True if the point (x, y) lies inside a solid tile. */
export function isSolidAt(room, x, y, exitOpen = false) {
  return isSolidTile(room, Math.floor(x), Math.floor(y), exitOpen);
}

/** True if a circle of the radius at (x, y) overlaps a solid tile. */
export function circleBlocked(room, x, y, radius, exitOpen = false) {
  for (let ty = Math.floor(y - radius); ty <= Math.floor(y + radius); ty++) {
    for (let tx = Math.floor(x - radius); tx <= Math.floor(x + radius); tx++) {
      if (!isSolidTile(room, tx, ty, exitOpen)) continue;
      const nx = Math.min(Math.max(x, tx), tx + 1);
      const ny = Math.min(Math.max(y, ty), ty + 1);
      if ((x - nx) ** 2 + (y - ny) ** 2 < radius * radius) return true;
    }
  }
  return false;
}

const MAX_STEP = 0.2;

/**
 * Moves a circle by (dx, dy), one axis after the other, in steps short enough
 * not to pass through a wall. The body slides along what blocks it.
 */
export function moveCircle(room, body, dx, dy, radius, exitOpen = false, extraBlocked = null) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / MAX_STEP));
  const sx = dx / steps;
  const sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (sx !== 0 && !circleBlocked(room, body.x + sx, body.y, radius, exitOpen) && !extraBlocked?.(body.x + sx, body.y)) body.x += sx;
    if (sy !== 0 && !circleBlocked(room, body.x, body.y + sy, radius, exitOpen) && !extraBlocked?.(body.x, body.y + sy)) body.y += sy;
  }
}

/** True if no solid tile lies on the straight line between the two points (sight and shots). */
export function lineOfSight(room, x0, y0, x1, y1, exitOpen = false) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (isSolidAt(room, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, exitOpen)) return false;
  }
  return true;
}

export function tileCenter(cell) {
  return { x: cell.x + 0.5, y: cell.y + 0.5 };
}
