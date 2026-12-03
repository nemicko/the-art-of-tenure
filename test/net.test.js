import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { attachOnline } from '../server/net.js';
import { stateDecoder } from '../shared/protocol.js';
import { enterRoom } from '../shared/sim.js';
import { FINAL_ROOM, TUNING } from '../shared/tuning.js';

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
    draw: () => null, // the tests give the roles themselves with session.give()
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
  const b = { sock, got: [], bytes: 0, closed: false };
  const decode = stateDecoder();
  sock.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'state') b.bytes += d.length;
    b.got.push(m.t === 'state' ? decode(m) : m);
  });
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

test('two browsers play one round: the host moves the player, the guest moves a drawn Ally', async () => {
  const h = await register('Net Host');
  const g = await register('Net Guest');
  const host = await browser(h.alias, h.key);
  const guest = await browser(g.alias, g.key);
  host.send({ t: 'create', seed: 'net1' });
  const { code } = await host.waitFor((m) => m.t === 'created');
  guest.send({ t: 'join', code });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.length === 2);
  net.lobby.sessions.get(code).give(g.alias, 'a1');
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
  assert.ok(a1(v1).y > a1(v0).y + 1, 'the drawn Ally moved as its guest sent');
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
  const decode = stateDecoder();
  sock.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'state') states.push(decode(m).view);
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
  net.lobby.sessions.get(code).give(g.alias, 'a2');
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
  net.lobby.sessions.get(code).give(g.alias, 'a3');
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

// --- Gates of tenure.rotation_4 Record NewGate, role Online, stage Candidate (work package O3) ---

/** A host and a guest in one lobby, joined by its code. The round is not started yet. */
async function pair(name, { seed = name.replace(/\W/g, '').toLowerCase() } = {}) {
  const h = await register(`${name} H`);
  const g = await register(`${name} G`);
  const host = await browser(h.alias, h.key);
  const guest = await browser(g.alias, g.key);
  host.send({ t: 'create', seed });
  const { code } = await host.waitFor((m) => m.t === 'created');
  guest.send({ t: 'join', code });
  await guest.waitFor((m) => m.t === 'lobby' && m.members.length === 2);
  const start = async () => {
    host.send({ t: 'start' });
    await guest.waitFor((m) => m.t === 'lobby' && m.started);
    await host.waitFor((m) => m.t === 'lobby' && m.started);
    return net.lobby.sessions.get(code);
  };
  const close = async () => {
    net.lobby.disconnect({ alias: h.alias, send: () => {} }); // the host leaving ends the round
    for (const b of [host, guest]) {
      b.sock.close();
      await b.waitFor(() => b.closed);
    }
  };
  return { h, g, host, guest, code, start, close };
}
/** Waits until the server has handled everything this browser sent before: a bad message is answered in order. */
const flush = async (b) => {
  const answered = b.got.filter((m) => m.check === 'bad-message').length;
  b.send({ t: 'flush' });
  await b.waitFor(() => b.got.filter((m) => m.check === 'bad-message').length > answered);
};

test('online-round: two browsers join by code, see the same room, and the game server decides Hit, outcome and Result', async () => {
  const r = await pair('Gate Round');
  const session = await r.start();
  const s = session.state;
  s.allies.forEach((a, i) => Object.assign(a, { x: 10.5 + i, y: 1.5 }));
  await pump(1);
  await r.guest.waitFor((m) => m.t === 'state');
  const shared = ({ view: { you, ...rest } }) => rest; // `you` is about the browser itself
  assert.deepEqual(shared(r.guest.last('state')), shared(r.host.last('state')), 'both browsers see the same state');

  // What a browser claims about the state changes nothing.
  const hp = s.player.hp;
  const enemies = s.enemies.map((e) => e.hp);
  const x = s.player.x;
  r.host.send({ t: 'input', moveX: 1000, hp: 9999, health: 9999, x: 5, outcome: { result: 'win' }, enemies: [], state: { outcome: 'win' } });
  r.host.send({ t: 'outcome', outcome: { result: 'win' } });
  r.host.send({ t: 'state', view: { enemies: [] } });
  await flush(r.host);
  await pump(1);
  assert.equal(s.player.hp, hp);
  assert.deepEqual(s.enemies.map((e) => e.hp), enemies);
  assert.equal(s.outcome, null);
  assert.ok(Math.abs(s.player.x - x) <= TUNING.moveSpeedTilesPerSec / 60 + 1e-9, 'no faster than the rules allow');

  // A Hit happens in the simulation of the server, and both browsers are told the same.
  const enemy = s.enemies[0];
  s.enemies = [enemy];
  Object.assign(enemy, { x: s.player.x + 2, y: s.player.y });
  const before = enemy.hp;
  r.host.send({ t: 'input', moveX: 0, aimX: enemy.x, aimY: enemy.y, fire: true });
  await flush(r.host);
  await pump(12);
  const hit = (b) => b.got.flatMap((m) => (m.t === 'state' ? m.events : [])).find((e) => e.type === 'hit');
  await r.guest.waitFor(() => hit(r.guest));
  await r.host.waitFor(() => hit(r.host));
  assert.ok(hit(r.host).hp < before);
  assert.deepEqual(hit(r.guest), hit(r.host));

  // The server ends the round and stores the Result itself.
  s.penaltySeconds = TUNING.timeLimitSeconds + 1;
  await pump(1);
  for (const b of [r.host, r.guest]) {
    const out = await b.waitFor((m) => m.t === 'outcome');
    assert.deepEqual(out.outcome, { result: 'loss', reason: 'timeLimit' });
  }
  const board = await (await fetch(`${http}/api/leaderboard`)).json();
  assert.equal(board.results.filter((e) => e.alias === r.h.alias).length, 1);
  assert.equal(board.results.filter((e) => e.alias === r.g.alias).length, 0);
  await r.close();
});

test('online-visible-state: no message names the Impostor before its player may know it, also not by the order of the glitches', async () => {
  for (let i = 0; i < 6; i++) {
    const r = await pair(`Gate Vis ${i}`);
    const session = await r.start();
    const s = session.state;
    const imp = s.impostorId;
    net.lobby.sessions.get(r.code).give(r.g.alias, imp);
    Object.assign(s, { roomNumber: 3, enemies: [], time: 25, tick: 1500 });
    r.guest.send({ t: 'input', sabotage: 'weapon-jam' }); // a human Impostor starts the tell itself
    await flush(r.guest);
    assert.equal(s.sabotage.active?.phase, 'tell', 'the tell runs');
    await pump(1);
    await r.host.waitFor((m) => m.t === 'state');
    await r.guest.waitFor((m) => m.t === 'state');

    assert.equal(r.guest.last('state').view.impostorId, imp, 'the Controller of the Impostor knows it');
    const states = r.host.got.filter((m) => m.t === 'state');
    for (const { view } of states) {
      assert.equal(view.impostorId, null);
      const ids = Object.keys(view.glitch);
      assert.deepEqual(ids, [...ids].sort(), 'the order of the glitches does not depend on the Impostor');
      assert.equal(new Set(Object.values(view.glitch)).size <= 1, true, 'tell and false tell have the same time');
    }
    assert.equal(Object.keys(states.at(-1).view.glitch).length, 2);
    const text = JSON.stringify(r.host.got).replace(/"impostorId":null/g, '');
    assert.ok(!/impostor|glitchIds|perAction|"seed"/i.test(text), 'nothing else about the Impostor is sent');

    s.penaltySeconds = TUNING.timeLimitSeconds + 1;
    await pump(1);
    assert.equal((await r.host.waitFor((m) => m.t === 'outcome')).impostorId, imp, 'the end reveals it');
    await r.close();
  }
});

test('online-reconnect: a browser that returns within 30 s gets its role back, after 30 s the role is free', async () => {
  for (const [seconds, kept] of [[29, true], [31, false]]) {
    const r = await pair(`Gate Back ${seconds}`);
    net.lobby.sessions.get(r.code).give(r.g.alias, 'a2');
    const session = await r.start();
    const s = session.state;
    s.enemies = [];
    r.guest.sock.terminate();
    const end = Date.now() + 2000;
    while (session.members.get(r.g.alias).away === null && Date.now() < end) await new Promise((f) => setTimeout(f, 5));
    for (let i = 0; i < 60 * seconds; i++) {
      s.player.hp = 100; // only the time away matters here
      net.lobby.tick();
    }
    assert.equal(s.outcome, null);
    assert.equal(session.members.has(r.g.alias), kept);
    assert.equal(session.freeActors().includes('a2'), !kept);
    const again = await browser(r.g.alias, r.g.key);
    if (kept) {
      assert.equal((await again.waitFor((m) => m.t === 'state')).view.you.actor, 'a2');
      const y = s.allies.find((a) => a.id === 'a2');
      Object.assign(y, { x: 10.5, y: 1.5 });
      again.send({ t: 'input', moveY: 1 });
      await flush(again);
      await pump(10);
      assert.ok(y.y > 1.6, 'the returned player controls the Ally again');
    }
    again.sock.close();
    await again.waitFor(() => again.closed);
    await r.close();
  }
});

const BYTES_PER_SECOND = 20_000; // tenure.online STATE-BUDGET (tenure.rotation_4 M7), 20 KB/s

test('online-load: with 10 clients every browser gets at most 20 KB/s in every room, and rebuilds the full state', async (t) => {
  const people = [];
  for (let i = 0; i < 10; i++) {
    const p = await register(`Gate Load ${i}`);
    people.push({ alias: p.alias, b: await browser(p.alias, p.key) });
  }
  const [host, ...guests] = people;
  host.b.send({ t: 'create', seed: 'load1' });
  const { code } = await host.b.waitFor((m) => m.t === 'created');
  for (const g of guests) g.b.send({ t: 'join', code });
  await host.b.waitFor((m) => m.t === 'lobby' && m.members.length === 10);
  host.b.send({ t: 'start' });
  for (const p of people) await p.b.waitFor((m) => m.t === 'lobby' && m.started);
  const session = net.lobby.sessions.get(code);
  const s = session.state;
  guests.slice(0, 3).forEach((g, i) => session.give(g.alias, `a${i + 1}`)); // 4 players, 6 spectators

  const SECONDS = 10;
  let worst = 0;
  for (let room = 1; room <= FINAL_ROOM; room++) {
    enterRoom(s, room, room === FINAL_ROOM ? { enemies: ['drone', 'drone'] } : {}); // the two drones the Server calls
    for (const p of people) p.b.bytes = 0;
    const hps = new Map(s.enemies.map((e) => [e.id, e.hp]));
    for (let i = 0; i < SECONDS * 60; i++) {
      // Nobody dies, so that the room stays as full and busy as it can be.
      s.player.hp = 100;
      for (const a of s.allies) a.hp = 60;
      for (const e of s.enemies) {
        if (!hps.has(e.id)) hps.set(e.id, e.hp);
        e.hp = hps.get(e.id);
      }
      if (s.server) s.server.hp = TUNING.serverMaxHealth;
      const a = i / 20;
      session.setInput(host.alias, { t: 'input', moveX: Math.cos(a), moveY: Math.sin(a), aimX: 9 + 5 * Math.cos(a), aimY: 7, fire: true });
      guests.slice(0, 3).forEach((g, n) => session.setInput(g.alias, { t: 'input', moveX: Math.sin(a + n), moveY: Math.cos(a), aimX: 9, aimY: 7, fire: true }));
      net.step(); // sends the state every third step, as the running server does
      if (i % 60 === 59) await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal(s.outcome, null);
    net.broadcast();
    for (const p of people) {
      await p.b.waitFor((m) => m.t === 'state' && m.view.roomNumber === room && m.view.tick === s.tick);
      const want = JSON.parse(JSON.stringify(session.viewFor(session.members.get(p.alias)), (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
      assert.deepEqual(p.b.last('state').view, want, 'the changes rebuild exactly the view of this player');
    }
    const rates = people.map((p) => p.b.bytes / SECONDS);
    worst = Math.max(worst, ...rates);
    t.diagnostic(`room ${room}: ${s.enemies.length} enemies, ${Math.round(Math.max(...rates))} bytes/s per client (most)`);
  }
  t.diagnostic(`limit ${BYTES_PER_SECOND}, worst ${Math.round(worst)} bytes/s`);
  assert.ok(worst <= BYTES_PER_SECOND, `${Math.round(worst)} bytes/s is above ${BYTES_PER_SECOND}`);

  host.b.send({ t: 'leave' });
  for (const p of people) {
    p.b.sock.close();
    await p.b.waitFor(() => p.b.closed);
  }
});
