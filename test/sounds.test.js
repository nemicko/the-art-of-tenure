import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TELL_SOUNDS, soundFor } from '../client/src/sounds.js';
import { PLAYER_ID, createRound, step } from '../shared/sim.js';
import { SABOTAGE } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));

test('every sabotage of the first playable version has the sound of its tell', () => {
  for (const [id, def] of Object.entries(SABOTAGE)) {
    if (!def.firstPlayable) continue;
    const notes = soundFor({ type: 'tell', sabotage: id });
    assert.ok(Array.isArray(notes) && notes.length > 0, `${id} has a tell sound`);
    for (const n of notes) assert.ok(n.f > 0 && n.d > 0 && n.at >= 0 && n.gain > 0 && n.gain < 0.2, `${id}: a well-formed note`);
  }
});

test('the tell sounds differ, so the player can tell the sabotages apart by ear', () => {
  const fingerprint = (id) => JSON.stringify(TELL_SOUNDS[id].map((n) => [n.f, n.type]));
  const all = Object.keys(TELL_SOUNDS).map(fingerprint);
  assert.equal(new Set(all).size, all.length);
});

test('a false tell alone is silent: the simulation reports a tell only for a real sabotage', () => {
  const s = createRound({ roomsData, seed: 'silent', roomNumber: 3 });
  s.enemies = [];
  for (const id of Object.keys(SABOTAGE)) s.sabotage.perAction[id] = { count: 99, endTime: 0 }; // no real sabotage
  let glitches = 0;
  let tells = 0;
  for (let i = 0; i < 60 * 60; i++) {
    step(s, {});
    if (Object.keys(s.glitch).length) glitches += 1;
    for (const e of s.events.splice(0)) if (soundFor(e) && e.type === 'tell') tells += 1;
  }
  assert.ok(glitches > 0, 'false tells happen');
  assert.equal(tells, 0, 'and none of them makes a sound');
});

test('a real tell makes its sound, once', () => {
  const s = createRound({ roomsData, seed: 'loud', roomNumber: 3 });
  s.enemies = [];
  for (const id of Object.keys(SABOTAGE)) if (id !== 'back-shot') s.sabotage.perAction[id] = { count: 99, endTime: 0 };
  const sounds = [];
  for (let i = 0; i < 60 * 30; i++) {
    step(s, {});
    for (const e of s.events.splice(0)) if (e.type === 'tell') sounds.push(soundFor(e));
  }
  assert.equal(sounds.length, 1);
  assert.equal(sounds[0], TELL_SOUNDS['back-shot']);
});

test('silent events have no sound', () => {
  assert.equal(soundFor({ type: 'room-entered' }), null);
  assert.equal(soundFor({ type: 'tell', sabotage: 'unknown' }), null);
});
