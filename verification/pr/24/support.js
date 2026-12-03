// QC helpers for the tests of PR #24. Copied with the tests into test/qc-pr24/ of a clone
// of the pull request, so repo modules are imported relative to that place.

import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { createApp } from '../../server/app.js';
import { openDatabase } from '../../server/db.js';
import { attachOnline } from '../../server/net.js';
import { Session } from '../../server/session.js';

export const roomsData = JSON.parse(readFileSync(new URL('../../design/rooms/rooms.json', import.meta.url), 'utf8'));
export const HOST = 'QC Host';

/**
 * A started Session (no sockets) with a chosen Impostor, moved to the given room at round time 25 s,
 * so that every first-playable sabotage of that room may start. The host's messages are kept in `sent`.
 */
export function sessionAt({ seed, impostorId, room = 3 }) {
  const sent = [];
  const session = new Session({ roomsData, seed, host: { alias: HOST, send: (m) => sent.push(m) } });
  session.start();
  const s = session.state;
  if (impostorId) s.impostorId = impostorId;
  Object.assign(s, { roomNumber: room, enemies: [], time: 25, tick: 1500 });
  const hostView = () => session.viewFor(session.members.get(HOST));
  return { session, s, sent, hostView };
}

/** Every {x, y} point anywhere inside a value. */
export function points(value, out = []) {
  if (value && typeof value === 'object') {
    if (typeof value.x === 'number' && typeof value.y === 'number') out.push({ x: value.x, y: value.y });
    for (const v of Object.values(value)) points(v, out);
  }
  return out;
}

/** A game server on a free port with an in-memory store; the test drives the steps itself. */
export async function startServer() {
  const db = openDatabase(':memory:');
  const server = createApp({ db, version: 'qc' }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  const http = `http://127.0.0.1:${port}`;
  const ws = `ws://127.0.0.1:${port}/ws`;
  const results = [];
  let n = 0;
  const net = attachOnline({
    server,
    db,
    roomsData,
    version: 'qc',
    autoStart: false,
    onResult: (r) => {
      results.push(r);
      db.insertResult({ id: `qc-pr24-${++n}-xxxxxxxx`, ...r });
    },
  });
  const register = async (alias) =>
    (await fetch(`${http}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias }) })).json();

  async function browser(alias, key) {
    const sock = new WebSocket(ws);
    const b = { sock, got: [], closed: false };
    sock.on('message', (d) => b.got.push(JSON.parse(String(d))));
    sock.on('close', () => (b.closed = true));
    await new Promise((r) => sock.once('open', r));
    b.send = (m) => sock.send(JSON.stringify(m));
    b.last = (t) => b.got.findLast((m) => m.t === t);
    b.waitFor = async (pred, ms = 3000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const hit = b.got.findLast(pred);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error(`timeout; last messages ${JSON.stringify(b.got.slice(-2)).slice(0, 400)}`);
    };
    /** The server answers a bad message in order, so after its answer everything sent before is handled. */
    b.flush = async () => {
      const answered = b.got.filter((m) => m.check === 'bad-message').length;
      b.send({ t: 'qc-flush' });
      await b.waitFor(() => b.got.filter((m) => m.check === 'bad-message').length > answered);
    };
    b.send({ t: 'hello', alias, key });
    await b.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    return b;
  }

  /** Host and guests in one lobby, joined by its code. */
  async function lobby(name, { seed, guests = 1 } = {}) {
    const h = await register(`${name} H`);
    const host = await browser(h.alias, h.key);
    host.send({ t: 'create', seed: seed ?? name.replace(/\W/g, '').toLowerCase() });
    const { code } = await host.waitFor((m) => m.t === 'created');
    const gs = [];
    for (let i = 0; i < guests; i++) {
      const g = await register(`${name} G${i}`);
      const b = await browser(g.alias, g.key);
      b.alias = g.alias;
      b.key = g.key;
      b.send({ t: 'join', code });
      await b.waitFor((m) => m.t === 'lobby' && m.members.length === i + 2);
      gs.push(b);
    }
    host.alias = h.alias;
    const start = async () => {
      host.send({ t: 'start' });
      for (const b of [host, ...gs]) await b.waitFor((m) => m.t === 'lobby' && m.started);
      return net.lobby.sessions.get(code);
    };
    const close = async () => {
      net.lobby.disconnect({ alias: h.alias, send: () => {} });
      for (const b of [host, ...gs]) {
        b.sock.close();
        await b.waitFor(() => b.closed).catch(() => {});
      }
    };
    return { host, guests: gs, code, start, close };
  }

  /** n steps, then one broadcast, then a short wait so the messages arrive. */
  const pump = async (n = 3) => {
    for (let i = 0; i < n; i++) net.step();
    net.broadcast();
    await new Promise((r) => setTimeout(r, 15));
  };

  const stop = () => {
    net.close();
    server.close();
    db.close();
  };
  return { http, net, db, results, register, browser, lobby, pump, stop };
}
