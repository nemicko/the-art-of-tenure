// The Allies of the player (tenure.gameplay ALLIES): they follow the player and
// shoot at the nearest enemy they see. They act only through the input of the
// simulation (ACTOR-CONTROL). Routes come from Quality Control's shared/enemyAI.js.

import { hasLineOfSight, nextStepToward } from './enemyAI.js';

const FOLLOW_FAR = 3.5; // closer than this the Ally stands, farther it comes after the player
const SPACING = 0.9; // Allies keep this far from each other

export function allyController(view, id) {
  const me = view.allies.find((a) => a.id === id);
  if (!me) return {};
  const tiles = view.room.tiles;

  // Aim at the nearest enemy in sight and fire; otherwise look where the player looks.
  let target = null;
  let best = Infinity;
  for (const e of [...view.enemies, ...(view.server ? [view.server] : [])]) {
    const d = Math.hypot(e.x - me.x, e.y - me.y);
    if (d < best && d <= 9 && hasLineOfSight(tiles, me, e)) {
      best = d;
      target = e;
    }
  }

  const toPlayer = Math.hypot(view.player.x - me.x, view.player.y - me.y);
  let move = { x: 0, y: 0 };
  if (toPlayer > FOLLOW_FAR) move = nextStepToward(tiles, me, view.player);
  for (const other of view.allies) {
    if (other.id === id) continue;
    const dx = me.x - other.x;
    const dy = me.y - other.y;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < SPACING) {
      move = { x: move.x + (dx / d) * 0.8, y: move.y + (dy / d) * 0.8 };
    }
  }
  return {
    moveX: move.x,
    moveY: move.y,
    aimX: target ? target.x : view.player.aimX,
    aimY: target ? target.y : view.player.aimY,
    fire: Boolean(target),
  };
}

/** The controllers of all Allies alive in the round, by actor id. */
export function allyControllers(state) {
  return Object.fromEntries(state.allies.map((a) => [a.id, allyController]));
}
