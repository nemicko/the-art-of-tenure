// Messages between a browser and the game server in an online round
// (aim/tenure/online: REMOTE-CONTROLLER, SERVER-AUTHORITY, VISIBLE-STATE).
// Browsers send only the inputs of their Controllers; the game server runs the
// shared simulation and sends back what each player may observe.
//
// Browser -> server
//   { t: 'create', seed? }            start a lobby, becomes the host; the host controls the player
//   { t: 'join', code }               join a lobby by its code
//   { t: 'start' }                    host only: the round begins
//   { t: 'input', ...input, sabotage? }  the input of the Controller of this player (see shared/sim.js);
//                                        `sabotage` is the id of a sabotage, for the Impostor only
//   { t: 'leave' }
// Server -> browser
//   { t: 'lobby', code, started, host, members: [{ alias }] }
//   { t: 'state', view }              the observable state (Session.viewFor)
//   { t: 'actor-lost', actor }        the actor of this player is gone; the server draws another (ROLE-DRAW)
//   { t: 'outcome', outcome, impostorId, result, controllers: [{ alias, actor }] }  who had which Actor, only now
//   { t: 'error', message, check }

export const CLIENT_MESSAGES = Object.freeze(['create', 'join', 'start', 'input', 'leave']);
export const MAX_MEMBERS = 10; // the Anforderungen draft plays 4 to 10 players

const CODE_PATTERN = /^[A-Z2-9]{4}$/;

/** Returns an error message for a malformed message from a browser, or null. */
export function checkClientMessage(msg) {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return 'A message needs a field t.';
  if (!CLIENT_MESSAGES.includes(msg.t)) return `Unknown message ${msg.t}.`;
  if (msg.t === 'join' && !(typeof msg.code === 'string' && CODE_PATTERN.test(msg.code.toUpperCase()))) return 'The code has 4 characters.';
  if (msg.t === 'create' && msg.seed != null && typeof msg.seed !== 'string') return 'The seed is a text.';
  if (msg.t === 'input') {
    for (const k of ['moveX', 'moveY', 'aimX', 'aimY']) {
      if (msg[k] != null && !(typeof msg[k] === 'number' && Number.isFinite(msg[k]))) return `${k} is a number.`;
    }
    if (msg.sabotage != null && typeof msg.sabotage !== 'string') return 'sabotage is an id.';
  }
  return null;
}
