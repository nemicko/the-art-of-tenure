// Player movement on the level grid. Pure functions of (level, position, input,
// dt) so browser, server and tests agree. Positions are in tile units: the
// centre of tile (x, y) is (x + 0.5, y + 0.5).
//
// Rules: tenure.gameplay MOVE-AIM-FIRE (keyboard movement) and Record Tuning
// moveSpeedPxPerSec. Walls and cover block movement, and so do enemies
// (solid circles, see shared/enemies.js); the player slides along them.
// The same function moves the wandering bots (shared/bots.js).

import { FACTION, TILE } from './levelGenerator.js';

/** One tile is 32 pixels (tenure.gameplay Record Tuning). */
export const TILE_PX = 32;
/** tenure.gameplay Record Tuning, moveSpeedPxPerSec. */
export const MOVE_SPEED_PX_PER_SEC = 160;
/** Movement speed in tiles per second. */
export const MOVE_SPEED = MOVE_SPEED_PX_PER_SEC / TILE_PX;
/** Collision radius of the player in tiles (PROVISIONAL, not yet in the AIM files). */
export const PLAYER_RADIUS = 0.3;

const EPSILON = 1e-6;

// The view is a plain top-down view, so screen directions are the tile axes
// (x grows to the right, y grows downwards).
const SCREEN_DIRECTIONS = Object.freeze({
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
});

/**
 * Turns the pressed screen directions ('up' | 'down' | 'left' | 'right') into a
 * unit vector in tile space. Opposite keys cancel out; no input gives (0, 0).
 */
export function inputToDirection(pressed) {
  let x = 0;
  let y = 0;
  for (const name of pressed) {
    const vector = SCREEN_DIRECTIONS[name];
    if (!vector) continue;
    x += vector[0];
    y += vector[1];
  }
  const length = Math.hypot(x, y);
  return length === 0 ? { x: 0, y: 0 } : { x: x / length, y: y / length };
}

/** Where the player starts: the middle of the human spawn tile. */
export function spawnPosition(level) {
  const spawn = level.entities.find((e) => e.type === 'spawn' && e.faction === FACTION.HUMAN);
  if (!spawn) throw new RangeError('Level has no human spawn.');
  return { x: spawn.x + 0.5, y: spawn.y + 0.5 };
}

/** True if the tile under the point is open floor. Outside the level is solid. */
export function isFloorAt(level, x, y) {
  return level.tiles[Math.floor(y)]?.[Math.floor(x)] === TILE.FLOOR;
}

/** True if a circle-ish body of the given radius at (x, y) touches a solid tile. */
export function isBlocked(level, x, y, radius = PLAYER_RADIUS) {
  return (
    !isFloorAt(level, x - radius, y - radius) ||
    !isFloorAt(level, x + radius, y - radius) ||
    !isFloorAt(level, x - radius, y + radius) ||
    !isFloorAt(level, x + radius, y + radius)
  );
}

/** True if a body of the given radius at (x, y) overlaps one of the circular obstacles. */
export function hitsObstacle(obstacles, x, y, radius = PLAYER_RADIUS) {
  return obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.radius + radius - EPSILON);
}

/** No single collision step is longer than this many tiles, so nothing can tunnel through a wall. */
const MAX_STEP = 0.25;

/**
 * Moves a body by dir * speed * dt. Options:
 * - speed: tiles per second (default: the player's speed)
 * - radius: size of the body against the obstacles
 * - wallRadius: size of the body against walls and cover (default: radius). A
 *   big body can use a smaller wallRadius so it never starts stuck in a wall.
 * - obstacles: solid circles [{ x, y, radius }] such as enemies
 *
 * Each axis is resolved on its own, so a diagonal move into a wall slides along
 * it. When a step would end inside a solid tile the body stops flush against it
 * instead of a step short. Obstacles push the body out along the line between
 * their centres, which slides it around them. Long moves are split into steps
 * of at most MAX_STEP tiles.
 */
export function movePlayer(level, position, dir, dt, options = {}) {
  const { speed = MOVE_SPEED, radius = PLAYER_RADIUS, obstacles = [] } = options;
  const wallRadius = options.wallRadius ?? radius;
  const distance = Math.hypot(dir.x, dir.y) * speed * Math.abs(dt);
  const steps = Math.max(1, Math.ceil(distance / MAX_STEP));
  let current = position;
  for (let i = 0; i < steps; i++) {
    current = stepPlayer(level, current, dir, dt / steps, speed, radius, wallRadius, obstacles);
  }
  return current;
}

function stepPlayer(level, position, dir, dt, speed, radius, wallRadius, obstacles) {
  let { x, y } = position;
  const dx = dir.x * speed * dt;
  const dy = dir.y * speed * dt;

  if (dx !== 0) {
    const nx = x + dx;
    if (!isBlocked(level, nx, y, wallRadius)) x = nx;
    else if (dx > 0) x = Math.max(x, Math.floor(nx + wallRadius) - wallRadius - EPSILON);
    else x = Math.min(x, Math.floor(nx - wallRadius) + 1 + wallRadius + EPSILON);
  }

  if (dy !== 0) {
    const ny = y + dy;
    if (!isBlocked(level, x, ny, wallRadius)) y = ny;
    else if (dy > 0) y = Math.max(y, Math.floor(ny + wallRadius) - wallRadius - EPSILON);
    else y = Math.min(y, Math.floor(ny - wallRadius) + 1 + wallRadius + EPSILON);
  }

  let pushed = false;
  for (const obstacle of obstacles) {
    const offsetX = x - obstacle.x;
    const offsetY = y - obstacle.y;
    const minimum = obstacle.radius + radius;
    const distance = Math.hypot(offsetX, offsetY);
    if (distance >= minimum) continue;
    const nx = distance === 0 ? 1 : offsetX / distance;
    const ny = distance === 0 ? 0 : offsetY / distance;
    x = obstacle.x + nx * (minimum + EPSILON);
    y = obstacle.y + ny * (minimum + EPSILON);
    pushed = true;
  }
  // Pushed into a wall: this step is not possible, stay where we were.
  if (pushed && isBlocked(level, x, y, wallRadius)) return { x: position.x, y: position.y };

  return { x, y };
}
