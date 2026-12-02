import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { attachOnline } from '../server/net.js';
import { TUNING } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
let server;
let db;
let net;
let http;
let ws;

before(async () => {
  db = openDatabase(':memory:');
  server = createApp({ db, version: 'test' }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  http = `http://127.0.0.1:${port}`;
  ws = `ws://127.0.0.1:${port}/ws`;
  let n = 0;
  net = attachOnline({
    server,
    db,
    roomsData,
    version: 'v-net',
    autoStart: false, // the tests drive the steps themselves
    onResult: (r) => db.insertResult({ id: `online-test-${++n}-xxxxxxxx`, ...r }),
  });
});
after(() => {
  net.close();
  server.close();
  db.close();
});

const register = async (alias) => (await fetch(`${http}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias }) })).json();

/** A browser: connects, logs in and keeps every message. */
async function browser(alias, key, { login = true } = {}) {
  const sock = new WebSocket(ws);
  const b = { sock, got: [], closed: false };
  sock.on('message', (d) => b.got.push(JSON.parse(String(d))));
  sock.on('close', () => (b.closed = true));
  await new Promise((r) => sock.once('open', r));
  b.send = (m) => sock.send(JSON.stringify(m));
  b.last = (t) => b.got.findLast((m) => m.t === t);
  b.waitFor = async (pred, ms = 2000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = b.got.findLast(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timeout; got ${JSON.stringify(b.got.slice(-3))}`);
  };
  if (login) {
    b.send({ t: 'hello', alias, key });
    await b.waitFor((m) => m.t === 'welcome' || m.t === 'error');
  }
  return b;
}
const pump = async (n, every = 3) => {
  for (let i = 0; i < n; i++) net.step();
  net.broadcast();
  await new Promise((r) => setTimeout(r, 60));
};

test('a connection must log in first, with the Alias and its key', async () => {
  const a = await register('Net Login');
  const early = await browser('x', 'y', { login: false });
  early.send({ t: 'create' });
  await early.waitFor((m) => m.t === 'error');
  assert.equal(early.last('error').check, 'login-first');
  await early.waitFor(() => early.closed);

  const wrong = await browser('Net Login', 'wrong-key');
  assert.equal(wrong.last('error').check, 'alias-key');

  const ok = await browser(a.alias, a.key);
  assert.equal(ok.last('welcome').alias, 'Net Login');
  // A second login of the same Alias takes over, the first connection is closed.
  const twice = await browser(a.alias, a.key);
  assert.equal(twice.last('welcome').alias, 'Net Login');
  await ok.waitFor(() => ok.closed);
  twice.sock.close();
  await twice.waitFor(() => twice.closed);
});

test('bad messages are answered, too-large ones close the connection', async () => {
  const a = await register('Net Bad');
  const b = await browser(a.alias, a.key);
  b.sock.send('not json');
  await b.waitFor((m) => m.t === 'error');
  assert.equal(b.last('error').check, 'bad-json');
  b.send({ t: 'bogus' });
  await b.waitFor((m) => m.check === 'bad-message');
  b.sock.send('x'.repeat(10000));
  await b.waitFor(() => b.closed);
});

test('two browsers play one round: the host moves the player, the guest moves a claimed Ally', async () => {
  const h = await register('Net Host');
  const g = await register('Net Guest');
  const host = await browser(h.alias, h.key);
  const guest = await browser(g.alias, g.key);
  host.send({ t: 'create', seed: 'net1' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  guest.send({ t: 'join', code });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.length === 2);
  guest.send({ t: 'claim', actor: 'a1' });
  await host.waitFor((m) => m.t === 'lobby' && m.members.some((x) => x.actor === 'a1'));
  host.send({ t: 'start' });
  await guest.waitFor((m) => m.t === 'lobby' && m.started);

  net.lobby.sessions.get(code).state.allies.forEach((a, i) => Object.assign(a, { x: 10.5 + i, y: 1.5 })); // out of the way
  await pump(2);
  const v0 = host.last('state').view;
  assert.equal(v0.you.actor, 'player');
  assert.equal(guest.last('state').view.you.actor, 'a1');
  assert.equal(v0.impostorId, null);

  host.send({ t: 'input', moveX: 1, aimX: 9, aimY: 7 });
  guest.send({ t: 'input', moveY: 1 });
  await new Promise((r) => setTimeout(r, 50));
  await pump(60);
  const v1 = host.last('state').view;
  assert.ok(v1.player.x > v0.player.x + 1, 'the player moved');
  const a1 = (v) => v.allies.find((a) => a.id === 'a1');
  assert.ok(a1(v1).y > a1(v0).y + 1, 'the claimed Ally moved as its guest sent');
  assert.ok(Math.abs(a1(v1).x - a1(v0).x) < 0.01);
  assert.equal(guest.last('state').view.tick, v1.tick);

  host.send({ t: 'leave' }); // leaving on purpose ends the round at once; a dropped connection waits (see below)
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(net.lobby.sessions.size, 0, 'the host leaving ends the round');
  host.sock.close();
  guest.sock.close();
});

test('ONLINE-RESULT: the finished round is stored by the server under the host and shows in the leaderboard', async () => {
  const h = await register('Net Result');
  const host = await browser(h.alias, h.key);
  host.send({ t: 'create' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  host.send({ t: 'start' });
  await host.waitFor((m) => m.t === 'lobby' && m.started);
  net.lobby.sessions.get(code).state.penaltySeconds = TUNING.timeLimitSeconds + 1;
  await pump(3);
  const out = await host.waitFor((m) => m.t === 'outcome');
  assert.deepEqual(out.outcome, { result: 'loss', reason: 'timeLimit' });
  assert.ok(out.impostorId, 'the end reveals the Impostor');
  const board = await (await fetch(`${http}/api/leaderboard`)).json();
  const mine = board.results.filter((r) => r.alias === 'Net Result');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].version, 'v-net');
  host.sock.close();
});

test('the game server runs the steps by itself at the simulation rate and sends the state about 20 times a second', async () => {
  const live = createApp({ db, version: 'live' }).listen(0);
  await new Promise((r) => live.once('listening', r));
  const port = live.address().port;
  const timed = attachOnline({ server: live, db, roomsData, version: 'live' }); // autoStart
  const a = await (await fetch(`http://127.0.0.1:${port}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: 'Net Timer' }) })).json();
  const sock = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const states = [];
  sock.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'state') states.push(m.view);
  });
  await new Promise((r) => sock.once('open', r));
  sock.send(JSON.stringify({ t: 'hello', alias: a.alias, key: a.key }));
  sock.send(JSON.stringify({ t: 'create' }));
  await new Promise((r) => setTimeout(r, 100));
  sock.send(JSON.stringify({ t: 'start' }));
  await new Promise((r) => setTimeout(r, 1000));
  sock.close();
  timed.close();
  live.close();
  assert.ok(states.length >= 10 && states.length <= 30, `${states.length} states in about a second`);
  const ticks = states.at(-1).tick - states[0].tick;
  assert.ok(ticks > 30 && ticks < 90, `${ticks} simulation steps in about a second, 60 expected`);
});

test('a player whose connection drops comes back to the round with their role and the current state', async () => {
  const h = await register('Net Back Host');
  const g = await register('Net Back Guest');
  const host = await browser(h.alias, h.key);
  let guest = await browser(g.alias, g.key);
  host.send({ t: 'create', seed: 'back1' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  guest.send({ t: 'join', code });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.length === 2);
  guest.send({ t: 'claim', actor: 'a2' });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.some((x) => x.actor === 'a2'));
  host.send({ t: 'start' });
  await guest.waitFor((m) => m.t === 'lobby' && m.started);
  await pump(5);

  guest.sock.terminate(); // the connection drops
  await guest.waitFor(() => guest.closed);
  await pump(30);
  const session = net.lobby.sessions.get(code);
  assert.ok(session, 'the round goes on');
  assert.equal(session.members.get(g.alias).actor, 'a2', 'the player keeps the role while away');
  assert.ok(session.members.get(g.alias).away > 0);

  guest = await browser(g.alias, g.key); // logs in again
  const back = await guest.waitFor((m) => m.t === 'state');
  assert.equal(back.view.you.actor, 'a2');
  assert.equal(session.members.get(g.alias).away, null);
  host.sock.close();
  await host.waitFor(() => host.closed);
  guest.sock.close();
});

test('a player who stays away too long is removed and the Actor is free again', async () => {
  const h = await register('Net Gone Host');
  const g = await register('Net Gone Guest');
  const host = await browser(h.alias, h.key);
  const guest = await browser(g.alias, g.key);
  host.send({ t: 'create', seed: 'gone1' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  guest.send({ t: 'join', code });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.length === 2);
  guest.send({ t: 'claim', actor: 'a3' });
  host.send({ t: 'start' });
  await guest.waitFor((m) => m.t === 'lobby' && m.started);
  guest.sock.terminate();
  await guest.waitFor(() => guest.closed);
  await new Promise((r) => setTimeout(r, 50));
  const session = net.lobby.sessions.get(code);
  for (let i = 0; i < 60 * 31; i++) net.lobby.tick(); // 31 seconds of simulation time
  assert.ok(!session.members.has(g.alias), 'removed after 30 seconds');
  assert.ok(session.freeActors().includes('a3'));
  host.sock.close();
  await host.waitFor(() => host.closed);
});

test('a host who drops and does not come back ends the round after the same time', async () => {
  const h = await register('Net Host Gone');
  const host = await browser(h.alias, h.key);
  host.send({ t: 'create', seed: 'hostgone' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  host.send({ t: 'start' });
  await host.waitFor((m) => m.t === 'lobby' && m.started);
  host.sock.terminate();
  await host.waitFor(() => host.closed);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(net.lobby.sessions.get(code), 'still there while the host may return');
  for (let i = 0; i < 60 * 31; i++) net.lobby.tick();
  assert.equal(net.lobby.sessions.get(code), undefined);
  assert.equal(net.lobby.where.has(h.alias), false);
});
