// Messages between a browser and the game server in an online round
// (aim/tenure/online: REMOTE-CONTROLLER, SERVER-AUTHORITY, VISIBLE-STATE).
// Browsers send only the inputs of their Controllers; the game server runs the
// shared simulation and sends back what each player may observe.
//
// Browser -> server
//   { t: 'create', seed? }            start a lobby, becomes the host; the host controls the player
//   { t: 'join', code }               join a lobby by its code
//   { t: 'claim', actor }             take the Controller of an Ally ('a1'..'a3') or an enemy ('e..')
//   { t: 'release' }                  give the Controller back to the computer
//   { t: 'start' }                    host only: the round begins
//   { t: 'input', ...input, sabotage? }  the input of the Controller of this player (see shared/sim.js);
//                                        `sabotage` is the id of a sabotage, for the Impostor only
//   { t: 'leave' }
// Server -> browser
//   { t: 'lobby', code, started, host, members: [{ alias, actor }], free: [actor ids] }
//   { t: 'state', view }              the observable state (Session.viewFor)
//   { t: 'actor-lost', actor }        the actor of this player is gone; it can claim another
//   { t: 'outcome', outcome, impostorId }
//   { t: 'error', message, check }

export const CLIENT_MESSAGES = Object.freeze(['create', 'join', 'claim', 'release', 'start', 'input', 'leave']);
export const MAX_MEMBERS = 10; // the Anforderungen draft plays 4 to 10 players

const ACTOR_PATTERN = /^(a[1-3]|e\d{1,6})$/;
const CODE_PATTERN = /^[A-Z2-9]{4}$/;

/** Returns an error message for a malformed message from a browser, or null. */
export function checkClientMessage(msg) {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return 'Eine Nachricht braucht ein Feld t.';
  if (!CLIENT_MESSAGES.includes(msg.t)) return `Unbekannte Nachricht ${msg.t}.`;
  if (msg.t === 'join' && !(typeof msg.code === 'string' && CODE_PATTERN.test(msg.code.toUpperCase()))) return 'Der Code hat 4 Zeichen.';
  if (msg.t === 'claim' && !(typeof msg.actor === 'string' && ACTOR_PATTERN.test(msg.actor))) return 'Unbekannter Akteur.';
  if (msg.t === 'create' && msg.seed != null && typeof msg.seed !== 'string') return 'Der Seed ist ein Text.';
  if (msg.t === 'input') {
    for (const k of ['moveX', 'moveY', 'aimX', 'aimY']) {
      if (msg[k] != null && !(typeof msg[k] === 'number' && Number.isFinite(msg[k]))) return `${k} ist eine Zahl.`;
    }
    if (msg.sabotage != null && typeof msg.sabotage !== 'string') return 'sabotage ist eine Kennung.';
  }
  return null;
}
