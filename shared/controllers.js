// Controllers: functions (view, actorId) => input for shared/sim.js.
// The enemy controllers below are PROVISIONAL placeholders so that a round has
// something to fight. Quality Control writes the real grunt and drone
// controllers against the same contract (docs/work-packages/hoersaal-demo).

import { lineOfSight } from './room.js';

export const idleController = () => ({});

/**
 * Replays a script: a list of { from, to, input } where from/to are step
 * numbers (to exclusive). Outside every entry the actor does nothing.
 */
export function scriptedController(script) {
  return (view) => {
    const hit = script.find((s) => view.tick >= s.from && view.tick < s.to);
    return hit ? hit.input : {};
  };
}

function toward(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len, dist: Math.hypot(dx, dy) };
}

/** PROVISIONAL grunt: runs at the player and attacks on contact. */
export function placeholderGrunt(view, id) {
  const me = view.enemies.find((e) => e.id === id);
  if (!me) return {};
  const d = toward(me, view.player);
  return { moveX: d.x, moveY: d.y, aimX: view.player.x, aimY: view.player.y, fire: true };
}

/** PROVISIONAL drone: keeps 4 to 6 tiles away and shoots when it sees the player. */
export function placeholderDrone(view, id) {
  const me = view.enemies.find((e) => e.id === id);
  if (!me) return {};
  const d = toward(me, view.player);
  const sees = lineOfSight({ ...view.room, tiles: view.room.tiles }, me.x, me.y, view.player.x, view.player.y, view.exitOpen);
  const move = d.dist > 6 ? 1 : d.dist < 4 ? -1 : 0;
  return { moveX: d.x * move, moveY: d.y * move, aimX: view.player.x, aimY: view.player.y, fire: sees && d.dist < 12 };
}

export function placeholderEnemies(state) {
  const out = {};
  for (const e of state.enemies) out[e.id] = e.type === 'drone' ? placeholderDrone : placeholderGrunt;
  return out;
}

/**
 * A test player: walks to the nearest enemy until it is `keep` tiles away and
 * fires at it. Used to show that a room can be cleared without a human.
 */
export function botPlayer({ keep = 4 } = {}) {
  return (view) => {
    const target = [...view.enemies].sort(
      (a, b) => Math.hypot(a.x - view.player.x, a.y - view.player.y) - Math.hypot(b.x - view.player.x, b.y - view.player.y),
    )[0];
    if (!target) return {};
    const d = toward(view.player, target);
    const move = d.dist > keep ? 1 : d.dist < keep - 1 ? -1 : 0;
    return { moveX: d.x * move, moveY: d.y * move, aimX: target.x, aimY: target.y, fire: true };
  };
}
