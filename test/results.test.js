import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { postgresUrl, testPostgres } from './support/postgres.js';
import { GENERATOR_VERSION } from '../shared/levelGenerator.js';
import { checkResult, impostorEnd, resultFromRound } from '../shared/resultRules.js';
import { PLAYER_ID, createRound, step } from '../shared/sim.js';
import { TUNING } from '../shared/tuning.js';

const win = (over = {}) => ({ outcome: 'win', roundSeconds: 200, roomsCleared: 5, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'abc123', generatorVersion: GENERATOR_VERSION, version: 'v1', ...over });
const loss = (over = {}) => ({ outcome: 'loss', lossReason: 'health', roundSeconds: 100, roomsCleared: 2, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'abc123', generatorVersion: GENERATOR_VERSION, version: 'v1', ...over });

const stores = [['SQLite', () => openDatabase(':memory:'), false], ['PostgreSQL', testPostgres, postgresUrl ? false : 'TEST_DATABASE_URL is not set']];
for (const [name, open, skip] of stores) describe(`store ${name}`, { skip }, () => {
  let server;
  let base;
  let db;

  before(async () => {
    db = await open();
    server = createApp({ db, version: 'test' }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    server.close();
    await db.close();
  });

  const post = (path, body) =>
    fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  async function alias(name) {
    const res = await post('/api/aliases', { alias: name });
    assert.equal(res.status, 201);
    return res.json();
  }
  let n = 0;
  const submit = async (a, result, id = `result-${++n}-${Math.random().toString(36).slice(2, 8)}`) =>
    post('/api/results', { id, alias: a.alias, key: a.key, ...result });

  test('an Alias is registered once and its key is returned once, never the hash', async () => {
    const a = await alias('Prof Müller');
    assert.equal(a.alias, 'Prof Müller');
    assert.ok(a.key.length >= 20);
    assert.ok(!JSON.stringify(a).includes('hash'));
    const again = await post('/api/aliases', { alias: 'prof müller' });
    assert.equal(again.status, 409, 'compared without regard to letter case');
    assert.equal((await post('/api/aliases', { alias: 'x' })).status, 400);
    assert.equal((await post('/api/aliases', { alias: '<b>hi</b>' })).status, 400);
  });

  test('a Result needs the right key for its Alias', async () => {
    const a = await alias('Key Test');
    const res = await post('/api/results', { id: 'result-key-1', alias: a.alias, key: 'wrong', ...win() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).check, 'alias-key');
    const unknown = await post('/api/results', { id: 'result-key-2', alias: 'Nobody Here', key: a.key, ...win() });
    assert.equal(unknown.status, 403);
  });

  test('a won and a lost round are stored and shown in the leaderboard, without the id', async () => {
    const a = await alias('Board One');
    const w = await submit(a, win({ roundSeconds: 321.5 }));
    assert.equal(w.status, 201);
    const l = await submit(a, loss());
    assert.equal(l.status, 201);
    const board = await (await fetch(`${base}/api/leaderboard`)).json();
    const mine = board.results.filter((r) => r.alias === 'Board One');
    assert.equal(mine.length, 2);
    for (const r of mine) assert.ok(!('id' in r), 'no id in the leaderboard');
    assert.equal(mine[0].outcome, 'win');
  });

  test('the leaderboard order: wins by time, then losses by rooms then time, then submission', async () => {
    const fresh = await open();
    const app = createApp({ db: fresh, version: 't' }).listen(0);
    await new Promise((r) => app.once('listening', r));
    const url = `http://127.0.0.1:${app.address().port}`;
    const send = (path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const a = await (await send('/api/aliases', { alias: 'Order Test' })).json();
    const put = (id, r) => send('/api/results', { id, alias: a.alias, key: a.key, ...r });
    await put('id-loss-3-slow', loss({ roomsCleared: 3, roundSeconds: 300 }));
    await put('id-win-slow-1', win({ roundSeconds: 500 }));
    await put('id-loss-4-fast', loss({ roomsCleared: 4, roundSeconds: 400 }));
    await put('id-win-fast-1', win({ roundSeconds: 150 }));
    await put('id-loss-3-fast', loss({ roomsCleared: 3, roundSeconds: 100 }));
    await put('id-win-fast-2', win({ roundSeconds: 150 })); // equal to the earlier one: the earlier submission first
    const board = await (await fetch(`${url}/api/leaderboard`)).json();
    const order = board.results.map((r) => `${r.outcome}:${r.outcome === 'win' ? r.roundSeconds : `${r.roomsCleared}/${r.roundSeconds}`}`);
    assert.deepEqual(order, ['win:150', 'win:150', 'win:500', 'loss:4/400', 'loss:3/100', 'loss:3/300']);
    const first = await (await send('/api/results', { id: 'id-win-fast-1', alias: a.alias, key: a.key, ...win({ roundSeconds: 150 }) })).json();
    assert.equal(first.place, 1, 'the place counts from 1');
    app.close();
    await fresh.close();
  });

  test('a Result that fails a check is refused with the name of the check, and nothing is stored', async () => {
    const a = await alias('Check Test');
    const before = (await (await fetch(`${base}/api/leaderboard`)).json()).results.length;
    const cases = [
      ['seed', win({ seed: 'bad seed!' })],
      ['generatorVersion', win({ generatorVersion: GENERATOR_VERSION + 1 })],
      ['version', win({ version: '' })],
      ['winRooms', win({ roomsCleared: 4 })],
      ['winTime', win({ roundSeconds: TUNING.timeLimitSeconds + 1 })],
      ['winHasNoLossReason', win({ lossReason: 'health' })],
      ['lossReason', loss({ lossReason: undefined })],
      ['lossRooms', loss({ roomsCleared: 5 })],
      ['lossTime', loss({ lossReason: 'timeLimit', roundSeconds: 100 })],
      ['lossTimeMax', loss({ lossReason: 'timeLimit', roundSeconds: TUNING.timeLimitSeconds + TUNING.wrongAccusationSeconds })],
      ['impostorEnd', win({ impostorEnd: 'wronglyAccused', genuineAlliesDestroyed: 0 })],
      ['impostorEnd', win({ impostorEnd: 'undetected', genuineAlliesDestroyed: 1 })],
      ['genuineAlliesDestroyed', win({ genuineAlliesDestroyed: 3 })],
      ['roundSeconds', win({ roundSeconds: -1 })],
      ['outcome', { ...win(), outcome: 'draw' }],
    ];
    for (const [check, result] of cases) {
      const res = await submit(a, result);
      assert.equal(res.status, 400, `${check} is refused`);
      assert.equal((await res.json()).check, check);
    }
    const after = (await (await fetch(`${base}/api/leaderboard`)).json()).results.length;
    assert.equal(after, before, 'nothing was stored');
  });

  test('submitting the same Result again stores nothing new; another Alias or other fields are refused', async () => {
    const a = await alias('Once A');
    const b = await alias('Once B');
    const id = 'result-once-0001';
    const first = await submit(a, win(), id);
    assert.equal(first.status, 201);
    const count = () => fetch(`${base}/api/leaderboard`).then((r) => r.json()).then((j) => j.results.length);
    const total = await count();
    const again = await submit(a, win(), id);
    assert.equal(again.status, 200);
    assert.equal(await count(), total);
    assert.equal((await submit(b, win(), id)).status, 409);
    assert.equal((await submit(a, win({ roundSeconds: 199 }), id)).status, 409);
  });

  test('the same Result sent several times at once is stored once', async () => {
    const a = await alias('At Once');
    const answers = await Promise.all(Array.from({ length: 5 }, () => submit(a, win(), 'result-at-once-1')));
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
  });
});

test('the migrations keep the data of a database over a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tenure-'));
  try {
    const path = join(dir, 'a.sqlite');
    const one = openDatabase(path);
    one.registerAlias('Keeper', 'hash');
    one.insertResult({ id: 'keep-0001', alias: 'Keeper', ...win() });
    one.close();
    const two = openDatabase(path);
    assert.equal(two.getAlias('keeper').alias, 'Keeper');
    assert.equal(two.getResult('keep-0001').outcome, 'win');
    two.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('IMPOSTOR-END: exposed beats everything, then wrongly accused, then undetected', () => {
  assert.equal(impostorEnd({ impostorExposed: true, genuineAlliesDestroyed: 2 }), 'exposed');
  assert.equal(impostorEnd({ impostorExposed: false, genuineAlliesDestroyed: 1 }), 'wronglyAccused');
  assert.equal(impostorEnd({ impostorExposed: false, genuineAlliesDestroyed: 0 }), 'undetected');
});

test('a finished round becomes a Result that passes every check', () => {
  const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));
  const opts = { generatorVersion: GENERATOR_VERSION, version: 'v9' };
  // a lost round: the health runs out
  const a = createRound({ roomsData, seed: 'res1' });
  a.roomsCleared = 2;
  a.player.hp = 1;
  a.roomTick = 999;
  const g = a.enemies[0];
  g.x = a.player.x + 0.8; g.y = a.player.y; g.cooldown = 0;
  step(a, { [g.id]: () => ({ fire: true }) });
  const lost = resultFromRound(a, opts);
  assert.deepEqual([lost.outcome, lost.lossReason, lost.roomsCleared], ['loss', 'health', 2]);
  assert.equal(checkResult(lost, opts), null);
  // a won round: the Server is destroyed after a wrong accusation
  const b = createRound({ roomsData, seed: 'res2', roomNumber: 5 });
  b.roomsCleared = 4;
  b.genuineAlliesDestroyed = 1;
  b.penaltySeconds = 60;
  b.server.hp = 0;
  step(b, {});
  const won = resultFromRound(b, opts);
  assert.deepEqual([won.outcome, won.roomsCleared, won.impostorEnd], ['win', 5, 'wronglyAccused']);
  assert.ok(!('lossReason' in won));
  assert.equal(checkResult(won, opts), null);
  assert.ok(won.roundSeconds >= 60, 'the penalty is part of the round time');
});
