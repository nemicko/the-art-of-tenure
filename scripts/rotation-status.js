#!/usr/bin/env node
// Reads the records of the intent of the current rotation (Record WorkPackage, Record Handoff and
// Record Decision) and tells what is wrong, what must be requested, received or unblocked, and
// which files of a pull request lie outside the area of its work package.
// It is the automatic oversight of `tenure.rotation_4` AUTO-OVERSIGHT and has no dependencies.
//
//   node scripts/rotation-status.js --check                          errors and to-do list, exit 1 on an error
//   node scripts/rotation-status.js --report                         the same, always exit 0 (for the overview issue)
//   node scripts/rotation-status.js --check --branch development/O3-x --files changed.txt
//                                                                    also lists changed files outside the area of O3
//   node scripts/rotation-status.js --file aim/tenure/rotation_5/tenure.rotation_5.aim ...
//
// Without --file the intent is the first rotation link in the README section "Current rotation".

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The shared files of tenure.rotation_4 FILE-AREAS. test/rotationStatus.test.js keeps this list equal to the intent. */
export const SHARED_FILES = ['shared/sim.js', 'shared/tuning.js', 'package.json', 'package-lock.json', 'client/src/round.js', 'aim/**'];

export const ROLE_NAMES = {
  Assets: 'Development · Assets',
  Online: 'Development · Online',
  QualityControl: 'Quality Control',
  Deployment: 'Deployment',
  Management: 'Management',
  GameDesign: 'Game Design',
};

const clean = (v) => v.trim().replace(/^"(.*)"$/s, '$1');

/** The text of `## <heading>` up to the next `## `. */
function section(text, heading) {
  const start = text.indexOf(`## ${heading}`);
  if (start < 0) return null;
  const next = text.indexOf('\n## ', start + 5);
  return text.slice(start, next < 0 ? undefined : next);
}

/** Rows of `## Record: <name>` as an array of { id, ...fields }. */
export function parseRecord(text, name) {
  const sec = section(text, `Record: ${name}`);
  if (!sec) throw new Error(`Record ${name} is missing`);
  const rowsAt = sec.indexOf('### Rows');
  if (rowsAt < 0) throw new Error(`Record ${name} has no Rows`);
  const out = [];
  let row = null;
  for (const line of sec.slice(rowsAt).split(/\r?\n/)) {
    const head = line.match(/^- \*\*([^*]+)\*\*/);
    if (head) {
      row = { id: head[1] };
      out.push(row);
      continue;
    }
    const field = line.match(/^ {2}- (\w+): (.*)$/);
    if (field && row) row[field[1]] = clean(field[2]);
  }
  return out;
}

const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

export function parseRotation(text) {
  const packages = Object.fromEntries(parseRecord(text, 'WorkPackage').map((r) => [r.id, r]));
  const decisions = Object.fromEntries(parseRecord(text, 'Decision').map((r) => [r.id, r]));
  const handoffs = parseRecord(text, 'Handoff');
  return { packages, decisions, handoffs };
}

/** What a token of `depends` or `from_package` points to: a package, a decision, or nothing. */
function resolve(token, model, dependentRole) {
  const asDecision = token.match(/^decision\s+(\S+)$/);
  if (asDecision) return model.decisions[asDecision[1]] ? { kind: 'decision', id: asDecision[1], role: 'Management' } : null;
  // M1 to M3 are ids of a decision and of a package of Management: a package of another role means the decision.
  if (model.decisions[token] && dependentRole !== 'Management') return { kind: 'decision', id: token, role: 'Management' };
  if (model.packages[token]) return { kind: 'package', id: token, role: model.packages[token].role };
  if (model.decisions[token]) return { kind: 'decision', id: token, role: 'Management' };
  return null;
}

const isDone = (target, model) => (target.kind === 'decision' ? model.decisions[target.id].status === 'decided' : model.packages[target.id].status === 'Done');
const tag = (t) => (t.kind === 'decision' ? `decision ${t.id}` : t.id);

export function analyze(model) {
  const errors = [];
  const requests = [];
  const receives = [];
  const unblock = [];
  const waiting = [];
  const { packages, handoffs } = model;

  // depends: known ids, no loops, a Handoff row for every crossing of roles
  const edges = {};
  for (const p of Object.values(packages)) {
    edges[p.id] = [];
    for (const token of list(p.depends)) {
      const target = resolve(token, model, p.role);
      if (!target) {
        errors.push(`${p.id}: \`depends\` names "${token}", which is neither a work package nor a decision.`);
        continue;
      }
      if (target.kind === 'package') edges[p.id].push(target.id);
      if (target.role !== p.role) {
        const row = handoffs.find((h) => h.for_package === p.id && h.receiver === p.role && h.giver === target.role && list(h.from_package).includes(tag(target)));
        if (!row) errors.push(`${p.id} (${ROLE_NAMES[p.role]}) depends on ${tag(target)} (${ROLE_NAMES[target.role]}) but no Handoff row gives it: add a row with giver ${target.role}, receiver ${p.role}, from_package "${tag(target)}" and for_package ${p.id}.`);
      }
    }
  }
  const state = {};
  const visit = (id, trail) => {
    if (state[id] === 2) return;
    if (state[id] === 1) {
      errors.push(`Dependency loop: ${[...trail.slice(trail.indexOf(id)), id].join(' → ')}.`);
      return;
    }
    state[id] = 1;
    for (const next of edges[id] ?? []) visit(next, [...trail, id]);
    state[id] = 2;
  };
  for (const id of Object.keys(packages)) visit(id, []);

  // every Handoff row: ids, roles, and GIVE-ON-DONE
  const todoRows = [];
  for (const h of handoffs) {
    const receiverPackage = packages[h.for_package];
    if (!receiverPackage) {
      errors.push(`${h.id}: for_package "${h.for_package}" is not a work package.`);
      continue;
    }
    if (receiverPackage.role !== h.receiver) errors.push(`${h.id}: receiver is ${h.receiver}, but ${h.for_package} belongs to ${receiverPackage.role}.`);
    const givers = [];
    for (const token of list(h.from_package)) {
      const target = resolve(token, model, h.giver);
      if (!target) {
        errors.push(`${h.id}: from_package "${token}" is neither a work package nor a decision.`);
        continue;
      }
      if (target.role !== h.giver) errors.push(`${h.id}: giver is ${h.giver}, but ${tag(target)} belongs to ${target.role}.`);
      givers.push(target);
    }
    const given = givers.length > 0 && givers.every((g) => isDone(g, model));
    if (given && (h.status === 'Waiting' || h.status === 'Requested')) errors.push(`${h.id}: ${list(h.from_package).join(', ')} is done but the row is still ${h.status}; the giver sets it to Ready in the same pull request (GIVE-ON-DONE).`);
    todoRows.push({ h, receiverPackage });
  }

  for (const { h, receiverPackage } of todoRows) {
    const line = `${h.id} · ${ROLE_NAMES[h.giver]} → ${ROLE_NAMES[h.receiver]} · for ${h.for_package}`;
    if (receiverPackage.status === 'Done') continue;
    if (h.status === 'Waiting') requests.push(`${line}: ${ROLE_NAMES[h.receiver]} opens the request issue now (ASK-EARLY).`);
    if (h.status === 'Requested') waiting.push(`${line}: requested, ${ROLE_NAMES[h.giver]} has not set it to Ready.`);
    if (h.status === 'Ready') receives.push(`${line}: ${ROLE_NAMES[h.receiver]} runs the check "${h.ready_when}" and sets it to Received (RECEIVE-CHECKED).`);
  }

  for (const p of Object.values(packages)) {
    if (p.status !== 'Blocked') continue;
    const rows = handoffs.filter((h) => h.for_package === p.id);
    if (rows.length > 0 && rows.every((h) => h.status === 'Ready' || h.status === 'Received')) unblock.push(`${p.id}: Blocked, but every Handoff row it needs is ${rows.map((h) => `${h.id} ${h.status}`).join(', ')}; it can be Open again.`);
  }

  return { errors, requests, receives, waiting, unblock };
}

/** Role and package of a branch named `<role>/<package id>-<short name>`. */
export function packageFromBranch(branch, model) {
  const rest = branch.split('/').slice(1).join('/');
  const found = rest.match(/^([A-Za-z]\d+)(?=[-_/]|$)/);
  if (!found) return null;
  const id = found[1].toUpperCase();
  return model.packages[id] ? id : null;
}

const globToRegExp = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\u0000')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0000/g, '.*')}$`,
  );

/** Path-like tokens of an `area` value. "GitHub issues and labels" or "this file" are no paths. */
export function areaGlobs(area) {
  return list(area)
    .map((t) => t.replace(/`/g, ''))
    .filter((t) => !/\s/.test(t));
}

export const matchesAny = (file, globs) => globs.some((g) => globToRegExp(g).test(file));

/** Files of a pull request that lie outside the area of its package, and the shared files among them. */
export function outsideArea(files, area) {
  const globs = areaGlobs(area);
  const outside = files.filter((f) => !matchesAny(f, globs));
  return { outside, shared: outside.filter((f) => matchesAny(f, SHARED_FILES)) };
}

function render(model, result, pr) {
  const out = ['# Rotation status', ''];
  const counts = {};
  for (const p of Object.values(model.packages)) counts[p.status] = (counts[p.status] ?? 0) + 1;
  out.push(`Work packages: ${Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(', ')}. Handoff rows: ${model.handoffs.map((h) => `${h.id} ${h.status}`).join(', ')}.`, '');
  const block = (title, items, empty) => {
    out.push(`## ${title} (${items.length})`, '');
    out.push(...(items.length ? items.map((i) => `- ${i}`) : [`- ${empty}`]), '');
  };
  block('Errors in the records', result.errors, 'none');
  block('To request now', result.requests, 'nothing to request');
  block('To receive and check', result.receives, 'nothing to receive');
  block('Waiting for a giver', result.waiting, 'nobody is waiting');
  block('Can be unblocked', result.unblock, 'nothing to unblock');
  if (pr) {
    out.push('## Pull request', '');
    if (!pr.id) out.push(`- The branch "${pr.branch}" has no package id. Name it \`<role>/<package id>-<short name>\` (BRANCH-NAME); Management reviews it by hand.`, '');
    else {
      const p = model.packages[pr.id];
      out.push(`- Package ${pr.id} (${ROLE_NAMES[p.role]}), status ${p.status}.`);
      out.push(pr.outside.length === 0 ? '- Every changed file is inside the area of the package.' : `- Outside the area of ${pr.id} (${pr.outside.length}): ${pr.outside.map((f) => `\`${f}\``).join(', ')}. Management reviews these after the merge.`);
      if (pr.shared.length > 0) out.push(`- Shared files among them: ${pr.shared.map((f) => `\`${f}\``).join(', ')}. FILE-AREAS asks for a small pull request of its own that names the other role.`);
      out.push('');
    }
  }
  return out.join('\n');
}

/** The intent that the README section "Current rotation" links, else the newest rotation_* folder. */
export function currentRotationFile(root = ROOT) {
  const readme = join(root, 'README.md');
  if (existsSync(readme)) {
    const sec = section(readFileSync(readme, 'utf8'), 'Current rotation');
    const link = sec?.match(/\(((?:\.\/)?aim\/tenure\/rotation_\d+\/[^)\s#]+\.aim)/);
    if (link) return join(root, link[1]);
  }
  const dirs = readdirSync(join(root, 'aim/tenure')).filter((d) => /^rotation_\d+$/.test(d)).sort((a, b) => Number(a.slice(9)) - Number(b.slice(9)));
  if (dirs.length === 0) throw new Error('No rotation intent found under aim/tenure');
  const dir = dirs.at(-1);
  return join(root, 'aim/tenure', dir, `tenure.${dir}.aim`);
}

function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      check: { type: 'boolean' },
      report: { type: 'boolean' },
      branch: { type: 'string' },
      files: { type: 'string' },
    },
  });
  const file = values.file ?? currentRotationFile();
  const model = parseRotation(readFileSync(file, 'utf8'));
  const result = analyze(model);
  let pr = null;
  if (values.branch !== undefined) {
    const id = packageFromBranch(values.branch, model);
    const changed = values.files ? readFileSync(values.files, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    pr = { branch: values.branch, id, ...(id ? outsideArea(changed, model.packages[id].area) : { outside: [], shared: [] }) };
  }
  console.log(render(model, result, pr));
  if (pr && process.env.GITHUB_ACTIONS) for (const f of pr.outside) console.error(`::warning file=${f}::Outside the area of ${pr.id}; Management reviews it after the merge.`);
  if (values.check && result.errors.length > 0) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
