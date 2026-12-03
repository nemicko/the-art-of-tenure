import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// The manifest of the texture team (client/assets/README.md): every listed
// file exists, is a PNG and fits the frame size stated for its view.
const root = new URL('../client/assets/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

function pngSize(file) {
  const b = readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG', `${file} is not a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

test('the manifest lists textures with a size for both views', () => {
  assert.equal(manifest.version, 1);
  for (const [key, def] of Object.entries(manifest.textures)) {
    for (const view of ['flat']) {
      const cfg = def[view];
      assert.ok(cfg && cfg.frame?.length === 2, `${key}.${view} needs a frame size`);
      assert.ok(cfg.frames >= 1 && cfg.fps >= 0, `${key}.${view} needs frames and fps`);
      assert.ok(cfg.anchor?.length === 2, `${key}.${view} needs an anchor`);
    }
  }
});

test('every delivered texture exists and its size fits the frame', () => {
  for (const [key, def] of Object.entries(manifest.textures)) {
    for (const [view, file] of [['flat', def.file]]) {
      if (!file) continue;
      const path = new URL(`textures/${file}`, root);
      assert.ok(existsSync(path), `${key}: textures/${file} is missing`);
      const { width, height } = pngSize(path);
      const [w, h] = def[view].frame;
      assert.equal(height, h, `${key} (${view}): height ${height}, frame ${h}`);
      assert.equal(width, w * def[view].frames, `${key} (${view}): width ${width}, ${def[view].frames} frames of ${w}`);
    }
  }
});

test('the keys the renderer asks for beyond the base ones are listed in the manifest, so the texture team sees them', () => {
  const keys = Object.keys(manifest.textures);
  for (const base of ['player', 'ally-1', 'ally-2', 'ally-3', 'grunt', 'drone', 'slide-bot']) {
    for (const suffix of ['walk', 'shoot', 'logout']) assert.ok(keys.includes(`${base}-${suffix}`), `${base}-${suffix} missing`);
  }
  for (let room = 1; room <= 5; room++) assert.ok(keys.includes(`cover-${room}`), `cover-${room} missing`);
  for (const k of ['shot-player', 'shot-enemy', 'server', 'desk', 'chest']) assert.ok(keys.includes(k));
  for (const k of ['ally-1-tell', 'ally-2-tell', 'ally-3-tell', 'coffee-machine', 'chest-empty', 'server-damaged']) assert.ok(keys.includes(k), `${k} missing`);
  for (let room = 1; room <= 5; room++) assert.ok(keys.includes(`sign-${room}`), `sign-${room} missing`);
  for (const k of ['health-pack', 'chest-open', 'door-exit-opening', 'fx-impact-wall', 'fx-impact-enemy', 'fx-impact-person', 'fx-flash-red-pen', 'fx-flash-chalk-shotgun', 'fx-flash-citation-gun', 'weapon-beer-bottle', 'cat-idle', 'decor-notes', 'decor-poster', 'decor-graffiti', 'floor-b', 'floor-worn', 'coffee-hit', 'weapon-red-pen-jammed', 'weapon-chalk-shotgun-jammed', 'weapon-citation-gun-jammed', 'server-ring', 'server-call', 'server-hit', 'server-destroyed', 'cat-walk', 'weapon-red-pen', 'shot-ally', 'fx-shot-back', 'fx-impact-wall-ink', 'fx-impact-wall-chalk', 'fx-impact-wall-card']) assert.ok(keys.includes(k), `${k} missing`);
  for (const base of ['player', 'ally-1', 'ally-2', 'ally-3', 'grunt', 'drone', 'slide-bot']) assert.ok(keys.includes(`${base}-hit`), `${base}-hit missing`);
  for (const base of ['grunt', 'drone', 'slide-bot']) assert.ok(keys.includes(`${base}-spawn`), `${base}-spawn missing`);
});

test('the manifest is 2D only: no iso block and no fileIso (FLAT-VIEW)', () => {
  for (const [key, def] of Object.entries(manifest.textures)) {
    assert.equal(def.iso, undefined, `${key} has an iso block`);
    assert.equal(def.fileIso, undefined, `${key} has fileIso`);
  }
});

test('FALLBACK-KEPT: with no texture loaded nothing is drawn by the texture path, so the renderer keeps its shapes', async () => {
  const { assets } = await import('../client/src/assets.js');
  assert.equal(assets.has('player', 'flat'), false);
  assert.equal(assets.draw({}, 'player', 'flat', 0, 0, 1), false);
  assert.equal(assets.frame('player', 'flat'), null);
  assert.equal(assets.tinted('player', 'flat', 0, 'white'), null);
});
