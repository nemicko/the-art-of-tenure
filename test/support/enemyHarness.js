// Test harness, not the game simulation; replace with the shared simulation when Development delivers it.
import { readFileSync } from 'node:fs';
import { CONTROLLERS, DRONE_RULES, ENEMY, blocksMove, hasLineOfSight } from '../../shared/enemyAI.js';
import { createRng } from '../../shared/rng.js';

const { rooms } = JSON.parse(readFileSync(new URL('../../design/rooms/rooms.json', import.meta.url), 'utf8'));
const STEPS_PER_SECOND = 30;
const DT = 1 / STEPS_PER_SECOND;
const PLAYER_SPEED = 5; // Harness default, also stated in Record Tuning.
const PLAYER_HEALTH = 100; // Record Tuning.
const BODY_RADIUS = 0.3; // Harness assumption for tile collisions.
const CONTACT_DISTANCE = 0.7; // Harness assumption for Grunt contact.

export function createScene({ seed, room = 2, variant = 'a', enemies }) {
  const map = rooms.find((entry) => entry.room === room && entry.variant === variant);
  if (!map) throw new RangeError(`Unknown room variant: ${room}/${variant}`);
  const tiles = [...map.tiles];
  const spawnTiles = [];
  let playerStart;
  let entrance;
  for (const [row, line] of tiles.entries()) {
    for (let col = 0; col < line.length; col++) {
      const position = { x: col + 0.5, y: row + 0.5 };
      if (line[col] === 'g') spawnTiles.push(position);
      if (line[col] === 'P') playerStart = position;
      if (line[col] === 'E') entrance ??= position;
    }
  }
  // Both Lecture hall maps lack P. For these fixtures, start one tile inside
  // the first entrance (on the west edge) so the closed door stays solid.
  if (!playerStart && entrance) playerStart = { x: entrance.x + 1, y: entrance.y };
  if (!playerStart || blocksMove(tiles, Math.floor(playerStart.x), Math.floor(playerStart.y))) {
    throw new RangeError(`No usable player start: ${room}/${variant}`);
  }
  if (enemies.length > spawnTiles.length) throw new RangeError('Not enough distinct enemy spawns');

  const rng = createRng(seed);
  return {
    step: 0,
    tiles,
    player: { ...playerStart, health: PLAYER_HEALTH },
    enemies: enemies.map((type, index) => {
      if (!Object.hasOwn(CONTROLLERS, type)) throw new RangeError(`No Controller for ${type}`);
      const [spawn] = spawnTiles.splice(rng.int(0, spawnTiles.length - 1), 1);
      return { id: `enemy-${index + 1}`, type, ...spawn, health: ENEMY[type].health, lastAttackStep: null };
    }),
    log: [],
  };
}

function canOccupy(tiles, x, y) {
  for (let row = Math.floor(y - BODY_RADIUS); row <= Math.floor(y + BODY_RADIUS); row++) {
    for (let col = Math.floor(x - BODY_RADIUS); col <= Math.floor(x + BODY_RADIUS); col++) {
      if (!blocksMove(tiles, col, row)) continue;
      const dx = x - Math.max(col, Math.min(x, col + 1));
      const dy = y - Math.max(row, Math.min(y, row + 1));
      if (dx * dx + dy * dy < BODY_RADIUS * BODY_RADIUS) return false;
    }
  }
  return true;
}

function moveActor(tiles, actor, move, speed) {
  const x = actor.x + move.x * speed * DT;
  if (canOccupy(tiles, x, actor.y)) actor.x = x;
  const y = actor.y + move.y * speed * DT;
  if (canOccupy(tiles, actor.x, y)) actor.y = y;
}

export function step(scene, playerInput) {
  const { tiles, player } = scene;
  scene.step++;
  moveActor(tiles, player, playerInput.move, PLAYER_SPEED);

  for (const enemy of scene.enemies) {
    const { id, type, x, y } = enemy;
    const spec = ENEMY[type];
    const input = CONTROLLERS[type]({
      step: scene.step, tiles, self: { id, type, x, y }, player: { x: player.x, y: player.y },
    });
    moveActor(tiles, enemy, input.move, spec.speedTilesPerSec);
    if (!input.attack) continue;

    // Tick arithmetic gives exact cadence for the stated attack intervals.
    const intervalSteps = Math.ceil(spec.attackSeconds * STEPS_PER_SECOND);
    if (enemy.lastAttackStep !== null && scene.step - enemy.lastAttackStep < intervalSteps) continue;
    // Harness shots hit instantly. Development owns projectile travel.
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const hits = spec.attack === 'contact'
      ? distance <= CONTACT_DISTANCE
      : distance <= DRONE_RULES.fireRangeTiles && hasLineOfSight(tiles, enemy, player);
    if (!hits) continue;

    enemy.lastAttackStep = scene.step;
    player.health = Math.max(0, player.health - spec.damage);
    scene.log.push({ step: scene.step, enemyId: id, type, kind: spec.attack, damage: spec.damage });
  }
}
