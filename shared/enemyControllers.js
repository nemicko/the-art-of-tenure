// The enemies of a round: Quality Control's controllers (shared/enemyAI.js,
// tenure.gameplay GRUNT-CHASE, DRONE-DISTANCE, DRONE-SIGHT) behind the input
// contract of shared/sim.js. Their observation is { step, tiles, self, player }
// and their answer { move, aim, attack }; the simulation takes
// { moveX, moveY, aimX, aimY, fire }. Speed, contact, attack interval and
// damage are applied by the simulation from Record Enemy (ACTOR-CONTROL).

import { CONTROLLERS } from './enemyAI.js';

/** The slide-bot has no controller of its own yet: it chases like a grunt (both attack on contact). */
const controllerFor = (type) => CONTROLLERS[type] ?? CONTROLLERS.grunt;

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
