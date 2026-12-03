// The Seed of a new local round (tenure.rotation_4 SEED-EVERY-ROUND, tenure RANDOM-FROM-SEED, TEST-MODE).

import { randomSeed } from './rng.js';

/**
 * Outside test mode every round gets a fresh random Seed; neither the field nor the URL fixes it.
 * In test mode the field of the test panel wins over the URL parameter, and that over a random Seed.
 * fallback: the fixed Seed of the lecture hall scene, used when test mode fixes no other.
 */
export function roundSeed({ testMode = false, field = '', urlSeed = null, fallback = null } = {}) {
  const fixed = testMode ? String(field ?? '').trim() || String(urlSeed ?? '').trim() : '';
  return fixed || fallback || randomSeed();
}
