// What the AI spawns look like and how much room they take. Shared by the
// renderer (looks) and the movement (collision) so the two always agree.
//
// PROVISIONAL: the AI spawns are small computers and server racks until Game
// Design defines the real enemy types (tenure.gameplay).

import { FACTION } from './levelGenerator.js';

/** Collision radius in tiles per kind of enemy. */
export const ENEMY_RADIUS = Object.freeze({
  computer: 0.35,
  rack: 0.4,
  cluster: 0.5,
});

/** Visual variety only: the same spawn always gets the same kind. */
export function enemyKind(spawn) {
  const n = (spawn.x * 31 + spawn.y * 17) % 4;
  if (n === 0) return 'rack';
  if (n === 1) return 'cluster';
  return 'computer';
}

/** The enemies of a level as solid circles in tile units: [{ x, y, radius }]. */
export function enemyObstacles(level) {
  return level.entities
    .filter((e) => e.type === 'spawn' && e.faction === FACTION.AI)
    .map((e) => ({ x: e.x + 0.5, y: e.y + 0.5, radius: ENEMY_RADIUS[enemyKind(e)] }));
}
