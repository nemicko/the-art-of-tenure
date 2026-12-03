// The enemies of a round: Quality Control's controllers (shared/enemyAI.js,
// tenure.gameplay GRUNT-CHASE, DRONE-DISTANCE, DRONE-SIGHT) behind the input
// contract of shared/sim.js. Their observation is { step, tiles, self, player }
// and their answer { move, aim, attack }; the simulation takes
// { moveX, moveY, aimX, aimY, fire }. Speed, contact, attack interval and
// damage are applied by the simulation from Record Enemy (ACTOR-CONTROL).

import { CONTROLLERS } from './enemyAI.js';
import { circleBlocked } from './room.js';
import { TUNING } from './tuning.js';

// The slide-bot chases like a grunt, but its larger body (BODY) needs its own route: over the points of a
// half-tile grid where it enters no wall, cover or chest. The grid of a room is built once.
const grids = new WeakMap();
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function gridOf(tiles) {
  let grid = grids.get(tiles);
  if (!grid) {
    const w = tiles[0].length * 2;
    const h = tiles.length * 2;
    const room = { tiles, width: tiles[0].length, height: tiles.length };
    const free = new Uint8Array(w * h);
    for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) free[y * w + x] = circleBlocked(room, x / 2, y / 2, TUNING.slideBotBodyRadiusTiles) ? 0 : 1;
    grids.set(tiles, (grid = { w, h, free }));
  }
  return grid;
}

/** The free point nearest to a position, or -1. */
function nearestPoint({ w, h, free }, p) {
  let best = -1;
  let bestD = Infinity;
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      if (!free[y * w + x]) continue;
      const d = Math.hypot(x / 2 - p.x, y / 2 - p.y);
      if (d < bestD - 1e-9) [best, bestD] = [y * w + x, d];
    }
  }
  return best;
}

function slideBotController({ tiles, self, player }) {
  const grid = gridOf(tiles);
  const { w, free } = grid;
  const towards = (x, y) => {
    const d = Math.hypot(x - self.x, y - self.y);
    return d < 1e-9 ? { x: 0, y: 0 } : { x: (x - self.x) / d, y: (y - self.y) / d };
  };
  const act = (move) => ({ move, aim: { x: player.x, y: player.y }, attack: true });
  const goal = nearestPoint(grid, player);
  const from = nearestPoint(grid, self);
  if (goal < 0 || from === goal) return act(towards(player.x, player.y));
  const dist = new Int32Array(free.length).fill(-1);
  dist[goal] = 0;
  const queue = [goal];
  for (let i = 0; i < queue.length && dist[from] < 0; i++) {
    for (const [dx, dy] of DIRS) {
      const n = queue[i] + dy * w + dx;
      if (free[n] && dist[n] < 0) {
        dist[n] = dist[queue[i]] + 1;
        queue.push(n);
      }
    }
  }
  if (dist[from] < 0) return act({ x: 0, y: 0 }); // no route
  // The next point of the route; off the line between the two points it first returns to its own point.
  const next = DIRS.map(([dx, dy]) => from + dy * w + dx).find((n) => dist[n] === dist[from] - 1);
  const at = (n) => ({ x: (n % w) / 2, y: Math.floor(n / w) / 2 });
  const a = at(from);
  const b = at(next);
  const off = b.x === a.x ? Math.abs(self.x - a.x) : Math.abs(self.y - a.y);
  return act(off > 0.03 ? towards(a.x, a.y) : towards(b.x, b.y));
}

const controllerFor = (type) => (type === 'slide-bot' ? slideBotController : (CONTROLLERS[type] ?? CONTROLLERS.grunt));

export function enemyController(view, id) {
  const me = view.enemies.find((e) => e.id === id);
  if (!me) return {};
  const out = controllerFor(me.type)({
    step: view.tick,
    tiles: view.room.tiles,
    self: { id, type: me.type, x: me.x, y: me.y },
    player: { x: view.player.x, y: view.player.y },
  });
  return { moveX: out.move.x, moveY: out.move.y, aimX: out.aim.x, aimY: out.aim.y, fire: out.attack };
}

/** The controllers of all enemies alive in the round, by actor id. */
export function enemyControllers(state) {
  return Object.fromEntries(state.enemies.map((e) => [e.id, enemyController]));
}
