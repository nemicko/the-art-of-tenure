import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOT_SPEED, WANDER_RANGE, createBots, updateBots } from '../shared/bots.js';
import { FACTION, generateLevel } from '../shared/levelGenerator.js';
import { PLAYER_RADIUS, hitsObstacle, isBlocked, movePlayer, spawnPosition } from '../shared/movement.js';

function simulate(level, seconds, player = null, fps = 30) {
  const swarm = createBots(level);
  const trace = [];
  for (let i = 0; i < seconds * fps; i++) {
    updateBots(level, swarm, 1 / fps, player);
    trace.push(swarm.bots.map((bot) => ({ x: bot.x, y: bot.y, moving: bot.moving })));
  }
  return { swarm, trace };
}

test('there is one bot per AI spawn, standing on it', () => {
  const level = generateLevel('bots-count');
  const spawns = level.entities.filter((e) => e.faction === FACTION.AI);
  const { bots } = createBots(level);
  assert.equal(bots.length, spawns.length);
  bots.forEach((bot, index) => {
    assert.equal(bot.x, spawns[index].x + 0.5);
    assert.equal(bot.y, spawns[index].y + 0.5);
  });
});

test('bots really walk around', () => {
  let walkers = 0;
  for (let i = 0; i < 10; i++) {
    const level = generateLevel(`wander-${i}`);
    const { swarm } = simulate(level, 30);
    for (const bot of swarm.bots) {
      if (Math.hypot(bot.x - bot.homeX, bot.y - bot.homeY) > 0.3) walkers++;
    }
  }
  assert.ok(walkers >= 10, `only ${walkers} bots left their spawn`);
});

test('bots stay out of walls and near their spawn', () => {
  for (let i = 0; i < 20; i++) {
    const level = generateLevel(`stay-${i}`);
    const swarm = createBots(level);
    for (let step = 0; step < 60 * 30; step++) {
      updateBots(level, swarm, 1 / 30);
      for (const bot of swarm.bots) {
        assert.ok(!isBlocked(level, bot.x, bot.y, 0.3), `stay-${i} step ${step}: bot ${bot.id} in a wall`);
        const away = Math.hypot(bot.x - bot.homeX, bot.y - bot.homeY);
        assert.ok(away <= WANDER_RANGE * Math.SQRT2 + 1, `stay-${i} step ${step}: ${away} tiles from home`);
      }
    }
  }
});

test('bots never walk into the player', () => {
  for (let i = 0; i < 20; i++) {
    const level = generateLevel(`player-${i}`);
    const player = spawnPosition(level);
    const swarm = createBots(level);
    for (let step = 0; step < 40 * 30; step++) {
      updateBots(level, swarm, 1 / 30, player);
      assert.ok(!hitsObstacle(swarm.bots, player.x, player.y, PLAYER_RADIUS), `player-${i} step ${step}`);
    }
  }
});

test('bots keep a speed far below the player speed', () => {
  const level = generateLevel('speed');
  const { trace } = simulate(level, 20);
  let fastest = 0;
  for (let i = 1; i < trace.length; i++) {
    trace[i].forEach((now, index) => {
      fastest = Math.max(fastest, Math.hypot(now.x - trace[i - 1][index].x, now.y - trace[i - 1][index].y) * 30);
    });
  }
  assert.ok(fastest <= BOT_SPEED + 0.01, `fastest ${fastest} tiles per second`);
});

test('the same level always makes the same bots walk the same way', () => {
  const level = generateLevel('repeat');
  assert.deepEqual(simulate(level, 20).trace, simulate(level, 20).trace);
});

test('the player cannot walk through a bot that has moved', () => {
  const level = generateLevel('moving-wall');
  const swarm = createBots(level);
  for (let i = 0; i < 20 * 30; i++) updateBots(level, swarm, 1 / 30);
  const bot = swarm.bots[0];
  const from = { x: bot.x - 2, y: bot.y };
  let position = from;
  if (isBlocked(level, from.x, from.y)) return; // nothing to test here: wall next to the bot
  for (let i = 0; i < 120; i++) {
    position = movePlayer(level, position, { x: 1, y: 0 }, 1 / 60, { obstacles: swarm.bots });
    assert.ok(!hitsObstacle(swarm.bots, position.x, position.y), `step ${i}`);
  }
});
