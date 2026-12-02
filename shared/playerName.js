// Player name rules, shared by the name input in the browser and the API.

export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 24;
const NAME_PATTERN = /^[\p{L}\p{N} _.-]+$/u;

/** Trims and collapses inner whitespace. */
export function normalizePlayerName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}

/** Returns an error message, or null if the (normalised) name is valid. */
export function validatePlayerName(name) {
  const value = normalizePlayerName(name);
  if (value.length < NAME_MIN_LENGTH) return `The name needs at least ${NAME_MIN_LENGTH} characters.`;
  if (value.length > NAME_MAX_LENGTH) return `The name may have at most ${NAME_MAX_LENGTH} characters.`;
  if (!NAME_PATTERN.test(value)) return 'Letters, digits, spaces and . _ - are allowed.';
  return null;
}
