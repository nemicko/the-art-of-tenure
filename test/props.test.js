import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKitchenProp, PROP_HITS } from '../client/src/props.js';

const machine = { x: 4, y: 1 };
const run = (prop, seconds, player = { x: 2, y: 6 }) => {
  for (let t = 0; t < seconds; t += 0.05) prop.update(0.05, player);
};

test('the coffee machine reacts after the stated number of hits in room 1', () => {
  const prop = createKitchenProp({ tile: machine });
  for (let i = 1; i < PROP_HITS; i++) assert.equal(prop.hit(1, 4, 1), true);
  assert.equal(prop.phase, 'idle');
  assert.equal(prop.hit(1, 4, 1), true);
  assert.equal(prop.phase, 'rise');
  run(prop, 8);
  assert.equal(prop.phase, 'done');
});

test('shots on other tiles or in other rooms do not count', () => {
  const prop = createKitchenProp({ tile: machine });
  assert.equal(prop.hit(1, 5, 1), false);
  assert.equal(prop.hit(2, 4, 1), false);
  assert.equal(prop.hits, 0);
});

test('the reaction plays once per round and resets with the next round', () => {
  const prop = createKitchenProp({ tile: machine });
  for (let i = 0; i < PROP_HITS; i++) prop.hit(1, 4, 1);
  run(prop, 8);
  assert.equal(prop.hit(1, 4, 1), false);
  prop.roundStart();
  assert.equal(prop.phase, 'idle');
  assert.equal(prop.hits, 0);
});

test('a cleared room shows a short line only after the reaction', () => {
  const prop = createKitchenProp({ tile: machine });
  prop.roomCleared();
  assert.equal(prop.cue, null);
  for (let i = 0; i < PROP_HITS; i++) prop.hit(1, 4, 1);
  run(prop, 8);
  prop.roomCleared();
  assert.equal(typeof prop.cue, 'string');
  run(prop, 3);
  assert.equal(prop.cue, null);
});

test('the whole reaction leaves the round state untouched', () => {
  const prop = createKitchenProp({ tile: machine });
  const player = Object.freeze({ x: 2, y: 6, health: 64, weapon: 'red-pen', jammed: false });
  const round = Object.freeze({ time: 312, roomsCleared: 1, serverHealth: 1500 });
  const before = JSON.stringify({ player, round });
  for (let i = 0; i < PROP_HITS; i++) prop.hit(1, 4, 1);
  run(prop, 8, player);
  prop.roomCleared();
  run(prop, 3, player);
  assert.equal(JSON.stringify({ player, round }), before);
  assert.deepEqual(Object.keys(prop).filter((k) => /health|damage|time|weapon|score|result/i.test(k)), []);
});
