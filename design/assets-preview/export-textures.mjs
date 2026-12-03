#!/usr/bin/env node
// Writes the textures of the asset preview into the game.
//
//   node design/assets-preview/export-textures.mjs
//
// Runs export.html?dump=1 in headless Chrome or Edge, reads the PNG strips it renders, writes
// them to client/assets/textures/<key>.png and updates client/assets/manifest.json (file,
// flat.frames, flat.fps, flat.anchor). The iso blocks stay as they are and fileIso stays null:
// the game is 2D only. No npm dependencies. Set CHROME to the browser path if it is not found.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const texturesDir = join(repo, 'client', 'assets', 'textures');
const manifestPath = join(repo, 'client', 'assets', 'manifest.json');

function findBrowser() {
  if (process.env.CHROME) {
    if (existsSync(process.env.CHROME)) return process.env.CHROME;
    throw new Error(`CHROME points to "${process.env.CHROME}", which does not exist.`);
  }
  const env = process.env;
  const candidates = process.platform === 'win32'
    ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((base) => [
        join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join(base, 'Chromium', 'Application', 'chrome.exe'),
      ])
    : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((name) =>
          (env.PATH || '').split(':').filter(Boolean).map((dir) => join(dir, name)));
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('No Chrome, Chromium or Edge found. Set the env var CHROME to the browser path.');
  return found;
}

function dumpPage(browser) {
  const url = `${pathToFileURL(join(here, 'export.html')).href}?dump=1`;
  const profile = mkdtempSync(join(tmpdir(), 'tenure-export-'));
  try {
    return execFileSync(browser, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--allow-file-access-from-files', `--user-data-dir=${profile}`,
      '--virtual-time-budget=10000', '--dump-dom', url,
    ], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
  } finally {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser may still hold it */ }
  }
}

function unescapeHtml(text) {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

function pngSize(buffer) {
  if (buffer.subarray(1, 4).toString() !== 'PNG') throw new Error('not a PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const browser = findBrowser();
const dom = dumpPage(browser);
// the last match: the page's own script source mentions the element too
const match = [...dom.matchAll(/<pre id="dump"[^>]*>([\s\S]*?)<\/pre>/g)].pop();
if (!match) throw new Error('export.html?dump=1 produced no <pre id="dump">. Open the page in a browser and check its console.');
const dump = JSON.parse(unescapeHtml(match[1]));

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
mkdirSync(texturesDir, { recursive: true });

const rows = [];
for (const [key, tex] of Object.entries(dump.textures)) {
  const png = Buffer.from(tex.png.replace(/^data:image\/png;base64,/, ''), 'base64');
  const size = pngSize(png);
  const [w, h] = tex.frame;
  if (size.height !== h || size.width !== w * tex.frames) {
    throw new Error(`${key}: strip is ${size.width} x ${size.height}, expected ${w * tex.frames} x ${h}`);
  }
  let entry = manifest.textures[key];
  let added = false;
  if (!entry) {
    // A key the game does not know yet (ally-1..3): same shape as its base key, iso block copied.
    const figureBase = key.startsWith('ally-') ? manifest.textures[key.replace(/-(tell|walk|shoot|logout)$/, '')] : null;
    const base = figureBase || (tex.kind === 'tile' || /^(cover|coffee|sign|chest)/.test(key) ? manifest.textures.desk : manifest.textures[key.replace(/-\d+$/, '')]) || manifest.textures.ally;
    entry = {
      file: null,
      kind: base.kind,
      description: `${base.description} (${key}, aus den Modellen der Grafik)`,
      flat: structuredClone(base.flat),
      iso: structuredClone(base.iso),
    };
    entry.flat.frame = [...tex.frame];
    if (key.startsWith('server-')) entry.flat.frame = [...tex.frame];
    manifest.textures[key] = entry;
    added = true;
  }
  if (entry.flat.frame[0] !== w || entry.flat.frame[1] !== h) {
    // A deliberate new frame (a taller tile, A9): the manifest follows the export.
    console.log(`  note: ${key}: manifest frame ${entry.flat.frame.join(' x ')} becomes ${w} x ${h}`);
    entry.flat.frame = [w, h];
    if (entry.iso?.frame) entry.iso.frame = [w, h];
  }
  writeFileSync(join(texturesDir, `${key}.png`), png);
  entry.file = `${key}.png`;
  if ('fileIso' in entry) entry.fileIso = null;
  entry.flat.frames = tex.frames;
  entry.flat.fps = tex.fps;
  entry.flat.anchor = tex.anchor;
  rows.push({ key, size: `${size.width} x ${size.height}`, frames: tex.frames, fps: tex.fps, anchor: tex.anchor.join(', '), added, notes: (tex.notes || []).filter((n) => n !== 'fits the frame') });
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Browser: ${browser}`);
console.log(`Wrote ${rows.length} textures to ${texturesDir}`);
for (const r of rows) {
  console.log(`  ${r.key.padEnd(18)} ${r.size.padEnd(10)} ${String(r.frames).padStart(2)} frame(s) @ ${r.fps} fps, anchor [${r.anchor}]${r.added ? '  (new manifest key)' : ''}`);
  for (const note of r.notes) console.log(`      note: ${note}`);
}
const untouched = Object.keys(manifest.textures).filter((key) => !dump.textures[key]);
if (untouched.length) console.log(`Manifest keys without an export (unchanged): ${untouched.join(', ')}`);
if (dump.missing?.length) console.log(`Not exported, no model in the data files: ${dump.missing.join(', ')}`);
console.log(`Updated ${manifestPath}`);
