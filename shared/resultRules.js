// The checks of a submitted Result (aim/tenure/results, Operation SubmitResult,
// requirements RESULT-CONTENT, IMPOSTOR-END, RESULT-PLAUSIBLE). Pure functions,
// used by the game server and by the tests; the browser builds its Result
// with resultFromRound().

import { isValidSeed } from './rng.js';
import { FINAL_ROOM, TUNING } from './tuning.js';

export const OUTCOMES = Object.freeze(['win', 'loss']);
export const LOSS_REASONS = Object.freeze(['health', 'timeLimit']);
export const IMPOSTOR_ENDS = Object.freeze(['exposed', 'wronglyAccused', 'undetected']);
export const MAX_GENUINE_ALLIES = 2; // the player can destroy at most two of the three Allies before the Impostor is the last

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** How the Impostor ended (IMPOSTOR-END). */
export function impostorEnd({ impostorExposed, genuineAlliesDestroyed }) {
  if (impostorExposed) return 'exposed';
  return genuineAlliesDestroyed >= 1 ? 'wronglyAccused' : 'undetected';
}

/** The Result of a finished whole round, as the browser submits it (without id, alias and key). */
export function resultFromRound(state, { generatorVersion, version }) {
  const win = state.outcome.result === 'win';
  return {
    outcome: state.outcome.result,
    ...(win ? {} : { lossReason: state.outcome.reason }),
    roundSeconds: Math.round((state.time + state.penaltySeconds) * 100) / 100,
    // Destroying the Server clears the final room as well.
    roomsCleared: Math.min(FINAL_ROOM, state.roomsCleared + (win ? 1 : 0)),
    genuineAlliesDestroyed: state.genuineAlliesDestroyed,
    impostorEnd: impostorEnd(state),
    seed: state.seed,
    generatorVersion,
    version,
  };
}

/**
 * Returns null when the Result passes every check, otherwise { check, message }
 * naming the check that failed (RESULT-PLAUSIBLE). `generatorVersion` is the one the running version uses.
 */
export function checkResult(r, { generatorVersion }) {
  const fail = (check, message) => ({ check, message });
  if (!OUTCOMES.includes(r.outcome)) return fail('outcome', 'The outcome must be win or loss.');
  if (typeof r.seed !== 'string' || !isValidSeed(r.seed)) return fail('seed', 'The generator does not accept this seed.');
  if (r.generatorVersion !== generatorVersion) return fail('generatorVersion', `The generator version must be ${generatorVersion}.`);
  if (typeof r.version !== 'string' || r.version.length < 1 || r.version.length > 64) return fail('version', 'The version needs 1 to 64 characters.');
  if (!(typeof r.roundSeconds === 'number' && Number.isFinite(r.roundSeconds) && r.roundSeconds >= 0)) return fail('roundSeconds', 'The round time must be a number from 0.');
  if (!isInt(r.roomsCleared, 0, FINAL_ROOM)) return fail('roomsCleared', `The rooms cleared must be between 0 and ${FINAL_ROOM}.`);
  if (!isInt(r.genuineAlliesDestroyed, 0, MAX_GENUINE_ALLIES)) return fail('genuineAlliesDestroyed', `At most ${MAX_GENUINE_ALLIES} genuine colleagues can be destroyed.`);
  if (!IMPOSTOR_ENDS.includes(r.impostorEnd)) return fail('impostorEnd', 'The end of the Impostor is unknown.');

  const limit = TUNING.timeLimitSeconds;
  if (r.outcome === 'win') {
    if (r.lossReason != null) return fail('winHasNoLossReason', 'A win has no loss reason.');
    if (r.roomsCleared !== FINAL_ROOM) return fail('winRooms', `A win clears all ${FINAL_ROOM} rooms.`);
    if (r.roundSeconds > limit) return fail('winTime', `A win takes at most ${limit} seconds.`);
  } else {
    if (!LOSS_REASONS.includes(r.lossReason)) return fail('lossReason', 'A loss needs the reason health or timeLimit.');
    if (r.roomsCleared > FINAL_ROOM - 1) return fail('lossRooms', `A loss clears at most ${FINAL_ROOM - 1} rooms.`);
    if (r.lossReason === 'timeLimit' && r.roundSeconds < limit) return fail('lossTime', `A loss by time limit takes at least ${limit} seconds.`);
    // One accusation can carry the round time past the limit at the moment the round ends.
    if (r.roundSeconds >= limit + TUNING.wrongAccusationSeconds) return fail('lossTimeMax', 'The round time is too far above the limit.');
  }
  if (r.impostorEnd === 'wronglyAccused' && r.genuineAlliesDestroyed < 1) return fail('impostorEnd', 'Wrongly accused needs at least one destroyed genuine colleague.');
  if (r.impostorEnd === 'undetected' && r.genuineAlliesDestroyed > 0) return fail('impostorEnd', 'Undetected excludes destroyed genuine colleagues.');
  return null;
}

/** True if the two submissions carry the same fields (for SUBMIT-ONCE). */
export function sameResult(a, b) {
  const keys = ['outcome', 'lossReason', 'roundSeconds', 'roomsCleared', 'genuineAlliesDestroyed', 'impostorEnd', 'seed', 'generatorVersion', 'version'];
  return keys.every((k) => (a[k] ?? null) === (b[k] ?? null));
}
