// Gates assets-complete and assets-scale of tenure.rotation_4 (Record QualityGate).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';

const root = new URL('../client/assets/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

/** Decodes an RGBA PNG of 8 bits without interlacing (what the export writes). */
function decodePng(path) {
  const buf = readFileSync(path);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, 'bit depth 8');
  assert.equal(buf[25], 6, 'colour type RGBA');
  assert.equal(buf[28], 0, 'no interlace');
  const parts = [];
  for (let at = 8; at < buf.length; ) {
    const len = buf.readUInt32BE(at);
    if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * 4;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      let v = line[x];
      if (type === 1) v += a;
      else if (type === 2) v += b;
      else if (type === 3) v += (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return { width, height, px };
}

/** The highest count of rows holding an opaque pixel in one frame of the strip. */
function opaqueHeight(key) {
  const def = manifest.textures[key].flat;
  const [fw, fh] = def.frame;
  const { px, width } = decodePng(new URL(`textures/${manifest.textures[key].file}`, root));
  let best = 0;
  for (let f = 0; f < def.frames; f++) {
    let top = fh;
    let bottom = -1;
    for (let y = 0; y < fh; y++) {
      for (let x = f * fw; x < (f + 1) * fw; x++) {
        if (px[(y * width + x) * 4 + 3] > 0) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    best = Math.max(best, bottom - top + 1);
  }
  return best;
}

test('assets-complete: every manifest key has a file with the size frame width x frames by frame height', () => {
  for (const [key, def] of Object.entries(manifest.textures)) {
    assert.ok(def.file, `${key} has no file`);
    const { width, height } = decodePng(new URL(`textures/${def.file}`, root));
    const [fw, fh] = def.flat.frame;
    assert.equal(height, fh, `${key} height`);
    assert.equal(width, fw * def.flat.frames, `${key} width`);
  }
});

test('assets-scale: figures fill their frame (24 of 32 px, slide-bot 36 of 48, Server 48 of 64)', () => {
  for (const key of ['player', 'ally-1', 'ally-2', 'ally-3', 'grunt', 'drone']) assert.ok(opaqueHeight(key) >= 24, `${key} is ${opaqueHeight(key)} px high`);
  assert.ok(opaqueHeight('slide-bot') >= 36, `slide-bot is ${opaqueHeight('slide-bot')} px high`);
  assert.ok(opaqueHeight('server') >= 48, `server is ${opaqueHeight('server')} px high`);
});
