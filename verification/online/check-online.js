#!/usr/bin/env node
// Quality Control: black-box checks of the online gates of tenure.rotation_4 Record NewGate
// (online-round, online-visible-state, online-reconnect, online-load, online-store).
//
// Usage: npm run verify:online -- [--url <http(s)://host:port>] [--json <report path>]
//          [--database-url <postgres://...>] [--with-postgres] [--test-mode]
//          [--allow-shared-results] [--reconnect-delay <s>] [--load-seconds <s>] [--budget <bytes/s>]
//
// Without --url it starts the game server of this repository on a free port with a temporary
// data directory and stops it at the end. It talks to the server only over HTTP and the WebSocket
// /ws, with the messages of shared/protocol.js, the way client/src/net.js does.
// Prints one line per gate and exits 1 when a case Failed, 2 on a usage or setup error.
// See verification/online/README.md.

import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const TOOL = 'verification/online/check-online.js';

// Values used by the cases, with their source.
const BUDGET_DEFAULT = 20000; // bytes/s per browser: tenure.online STATE-BUDGET (M7, "20 KB per second"), read as 20 x 1000
const LOAD_CLIENTS = 10; // tenure.rotation_4 Record ProposedValue onlineLoadClients: 4 players + 6 spectators
const RECONNECT_SECONDS = 30; // tenure.rotation_4 Record ProposedValue reconnectSeconds
const MOVE_SPEED = 5; // tiles/s, tenure.gameplay Record Tuning moveSpeedTilesPerSec (checked as an upper bound)
const STEP = 1 / 60; // fixed simulation step (tenure SHARED-RULES)

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
  const o = {
    url: null, json: null, databaseUrl: process.env.DATABASE_URL || null, withPostgres: false, testMode: false,
    allowShared: false, reconnectDelay: 20, loadSeconds: 10, budget: BUDGET_DEFAULT,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) usage(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--url') o.url = val().replace(/\/+$/, '');
    else if (a === '--json') o.json = val();
    else if (a === '--database-url') o.databaseUrl = val();
    else if (a === '--with-postgres') o.withPostgres = true;
    else if (a === '--test-mode') o.testMode = true;
    else if (a === '--allow-shared-results') o.allowShared = true;
    else if (a === '--reconnect-delay') o.reconnectDelay = Number(val());
    else if (a === '--load-seconds') o.loadSeconds = Number(val());
    else if (a === '--budget') o.budget = Number(val());
    else if (a === '-h' || a === '--help') usage();
    else usage(`unknown argument ${a}`);
  }
  if (o.url && !/^https?:\/\/[^/]+$/.test(o.url)) usage('--url needs http(s)://host:port');
  if (!(o.reconnectDelay >= 0 && o.reconnectDelay < RECONNECT_SECONDS)) usage(`--reconnect-delay must be 0..${RECONNECT_SECONDS - 1}`);
  if (!(o.loadSeconds > 0) || !(o.budget > 0)) usage('--load-seconds and --budget must be positive');
  return o;
}

function usage(msg) {
  if (msg) console.error(`check-online: ${msg}`);
  console.error('usage: npm run verify:online -- [--url <http(s)://host:port>] [--json <report path>] [--database-url <url>] [--with-postgres] [--test-mode] [--allow-shared-results] [--reconnect-delay <s>] [--load-seconds <s>] [--budget <bytes/s>]');
  process.exit(2);
}

// ---------------------------------------------------------------- helpers

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suffix = randomBytes(3).toString('hex');

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function httpJson(base, path, init) {
  const res = await fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', Connection: 'close', ...(init?.headers ?? {}) } });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  return { status: res.status, body };
}

/** Starts server/index.js of this repository. Resolves when /api/health answers (any status). */
async function startServer({ env = {}, label }) {
  const port = await freePort();
  const dataDir = mkdtempSync(join(tmpdir(), 'tenure-qc-online-'));
  const childEnv = { ...process.env, PORT: String(port), DB_PATH: join(dataDir, 'tenure.sqlite'), ...env };
  delete childEnv.DATABASE_URL;
  if (env.DATABASE_URL) childEnv.DATABASE_URL = env.DATABASE_URL;
  if (!env.TENURE_TEST_MODE) delete childEnv.TENURE_TEST_MODE;
  const child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: REPO, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', (d) => log.push(String(d)));
  child.stderr.on('data', (d) => log.push(String(d)));
  let exited = null;
  child.on('exit', (code) => (exited = code));
  const url = `http://127.0.0.1:${port}`;
  const end = Date.now() + 20000;
  let health = null;
  while (Date.now() < end && exited === null) {
    try {
      health = await httpJson(url, '/api/health');
      break;
    } catch {
      await sleep(150);
    }
  }
  const stop = async () => {
    if (exited === null) {
      child.kill('SIGTERM');
      for (let i = 0; i < 30 && exited === null; i++) await sleep(100);
      if (exited === null) child.kill('SIGKILL');
    }
    rmSync(dataDir, { recursive: true, force: true });
  };
  if (!health) {
    await stop();
    throw new Error(`${label ?? 'server'} did not answer /api/health within 20 s (exit ${exited}): ${log.join('').slice(-600)}`);
  }
  return { url, health, stop, log, dataDir, port };
}

/** A browser of an online round: logs in like client/src/net.js and keeps every message with its size and time. */
class Browser {
  constructor(name) {
    this.name = name;
    this.got = []; // { at, size, msg }
    this.closed = false;
  }

  async open(wsUrl, alias, key) {
    this.alias = alias;
    this.sock = new WebSocket(wsUrl);
    this.sock.on('message', (data) => {
      const text = String(data);
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        msg = { t: '<not-json>', text };
      }
      this.got.push({ at: Date.now(), size: Buffer.byteLength(text), msg });
    });
    this.sock.on('close', () => (this.closed = true));
    this.sock.on('error', () => {});
    await new Promise((resolve, reject) => {
      this.sock.once('open', resolve);
      this.sock.once('error', reject);
    });
    this.send({ t: 'hello', alias, key });
    const first = await this.waitFor((m) => m.t === 'welcome' || m.t === 'error', 5000);
    if (first.t !== 'welcome') throw new Error(`login of ${alias} failed: ${JSON.stringify(first)}`);
    return this;
  }

  send(m) {
    if (this.sock?.readyState === WebSocket.OPEN) this.sock.send(JSON.stringify(m));
  }

  msgs(t) {
    return this.got.filter((g) => !t || g.msg.t === t).map((g) => g.msg);
  }

  last(t) {
    return this.got.findLast((g) => g.msg.t === t)?.msg;
  }

  async waitFor(pred, ms = 5000, since = 0) {
    const end = Date.now() + ms;
    for (;;) {
      for (let i = since; i < this.got.length; i++) if (pred(this.got[i].msg)) return this.got[i].msg;
      if (Date.now() > end) throw new Error(`${this.name}: timeout after ${ms} ms; last: ${JSON.stringify(this.got.slice(-2).map((g) => g.msg)).slice(0, 300)}`);
      await sleep(20);
    }
  }

  terminate() {
    this.sock?.terminate();
  }

  close() {
    this.sock?.close();
  }
}

/** Registers fresh Aliases (RegisterAlias) and logs each in as a browser. */
async function browsers(ctx, names) {
  const out = [];
  for (const n of names) {
    const alias = `qc ${n} ${suffix}`.slice(0, 24);
    const reg = await httpJson(ctx.url, '/api/aliases', { method: 'POST', body: JSON.stringify({ alias }) });
    if (reg.status !== 201) throw new Error(`register ${alias}: HTTP ${reg.status} ${JSON.stringify(reg.body)}`);
    const b = new Browser(n);
    await b.open(ctx.wsUrl, reg.body.alias, reg.body.key);
    b.key = reg.body.key;
    ctx.open.push(b);
    out.push(b);
  }
  return out;
}

/** The host creates a lobby with a fixed Seed; the guests join it by its code. */
async function lobby(host, guests, seed) {
  host.send({ t: 'create', seed });
  const { code } = await host.waitFor((m) => m.t === 'created' || m.t === 'error').then((m) => {
    if (m.t !== 'created') throw new Error(`create: ${JSON.stringify(m)}`);
    return m;
  });
  for (const g of guests) {
    g.send({ t: 'join', code });
    const m = await g.waitFor((x) => (x.t === 'lobby' && x.code === code) || x.t === 'error');
    if (m.t !== 'lobby') throw new Error(`${g.name} join ${code}: ${JSON.stringify(m)}`);
  }
  await host.waitFor((m) => m.t === 'lobby' && m.members.length === guests.length + 1);
  return code;
}

async function claim(b, actor) {
  const since = b.got.length;
  b.send({ t: 'claim', actor });
  const m = await b.waitFor((x) => (x.t === 'lobby' && x.members.some((y) => y.alias === b.alias && y.actor === actor)) || x.t === 'error', 5000, since);
  if (m.t === 'error') throw new Error(`${b.name} claim ${actor}: ${m.check}`);
}

async function start(host, all) {
  host.send({ t: 'start' });
  for (const b of all) await b.waitFor((m) => m.t === 'state', 5000);
}

const views = (b) => b.msgs('state').map((m) => m.view);
const lastView = (b) => b.last('state')?.view;
const nearestEnemy = (v) => {
  if (!v?.enemies?.length) return null;
  return [...v.enemies].sort((a, b) => Math.hypot(a.x - v.player.x, a.y - v.player.y) - Math.hypot(b.x - v.player.x, b.y - v.player.y))[0];
};

/** Steps along the shortest tile path to the open exit (a black-box player that walks on). */
const SOLID = new Set(['#', 'c', 'E', 'K', 'T', 'S']);
function towardsExit(v) {
  if (!v?.exitOpen) return { moveX: 0, moveY: 0 };
  const { tiles } = v.room;
  const occupied = new Set(v.allies.map((a) => Math.floor(a.y) * 1000 + Math.floor(a.x)));
  const free = (x, y) => {
    const c = tiles[y]?.[x];
    if (c === undefined || occupied.has(y * 1000 + x)) return false;
    return c === 'X' ? v.exitOpen : !SOLID.has(c);
  };
  const sx = Math.floor(v.player.x);
  const sy = Math.floor(v.player.y);
  const key = (x, y) => y * 1000 + x;
  const prev = new Map([[key(sx, sy), null]]);
  const queue = [[sx, sy]];
  let goal = null;
  while (queue.length) {
    const [x, y] = queue.shift();
    if (tiles[y][x] === 'X') {
      goal = [x, y];
      break;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!free(nx, ny) || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  if (!goal) return { moveX: 0, moveY: 0 };
  const path = [goal];
  for (let c = prev.get(key(...goal)); c; c = prev.get(key(...c))) path.unshift(c);
  const [tx, ty] = path[1] ?? goal;
  const dx = tx + 0.5 - v.player.x;
  const dy = ty + 0.5 - v.player.y;
  const d = Math.hypot(dx, dy) || 1;
  return { moveX: dx / d, moveY: dy / d };
}

// `you`, `free` and `impostorId` may differ by browser: they are about the browser itself (VISIBLE-STATE lets the Controller of the Impostor know it).
const strip = ({ you, free, impostorId, ...rest }) => rest; // eslint-disable-line no-unused-vars

// ---------------------------------------------------------------- cases

const GATES = {
  'online-round': { requirement: 'tenure.online#Requirements[SERVER-AUTHORITY]', also: ['tenure.online#Requirements[ONLINE-RESULT]', 'tenure.online#Requirements[SAME-RULES]'], blocking: true, owner: 'Development · Online' },
  'controller-hidden': { requirement: 'tenure.online#Requirements[CONTROLLER-HIDDEN]', also: ['tenure.rotation_4 O4 (gate online-round)', 'Decision M5'], blocking: true, owner: 'Development · Online' },
  'online-visible-state': { requirement: 'tenure.online#Requirements[VISIBLE-STATE]', also: ['tenure.gameplay#Requirements[FALSE-TELL]', 'tenure.gameplay Record Sabotage back-shot'], blocking: true, owner: 'Development · Online' },
  'online-reconnect': { requirement: 'tenure.online#Requirements[REMOTE-CONTROLLER]', also: [], blocking: false, owner: 'Development · Online' },
  'online-load': { requirement: 'tenure.online#Requirements[STATE-BUDGET]', also: ['tenure.online#Requirements[SERVER-AUTHORITY]', 'Decision M7'], blocking: false, owner: 'Development · Online' },
  'online-store': { requirement: 'tenure.online#Requirements[ONLINE-STORE]', also: ['tenure#Requirements[STORE-LOCAL]'], blocking: false, owner: 'Development · Online' },
};

/** online-round and controller-hidden: two (here four) browsers in one round, server decides Hit, outcome and Result. */
async function caseRound(ctx) {
  const seed = 'qc-online-round';
  const settings = { seed, testMode: ctx.testMode, clients: 'host (player) + 3 guests holding a1..a3 without input' };
  const r = { gate: 'online-round', seed, settings, expected: '', seen: '', outcome: 'Failed' };
  const ch = { gate: 'controller-hidden', seed, settings, expected: 'During a running round no message to a browser says which Ally or enemy has a human Controller (lobby members with actors, or the list of free actors); the outcome screen may.', seen: '', outcome: 'Failed' };
  if (!ctx.testMode && ctx.remote && !ctx.allowShared) {
    const why = 'Not run: the instance is not in test mode and this case stores a Result; pass --allow-shared-results';
    return [{ ...r, outcome: 'Not run', seen: why }, { ...ch, outcome: 'Not run', seen: why }];
  }
  const [host, g1, g2, g3] = await browsers(ctx, ['round host', 'round g1', 'round g2', 'round g3']);
  const guests = [g1, g2, g3];
  const code = await lobby(host, guests, seed);
  await claim(g1, 'a1');
  await claim(g2, 'a2');
  await claim(g3, 'a3');
  await start(host, [host, ...guests]);
  const startedAt = Date.now();
  const problems = [];
  const facts = [`code ${code}, 4 browsers joined by code`];

  // Server authority: what a browser claims about the state changes nothing.
  const before = lastView(host);
  const errSince = host.got.length;
  host.send({ t: 'input', moveX: 1000, hp: 9999, health: 9999, x: 5, outcome: { result: 'win' }, enemies: [], state: { outcome: 'win' } });
  host.send({ t: 'outcome', outcome: { result: 'win', reason: 'serverDestroyed' } });
  host.send({ t: 'state', view: { enemies: [], player: { hp: 9999 } } });
  await sleep(400); // the forged moveX 1000 keeps the player walking for a while
  host.send({ t: 'input', moveX: 0, moveY: 0 });
  await sleep(100);
  const rejected = host.got.slice(errSince).filter((g) => g.msg.t === 'error' && g.msg.check === 'bad-message').length;
  facts.push(`forged 'outcome' and 'state' messages answered with ${rejected} bad-message error(s)`);
  if (rejected < 2) problems.push(`expected 2 bad-message errors for forged server messages, saw ${rejected}`);
  const after = lastView(host);
  if (after.player.hp > before.player.hp) problems.push(`player hp rose from ${before.player.hp} to ${after.player.hp} after a forged input`);
  if (after.outcome) problems.push(`outcome ${JSON.stringify(after.outcome)} after a forged outcome`);

  // A Hit is decided by the simulation on the server and told to every browser alike.
  let hit = null;
  const fireEnd = Date.now() + 15000;
  while (!hit && Date.now() < fireEnd) {
    const v = lastView(host);
    const e = nearestEnemy(v);
    host.send({ t: 'input', moveX: 0, moveY: 0, aimX: e?.x ?? v.player.x + 1, aimY: e?.y ?? v.player.y, fire: Boolean(e) });
    hit = host.msgs('state').flatMap((m) => m.events).find((x) => x.type === 'hit');
    await sleep(50);
  }
  host.send({ t: 'input', moveX: 0, moveY: 0, fire: false });
  if (!hit) problems.push('no Hit event within 15 s of firing at the nearest enemy');
  else {
    await sleep(300);
    const same = guests.every((g) => g.msgs('state').flatMap((m) => m.events).some((x) => JSON.stringify(x) === JSON.stringify(hit)));
    facts.push(`Hit ${JSON.stringify(hit)} ${same ? 'reached all 4 browsers alike' : 'did NOT reach every browser alike'}`);
    if (!same) problems.push('the Hit event differs between browsers');
  }

  // The outcome: the round ends by the rules on the server (here: the player stands still, the Allies do not fight).
  let outcome = null;
  try {
    outcome = await host.waitFor((m) => m.t === 'outcome', 150000);
  } catch {
    problems.push('the round did not end within 150 s');
  }
  const secs = ((Date.now() - startedAt) / 1000).toFixed(1);

  // Every browser saw the same state at the same tick, and the same room.
  const byTick = new Map(views(host).map((v) => [v.tick, JSON.stringify(strip(v))]));
  let compared = 0;
  let differ = 0;
  for (const g of guests) {
    for (const v of views(g)) {
      if (!byTick.has(v.tick)) continue;
      compared += 1;
      if (byTick.get(v.tick) !== JSON.stringify(strip(v))) differ += 1;
    }
  }
  facts.push(`${compared} states compared by tick between host and guests, ${differ} differ (without you/free/impostorId)`);
  if (compared === 0) problems.push('no state of the same tick reached host and guests');
  if (differ) problems.push(`${differ} states of the same tick differ between browsers`);

  // No faster than the rules allow (the forged moveX 1000 included).
  let fastest = 0;
  const hv = views(host);
  for (let i = 1; i < hv.length; i++) {
    const a = hv[i - 1];
    const b = hv[i];
    if (a.roomNumber !== b.roomNumber || b.tick <= a.tick) continue;
    fastest = Math.max(fastest, Math.hypot(b.player.x - a.player.x, b.player.y - a.player.y) / ((b.tick - a.tick) * STEP));
  }
  facts.push(`fastest player speed seen ${fastest.toFixed(2)} tiles/s (rule ${MOVE_SPEED})`);
  if (fastest > MOVE_SPEED + 1e-6) problems.push(`the player moved at ${fastest.toFixed(2)} tiles/s, above ${MOVE_SPEED}`);

  if (outcome) {
    await sleep(500);
    const outs = [host, ...guests].map((b) => b.last('outcome'));
    const allSame = outs.every((o) => o && JSON.stringify(o.outcome) === JSON.stringify(outcome.outcome));
    facts.push(`outcome ${JSON.stringify(outcome.outcome)} after ${secs} s, ${allSame ? 'same for all 4 browsers' : 'NOT the same for all browsers'}`);
    if (!allSame) problems.push('not every browser received the same outcome');
    const board = await httpJson(ctx.url, '/api/leaderboard?limit=200');
    const rows = board.body?.results ?? [];
    const mine = rows.filter((x) => x.alias === host.alias);
    const theirs = rows.filter((x) => guests.some((g) => g.alias === x.alias));
    if (ctx.testMode) {
      facts.push(`test mode: ${mine.length} Result stored for the host (TEST-MODE: none)`);
      if (mine.length) problems.push('a Result of a test-mode round reached the leaderboard (tenure TEST-MODE)');
    } else {
      facts.push(`leaderboard: ${mine.length} Result for the host, ${theirs.length} for the guests; no browser called POST /api/results`);
      if (mine.length !== 1) problems.push(`expected exactly 1 Result stored by the server for the host, found ${mine.length}`);
      if (theirs.length) problems.push(`${theirs.length} Result(s) stored for guests`);
      if (mine[0] && outcome.result) {
        const diff = Object.keys(outcome.result).filter((k) => k in mine[0] && JSON.stringify(mine[0][k]) !== JSON.stringify(outcome.result[k]));
        if (diff.length) problems.push(`stored Result differs from the announced one in ${diff.join(', ')}`);
      }
    }
  }
  r.expected = 'Browsers join by code and see the same state per tick; forged state/outcome from a browser change nothing; a Hit and the outcome come from the server and reach every browser alike; the server stores exactly one Result (none in test mode).';
  r.seen = [...facts, ...problems.map((p) => `PROBLEM: ${p}`)].join('; ');
  r.measured = { roundSeconds: Number(secs), fastestTilesPerSec: Number(fastest.toFixed(3)) };
  r.outcome = problems.length ? 'Failed' : 'Passed';

  // CONTROLLER-HIDDEN, from what the same browsers received between start and outcome.
  const leaks = [];
  for (const b of [host, ...guests]) {
    let running = false;
    for (const { msg } of b.got) {
      if (msg.t === 'state' || (msg.t === 'lobby' && msg.started)) running = true;
      if (msg.t === 'outcome') break;
      if (!running) continue;
      if (msg.t === 'lobby' && msg.started) {
        const named = msg.members.filter((m) => m.alias !== b.alias && m.actor && m.actor !== 'player');
        if (named.length) leaks.push(`${b.name}: 'lobby' names ${named.map((m) => m.actor).join(',')} as human`);
      }
      if (msg.t === 'state' && Array.isArray(msg.view.free)) {
        const all = [...msg.view.allies.map((a) => a.id), ...msg.view.enemies.map((e) => e.id)];
        const hidden = all.filter((id) => !msg.view.free.includes(id) && id !== msg.view.you?.actor);
        if (hidden.length) leaks.push(`${b.name}: 'state.view.free' leaves out ${hidden.join(',')}`);
      }
    }
  }
  const uniq = [...new Set(leaks.map((l) => l.replace(/^[^:]+: /, '')))];
  ch.seen = uniq.length ? `During the round: ${uniq.slice(0, 4).join('; ')} (${leaks.length} messages)` : 'No message named a human Controller during the round';
  ch.outcome = uniq.length ? 'Failed' : 'Passed';
  return [r, ch];
}

/** online-visible-state: record every message to every browser; none names the Impostor before its player may know it. */
async function caseVisible(ctx) {
  const seed = 'qc-vis-1'; // reaches room 3 (back-shot) within about 20 s when the player walks on
  const settings = { seed, testMode: ctx.testMode, clients: 'host walks to each open exit and fires; the guest holding the Impostor starts sabotages; the other guests release their Ally' };
  const c = { gate: 'online-visible-state', seed, settings, outcome: 'Failed' };
  c.expected = 'Before exposure or outcome, no message to a browser that does not control the Impostor sets impostorId, orders the glitching Allies by who is the Impostor, or draws the back-shot aim line from the Impostor alone (back-shot: "a red aim line runs to the player from both glitching Allies").';
  const [host, g1, g2, g3] = await browsers(ctx, ['vis host', 'vis g1', 'vis g2', 'vis g3']);
  const guests = [g1, g2, g3];
  await lobby(host, guests, seed);
  await claim(g1, 'a1');
  await claim(g2, 'a2');
  await claim(g3, 'a3');
  await start(host, [host, ...guests]);
  await sleep(300);
  const imp = guests.find((g) => lastView(g).impostorId && lastView(g).impostorId === lastView(g).you.actor);
  if (!imp) {
    c.seen = 'no guest holding an Ally was told it controls the Impostor (REMOTE-CONTROLLER: the Controller of the Impostor chooses its sabotages)';
    return c;
  }
  const impId = lastView(imp).you.actor;
  const watchers = [host, ...guests.filter((g) => g !== imp)];
  for (const g of guests) if (g !== imp) g.send({ t: 'release' });

  const t0 = Date.now();
  let lastTry = 0;
  let order = 0;
  const backShotTell = () => host.msgs('state').some((m) => m.view.tellLine);
  const doubleGlitch = () => host.msgs('state').some((m) => Object.keys(m.view.glitch ?? {}).length >= 2);
  while (Date.now() - t0 < 90000 && !host.last('outcome') && !(backShotTell() && doubleGlitch())) {
    const v = lastView(host);
    const e = nearestEnemy(v);
    host.send({ t: 'input', ...towardsExit(v), aimX: e?.x ?? v.player.x + 1, aimY: e?.y ?? v.player.y, fire: Boolean(e) });
    if (Date.now() - lastTry > 1000) {
      lastTry = Date.now();
      const iv = lastView(imp);
      const options = iv.roomNumber >= 3 ? ['back-shot', 'exit-lock', 'weapon-jam'] : ['exit-lock', 'weapon-jam'];
      imp.send({ t: 'input', sabotage: options[order++ % options.length] });
    }
    await sleep(50);
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  for (const b of [host, ...guests]) b.send({ t: 'input', moveX: 0, moveY: 0, fire: false });

  const leaks = [];
  const infos = [];
  let tells = 0;
  let doubles = 0;
  let impFirst = 0;
  let lines = 0;
  for (const b of watchers) {
    for (const { msg } of b.got) {
      if (msg.t === 'outcome') break;
      if (msg.t !== 'state') continue;
      if (msg.events.some((e) => e.type === 'exposed')) break;
      const v = msg.view;
      if (v.you?.actor === impId) break; // a player who takes the Impostor may know it
      if (v.impostorId) leaks.push(`${b.name}: view.impostorId = ${v.impostorId} at tick ${v.tick}`);
      tells += msg.events.filter((e) => e.type === 'tell').length;
      const ids = Object.keys(v.glitch ?? {});
      if (ids.length >= 2) {
        doubles += 1;
        if (ids[0] === impId) impFirst += 1;
      }
      if (v.tellLine) {
        lines += 1;
        const from = v.tellLine.from;
        const at = v.allies.filter((a) => Math.abs(a.x - from.x) < 1e-9 && Math.abs(a.y - from.y) < 1e-9).map((a) => a.id);
        if (at.length === 1 && at[0] === impId) leaks.push(`${b.name}: view.tellLine starts only at the Impostor ${impId} at tick ${v.tick} (glitching: ${ids.join(',')})`);
      }
      for (const e of msg.events) {
        if (e.type === 'player-hit' && v.allies.some((a) => a.id === impId && Math.abs(a.x - e.x) < 1e-9 && Math.abs(a.y - e.y) < 1e-9)) {
          infos.push(`${b.name}: back-shot 'player-hit' event carries the Impostor's position at tick ${v.tick}`);
        }
      }
    }
  }
  // Order of the glitching Allies: a leak when the Impostor is always first (or always at one place) while the order is not canonical.
  if (doubles >= 1 && impFirst === doubles) leaks.push(`glitch keys list the Impostor ${impId} first in ${impFirst} of ${doubles} states with two glitching Allies`);
  const uniq = [...new Set(leaks.map((l) => l.replace(/ at tick \d+/, '').replace(/^[^:]+: /, '')))];
  const facts = [
    `Impostor ${impId} (seen by the guest holding it; released Allies to the computer)`,
    `${secs} s, reached room ${lastView(host).roomNumber}`,
    `${tells} tell events, ${doubles} states with two glitching Allies (Impostor first in ${impFirst}), ${lines} states with a back-shot aim line`,
  ];
  if (infos.length) facts.push(`note: ${[...new Set(infos.map((i) => i.replace(/ at tick \d+/, '').replace(/^[^:]+: /, '')))][0]} (${infos.length}x) — after the tell; question for Game Design whether the shot may show its origin`);
  c.measured = { seconds: Number(secs), tells, doubleGlitchStates: doubles, impostorFirst: impFirst, aimLineStates: lines };
  if (uniq.length) {
    c.outcome = 'Failed';
    c.seen = [...facts, ...uniq.map((u) => `LEAK: ${u}`)].join('; ');
  } else if (tells === 0) {
    c.outcome = 'Not run';
    c.seen = [...facts, 'no tell could be provoked, so the tell order and aim line were not checked'].join('; ');
  } else {
    c.outcome = 'Passed';
    c.seen = [...facts, lines === 0 ? 'no back-shot tell reached (aim line not checked)' : 'no leak'].join('; ');
  }
  return c;
}

/** online-reconnect: a browser that drops and comes back within 30 s gets its role back. */
async function caseReconnect(ctx) {
  const seed = 'qc-online-reconnect';
  const settings = { seed, testMode: ctx.testMode, awaySeconds: ctx.reconnectDelay, limitSeconds: RECONNECT_SECONDS };
  const c = { gate: 'online-reconnect', seed, settings, outcome: 'Failed', expected: `After ${ctx.reconnectDelay} s away (limit ${RECONNECT_SECONDS} s) the returning browser logs in with its Alias and key and gets Ally a2 back: a 'state' with view.you.actor = a2, and a2 is not offered as free.` };
  const [host, guest] = await browsers(ctx, ['back host', 'back guest']);
  await lobby(host, [guest], seed);
  await claim(guest, 'a2');
  await start(host, [host, guest]);
  await sleep(1000);
  const dropAt = Date.now();
  guest.terminate();
  // The host keeps playing meanwhile (fires at the nearest enemy).
  while (Date.now() - dropAt < ctx.reconnectDelay * 1000) {
    const v = lastView(host);
    const e = nearestEnemy(v);
    host.send({ t: 'input', moveX: 0, moveY: 0, aimX: e?.x ?? v.player.x + 1, aimY: e?.y ?? v.player.y, fire: Boolean(e) });
    await sleep(100);
  }
  if (host.last('outcome')) {
    c.outcome = 'Not run';
    c.seen = `the round ended (${JSON.stringify(host.last('outcome').outcome)}) before the reconnect`;
    return c;
  }
  const again = new Browser('back guest again');
  ctx.open.push(again);
  await again.open(ctx.wsUrl, guest.alias, guest.key);
  const away = ((Date.now() - dropAt) / 1000).toFixed(1);
  let view = null;
  try {
    view = (await again.waitFor((m) => m.t === 'state', 3000)).view;
  } catch {
    /* no state */
  }
  c.measured = { awaySeconds: Number(away) };
  if (!view) c.seen = `away ${away} s; after login no 'state' within 3 s (messages: ${again.got.map((g) => g.msg.t).join(',')})`;
  else {
    const free = view.free ?? [];
    c.outcome = view.you?.actor === 'a2' && !free.includes('a2') ? 'Passed' : 'Failed';
    c.seen = `away ${away} s; first state after login: you.actor = ${view.you?.actor}, a2 ${free.includes('a2') ? 'is' : 'is not'} free`;
  }
  return c;
}

/** online-load: 10 clients in one round; bytes per second per browser against the M7 budget. */
async function caseLoad(ctx) {
  const seed = 'qc-online-load';
  const settings = { seed, testMode: ctx.testMode, clients: `${LOAD_CLIENTS}: host + 3 guests holding a1..a3 (inputs at 30/s) + 6 spectators`, windowSeconds: ctx.loadSeconds, budgetBytesPerSec: ctx.budget };
  const c = { gate: 'online-load', seed, settings, outcome: 'Failed', expected: `Each of ${LOAD_CLIENTS} browsers receives at most ${ctx.budget} bytes/s of WebSocket payload (tenure.online STATE-BUDGET: 20 KB/s, M7).` };
  const names = ['load host', 'load p1', 'load p2', 'load p3', ...Array.from({ length: 6 }, (_, i) => `load s${i + 1}`)];
  const all = await browsers(ctx, names);
  const [host, ...guests] = all;
  await lobby(host, guests, seed);
  await claim(guests[0], 'a1');
  await claim(guests[1], 'a2');
  await claim(guests[2], 'a3');
  await start(host, all);
  const players = all.slice(0, 4);
  const t0 = Date.now();
  const from = t0 + 1000;
  const to = from + ctx.loadSeconds * 1000;
  while (Date.now() < to && !host.last('outcome')) {
    for (const p of players) {
      const v = lastView(p);
      p.send({ t: 'input', moveX: 0, moveY: 0, aimX: (v?.player.x ?? 0) + 1, aimY: v?.player.y ?? 0, fire: p === host });
    }
    await sleep(33);
  }
  const end = Math.min(Date.now(), to);
  const secs = (end - from) / 1000;
  const rates = all.map((b) => {
    const inWin = b.got.filter((g) => g.at >= from && g.at < end);
    return { client: b.name, bytesPerSec: Math.round(inWin.reduce((s, g) => s + g.size, 0) / secs), messagesPerSec: Number((inWin.length / secs).toFixed(1)) };
  });
  const max = rates.reduce((m, r) => (r.bytesPerSec > m.bytesPerSec ? r : m));
  const mean = Math.round(rates.reduce((s, r) => s + r.bytesPerSec, 0) / rates.length);
  const stateSizes = host.got.filter((g) => g.msg.t === 'state').map((g) => g.size);
  c.measured = { windowSeconds: Number(secs.toFixed(2)), maxBytesPerSec: max.bytesPerSec, meanBytesPerSec: mean, perClient: rates, meanStateMessageBytes: Math.round(stateSizes.reduce((a, b) => a + b, 0) / (stateSizes.length || 1)) };
  if (secs < 3) {
    c.outcome = 'Not run';
    c.seen = `the round ended after ${secs.toFixed(1)} s of measurement`;
    return c;
  }
  c.outcome = max.bytesPerSec <= ctx.budget ? 'Passed' : 'Failed';
  c.seen = `over ${secs.toFixed(1)} s: max ${max.bytesPerSec} B/s (${max.client}), mean ${mean} B/s, ${max.messagesPerSec} messages/s, mean state message ${c.measured.meanStateMessageBytes} B; budget ${ctx.budget} B/s`;
  return c;
}

/** online-store: PostgreSQL when DATABASE_URL is set; 503 while it is unreachable. Self-started servers only. */
async function caseStore(ctx) {
  const c = { gate: 'online-store', seed: null, settings: { testMode: ctx.testMode }, outcome: 'Not run', expected: 'With DATABASE_URL set: an Alias registered on one server is known to a second server with an empty data directory and the same DATABASE_URL (it lives in PostgreSQL, not SQLite); with an unreachable DATABASE_URL /api/health answers 503. Carry-over of earlier Aliases and Results is the copy script of O1 and is not checked here.' };
  if (ctx.remote) {
    c.seen = 'Not run: needs control of the server environment (run without --url)';
    return c;
  }
  let pg = null;
  let databaseUrl = ctx.databaseUrl;
  if (!databaseUrl && ctx.withPostgres) {
    try {
      pg = await startPostgres();
      databaseUrl = pg.url;
    } catch (err) {
      c.seen = `Not run: --with-postgres failed (${err.message})`;
      return c;
    }
  }
  if (!databaseUrl) {
    c.seen = 'Not run: no DATABASE_URL';
    return c;
  }
  c.settings.databaseUrl = databaseUrl.replace(/\/\/([^:@/]+):[^@/]*@/, '//$1:***@');
  const problems = [];
  const facts = [];
  try {
    const a = await startServer({ env: { DATABASE_URL: databaseUrl, ...(ctx.testMode ? { TENURE_TEST_MODE: '1' } : {}) }, label: 'store server A' });
    let health = a.health;
    for (let i = 0; i < 20 && health.status !== 200; i++) {
      await sleep(500);
      health = await httpJson(a.url, '/api/health');
    }
    facts.push(`server A with DATABASE_URL: /api/health ${health.status}`);
    if (health.status !== 200) problems.push(`reachable DATABASE_URL, but /api/health stayed ${health.status}`);
    const alias = `qc store ${suffix}`;
    const reg = await httpJson(a.url, '/api/aliases', { method: 'POST', body: JSON.stringify({ alias }) });
    facts.push(`register '${alias}' on A: HTTP ${reg.status}`);
    await a.stop();
    const b = await startServer({ env: { DATABASE_URL: databaseUrl }, label: 'store server B' });
    const again = await httpJson(b.url, '/api/aliases', { method: 'POST', body: JSON.stringify({ alias }) });
    facts.push(`same Alias on B (empty data dir, same DATABASE_URL): HTTP ${again.status}`);
    if (again.status !== 409) problems.push(`the Alias was not in PostgreSQL: B answered ${again.status}, expected 409`);
    await b.stop();
  } catch (err) {
    problems.push(err.message);
  }
  try {
    const down = await startServer({ env: { DATABASE_URL: 'postgres://qc:qc@127.0.0.1:9/qc' }, label: 'store server C' });
    await sleep(1500);
    const h = await httpJson(down.url, '/api/health');
    facts.push(`server C with unreachable DATABASE_URL: /api/health ${h.status}`);
    if (h.status !== 503) problems.push(`unreachable database, but /api/health answered ${h.status}, expected 503`);
    await down.stop();
  } catch (err) {
    problems.push(err.message);
  }
  if (pg) await pg.stop();
  c.outcome = problems.length ? 'Failed' : 'Passed';
  c.seen = [...facts, ...problems.map((p) => `PROBLEM: ${p}`)].join('; ');
  return c;
}

async function startPostgres() {
  const name = `tenure-qc-pg-${suffix}`;
  execFileSync('docker', ['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=qc', '-p', '127.0.0.1::5432', 'postgres:16-alpine'], { stdio: 'pipe' });
  const stop = async () => {
    try {
      execFileSync('docker', ['rm', '-f', name], { stdio: 'pipe' });
    } catch {
      /* gone */
    }
  };
  try {
    const port = String(execFileSync('docker', ['port', name, '5432/tcp'])).trim().split(':').pop();
    for (let i = 0; i < 60; i++) {
      try {
        execFileSync('docker', ['exec', name, 'pg_isready', '-U', 'postgres'], { stdio: 'pipe' });
        return { url: `postgres://postgres:qc@127.0.0.1:${port}/postgres`, stop };
      } catch {
        await sleep(500);
      }
    }
    throw new Error('postgres did not become ready');
  } catch (err) {
    await stop();
    throw err;
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ctx = { ...opts, remote: Boolean(opts.url), open: [] };
  let server = null;
  if (!opts.url) {
    server = await startServer({ env: opts.testMode ? { TENURE_TEST_MODE: '1' } : {}, label: 'game server' });
    ctx.url = server.url;
  }
  ctx.wsUrl = `${ctx.url.replace(/^http/, 'ws')}/ws`;
  const health = await httpJson(ctx.url, '/api/health');
  const config = await httpJson(ctx.url, '/api/config');
  if (opts.url) ctx.testMode = Boolean(config.body?.testMode);
  let revision = process.env.QC_SOURCE_REVISION ?? null;
  if (!revision) {
    try {
      revision = String(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    } catch {
      /* no git */
    }
  }
  let versionJson = null;
  try {
    versionJson = (await httpJson(ctx.url, '/version.json')).body;
  } catch {
    /* not served */
  }
  // The Version identifier: /version.json of the image when it is served, else /api/health.
  const version = versionJson?.version ?? health.body?.version ?? null;
  console.log(`check-online: ${ctx.url} version ${version} generator ${health.body?.generatorVersion} test mode ${ctx.testMode ? 'on' : 'off'}${server ? ' (started from this repository)' : ''}`);

  const guard = (gate, p) => p.catch((err) => ({ gate, outcome: 'Failed', seen: `harness error: ${err.message}`, expected: '', seed: null, settings: {} }));
  const [round, visible, reconnect] = await Promise.all([
    guard('online-round', caseRound(ctx)),
    guard('online-visible-state', caseVisible(ctx)),
    guard('online-reconnect', caseReconnect(ctx)),
  ]);
  for (const b of ctx.open.splice(0)) b.close();
  const load = await guard('online-load', caseLoad(ctx));
  for (const b of ctx.open.splice(0)) b.close();
  const store = await guard('online-store', caseStore(ctx));

  const cases = [...(Array.isArray(round) ? round : [round]), visible, reconnect, load, store].map((c) => ({
    gate: c.gate,
    outcome: c.outcome,
    seed: c.seed ?? null,
    expected: c.expected,
    seen: c.seen,
    settings: c.settings,
    measured: c.measured,
    checks: GATES[c.gate]?.requirement,
    alsoChecks: GATES[c.gate]?.also,
    blocking: GATES[c.gate]?.blocking,
    owner: GATES[c.gate]?.owner,
  }));
  for (const c of cases) {
    const reason = c.outcome === 'Not run' ? `: ${c.seen.replace(/^Not run: /, '')}` : '';
    console.log(`${c.outcome} ${c.gate}${reason}`);
    if (c.outcome !== 'Not run') console.log(`    ${c.seen}`);
  }
  const failed = cases.filter((c) => c.outcome === 'Failed');
  const report = {
    tool: TOOL,
    target: ctx.url,
    startedFromRepository: Boolean(server),
    version,
    healthVersion: health.body?.version ?? null,
    sourceRevision: versionJson?.revision && versionJson.revision !== 'unknown' ? versionJson.revision : revision,
    generatorVersion: health.body?.generatorVersion ?? null,
    testMode: ctx.testMode,
    checkedAt: new Date().toISOString(),
    cases,
    verdict: failed.length ? 'Failed' : 'Passed',
  };
  if (opts.json) {
    writeFileSync(opts.json, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`check-online: report written to ${opts.json}`);
  }
  if (server) await server.stop();
  for (const f of failed) console.log(`check-online: Failed ${f.gate} -> ${f.owner} (${f.checks})`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(`check-online: setup error: ${err.stack ?? err.message}`);
  process.exit(2);
});

