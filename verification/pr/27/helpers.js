// Quality Control helpers for the acceptance tests of PR #27 (not a test file itself).
// They read the AIM records independently of scripts/rotation-status.js, so that the tests
// compare the script against a second reading of the same intent.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const SCRIPT = fileURLToPath(new URL('../../scripts/rotation-status.js', import.meta.url));
export const INTENT = join(ROOT, 'aim/tenure/rotation_4/tenure.rotation_4.aim');
export const WORKFLOW = join(ROOT, '.github/workflows/rotation-check.yml');

export const read = (path) => readFileSync(path, 'utf8');

/** Runs the script with the given arguments; returns { code, stdout, stderr }. */
export function run(args, opts = {}) {
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: opts.cwd ?? ROOT, encoding: 'utf8', env });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A temp directory with the given files ({ name: text }); returns the paths. */
export function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'qc-pr27-'));
  const out = {};
  for (const [name, text] of Object.entries(files)) {
    out[name] = join(dir, name);
    writeFileSync(out[name], text);
  }
  return { dir, ...out };
}

/** The lines of the `## <heading>` section, up to the next `## ` heading (exact heading match). */
export function sectionLines(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end);
}

const unquote = (v) => {
  const t = v.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
};

/** Rows of `## Record: <name>`: [{ id, fields }]. Independent reading of AIM §4.1 rows. */
export function records(text, name) {
  const lines = sectionLines(text, `Record: ${name}`);
  if (!lines) return null;
  const rowsAt = lines.findIndex((l) => l.trim() === '### Rows');
  const rows = [];
  if (rowsAt < 0) return rows;
  let cur = null;
  for (const line of lines.slice(rowsAt + 1)) {
    if (/^### /.test(line)) break;
    const m = /^- \*\*(.+?)\*\*/.exec(line);
    if (m) {
      cur = { id: m[1] };
      rows.push(cur);
      continue;
    }
    const f = /^\s{2,}- ([a-z_]+): (.*)$/.exec(line);
    if (f && cur) cur[f[1]] = unquote(f[2]);
  }
  return rows;
}

/** Enum ids and labels of a schema field: { Assets: 'Development · Assets', Deployment: 'Deployment', ... }. */
export function enumOf(text, record, field) {
  const lines = sectionLines(text, `Record: ${record}`);
  const line = lines.find((l) => l.startsWith(`${field}: enum(`));
  const body = line.slice(line.indexOf('enum(') + 5, line.lastIndexOf(')'));
  const out = {};
  for (const m of body.matchAll(/(\w+)(?:\s+"([^"]+)")?/g)) out[m[1]] = m[2] ?? m[1];
  return out;
}

export const split = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** The `## <title> (n)` blocks of the script's markdown output: { title: [items] }. */
export function blocks(stdout) {
  const out = {};
  let cur = null;
  for (const line of stdout.split(/\r?\n/)) {
    const h = /^## (.+?)(?: \((\d+)\))?$/.exec(line);
    if (h) {
      cur = out[h[1]] = [];
      cur.count = h[2] === undefined ? null : Number(h[2]);
      continue;
    }
    if (cur && line.startsWith('- ')) cur.push(line.slice(2));
  }
  return out;
}

/** Item ids of a block (the first token before " · "), ignoring placeholder lines. */
export const ids = (items) => (items ?? []).filter((i) => i.includes(' · ')).map((i) => i.split(' · ')[0]);

/** Every `.aim` file under aim/ with its `aim:` namespace. */
export function intentFiles(dir = join(ROOT, 'aim')) {
  const out = {};
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) Object.assign(out, intentFiles(p));
    else if (name.endsWith('.aim')) {
      const m = /^---\r?\n[\s\S]*?^aim:\s*(\S+)/m.exec(read(p));
      if (m) out[m[1]] = p;
    }
  }
  return out;
}

/** Whether an AIM address `<intent>#<fragment>` resolves to a heading or a labelled requirement. */
export function resolves(address, files = intentFiles()) {
  const [ns, frag] = address.replace(/^aim:/, '').split('#');
  const file = files[ns];
  if (!file) return `intent ${ns} not found`;
  if (!frag) return true;
  const text = read(file);
  const req = /^Requirements\[([^\]]+)\]$/.exec(frag);
  if (req) {
    const lines = sectionLines(text, 'Requirements') ?? [];
    return lines.some((l) => l.startsWith(`- **${req[1]}**`)) || `label ${req[1]} not in ${ns} Requirements`;
  }
  const facet = /^(\w+):(\w+)$/.exec(frag);
  if (facet) return sectionLines(text, `${facet[1]}: ${facet[2]}`) !== null || `facet ${facet[1]}: ${facet[2]} not in ${ns}`;
  return `fragment form ${frag} not understood`;
}
