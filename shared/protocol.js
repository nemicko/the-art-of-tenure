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
//   { t: 'state', full, events }      the observable state (Session.viewFor), first on every connection
//   { t: 'state', set, lists, events }   only what changed since the last one (stateEncoder, STATE-BUDGET)
//   { t: 'actor-lost', actor }        the actor of this player is gone; the server draws another (ROLE-DRAW)
//   { t: 'outcome', outcome, impostorId, result, controllers: [{ alias, actor }] }  who had which Actor, only now
//   { t: 'ended', message }           the round is over without a result (the host left)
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

// --- State messages: only the changes (tenure.online STATE-BUDGET) ---
// Each connection has an encoder on the server and a decoder in the browser. Both start empty, so
// every new connection begins with the full state. Connections keep order and lose nothing. A change
// is made from the view of this player alone, so it never holds more than the view (VISIBLE-STATE).

const rounded = (_key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'id' in x);

/** The changes of a list of things with ids: { ids, items: { id: changed fields } }, or null to send it whole. */
function listChange(before, after) {
  const old = new Map(before.map((x) => [x.id, x]));
  const items = {};
  for (const x of after) {
    const o = old.get(x.id);
    if (o && Object.keys(o).some((k) => !(k in x))) return null;
    const fields = Object.fromEntries(Object.entries(x).filter(([k, v]) => !o || !(k in o) || !same(o[k], v)));
    if (Object.keys(fields).length) items[x.id] = fields;
  }
  const ids = after.map((x) => x.id);
  return { ...(same(ids, before.map((x) => x.id)) ? {} : { ids }), items };
}

/** Server: turns { t: 'state', view, events } into what this connection still needs. */
export function stateEncoder() {
  let last = null;
  return ({ t, view, events }) => {
    const next = JSON.parse(JSON.stringify(view, rounded));
    const before = last;
    last = next;
    const tail = events?.length ? { events } : {};
    if (!before || Object.keys(before).some((k) => !(k in next))) return { t, full: next, ...tail };
    const set = {};
    const lists = {};
    for (const [k, v] of Object.entries(next)) {
      if (same(before[k], v)) continue;
      const change = isList(v) && isList(before[k]) ? listChange(before[k], v) : null;
      if (change) lists[k] = change;
      else set[k] = v;
    }
    return { t, set, ...(Object.keys(lists).length ? { lists } : {}), ...tail };
  };
}

/** Browser: turns the messages of stateEncoder back into { t: 'state', view, events }. */
export function stateDecoder() {
  let view = null;
  return ({ t, full, set, lists, events = [] }) => {
    if (full) view = full;
    else {
      view = { ...view, ...set };
      for (const [k, { ids, items }] of Object.entries(lists ?? {})) {
        const old = new Map(view[k].map((x) => [String(x.id), x]));
        view[k] = (ids ?? view[k].map((x) => x.id)).map((id) => ({ ...old.get(String(id)), ...items[id] }));
      }
    }
    return { t, view: structuredClone(view), events }; // the receiver may change its copy
  };
}
