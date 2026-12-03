// WebSocket transport of the online rounds (aim/tenure/online SERVER-AUTHORITY).
// The game server runs the simulation in fixed steps and sends each browser the
// state it may observe; browsers send only their inputs. Messages are described
// in shared/protocol.js. The first message of a connection must be
// { t: 'hello', alias, key }.

import { WebSocketServer } from 'ws';
import { normalizePlayerName } from '../shared/playerName.js';
import { stateEncoder } from '../shared/protocol.js';
import { DT } from '../shared/sim.js';
import { keyMatches } from './auth.js';
import { Lobby } from './lobby.js';

const MAX_PAYLOAD = 4096; // bytes of one message from a browser
const MAX_MESSAGES_PER_SECOND = 120; // inputs arrive at the frame rate of the browser

/**
 * Attaches the online game to an HTTP server at /ws.
 *   server    : the http.Server of the app
 *   db        : the database (aliases for the login)
 *   roomsData : parsed design/rooms/rooms.json
 *   onResult  : stores the Result of a finished online round
 *   autoStart : false lets a test drive the steps itself with net.step() and net.broadcast()
 *   draw      : how a guest draws a role, see Session (injectable for tests)
 */
export function attachOnline({ server, db, roomsData, version = 'dev', onResult = () => {}, sendEvery = 3, autoStart = true, draw }) {
  const lobby = new Lobby({ roomsData, version, onResult, draw });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const online = new Map(); // alias -> client

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws));
  });

  function connect(ws) {
    let client = null;
    let window = { start: Date.now(), count: 0 };
    const encode = stateEncoder(); // only the changes since the last state of this connection (STATE-BUDGET)
    const send = (message) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message.t === 'state' ? encode(message) : message));
    };
    const fail = (message, check) => {
      send({ t: 'error', message, check });
      ws.close();
    };
    const login = setTimeout(() => ws.readyState === ws.OPEN && fail('No login.', 'login-timeout'), 5000);

    let queue = null; // messages that arrive while the login asks the store
    const receive = (data) => {
      if (queue) {
        if (queue.length < MAX_MESSAGES_PER_SECOND) queue.push(data);
        return;
      }
      const now = Date.now();
      if (now - window.start >= 1000) window = { start: now, count: 0 };
      if (++window.count > MAX_MESSAGES_PER_SECOND) return; // too many: dropped, not answered
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return send({ t: 'error', message: 'Not a valid message.', check: 'bad-json' });
      }
      if (!client) {
        // The first message logs in with the Alias and its secret key.
        if (msg?.t !== 'hello') return fail('Log in first.', 'login-first');
        queue = [];
        void logIn(msg);
        return undefined;
      }
      lobby.handle(client, msg);
    };

    async function logIn(msg) {
      let row;
      try {
        row = typeof msg.alias === 'string' ? await db.getAlias(normalizePlayerName(msg.alias)) : null;
      } catch {
        return fail('The game server cannot check the login right now.', 'store');
      }
      if (ws.readyState !== ws.OPEN) return;
      if (!row || typeof msg.key !== 'string' || !keyMatches(msg.key, row.keyHash)) return fail('Alias or key do not match.', 'alias-key');
      clearTimeout(login);
      // A new login of the same Alias takes over: it is the same player coming back (or a stale connection).
      const previous = online.get(row.alias);
      client = { alias: row.alias, send, ws };
      online.set(row.alias, client);
      previous?.ws.terminate();
      send({ t: 'welcome', alias: row.alias });
      lobby.reconnect(client);
      const waiting = queue;
      queue = null;
      for (const data of waiting) receive(data);
    }

    ws.on('message', receive);

    ws.on('close', () => {
      clearTimeout(login);
      if (!client) return;
      // A connection that was replaced by a newer login must not drop the player.
      if (online.get(client.alias) !== client) return;
      online.delete(client.alias);
      lobby.drop(client);
    });
    ws.on('error', () => ws.terminate());
  }

  // Fixed steps of simulation time, whatever the timer does (SHARED-RULES): the number of steps
  // follows the clock, a step is always 1/60 s.
  let timer = null;
  let steps = 0;
  const step = () => {
    lobby.tick();
    steps += 1;
    if (steps % sendEvery === 0) lobby.broadcast();
  };
  const start = () => {
    if (timer) return;
    let last = process.hrtime.bigint();
    let acc = 0;
    timer = setInterval(() => {
      const now = process.hrtime.bigint();
      acc += Number(now - last) / 1e9;
      last = now;
      for (let i = 0; acc >= DT && i < 5; i++) {
        acc -= DT;
        step();
      }
      if (acc > 0.25) acc = 0; // after a long stall do not run to catch up
    }, 8);
    timer.unref?.();
  };
  const stop = () => {
    clearInterval(timer);
    timer = null;
  };
  if (autoStart) start();

  return {
    lobby,
    step,
    broadcast: () => lobby.broadcast(),
    start,
    stop,
    close() {
      stop();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
