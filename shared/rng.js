// Deterministic pseudo-random numbers. The same seed always yields the same
// sequence, on the server, in the browser and in the CLI.

const SEED_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Returns the seed as a trimmed string, or throws if it is not usable. */
export function normalizeSeed(seed) {
  const value = String(seed ?? '').trim();
  if (!SEED_PATTERN.test(value)) {
    throw new RangeError('The seed needs 1–64 characters: letters, digits, "-" or "_".');
  }
  return value;
}

export function isValidSeed(seed) {
  try {
    normalizeSeed(seed);
    return true;
  } catch {
    return false;
  }
}

/** A random seed for when the player does not enter one. */
export function randomSeed(length = 10) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/** FNV-1a: turns a seed string into a 32-bit integer. */
export function hashSeed(seed) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32 generator with a few helpers. */
export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed : hashSeed(normalizeSeed(seed))) >>> 0;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    /** Float in [0, 1). */
    next,
    /** Integer in [min, max], both inclusive. */
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    chance(probability) {
      return next() < probability;
    },
    pick(items) {
      return items[Math.floor(next() * items.length)];
    },
  };
}
