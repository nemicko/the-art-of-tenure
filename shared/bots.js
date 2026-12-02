// The AI bots (small computers and server racks) walk around near their spawn.
// They do not attack yet; this only makes the world feel alive. Pure logic on
// the level grid, driven by a seeded random generator, so it can be tested.
//
// PROVISIONAL: bot behaviour is not described in the AIM files yet
// (tenure.gameplay only names the grunt, the basic enemy).

import { ENEMY_RADIUS, enemyKind } from './enemies.js';
import { FACTION } from './levelGenerator.js';
import { PLAYER_RADIUS, isFloorAt, movePlayer } from './movement.js';
import { createRng, hashSeed } from './rng.js';

/** Walking speed of a bot in tiles per second; the player is much faster (5). */
export const BOT_SPEED = 1.4;
/** A bot only wanders this far (in tiles, per axis) from the tile it spawned on. */
export const WANDER_RANGE = 3;
/** Against walls a bot is never bigger than this, so it cannot start stuck in a wall. */
const WALL_RADIUS = 0.3;

/**
 * One bot per AI spawn: { id, kind, radius, x, y, homeX, homeY, mode, timer,
 * target, stuck, moving, dirX, dirY }. mode is 'idle' or 'walk'.
 */
export function createBots(level) {
  const rng = createRng(hashSeed(`${level.seed}-bots`));
  const spawns = level.entities.filter((e) => e.type === 'spawn' && e.faction === FACTION.AI);
  const bots = spawns.map((spawn, id) => {
    const kind = enemyKind(spawn);
    return {
      id,
      kind,
      radius: ENEMY_RADIUS[kind],
      x: spawn.x + 0.5,
      y: spawn.y + 0.5,
      homeX: spawn.x + 0.5,
      homeY: spawn.y + 0.5,
      mode: 'idle',
      timer: rng.next() * 2, // not all bots start at the same moment
      target: null,
      stuck: 0,
      moving: false,
      dirX: 0,
      dirY: 1,
    };
  });
  return { bots, rng };
}

/**
 * Moves every bot a little: rest for a moment, pick a spot near home, walk
 * there, rest again. Walls, cover, the other bots and the player stop a bot; a
 * bot that is stuck for half a second gives up and rests.
 */
export function updateBots(level, swarm, dt, player = null) {
  const { bots, rng } = swarm;
  for (const bot of bots) {
    if (bot.mode === 'idle') {
      bot.moving = false;
      bot.timer -= dt;
      if (bot.timer <= 0) chooseTarget(level, bot, rng);
      continue;
    }

    bot.timer -= dt;
    const dx = bot.target.x - bot.x;
    const dy = bot.target.y - bot.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.12 || bot.timer <= 0) {
      rest(bot, rng);
      continue;
    }

    const dir = { x: dx / distance, y: dy / distance };
    const obstacles = bots.filter((other) => other !== bot);
    if (player) obstacles.push({ x: player.x, y: player.y, radius: PLAYER_RADIUS });
    const next = movePlayer(level, bot, dir, dt, {
      speed: BOT_SPEED,
      radius: bot.radius,
      wallRadius: Math.min(bot.radius, WALL_RADIUS),
      obstacles,
    });

    const moved = Math.hypot(next.x - bot.x, next.y - bot.y);
    bot.stuck = moved < BOT_SPEED * dt * 0.3 ? bot.stuck + dt : 0;
    bot.x = next.x;
    bot.y = next.y;
    bot.moving = moved > 1e-6;
    bot.dirX = dir.x;
    bot.dirY = dir.y;
    if (bot.stuck > 0.5) rest(bot, rng);
  }
}

function rest(bot, rng) {
  bot.mode = 'idle';
  bot.moving = false;
  bot.target = null;
  bot.stuck = 0;
  bot.timer = 0.6 + rng.next() * 2;
}

function chooseTarget(level, bot, rng) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const x = bot.homeX + (rng.next() * 2 - 1) * WANDER_RANGE;
    const y = bot.homeY + (rng.next() * 2 - 1) * WANDER_RANGE;
    if (!isFloorAt(level, x, y)) continue;
    bot.target = { x, y };
    bot.mode = 'walk';
    bot.stuck = 0;
    // Give up on a spot that takes much longer than it should to reach.
    bot.timer = (Math.hypot(x - bot.x, y - bot.y) / BOT_SPEED) * 2 + 1;
    return;
  }
  bot.timer = 0.5 + rng.next(); // no good spot, look again soon
}
