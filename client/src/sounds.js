// The sounds of the game as data (tenure.gameplay SOUND-TOGGLE, TELL-SOUND).
// Each sound is a list of notes { f: Hz, at: s after the start, d: s long, type, gain }.
// A tell plays the sound of its sabotage besides its warning, so that a player who
// looks away still notices it. A false tell alone plays no sound: the simulation
// sends a 'tell' event only for a real sabotage.

export const TELL_SOUNDS = Object.freeze({
  // metal ratchet: a jammed weapon
  'weapon-jam': [
    { f: 180, at: 0, d: 0.07, type: 'sawtooth', gain: 0.05 },
    { f: 140, at: 0.14, d: 0.07, type: 'sawtooth', gain: 0.05 },
    { f: 110, at: 0.28, d: 0.07, type: 'sawtooth', gain: 0.05 },
    { f: 90, at: 0.42, d: 0.12, type: 'sawtooth', gain: 0.06 },
  ],
  // heavy bolt: a door locks
  'exit-lock': [
    { f: 70, at: 0, d: 0.2, type: 'square', gain: 0.07 },
    { f: 55, at: 0.3, d: 0.3, type: 'square', gain: 0.07 },
  ],
  // rising whine: someone takes aim
  'back-shot': [
    { f: 300, at: 0, d: 0.3, type: 'triangle', gain: 0.04 },
    { f: 450, at: 0.3, d: 0.3, type: 'triangle', gain: 0.045 },
    { f: 700, at: 0.6, d: 0.3, type: 'triangle', gain: 0.05 },
    { f: 1000, at: 0.9, d: 0.4, type: 'triangle', gain: 0.055 },
  ],
});

export const EVENT_SOUNDS = Object.freeze({
  fire: (ev) => [{ f: ev.weapon === 'chalk-shotgun' ? 110 : ev.weapon === 'beer-bottle' ? 880 : 520, at: 0, d: 0.05, type: 'square', gain: 0.04 }],
  hit: () => [{ f: 300, at: 0, d: 0.06, type: 'triangle', gain: 0.04 }],
  'player-hit': () => [{ f: 90, at: 0, d: 0.12, type: 'sawtooth', gain: 0.05 }],
  pickup: (ev) => (ev.weapon === 'beer-bottle'
    ? [{ f: 784, at: 3.4, d: 0.12, type: 'triangle', gain: 0.05 }, { f: 988, at: 3.52, d: 0.12, type: 'triangle', gain: 0.05 }, { f: 1319, at: 3.64, d: 0.4, type: 'triangle', gain: 0.05 }]
    : [{ f: 660, at: 3.4, d: 0.1, type: 'triangle', gain: 0.04 }]),
  repaired: () => [{ f: 440, at: 0, d: 0.08, type: 'triangle', gain: 0.04 }, { f: 660, at: 0.09, d: 0.12, type: 'triangle', gain: 0.04 }],
  exposed: () => [{ f: 880, at: 0, d: 0.12, type: 'square', gain: 0.05 }, { f: 1320, at: 0.13, d: 0.25, type: 'square', gain: 0.05 }],
  'wrong-accusation': () => [{ f: 200, at: 0, d: 0.2, type: 'sawtooth', gain: 0.06 }, { f: 150, at: 0.2, d: 0.3, type: 'sawtooth', gain: 0.06 }],
  'server-ring': () => [{ f: 120, at: 0, d: 0.25, type: 'sawtooth', gain: 0.05 }],
  // short stacked triple blip: the server targets you
  'server-volley': () => [{ f: 440, at: 0, d: 0.06, type: 'sawtooth', gain: 0.04 }, { f: 660, at: 0.08, d: 0.06, type: 'sawtooth', gain: 0.045 }, { f: 880, at: 0.16, d: 0.1, type: 'sawtooth', gain: 0.05 }],
  // low noisy rumble: a random-angle barrage
  'server-scatter': () => [{ f: 90, at: 0, d: 0.4, type: 'square', gain: 0.04 }],
  'pack-taken': () => [{ f: 523, at: 0, d: 0.08, type: 'triangle', gain: 0.04 }, { f: 784, at: 0.09, d: 0.14, type: 'triangle', gain: 0.04 }],
  won: () => [{ f: 523, at: 0, d: 0.12, type: 'triangle', gain: 0.05 }, { f: 659, at: 0.14, d: 0.12, type: 'triangle', gain: 0.05 }, { f: 784, at: 0.28, d: 0.3, type: 'triangle', gain: 0.05 }],
  lost: () => [{ f: 220, at: 0, d: 0.25, type: 'sawtooth', gain: 0.05 }, { f: 165, at: 0.3, d: 0.4, type: 'sawtooth', gain: 0.05 }],
});

/** The notes to play for an event of the simulation, or null when it is silent. */
export function soundFor(ev) {
  if (ev.type === 'tell') return TELL_SOUNDS[ev.sabotage] ?? null;
  const make = EVENT_SOUNDS[ev.type];
  return make ? make(ev) : null;
}
