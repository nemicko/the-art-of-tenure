// tenure.online ONLINE-STORE: one image, SQLite by default, PostgreSQL with DATABASE_URL (work package O1).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { copyStore } from '../server/store/copy.js';
import { openStore } from '../server/store/index.js';
import { openPostgres } from '../server/store/postgres.js';
import { openDatabase } from '../server/store/sqlite.js';
import { postgresUrl, testPostgres } from './support/postgres.js';

const skip = postgresUrl ? false : 'TEST_DATABASE_URL is not set';
const result = (id, alias, over = {}) => ({ id, alias, outcome: 'loss', lossReason: 'health', roundSeconds: 100, roomsCleared: 2, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'abc', generatorVersion: 1, version: 'v1', ...over });
const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

/** Starts the real server; returns { base, out, stop }. */
async function startServer(env) {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), 'tenure-store-'));
  const child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, DATABASE_URL: '', PORT: String(port), DB_PATH: join(dir, 'a.sqlite'), ...env },
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/api/config`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    base,
    out: () => out,
    async stop() {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
        await new Promise((r) => child.once('exit', r));
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('SQLite is the default; DATABASE_URL alone switches to PostgreSQL', async () => {
  const s = openStore({ databaseUrl: '', path: ':memory:' });
  assert.equal(s.registerAlias('Default', 'h'), true, 'answers at once: SQLite');
  s.close();
  const p = openStore({ databaseUrl: 'postgres://u:secret@127.0.0.1:1/none', path: ':memory:' });
  assert.equal(p.ready, false);
  await p.close();
});

test('online-store: with a database that is not reached, /api/health answers 503, nothing is stored, and the URL is not logged', async () => {
  const srv = await startServer({ DATABASE_URL: `postgres://u:topsecret@127.0.0.1:${await freePort()}/none` });
  try {
    const health = await fetch(`${srv.base}/api/health`);
    assert.equal(health.status, 503);
    assert.equal((await health.json()).ok, false);
    const alias = await fetch(`${srv.base}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"alias":"Nobody"}' });
    assert.equal(alias.status, 503);
    assert.ok(!/topsecret/.test(srv.out()), 'no secret in the log');
  } finally {
    await srv.stop();
  }
});

test('without DATABASE_URL the server is healthy on SQLite', async () => {
  const srv = await startServer({});
  try {
    assert.equal((await fetch(`${srv.base}/api/health`)).status, 200);
  } finally {
    await srv.stop();
  }
});

test('online-store: the server becomes healthy with PostgreSQL and keeps what it stored over a restart', { skip }, async () => {
  const name = `Store ${Math.random().toString(36).slice(2, 8)}`;
  for (const status of [201, 409]) {
    const srv = await startServer({ DATABASE_URL: postgresUrl });
    try {
      let health = 0;
      for (let i = 0; i < 100 && health !== 200; i++) {
        health = (await fetch(`${srv.base}/api/health`)).status;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(health, 200);
      const res = await fetch(`${srv.base}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: name.toUpperCase() }) });
      assert.equal(res.status, status);
    } finally {
      await srv.stop();
    }
  }
});

test('two servers that start at once migrate once', { skip }, async () => {
  const first = await testPostgres();
  const others = [1, 2, 3].map(() => openPostgres(postgresUrl, { schema: first.schema }));
  await Promise.all(others.map((s) => s.whenReady));
  await Promise.all(others.map((s) => s.close()));
  await first.close();
});

test('online-store: the copy carries 3 Aliases and 5 Results over with the same order and may run again', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tenure-copy-'));
  const path = join(dir, 'a.sqlite');
  const target = await testPostgres();
  try {
    const source = openDatabase(path);
    for (const a of ['Prof Müller', 'prof MÜLLER', 'Zoe']) source.registerAlias(a, `hash-${a}`);
    source.insertResult(result('id-b', 'Zoe'));
    source.insertResult(result('id-a', 'zoe')); // equal to the one before: submission time, then id
    source.insertResult(result('id-c', 'Prof Müller', { outcome: 'win', lossReason: undefined, roundSeconds: 321.123456789, roomsCleared: 5 }));
    source.insertResult(result('id-d', 'prof MÜLLER', { outcome: 'win', lossReason: undefined, roundSeconds: 200, roomsCleared: 5 }));
    source.insertResult(result('id-e', 'Zoe', { roomsCleared: 4 }));
    const order = source.leaderboard(100);
    source.close();
    const raw = new DatabaseSync(path);
    raw.exec("UPDATE results SET submitted_at = '2026-12-01T10:00:00.000Z' WHERE id IN ('id-a', 'id-b')"); // a real tie
    raw.close();
    for (let i = 0; i < 2; i++) assert.deepEqual(await copyStore(path, target), { aliases: 3, results: 5 });
    const again = openDatabase(path);
    const want = again.leaderboard(100).map((r) => ({ ...r }));
    again.close();
    assert.equal(want.length, order.length);
    assert.deepEqual(await target.leaderboard(100), want);
    assert.equal((await target.getAlias('PROF MüLLER')).keyHash, 'hash-Prof Müller');

    // A contradiction changes nothing.
    const other = openDatabase(join(dir, 'b.sqlite'));
    other.registerAlias('New One', 'h');
    other.registerAlias('zoe', 'another-key');
    other.close();
    await assert.rejects(copyStore(join(dir, 'b.sqlite'), target), /another key/);
    assert.equal(await target.getAlias('New One'), null);
  } finally {
    await target.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
