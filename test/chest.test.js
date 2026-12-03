import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PLAYER_ID, createRound, step } from '../shared/sim.js';
import { GOLD_CHEST_CHANCE, WEAPONS, WEAPON_LABELS, WEAPON_RARITY } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
const round = (seed, extra = {}) => createRound({ roomsData, seed, roomNumber: 2, variant: 'a', enemies: [], singleRoom: true, ...extra });

test('WEAPON-RARITY: every weapon has a rarity and a label, only the beer-bottle is gold', () => {
  for (const id of Object.keys(WEAPONS)) assert.ok(WEAPON_RARITY[id] && WEAPON_LABELS[id], id);
  assert.deepEqual(Object.keys(WEAPON_RARITY).filter((w) => WEAPON_RARITY[w] === 'gold'), ['beer-bottle']);
});

test('CHEST-ROULETTE: the chests are drawn from the seed, gold is rare, never both gold, the red pen never appears', () => {
  let gold = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const w = round(`seed-${i}`).chestWeapons;
    assert.deepEqual(w, round(`seed-${i}`).chestWeapons);
    assert.ok(!Object.values(w).includes('red-pen'));
    assert.notEqual(w[2], w[3]);
    gold += Object.values(w).filter((x) => x === 'beer-bottle').length;
  }
  const rate = gold / (2 * N);
  assert.ok(Math.abs(rate - GOLD_CHEST_CHANCE) < 0.02, `gold rate ${rate}`);
});

test('the beer-bottle destroys a Grunt with one hit', () => {
  const s = round('bottle', { enemies: ['grunt'], chestWeapon: 'beer-bottle' });
  s.roomTick = 999;
  const chest = s.chests[0];
  s.player.x = chest.x; s.player.y = chest.y;
  step(s, { [PLAYER_ID]: () => ({ pickup: true }) });
  assert.equal(s.player.weapons[s.player.held], 'beer-bottle');
  s.player.x = 5.5; s.player.y = 8.5;
  const g = s.enemies[0];
  g.x = 9.5; g.y = 8.5;
  const hold = () => ({ fire: true, aimX: 9.5, aimY: 8.5 });
  for (let i = 0; i < 90 && s.enemies.length && s.enemies[0].hp > 0; i++) step(s, { [PLAYER_ID]: hold });
  assert.ok(!s.enemies.length || s.enemies[0].hp <= 0);
});

test('HEALTH-PACK: drops are drawn from the seed, a touched pack heals up to the maximum and disappears', async () => {
  const { TUNING } = await import('../shared/tuning.js');
  let drops = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const s = round(`pack-${i}`, { enemies: ['grunt'] });
    s.roomTick = 999;
    s.enemies[0].hp = 0;
    step(s, {});
    drops += s.packs.length;
    const again = round(`pack-${i}`, { enemies: ['grunt'] });
    again.roomTick = 999;
    again.enemies[0].hp = 0;
    step(again, {});
    assert.equal(again.packs.length, s.packs.length);
  }
  assert.ok(Math.abs(drops / N - TUNING.healthPackDropPercent / 100) < 0.08, `drop rate ${drops / N}`);

  const s = round('pack-heal', { enemies: ['grunt'] });
  s.roomTick = 999;
  s.packs.push({ id: 'h-test', x: s.player.x, y: s.player.y });
  s.player.hp = 50;
  step(s, {});
  assert.equal(s.player.hp, 50 + TUNING.healthPackHeal);
  assert.equal(s.packs.length, 0);
  s.packs.push({ id: 'h-test2', x: s.player.x, y: s.player.y });
  s.player.hp = TUNING.playerMaxHealth - 5;
  step(s, {});
  assert.equal(s.player.hp, TUNING.playerMaxHealth);
});
