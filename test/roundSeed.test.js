import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidSeed } from '../shared/rng.js';
import { roundSeed } from '../shared/roundSeed.js';

test('SEED-EVERY-ROUND: outside test mode every call gives a new random Seed, whatever the field and the URL say', () => {
  const seeds = Array.from({ length: 50 }, () => roundSeed({ testMode: false, field: 'field', urlSeed: 'url' }));
  assert.equal(new Set(seeds).size, 50);
  for (const s of seeds) assert.ok(isValidSeed(s) && s !== 'field' && s !== 'url');
  assert.notEqual(roundSeed(), roundSeed());
});

test('TEST-MODE: the field wins over the URL parameter, and that over a random Seed', () => {
  assert.equal(roundSeed({ testMode: true, field: ' field ', urlSeed: 'url' }), 'field');
  assert.equal(roundSeed({ testMode: true, field: '  ', urlSeed: 'url' }), 'url');
  const a = roundSeed({ testMode: true, field: '', urlSeed: null });
  assert.ok(isValidSeed(a));
  assert.notEqual(a, roundSeed({ testMode: true, field: '', urlSeed: null }));
});

test('the lecture hall scene keeps its Seed unless test mode fixes another', () => {
  assert.equal(roundSeed({ testMode: false, urlSeed: 'url', fallback: 'demo' }), 'demo');
  assert.equal(roundSeed({ testMode: true, urlSeed: null, fallback: 'demo' }), 'demo');
  assert.equal(roundSeed({ testMode: true, urlSeed: 'url', fallback: 'demo' }), 'url');
});
