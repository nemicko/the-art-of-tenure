import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SHARED_FILES, analyze, currentRotationFile, outsideArea, packageFromBranch, parseRotation } from '../scripts/rotation-status.js';

// A small intent with every kind of fault, so that each check of the script has a case.
const record = (name, rows) => `## Record: ${name}\n\n### Summary\n\nx\n\n### Rows\n\n${rows}\n\n`;
const row = (id, fields) => `- **${id}** — text\n${Object.entries(fields).map(([k, v]) => `  - ${k}: ${v}`).join('\n')}`;
const wp = (id, role, status, extra = {}) => row(id, { role, gates: 'g', area: '"server/**, test/x.test.js, this file"', done: '"d"', status, ...extra });
const ho = (id, giver, receiver, from, forPackage, status) => row(id, { giver, receiver, from_package: `"${from}"`, gives: '"g"', for_package: forPackage, ready_when: '"r"', status });
const intent = (packages, handoffs, decisions = row('M1', { owner: '"o"', by: '"b"', recommendation: '"r"', status: 'decided' })) =>
  record('WorkPackage', packages.join('\n')) + record('Handoff', handoffs.join('\n')) + record('Decision', decisions);

test('a clean model has no errors', () => {
  const model = parseRotation(intent([wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })], [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Waiting')]));
  assert.deepEqual(analyze(model).errors, []);
});

test('a dependency across roles needs a Handoff row', () => {
  const model = parseRotation(intent([wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })], []));
  assert.match(analyze(model).errors.join('\n'), /O1 .* depends on A1 .* no Handoff row/);
});

test('a dependency inside one role needs no row', () => {
  const model = parseRotation(intent([wp('O1', 'Online', 'Open'), wp('O2', 'Online', 'Open', { depends: 'O1' })], []));
  assert.deepEqual(analyze(model).errors, []);
});

test('a dependency loop and an unknown id are errors', () => {
  const model = parseRotation(intent([wp('O1', 'Online', 'Open', { depends: 'O2' }), wp('O2', 'Online', 'Open', { depends: 'O1, Z9' })], []));
  const errors = analyze(model).errors.join('\n');
  assert.match(errors, /Dependency loop: O1 → O2 → O1|Dependency loop: O2 → O1 → O2/);
  assert.match(errors, /"Z9"/);
});

test('M1 means the decision for a package of another role and the package for Management', () => {
  const packages = [wp('M1', 'Management', 'Open'), wp('Q4', 'QualityControl', 'Open', { depends: 'M1' }), wp('M3', 'Management', 'Open', { depends: 'M1' })];
  const withRow = parseRotation(intent(packages, [ho('H1', 'Management', 'QualityControl', 'decision M1', 'Q4', 'Ready')]));
  assert.deepEqual(analyze(withRow).errors, []);
  const without = parseRotation(intent(packages, []));
  assert.match(analyze(without).errors.join('\n'), /Q4 .* depends on decision M1/);
});

test('a done package whose row is still waiting is an error (GIVE-ON-DONE)', () => {
  const packages = [wp('E3', 'Deployment', 'Done'), wp('O5', 'Online', 'Blocked', { depends: 'E3' })];
  const stale = parseRotation(intent(packages, [ho('H6', 'Deployment', 'Online', 'E3', 'O5', 'Requested')]));
  assert.match(analyze(stale).errors.join('\n'), /H6: E3 is done but the row is still Requested/);
  const fresh = parseRotation(intent(packages, [ho('H6', 'Deployment', 'Online', 'E3', 'O5', 'Ready')]));
  const result = analyze(fresh);
  assert.deepEqual(result.errors, []);
  assert.match(result.receives.join('\n'), /H6/);
  assert.match(result.unblock.join('\n'), /O5: Blocked/);
});

test('a row whose giver or receiver does not match its packages is an error', () => {
  const packages = [wp('E3', 'Deployment', 'Open'), wp('O5', 'Online', 'Open', { depends: 'E3' })];
  const model = parseRotation(intent(packages, [ho('H6', 'QualityControl', 'Assets', 'E3', 'O5', 'Waiting')]));
  const errors = analyze(model).errors.join('\n');
  assert.match(errors, /H6: receiver is Assets, but O5 belongs to Online/);
  assert.match(errors, /H6: giver is QualityControl, but E3 belongs to Deployment/);
});

test('a waiting row is listed to request now, and not once its package is done', () => {
  const rows = [ho('H6', 'Deployment', 'Online', 'E3', 'O5', 'Waiting')];
  const open = parseRotation(intent([wp('E3', 'Deployment', 'Open'), wp('O5', 'Online', 'Open', { depends: 'E3' })], rows));
  assert.match(analyze(open).requests.join('\n'), /H6/);
  const done = parseRotation(intent([wp('E3', 'Deployment', 'Open'), wp('O5', 'Online', 'Done', { depends: 'E3' })], rows));
  assert.deepEqual(analyze(done).requests, []);
});

test('the package is read from the branch name', () => {
  const model = parseRotation(intent([wp('O3', 'Online', 'Open')], []));
  assert.equal(packageFromBranch('development/O3-online-gates', model), 'O3');
  assert.equal(packageFromBranch('development/o3_online', model), 'O3');
  assert.equal(packageFromBranch('quality/day-plan', model), null);
  assert.equal(packageFromBranch('development/O9-unknown', model), null);
});

test('files outside the area of a package, and the shared ones among them', () => {
  const area = 'server/db.js, server/store/**, test/results.test.js, this file';
  const { outside, shared } = outsideArea(['server/db.js', 'server/store/pg.js', 'test/results.test.js', 'client/src/lobby.js', 'shared/tuning.js', 'aim/tenure/tenure.aim'], area);
  assert.deepEqual(outside, ['client/src/lobby.js', 'shared/tuning.js', 'aim/tenure/tenure.aim']);
  assert.deepEqual(shared, ['shared/tuning.js', 'aim/tenure/tenure.aim']);
});

// The real intent of the current rotation must have records that pass the check.
const file = currentRotationFile();
const real = parseRotation(readFileSync(file, 'utf8'));

test('the intent of the current rotation has no errors in its records', () => {
  assert.deepEqual(analyze(real).errors, []);
});

test('SHARED_FILES equals the shared files that FILE-AREAS names', () => {
  const text = readFileSync(file, 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith('- **FILE-AREAS**'));
  assert.ok(line, 'FILE-AREAS is missing');
  const named = [...line.slice(line.indexOf('The shared files are')).matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  assert.deepEqual(SHARED_FILES, named);
});
