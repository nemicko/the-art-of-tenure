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

test('name input registers a player once', async () => {
  const first = await post('/api/players', { name: '  Prof.   Müller ' });
  assert.equal(first.status, 201);
  const player = await first.json();
  assert.equal(player.name, 'Prof. Müller');

  const again = await post('/api/players', { name: 'prof. müller' });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).id, player.id);

  const fetched = await fetch(`${base}/api/players/${player.id}`);
  assert.equal((await fetched.json()).name, 'Prof. Müller');
});

test('invalid names are refused', async () => {
  for (const name of ['', 'a', 'x'.repeat(25), '<b>hi</b>', null]) {
    const res = await post('/api/players', { name });
    assert.equal(res.status, 400, `name ${JSON.stringify(name)}`);
    assert.ok((await res.json()).error);
  }
});

test('level is generated, stored and exported', async () => {
  const created = await post('/api/levels', { seed: 'api-seed' });
  assert.equal(created.status, 201);
  const level = await created.json();
  assert.equal(level.seed, 'api-seed');

  const list = await (await fetch(`${base}/api/levels`)).json();
  assert.ok(list.some((l) => l.seed === 'api-seed'));

  const json = await fetch(`${base}/api/levels/api-seed?format=json`);
  assert.deepEqual(await json.json(), level);

  const xml = await fetch(`${base}/api/levels/api-seed?format=xml&download=1`);
  assert.match(xml.headers.get('content-type'), /application\/xml/);
  assert.match(xml.headers.get('content-disposition'), /level-api-seed-v1\.xml/);
  assert.match(await xml.text(), /<level seed="api-seed"/);
});

test('level without seed gets a random one', async () => {
  const res = await post('/api/levels', {});
  assert.equal(res.status, 201);
  assert.match((await res.json()).seed, /^[a-z0-9]+$/);
});

test('bad seed and bad format are refused', async () => {
  assert.equal((await post('/api/levels', { seed: 'no spaces' })).status, 400);
  assert.equal((await fetch(`${base}/api/levels/ok?format=yaml`)).status, 400);
});

test('the room maps are served', async () => {
  const res = await fetch(`${base}/rooms.json`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.rooms.some((r) => r.room === 2 && r.variant === 'a'));
});
