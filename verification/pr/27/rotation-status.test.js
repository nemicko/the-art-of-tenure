// QC acceptance tests of PR #27: scripts/rotation-status.js as a black box on crafted intents.
// Requirements: tenure.rotation_4 AUTO-OVERSIGHT, BRANCH-NAME, HANDOFF-ROWS, GIVE-ON-DONE, ASK-EARLY,
// RECEIVE-CHECKED, WAIT-WITHOUT-GUESSING, DECISION-FIRST, Process RoleSwitch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocks, fixture, ids, run } from './helpers.js';

// ---- fixture intents -------------------------------------------------------------------------
const ROLES = 'enum(Assets "Development · Assets", Online "Development · Online", QualityControl "Quality Control", Deployment, Management)';
const row = (id, fields) => [`- **${id}** — text`, ...Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `  - ${k}: ${v}`)].join('\n');
const wp = (id, role, status, extra = {}) => row(id, { role, gates: 'g', area: '"server/**, this file"', done: '"d"', status, ...extra });
const ho = (id, giver, receiver, from, forPackage, status, extra = {}) =>
  row(id, { giver, receiver, from_package: from === undefined ? undefined : `"${from}"`, gives: '"g"', for_package: forPackage, ready_when: '"r"', status, ...extra });
const dec = (id, status) => row(id, { owner: '"o"', by: '"b"', recommendation: '"r"', status });
const rec = (name, schema, rows) => `## Record: ${name}\n\n### Summary\n\nx\n\n### Schema\n\n\`\`\`schema\n${schema}\n\`\`\`\n\n### Rows\n\n${rows.join('\n')}\n\n`;
const WP_SCHEMA = `id: string required unique key\nrole: ${ROLES} required\ngates: string required\ndepends: string\narea: string required\ndone: string required\nstatus: enum(Open, InProgress, Done, Blocked) required`;
const HO_SCHEMA = `id: string required unique key\ngiver: ${ROLES} required\nreceiver: ${ROLES} required\nfrom_package: string required\ngives: string required\nfor_package: string required\nready_when: string required\nstatus: enum(Waiting, Requested, Ready, Received) required`;
const DEC_SCHEMA = 'id: string required unique key\nowner: string required\nby: string required\nrecommendation: string required\nstatus: enum(open, decided) required';
const intent = ({ packages = [], handoffs = [], decisions = [dec('M1', 'decided')], before = '' }) =>
  `---\naim: tenure.rotation_9\nkind: intent\n---\n\n# Fixture\n\n## Summary\n\nx\n\n## Requirements\n\n- **X** — y\n\n${before}` +
  rec('WorkPackage', WP_SCHEMA, packages) + rec('Handoff', HO_SCHEMA, handoffs) + rec('Decision', DEC_SCHEMA, decisions);

/** Runs the script on a fixture intent; returns { code, stdout, stderr, b: blocks }. */
function check(text, args = ['--check'], extraFiles = {}) {
  const f = fixture({ 'intent.aim': text, ...extraFiles });
  const r = run(['--file', f['intent.aim'], ...args.map((a) => (a in f ? f[a] : a))]);
  return { ...r, b: blocks(r.stdout), f };
}
const errorsOf = (r) => (r.b['Errors in the records'] ?? []).filter((e) => e !== 'none').join('\n');

const CLEAN = intent({
  packages: [wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })],
  handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Waiting')],
});

// ---- exit codes and the five error classes of AUTO-OVERSIGHT (a) --------------------------------
test('[AUTO-OVERSIGHT] --check on clean records exits 0 and reports no error', () => {
  const r = check(CLEAN);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.b['Errors in the records'].count, 0);
});

test('[AUTO-OVERSIGHT] an unknown id in depends is an error: --check exits 1, --report exits 0', () => {
  const text = intent({ packages: [wp('O1', 'Online', 'Open', { depends: 'Z9' })] });
  const c = check(text);
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /O1.*"Z9"/);
  const r = check(text, ['--report']);
  assert.equal(r.code, 0);
  assert.match(errorsOf(r), /"Z9"/);
});

test('[AUTO-OVERSIGHT] an unknown id in a Handoff row (for_package, from_package) is an error', () => {
  const c = check(intent({ packages: [wp('O1', 'Online', 'Open')], handoffs: [ho('H1', 'Assets', 'Online', 'A7', 'O1', 'Waiting'), ho('H2', 'Assets', 'Online', 'O1', 'X5', 'Waiting')] }));
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /H1.*"A7"/);
  assert.match(errorsOf(c), /H2.*"X5"/);
});

test('[AUTO-OVERSIGHT] a dependency loop is an error, also through three packages', () => {
  const c = check(intent({ packages: [wp('O1', 'Online', 'Open', { depends: 'O3' }), wp('O2', 'Online', 'Open', { depends: 'O1' }), wp('O3', 'Online', 'Open', { depends: 'O2' })] }));
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /Dependency loop: .*O1.*O2.*O3|Dependency loop: .*O3.*O2.*O1|Dependency loop/);
  assert.match(errorsOf(c), /loop/);
});

test('[HANDOFF-ROWS] a depends that crosses roles without a Handoff row is an error; inside one role it is not', () => {
  const cross = check(intent({ packages: [wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })] }));
  assert.equal(cross.code, 1);
  assert.match(errorsOf(cross), /O1.*A1/);
  const inside = check(intent({ packages: [wp('O1', 'Online', 'Open'), wp('O2', 'Online', 'Open', { depends: 'O1' })] }));
  assert.equal(inside.code, 0, inside.stdout);
});

test('[HANDOFF-ROWS] a depends on a decision of Management needs a row from "decision Mx"', () => {
  const without = check(intent({ packages: [wp('Q4', 'QualityControl', 'Open', { depends: 'M1' })] }));
  assert.equal(without.code, 1);
  assert.match(errorsOf(without), /Q4.*decision M1/);
  const withRow = check(intent({ packages: [wp('Q4', 'QualityControl', 'Open', { depends: 'M1' })], handoffs: [ho('H1', 'Management', 'QualityControl', 'decision M1', 'Q4', 'Ready')] }));
  assert.equal(withRow.code, 0, withRow.stdout);
});

test('[GIVE-ON-DONE] a package set to Done while a row it gives is below Ready is an error', () => {
  for (const status of ['Waiting', 'Requested']) {
    const c = check(intent({ packages: [wp('A1', 'Assets', 'Done'), wp('O1', 'Online', 'Open', { depends: 'A1' })], handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', status)] }));
    assert.equal(c.code, 1, status);
    assert.match(errorsOf(c), new RegExp(`H1.*${status}`));
  }
  for (const status of ['Ready', 'Received']) {
    const c = check(intent({ packages: [wp('A1', 'Assets', 'Done'), wp('O1', 'Online', 'Open', { depends: 'A1' })], handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', status)] }));
    assert.equal(c.code, 0, `${status}: ${c.stdout}`);
  }
});

test('[GIVE-ON-DONE] a decided decision whose row is still Waiting is an error ("Rows for Management decisions start at Ready")', () => {
  const c = check(intent({ packages: [wp('Q4', 'QualityControl', 'Open', { depends: 'M1' })], handoffs: [ho('H1', 'Management', 'QualityControl', 'decision M1', 'Q4', 'Waiting')] }));
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /H1/);
});

test('[AUTO-OVERSIGHT] a Handoff row whose giver package belongs to another role is an error', () => {
  const c = check(intent({ packages: [wp('E3', 'Deployment', 'Open'), wp('O5', 'Online', 'Open', { depends: 'E3' })], handoffs: [ho('H6', 'QualityControl', 'Online', 'E3', 'O5', 'Waiting')] }));
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /H6.*giver.*QualityControl.*E3.*Deployment/);
});

// ---- the to-do lists of AUTO-OVERSIGHT (b) and RoleSwitch -------------------------------------
test('[ASK-EARLY] a Waiting row of a package that is not Done is listed to request now, naming the receiver', () => {
  const c = check(CLEAN);
  assert.deepEqual(ids(c.b['To request now']), ['H1']);
  assert.match(c.b['To request now'][0], /Development · Assets → Development · Online · for O1/);
});

test('[RECEIVE-CHECKED] a Ready row is listed to receive with its ready_when check; Received rows are not', () => {
  const pk = [wp('A1', 'Assets', 'Done'), wp('O1', 'Online', 'Open', { depends: 'A1' })];
  const ready = check(intent({ packages: pk, handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Ready', { ready_when: '"npm test passes"' })] }));
  assert.deepEqual(ids(ready.b['To receive and check']), ['H1']);
  assert.match(ready.b['To receive and check'][0], /npm test passes/);
  const received = check(intent({ packages: pk, handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Received')] }));
  assert.deepEqual(ids(received.b['To receive and check']), []);
  assert.deepEqual(ids(received.b['To request now']), []);
});

test('[WAIT-WITHOUT-GUESSING] a package whose depends row is not Received/Ready stays blocked; it is listed to unblock only once every row is Ready or Received', () => {
  const pk = [wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Blocked', { depends: 'A1' })];
  for (const status of ['Waiting', 'Requested']) {
    const c = check(intent({ packages: pk, handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', status)] }));
    assert.equal((c.b['Can be unblocked'] ?? []).filter((i) => i.startsWith('O1')).length, 0, status);
  }
  const requested = check(intent({ packages: pk, handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Requested')] }));
  assert.deepEqual(ids(requested.b['Waiting for a giver']), ['H1']);
  const pkDone = [wp('A1', 'Assets', 'Done'), wp('O1', 'Online', 'Blocked', { depends: 'A1' })];
  for (const status of ['Ready', 'Received']) {
    const c = check(intent({ packages: pkDone, handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', status)] }));
    assert.ok(c.b['Can be unblocked'].some((i) => i.startsWith('O1')), `${status}: ${c.stdout}`);
  }
});

test('[WAIT-WITHOUT-GUESSING] a Blocked package with two rows is not unblocked while one of them is still Waiting', () => {
  const c = check(intent({
    packages: [wp('A1', 'Assets', 'Done'), wp('E3', 'Deployment', 'Open'), wp('O6', 'Online', 'Blocked', { depends: 'A1, E3' })],
    handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O6', 'Ready'), ho('H2', 'Deployment', 'Online', 'E3', 'O6', 'Waiting')],
  }));
  assert.equal(c.code, 0, c.stdout);
  assert.equal(c.b['Can be unblocked'].filter((i) => i.startsWith('O6')).length, 0);
});

test('[DECISION-FIRST] a package that depends on an open decision gets no unblock while the decision is open', () => {
  const c = check(intent({
    packages: [wp('O4', 'Online', 'Blocked', { depends: 'M5' })],
    decisions: [dec('M5', 'open')],
    handoffs: [ho('H3', 'Management', 'Online', 'decision M5', 'O4', 'Waiting')],
  }));
  assert.equal(c.code, 0, c.stdout);
  assert.equal(c.b['Can be unblocked'].filter((i) => i.startsWith('O4')).length, 0);
  assert.deepEqual(ids(c.b['To request now']), ['H3']);
});

// ---- BRANCH-NAME and the area ----------------------------------------------------------------
test('[BRANCH-NAME] the three examples of the requirement name their package', () => {
  const text = intent({ packages: [wp('O3', 'Online', 'Open'), wp('Q2', 'QualityControl', 'Open'), wp('M2', 'Management', 'Open')] });
  for (const [branch, id] of [['development/O3-online-gates', 'O3'], ['quality/Q2-smoke-script', 'Q2'], ['management/M2-remove-iso', 'M2']]) {
    const c = check(text, ['--check', '--branch', branch, '--files', 'changed.txt'], { 'changed.txt': 'server/x.js\n' });
    assert.equal(c.code, 0, c.stdout);
    assert.match(c.b['Pull request'].join('\n'), new RegExp(`Package ${id} `), branch);
  }
});

test('[BRANCH-NAME] a branch without a package id is reported, never refused (exit 0)', () => {
  const c = check(CLEAN, ['--check', '--branch', 'management/takeover-process', '--files', 'changed.txt'], { 'changed.txt': 'README.md\n' });
  assert.equal(c.code, 0);
  assert.match(c.b['Pull request'].join('\n'), /has no package id/);
});

test('[AUTO-OVERSIGHT] files outside the area are listed without failing; shared files are named', () => {
  const c = check(CLEAN, ['--check', '--branch', 'development/O1-x', '--files', 'changed.txt'], { 'changed.txt': 'server/a.js\r\nclient/src/round.js\r\n\r\nshared/sim.js\r\n' });
  assert.equal(c.code, 0, c.stdout);
  const pr = c.b['Pull request'].join('\n');
  assert.match(pr, /Outside the area of O1 \(2\)/);
  assert.match(pr, /Shared files among them: `client\/src\/round.js`, `shared\/sim.js`/);
  assert.doesNotMatch(pr, /server\/a\.js/);
});

test('[AUTO-OVERSIGHT] the area value "this file" covers the intent file itself', () => {
  // M1 and M3 of tenure.rotation_4 have the area "this file": a change to the intent is inside it.
  const c = check(intent({ packages: [wp('M3', 'Management', 'Open', { area: '"this file, README.md"' })] }), ['--check', '--branch', 'management/M3-close', '--files', 'changed.txt'], {
    'changed.txt': 'README.md\nintent.aim\n',
  });
  assert.equal(c.code, 0);
  assert.match(c.b['Pull request'].join('\n'), /Every changed file is inside the area/, c.b['Pull request'].join('\n'));
});

// ---- robustness: CRLF, schema violations, empty and missing records ---------------------------
test('[AUTO-OVERSIGHT] CRLF line endings give the same report as LF', () => {
  const text = intent({
    packages: [wp('A1', 'Assets', 'Done'), wp('O1', 'Online', 'Blocked', { depends: 'A1, Z9' }), wp('O2', 'Online', 'Open', { depends: 'O1' })],
    handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Ready')],
  });
  const lf = check(text, ['--report']);
  const crlf = check(text.replace(/\n/g, '\r\n'), ['--report']);
  assert.equal(crlf.stdout, lf.stdout);
  assert.match(errorsOf(crlf), /"Z9"/);
  assert.ok(!/\r/.test(crlf.stdout), 'no carriage return leaks into field values');
});

test('[AUTO-OVERSIGHT] a role or status outside the schema enum does not print "undefined"', () => {
  const c = check(intent({
    packages: [wp('A1', 'Design', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })],
    handoffs: [ho('H1', 'Design', 'Online', 'A1', 'O1', 'Waiting'), ho('H2', 'Online', 'Online', 'O1', 'O1', 'Pending')],
  }), ['--report']);
  assert.equal(c.code, 0, c.stderr);
  assert.doesNotMatch(c.stdout, /undefined/, c.stdout);
});

test('[AUTO-OVERSIGHT] a role or status outside the schema enum is reported as an error', { todo: 'AUTO-OVERSIGHT lists five error classes; whether a value outside the schema enum is one ("an unknown id") is for Management to state' }, () => {
  const c = check(intent({ packages: [wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })], handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Pending')] }));
  assert.equal(c.code, 1);
  assert.match(errorsOf(c), /H1/);
});

test('[AUTO-OVERSIGHT] a row without a required field does not print "undefined"', () => {
  const c = check(intent({
    packages: [wp('A1', 'Assets', undefined), row('O1', { gates: 'g', area: '"x"', done: '"d"', status: 'Open', depends: 'A1' })],
    handoffs: [ho('H1', 'Assets', 'Online', undefined, 'O1', 'Waiting')],
  }), ['--report']);
  assert.equal(c.code, 0, c.stderr);
  assert.doesNotMatch(c.stdout, /undefined/, c.stdout);
});

test('[AUTO-OVERSIGHT] empty records give a clean report and exit 0', () => {
  const c = check(intent({ decisions: [] }));
  assert.equal(c.code, 0, c.stderr);
  assert.equal(c.b['Errors in the records'].count, 0);
  assert.equal(c.b['To request now'].count, 0);
});

test('[AUTO-OVERSIGHT] a missing Record makes --check fail and names the record', () => {
  const text = intent({ packages: [wp('O1', 'Online', 'Open')] }).replace(/## Record: Handoff[\s\S]*?(?=## Record: Decision)/, '');
  const c = check(text);
  assert.notEqual(c.code, 0);
  assert.match(c.stdout + c.stderr, /Handoff/);
});

test('[AUTO-OVERSIGHT] --report exits 0 as documented ("always exit 0") and lists a missing Record as an error', () => {
  const text = intent({ packages: [wp('O1', 'Online', 'Open')] }).replace(/## Record: Handoff[\s\S]*?(?=## Record: Decision)/, '');
  const c = check(text, ['--report']);
  assert.equal(c.code, 0, `exit ${c.code}: ${c.stderr.split('\n').slice(0, 3).join(' | ')}`);
  assert.match(errorsOf(c), /Handoff/);
});

test('[AUTO-OVERSIGHT] a record whose name starts like another (Record: HandoffArchive) is not read as Record Handoff', () => {
  const archive = rec('HandoffArchive', HO_SCHEMA, [ho('H9', 'Assets', 'Online', 'A1', 'O1', 'Received')]);
  const c = check(intent({ packages: [wp('A1', 'Assets', 'Open'), wp('O1', 'Online', 'Open', { depends: 'A1' })], handoffs: [ho('H1', 'Assets', 'Online', 'A1', 'O1', 'Waiting')], before: archive }));
  assert.equal(c.code, 0, c.stdout);
  assert.deepEqual(ids(c.b['To request now']), ['H1']);
  assert.doesNotMatch(c.stdout, /H9/);
});

test('[AUTO-OVERSIGHT] a duplicate id of Record WorkPackage (unique key) is reported', { todo: 'not one of the five error classes of AUTO-OVERSIGHT; the second row silently replaces the first' }, () => {
  const c = check(intent({ packages: [wp('O1', 'Online', 'Open'), wp('O1', 'Online', 'Done')] }));
  assert.equal(c.code, 1);
});
