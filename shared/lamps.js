// Wall lamps that light up the rooms, so the facility is dark but not pitch
// black. Placement is a pure function of the level: every client puts the same
// lamps in the same places. Positions are in tile units.
//
// PROVISIONAL: lighting is not described in the AIM files yet.

import { TILE } from './levelGenerator.js';

/** How far a lamp lights the floor, in tiles. Walls stop the light (shared/light.js). */
export const LAMP_RADIUS = 5.5;

/**
 * Lamps for every room: two, or three in big rooms. A lamp hangs on a wall
 * tile with floor in front of it, so doorways and corridors stay free. The
 * first lamp goes near the upper left, each further one as far as possible from
 * the others, so the light spreads over the room.
 *
 * Returns [{ id, room, x, y, dx, dy, lightX, lightY }]: (x, y) is the wall tile,
 * (dx, dy) points from the wall into the room and (lightX, lightY) is where the
 * light starts, the middle of the floor tile in front of the lamp.
 */
export function lampsForLevel(level) {
  const lamps = [];
  level.rooms.forEach((room, roomIndex) => {
    const wanted = room.width * room.height >= 49 ? 3 : 2;
    const spots = wallSpots(level, room);
    if (spots.length === 0) return;

    const first = nearest(spots, room.x + room.width * 0.25, room.y - 1);
    const chosen = [first];
    while (chosen.length < Math.min(wanted, spots.length)) {
      let best = null;
      let bestDistance = -1;
      for (const spot of spots) {
        if (chosen.includes(spot)) continue;
        const distance = Math.min(...chosen.map((other) => Math.hypot(spot.x - other.x, spot.y - other.y)));
        if (distance > bestDistance) {
          best = spot;
          bestDistance = distance;
        }
      }
      chosen.push(best);
    }

    for (const { x, y, dx, dy } of chosen) {
      lamps.push({ id: lamps.length, room: roomIndex, x, y, dx, dy, lightX: x + dx + 0.5, lightY: y + dy + 0.5 });
    }
  });
  return lamps;
}

/** Every wall tile around the room that has floor in front of it. */
function wallSpots(level, room) {
  const spots = [];
  const add = (x, y, dx, dy) => {
    if (level.tiles[y]?.[x] === TILE.WALL && level.tiles[y + dy]?.[x + dx] === TILE.FLOOR) {
      spots.push({ x, y, dx, dy });
    }
  };
  for (let x = room.x; x < room.x + room.width; x++) {
    add(x, room.y - 1, 0, 1);
    add(x, room.y + room.height, 0, -1);
  }
  for (let y = room.y; y < room.y + room.height; y++) {
    add(room.x - 1, y, 1, 0);
    add(room.x + room.width, y, -1, 0);
  }
  return spots;
}

function nearest(spots, x, y) {
  let best = spots[0];
  for (const spot of spots) {
    if (Math.hypot(spot.x - x, spot.y - y) < Math.hypot(best.x - x, best.y - y)) best = spot;
  }
  return best;
}
