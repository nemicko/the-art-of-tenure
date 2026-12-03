import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

let server;
let base;
let db;

before(async () => {
  db = openDatabase(':memory:');
  server = createApp({ db, version: 'test' }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

const post = (path, body) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('health check', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).version, 'test');
});

test('invalid names are refused', async () => {
  for (const alias of ['', 'a', 'x'.repeat(25), '<b>hi</b>', null]) {
    const res = await post('/api/aliases', { alias });
    assert.equal(res.status, 400, `alias ${JSON.stringify(alias)}`);
    assert.ok((await res.json()).error);
  }
});

test('the scaffold endpoints are gone (O5)', async () => {
  for (const path of ['players', 'players/1', 'levels', 'levels/abc']) {
    assert.equal((await fetch(`${base}/api/${path}`)).status, 404, path);
    assert.equal((await post(`/api/${path}`, { name: 'Somebody', seed: 'abc' })).status, 404, path);
  }
});

test('the room maps are served', async () => {
  const res = await fetch(`${base}/rooms.json`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.rooms.some((r) => r.room === 2 && r.variant === 'a'));
});
