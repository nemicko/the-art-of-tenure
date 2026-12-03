// Helpers of the Quality Control tests of PR #28 (logo, loading screen, start screen).
// verification/pr/run.sh copies this folder into test/qc-pr28/ of a clone, so the
// repository root is two folders up.

import { readFileSync, existsSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';

export const root = new URL('../../', import.meta.url);
export const file = (path) => new URL(path, root);
export const read = (path) => readFileSync(file(path), 'utf8');
export const exists = (path) => existsSync(file(path));

/** Hex (#rgb, #rrggbb, #rrggbbaa) and rgb()/rgba() colours in a text, as { text, r, g, b }. */
export function colours(text) {
  const out = [];
  for (const m of text.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
    let h = m[1];
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    out.push({ text: m[0], r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) });
  }
  for (const m of text.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
    out.push({ text: m[0], r: +m[1], g: +m[2], b: +m[3] });
  }
  return out;
}

/** Hue in degrees, saturation and lightness in 0..1. */
export function hsl({ r, g, b }) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

/** A colour a player would read as red: hue within 20 degrees of red, clearly saturated, neither black nor white. */
export function isRed(c) {
  const { h, s, l } = hsl(c);
  return (h <= 20 || h >= 340) && s >= 0.4 && l >= 0.2 && l <= 0.8;
}

/** CSS colour keywords that are red. */
export const RED_WORDS = /\b(red|darkred|crimson|firebrick|maroon|tomato|orangered|indianred)\b/i;

/**
 * The decompressed table data of a WOFF2 font (W3C WOFF2 §5): enough to look for
 * strings of the name table, which WOFF2 never transforms.
 */
export function woff2Tables(buf) {
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not WOFF2');
  const numTables = buf.readUInt16BE(12);
  const totalCompressed = buf.readUInt32BE(20);
  let p = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const byte = buf[p++];
      v = v * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return v;
    }
    throw new Error('bad UIntBase128');
  };
  for (let i = 0; i < numTables; i++) {
    const flags = buf[p++];
    const tagIndex = flags & 0x3f;
    if (tagIndex === 0x3f) p += 4;
    const version = (flags >> 6) & 3;
    base128(); // origLength
    const transformed = tagIndex === 10 || tagIndex === 11 ? version === 0 : version !== 0;
    if (transformed) base128(); // transformLength
  }
  return brotliDecompressSync(buf.subarray(p, p + totalCompressed));
}

/** Whether a string stands in a font's tables, in ASCII or in UTF-16BE (name table). */
export function fontHasName(tables, name) {
  if (tables.includes(Buffer.from(name, 'latin1'))) return true;
  return tables.includes(Buffer.from([...name].flatMap((c) => [0, c.charCodeAt(0)])));
}

/** The part of index.html from `<section id="<id>"` to its closing `</section>`. */
export function section(html, id) {
  const start = html.indexOf(`<section id="${id}"`);
  if (start < 0) return '';
  return html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
}
