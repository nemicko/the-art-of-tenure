// QC acceptance tests for PR #28: the files of the logo, the loading screen and
// the start screen exist, are what they claim to be and carry their licenses.
// Requirements: tenure.gameplay LOGO, LOADING, View StartScreen (Bindings),
// Style ServerRoom (Type, Mark) of the root intent tenure.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { exists, file, fontHasName, read, woff2Tables } from './support.js';

const html = () => read('client/index.html');
const css = () => read('client/start.css');

/** Local URLs that index.html, start.css and the SVGs point to, resolved against their own folder. */
function references() {
  const refs = [];
  const add = (from, url) => {
    if (/^(https?:|data:|#|mailto:|\/api\/)/.test(url) || url === '') return;
    const base = url.startsWith('/') ? file('client/') : file(from);
    refs.push({ from, url, path: new URL(url.replace(/^\//, ''), base) });
  };
  for (const m of html().matchAll(/\b(?:href|src)="([^"]+)"/g)) add('client/index.html', m[1]);
  for (const m of css().matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) add('client/start.css', m[1]);
  for (const svg of ['client/assets/logo/logo.svg', 'client/assets/logo/mark.svg']) {
    const text = read(svg);
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) add(svg, m[1]);
    for (const m of text.matchAll(/\b(?:xlink:)?href="([^"]+)"/g)) add(svg, m[1]);
  }
  return refs;
}

test('View StartScreen Bindings: every bound file exists', () => {
  for (const path of ['client/index.html', 'client/src/startScreen.js', 'client/start.css', 'client/assets/logo/logo.svg']) {
    assert.ok(exists(path), `${path} is bound by View StartScreen but missing`);
  }
  assert.match(html(), /<section id="name-screen"/, 'client/index.html#name-screen is bound but missing');
});

test('every local file that index.html, start.css and the logo SVGs reference exists', () => {
  const refs = references();
  assert.ok(refs.some((r) => /fonts\/.*\.woff2$/.test(r.url)), 'the fonts are referenced');
  assert.ok(refs.some((r) => /logo\/mark\.svg$/.test(r.url)), 'the mark is referenced');
  const missing = refs.filter((r) => {
    try {
      readFileSync(r.path);
      return false;
    } catch {
      return true;
    }
  });
  assert.deepEqual(missing.map((r) => `${r.from} -> ${r.url}`), []);
});

test('the start screen module and the stylesheet are loaded by the page', () => {
  assert.match(html(), /<link rel="stylesheet" href="start\.css"/);
  assert.match(read('client/src/main.js'), /from '\.\/startScreen\.js'/);
});

const FONTS = [
  { woff2: 'client/assets/fonts/barlow-condensed-800-latin.woff2', license: 'client/assets/fonts/OFL-BarlowCondensed.txt', family: 'Barlow Condensed', name: 'Barlow' },
  { woff2: 'client/assets/fonts/vt323-latin.woff2', license: 'client/assets/fonts/OFL-VT323.txt', family: 'VT323', name: 'VT323' },
];

for (const font of FONTS) {
  test(`font ${font.family}: a WOFF2 file of that family with its OFL license beside it`, () => {
    const buf = readFileSync(file(font.woff2));
    assert.equal(buf.toString('latin1', 0, 4), 'wOF2', `${font.woff2} is WOFF2`);
    assert.equal(buf.readUInt32BE(8), buf.length, 'the WOFF2 header length matches the file size');
    const tables = woff2Tables(buf);
    assert.ok(fontHasName(tables, font.name), `the name table of ${font.woff2} names ${font.name}`);

    const license = read(font.license);
    assert.match(license, /SIL OPEN FONT LICENSE Version 1\.1/, 'full OFL 1.1 text');
    assert.match(license, /^Copyright .*\b/m, 'the copyright line of the font');
    assert.ok(license.includes(font.name), `the license names ${font.name}`);
    assert.match(license, /Reserved Font Name|PERMISSION & CONDITIONS/, 'the license conditions are included');
  });
}

test('every font file in client/assets/fonts has a license file and is used', () => {
  const names = readdirSync(file('client/assets/fonts/'));
  const woff2 = names.filter((n) => n.endsWith('.woff2'));
  assert.equal(woff2.length, FONTS.length, `only the two fonts of the PR: ${woff2.join(', ')}`);
  for (const n of woff2) assert.ok(css().includes(`assets/fonts/${n}`), `start.css declares ${n}`);
  assert.equal(names.filter((n) => /^OFL-.*\.txt$/.test(n)).length, FONTS.length);
});

test('start.css declares the two faces of Style ServerRoom Type with the families the page uses', () => {
  const faces = [...css().matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1]);
  assert.equal(faces.length, 2);
  assert.ok(faces.some((f) => /font-family:\s*'Barlow Condensed'/.test(f) && /font-weight:\s*800/.test(f)), 'title: heavy condensed sans serif');
  assert.ok(faces.some((f) => /font-family:\s*'VT323'/.test(f)), 'label: pixel monospace');
});

for (const svg of ['client/assets/logo/logo.svg', 'client/assets/logo/mark.svg']) {
  test(`${svg} is well-formed SVG with no script, event handler or external reference`, () => {
    const text = read(svg);
    assert.match(text, /^\s*<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, 'root element svg with its namespace');
    assert.match(text, /\bviewBox="[\d.\s-]+"/);
    assert.match(text, /<\/svg>\s*$/);
    // Tag balance: every element that opens is closed (a light XML well-formedness check).
    const body = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<style>[\s\S]*?<\/style>/g, '<style></style>');
    const stack = [];
    for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g)) {
      const [, close, name, , self] = m;
      if (self) continue;
      if (close) assert.equal(stack.pop(), name, `${svg}: </${name}> closes the open element`);
      else stack.push(name);
    }
    assert.deepEqual(stack, [], `${svg}: every element is closed`);
    assert.doesNotMatch(text, /<script\b/i);
    assert.doesNotMatch(text, /\son[a-z]+\s*=/i, 'no event handler attribute');
    assert.doesNotMatch(text, /<foreignObject\b/i);
    assert.doesNotMatch(text, /(href|url\()\s*=?\s*["']?(https?:|\/\/|javascript:)/i, 'no external or javascript: reference');
    assert.match(text, /<title>The Art of Tenure<\/title>/, 'the SVG names the game');
  });
}

test('the browser icon is the mark (Style ServerRoom Mark)', () => {
  assert.match(html(), /<link rel="icon" type="image\/svg\+xml" href="assets\/logo\/mark\.svg"/);
});

test('design/logo/banner.png is a 2560 x 800 PNG (1280 x 400 at 2x, as design/README.md states)', () => {
  const buf = readFileSync(file('design/logo/banner.png'));
  assert.equal(buf.toString('latin1', 1, 4), 'PNG');
  assert.equal(buf.readUInt32BE(16), 2560);
  assert.equal(buf.readUInt32BE(20), 800);
  assert.match(read('README.md'), /src="design\/logo\/banner\.png"/);
});

test('View StartScreen Display: the backdrop is drawn from the game textures (every sprite key it draws has a texture file)', () => {
  const code = read('client/src/startScreen.js');
  const manifest = JSON.parse(read('client/assets/manifest.json'));
  const keys = new Set([
    ...[...code.matchAll(/sprite\(ctx,\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...code.matchAll(/assets\.draw\(ctx,\s*'([^']+)'/g)].map((m) => m[1]),
    ...[...code.matchAll(/\['(ally-\d)'/g)].map((m) => m[1]),
    ...[...code.matchAll(/r < 2 \? '([^']+)' : '([^']+)'/g)].flatMap((m) => [m[1], m[2]]),
  ]);
  for (const k of ['server', 'drone', 'grunt', 'player', 'ally-1', 'ally-2', 'ally-3']) {
    assert.ok(keys.has(k), `the backdrop draws ${k} (Server, patrolling machines and the faculty)`);
  }
  for (const k of keys) {
    const t = manifest.textures[k];
    assert.ok(t?.flat, `manifest has a flat texture for "${k}"`);
    assert.ok(t.file && exists(`client/assets/textures/${t.file}`), `client/assets/textures/${t.file} exists for "${k}"`);
  }
});

test('the elements the loading screen script looks up are in the loading screen', () => {
  const code = read('client/src/startScreen.js');
  const boot = html().slice(html().indexOf('<section id="boot-screen"'), html().indexOf('</section>', html().indexOf('<section id="boot-screen"')));
  for (const m of code.matchAll(/root\.querySelector\('\.([\w-]+)'\)/g)) {
    assert.ok(boot.includes(`class="${m[1]}"`) || new RegExp(`class="[^"]*\\b${m[1]}\\b`).test(boot), `#boot-screen has .${m[1]}`);
  }
});
