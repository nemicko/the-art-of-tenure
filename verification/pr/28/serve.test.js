// QC acceptance tests for PR #28: the game server and the image serve the new
// files of the start screen, the loading screen and the logo with the right types.
// Requirements: View StartScreen Bindings, LOGO, LOADING; the image of tenure.release.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { file, read } from './support.js';

let server;
let base;
let db;

before(async () => {
  const { createApp } = await import(new URL('server/app.js', file('')));
  const { openDatabase } = await import(new URL('server/db.js', file('')));
  db = openDatabase(':memory:');
  server = createApp({ db, version: 'qc-pr28' }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.close();
  db?.close();
});

const ASSETS = [
  ['/', /^text\/html/, 'client/index.html'],
  ['/start.css', /^text\/css/, 'client/start.css'],
  ['/src/startScreen.js', /^(text|application)\/javascript/, 'client/src/startScreen.js'],
  ['/src/main.js', /^(text|application)\/javascript/, 'client/src/main.js'],
  ['/assets/logo/logo.svg', /^image\/svg\+xml/, 'client/assets/logo/logo.svg'],
  ['/assets/logo/mark.svg', /^image\/svg\+xml/, 'client/assets/logo/mark.svg'],
  ['/assets/fonts/barlow-condensed-800-latin.woff2', /^font\/woff2/, 'client/assets/fonts/barlow-condensed-800-latin.woff2'],
  ['/assets/fonts/vt323-latin.woff2', /^font\/woff2/, 'client/assets/fonts/vt323-latin.woff2'],
];

for (const [path, type, source] of ASSETS) {
  test(`GET ${path} -> 200, ${type.source.replace(/\\/g, '')}, the file of the repository`, async () => {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', type);
    const body = Buffer.from(await res.arrayBuffer());
    assert.ok(body.equals(readFileSync(file(source))), `${path} serves ${source}`);
  });
}

test('the asset paths the page and the stylesheet ask for are the ones served (same-origin, relative to /)', async () => {
  const html = read('client/index.html');
  const css = read('client/start.css');
  const urls = new Set([
    ...[...html.matchAll(/\b(?:href|src)="(assets\/[^"]+)"/g)].map((m) => `/${m[1]}`),
    ...[...css.matchAll(/url\('(assets\/[^']+)'\)/g)].map((m) => `/${m[1]}`),
  ]);
  assert.ok(urls.size >= 3);
  for (const u of urls) assert.equal((await fetch(base + u)).status, 200, u);
});

test('the image ships the new files: the Dockerfile copies client/ and .dockerignore does not exclude them', () => {
  const docker = read('Dockerfile');
  assert.match(docker, /^COPY client \.\/client$/m);
  let ignore = '';
  try {
    ignore = read('.dockerignore');
  } catch {
    // no .dockerignore
  }
  for (const line of ignore.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))) {
    for (const p of ['client', 'client/assets', 'client/assets/fonts', 'client/assets/logo', 'client/start.css', 'client/src/startScreen.js', '*.woff2', '*.svg', '*.css']) {
      assert.notEqual(line, p, `.dockerignore excludes ${p}`);
    }
  }
});
