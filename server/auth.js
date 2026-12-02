// Alias keys: the browser keeps the secret key, the server keeps only its hash (ALIAS-KEY).

import { createHash, timingSafeEqual } from 'node:crypto';

export const hashKey = (key) => createHash('sha256').update(String(key)).digest('hex');

export function keyMatches(key, hash) {
  const a = Buffer.from(hashKey(key));
  const b = Buffer.from(String(hash));
  return a.length === b.length && timingSafeEqual(a, b);
}
