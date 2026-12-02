// Controllers: functions (view, actorId) => input for shared/sim.js.
// The enemy controllers are in shared/enemyControllers.js (Quality Control's
// shared/enemyAI.js behind an adapter). Here: test helpers.

import { hasLineOfSight, nextStepToward } from './enemyAI.js';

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

/**
 * A test player: goes by the shortest route to the nearest enemy until it sees it from `keep` tiles
 * or closer, and fires at it. Used to show that a room can be cleared without a human.
 */
export function botPlayer({ keep = 5 } = {}) {
  return (view) => {
    const target = [...view.enemies].sort(
      (a, b) => Math.hypot(a.x - view.player.x, a.y - view.player.y) - Math.hypot(b.x - view.player.x, b.y - view.player.y),
    )[0];
    if (!target) return {};
    const d = toward(view.player, target);
    const sees = hasLineOfSight(view.room.tiles, view.player, target);
    const move = sees && d.dist <= keep ? { x: 0, y: 0 } : nextStepToward(view.room.tiles, view.player, target);
    return { moveX: move.x, moveY: move.y, aimX: target.x, aimY: target.y, fire: sees };
  };
}
