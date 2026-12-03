// QC acceptance tests of PR #27: the real intent tenure.rotation_4, README "Current rotation" and
// AGENTS.md rule 10, read independently and compared with the output of scripts/rotation-status.js.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { INTENT, ROOT, blocks, enumOf, fixture, ids, intentFiles, read, records, resolves, run, sectionLines, split } from './helpers.js';

const text = read(INTENT);
const packages = records(text, 'WorkPackage');
const handoffs = records(text, 'Handoff');
const decisions = records(text, 'Decision');
const pkg = Object.fromEntries(packages.map((p) => [p.id, p]));
const dec = Object.fromEntries(decisions.map((d) => [d.id, d]));
const roleNames = enumOf(text, 'WorkPackage', 'role');
const report = run(['--report']);
const out = blocks(report.stdout);

test('[AUTO-OVERSIGHT] without --file the script reads the intent that README "Current rotation" links', () => {
  const viaReadme = run(['--report']);
  const viaFile = run(['--report', '--file', INTENT]);
  assert.equal(viaReadme.code, 0, viaReadme.stderr);
  assert.equal(viaReadme.stdout, viaFile.stdout);
  const sec = sectionLines(read(join(ROOT, 'README.md')), 'Current rotation');
  assert.ok(sec, 'README has a section "Current rotation"');
  assert.match(sec.join('\n'), /\(aim\/tenure\/rotation_4\/tenure\.rotation_4\.aim\)/);
});

test('[AUTO-OVERSIGHT] `node scripts/rotation-status.js --check` (as the README says) exits 0 on the records of the PR', () => {
  const c = run(['--check']);
  assert.equal(c.code, 0, c.stdout);
  assert.equal(out['Errors in the records'].count, 0);
});

test('[AUTO-OVERSIGHT] the summary line counts the packages by status and lists every Handoff row as in the records', () => {
  const counts = {};
  for (const p of packages) counts[p.status] = (counts[p.status] ?? 0) + 1;
  const line = report.stdout.split('\n').find((l) => l.startsWith('Work packages:'));
  const shown = Object.fromEntries([...line.split('Handoff rows:')[0].matchAll(/(\d+) (\w+)[,.]/g)].map((m) => [m[2], Number(m[1])]));
  assert.deepEqual(shown, counts);
  assert.match(line, new RegExp(`Handoff rows: ${handoffs.map((h) => `${h.id} ${h.status}`).join(', ')}\\.`));
});

test('[HANDOFF-ROWS] every row of Record Handoff has every required field of its schema and enum values', () => {
  const giver = enumOf(text, 'Handoff', 'giver');
  const status = enumOf(text, 'Handoff', 'status');
  for (const h of handoffs) {
    for (const f of ['giver', 'receiver', 'from_package', 'gives', 'for_package', 'ready_when', 'status']) assert.ok(h[f], `${h.id} has ${f}`);
    assert.ok(h.giver in giver && h.receiver in giver, `${h.id} roles in enum`);
    assert.ok(h.status in status, `${h.id} status in enum`);
    assert.equal(pkg[h.for_package]?.role, h.receiver, `${h.id}: for_package ${h.for_package} belongs to the receiver`);
  }
  for (const p of packages) assert.ok(p.role in roleNames && p.status && p.area && p.done && p.gates, `${p.id} complete`);
});

test('[HANDOFF-ROWS] every depends that crosses roles has its row (independent reading); none is missing in the script either', () => {
  const missing = [];
  for (const p of packages) {
    for (const t of split(p.depends)) {
      const isDecision = dec[t] && p.role !== 'Management';
      const role = isDecision ? 'Management' : pkg[t]?.role;
      assert.ok(role, `${p.id} depends on known id ${t}`);
      if (role === p.role) continue;
      const tag = isDecision ? `decision ${t}` : t;
      if (!handoffs.some((h) => h.for_package === p.id && h.giver === role && split(h.from_package).includes(tag))) missing.push(`${p.id}→${tag}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('[GIVE-ON-DONE] no row is below Ready while everything it is from is Done or decided (independent reading)', () => {
  for (const h of handoffs) {
    const from = split(h.from_package).map((t) => (t.startsWith('decision ') ? dec[t.slice(9)]?.status === 'decided' : pkg[t]?.status === 'Done'));
    if (from.length && from.every(Boolean)) assert.ok(['Ready', 'Received'].includes(h.status), `${h.id} is ${h.status}`);
  }
});

test('[ASK-EARLY] "To request now" lists exactly the Waiting rows of packages that are not Done, with the roles of the schema', () => {
  const expected = handoffs.filter((h) => h.status === 'Waiting' && pkg[h.for_package].status !== 'Done');
  assert.deepEqual(ids(out['To request now']), expected.map((h) => h.id));
  for (const h of expected) {
    const item = out['To request now'].find((i) => i.startsWith(`${h.id} · `));
    assert.ok(item.startsWith(`${h.id} · ${roleNames[h.giver]} → ${roleNames[h.receiver]} · for ${h.for_package}:`), item);
  }
});

test('[RECEIVE-CHECKED] "To receive and check" lists exactly the Ready rows with their ready_when; "Waiting for a giver" the Requested rows', () => {
  const ready = handoffs.filter((h) => h.status === 'Ready' && pkg[h.for_package].status !== 'Done');
  assert.deepEqual(ids(out['To receive and check']), ready.map((h) => h.id));
  for (const h of ready) assert.ok(out['To receive and check'].some((i) => i.startsWith(`${h.id} · `) && i.includes(h.ready_when)), h.id);
  assert.deepEqual(ids(out['Waiting for a giver']), handoffs.filter((h) => h.status === 'Requested' && pkg[h.for_package].status !== 'Done').map((h) => h.id));
});

test('[ROLE-SWITCH] for every role, the rows it must request and receive appear in the report (one line per row)', () => {
  for (const role of Object.keys(roleNames)) {
    const mine = handoffs.filter((h) => h.receiver === role && pkg[h.for_package].status !== 'Done');
    const toAct = mine.filter((h) => h.status === 'Waiting' || h.status === 'Ready').map((h) => h.id);
    const listed = [...ids(out['To request now']), ...ids(out['To receive and check'])].filter((id) => handoffs.find((h) => h.id === id).receiver === role);
    assert.deepEqual(listed.sort(), toAct.sort(), role);
  }
});

test('[WAIT-WITHOUT-GUESSING] Blocked packages: listed to unblock exactly when every row for them is Ready or Received', () => {
  const expected = packages.filter((p) => p.status === 'Blocked').filter((p) => {
    const rows = handoffs.filter((h) => h.for_package === p.id);
    return rows.length > 0 && rows.every((h) => ['Ready', 'Received'].includes(h.status));
  });
  const listed = (out['Can be unblocked'] ?? []).filter((i) => /^[A-Z]\d+:/.test(i)).map((i) => i.split(':')[0]);
  assert.deepEqual(listed, expected.map((p) => p.id));
});

test('[BRANCH-NAME] the example of AGENTS.md rule 10, development/O3-online-gates, is read as package O3 of the real records', () => {
  const f = fixture({ 'changed.txt': 'server/lobby.js\ntest/net.test.js\n' });
  const c = run(['--check', '--branch', 'development/O3-online-gates', '--files', f['changed.txt']]);
  assert.equal(c.code, 0);
  assert.match(c.stdout, /Package O3 \(Development · Online\), status Open\./);
  assert.match(c.stdout, /Every changed file is inside the area/);
});

// ---- addresses, README and AGENTS.md -----------------------------------------------------------
const files = intentFiles();

test('[TAKEOVER-START] every aim: link in tenure.rotation_4 resolves to a heading or a requirement label', () => {
  const links = [...text.matchAll(/\]\((aim:[^)\s]+)\)/g)].map((m) => m[1]);
  assert.ok(links.some((l) => l.endsWith('[TAKEOVER-START]')) && links.some((l) => l.endsWith('[LEAVE-READY]')));
  const broken = links.map((l) => [l, resolves(l, files)]).filter(([, r]) => r !== true);
  assert.deepEqual(broken, []);
});

test('[TAKEOVER-START] the addresses named in README "Current rotation" and AGENTS.md rule 10 resolve', () => {
  const readme = sectionLines(read(join(ROOT, 'README.md')), 'Current rotation').join('\n');
  const agents = read(join(ROOT, 'AGENTS.md')).split('\n').find((l) => l.startsWith('10. '));
  assert.ok(agents, 'AGENTS.md has rule 10');
  const addrs = [...`${readme}\n${agents}`.matchAll(/`(tenure[\w.]*#[^`]+)`/g)].map((m) => m[1]);
  assert.ok(addrs.includes('tenure.rotation_4#Process:TakeOverRole'), 'README names TakeOverRole');
  assert.ok(addrs.includes('tenure.rotation_4#Process:RoleSwitch'), 'AGENTS.md names RoleSwitch');
  assert.deepEqual(addrs.map((a) => [a, resolves(a, files)]).filter(([, r]) => r !== true), []);
});

test('[TAKEOVER-START] every requirement label named in the new requirements and processes exists in Requirements', () => {
  const labels = new Set((sectionLines(text, 'Requirements') ?? []).map((l) => /^- \*\*([A-Z0-9-]+)\*\*/.exec(l)?.[1]).filter(Boolean));
  for (const l of ['LEAVE-READY', 'TAKEOVER-START', 'NO-WAIT-FOR-MANAGEMENT', 'BRANCH-NAME', 'AUTO-OVERSIGHT']) assert.ok(labels.has(l), l);
  const newText = [...(sectionLines(text, 'Requirements') ?? []).filter((l) => /^- \*\*(LEAVE-READY|TAKEOVER-START|NO-WAIT-FOR-MANAGEMENT|BRANCH-NAME|AUTO-OVERSIGHT)\*\*/.test(l)), ...sectionLines(text, 'Process: TakeOverRole')].join('\n');
  const named = new Set([...newText.matchAll(/\b[A-Z]{2,}(?:-[A-Z]{2,})+\b/g)].map((m) => m[0]));
  assert.deepEqual([...named].filter((n) => !labels.has(n)), []);
});

test('[LEAVE-READY] RoleSwitch step 7 states the four handover lines that LEAVE-READY and TakeOverRole step 5 name', () => {
  const step7 = sectionLines(text, 'Process: RoleSwitch').find((l) => l.startsWith('7. '));
  assert.ok(step7, 'RoleSwitch has a step 7');
  for (const w of ['four lines', 'handed over', 'asked', 'waiting for', 'next']) assert.ok(step7.includes(w), w);
  const take = sectionLines(text, 'Process: TakeOverRole').join('\n');
  assert.match(take, /four lines of RoleSwitch step 7/);
  assert.match(take, /\[needs\]\(aim:tenure\.rotation_4#Process:RoleSwitch\)/);
});

test('[TAKEOVER-START] the README role table covers every role of the schema with its exact package ids, and each "Read first" page exists', () => {
  const sec = sectionLines(read(join(ROOT, 'README.md')), 'Current rotation');
  const rows = sec.filter((l) => /^\| /.test(l) && !/^\| (Role|---)/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  assert.deepEqual(rows.map((r) => r[0]).sort(), Object.values(roleNames).sort());
  for (const [label, range, first] of rows) {
    const role = Object.keys(roleNames).find((k) => roleNames[k] === label);
    // "A1 to A4, L2" or "M1 to M3, Record Decision": ranges and single ids, other words ignored
    const named = [];
    for (const part of split(range)) {
      const r = /^([A-Z])(\d+) to \1(\d+)$/.exec(part);
      if (r) for (let n = Number(r[2]); n <= Number(r[3]); n++) named.push(`${r[1]}${n}`);
      else if (/^[A-Z]\d+$/.test(part)) named.push(part);
    }
    assert.deepEqual(named.sort(), packages.filter((p) => p.role === role).map((p) => p.id).sort(), label);
    for (const [, target] of first.matchAll(/\]\(([^)#]+)\)/g)) assert.ok(existsSync(join(ROOT, target)), `${label}: ${target} exists`);
  }
});

test('[TAKEOVER-START] AGENTS.md rule 10 names the README section "Current rotation", Process TakeOverRole and the branch scheme', () => {
  const rule = read(join(ROOT, 'AGENTS.md')).split('\n').find((l) => l.startsWith('10. '));
  assert.match(rule, /README section "Current rotation"/);
  assert.match(rule, /Process `TakeOverRole`/);
  assert.match(rule, /`<role>\/<package id>-<short name>`/);
  assert.match(rule, /Rotation check/);
});

test('[TAKEOVER-START] CloseRotation step 4 names the next rotation in README "Current rotation" for rule 10 and TakeOverRole', () => {
  const step4 = sectionLines(text, 'Process: CloseRotation').find((l) => l.startsWith('4. '));
  assert.match(step4, /"Current rotation"/);
  assert.match(step4, /TakeOverRole/);
});

test('[FILE-AREAS] the files this PR adds lie in the area of a Management package (the PR is Management\'s)', () => {
  // PR #27 (branch management/takeover-process) adds these three files besides AGENTS.md, README.md and the intent.
  const added = ['scripts/rotation-status.js', 'test/rotationStatus.test.js', '.github/workflows/rotation-check.yml'];
  const areas = packages.filter((p) => p.role === 'Management').map((p) => split(p.area).map((a) => a.replace(/`/g, '')).filter((a) => !/\s/.test(a)));
  const glob = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*')}$`);
  const outside = added.filter((f) => !areas.flat().some((g) => glob(g).test(f)));
  const owners = Object.fromEntries(outside.map((f) => [f, packages.filter((p) => split(p.area).some((g) => glob(g.replace(/`/g, '')).test(f))).map((p) => p.id)]));
  assert.deepEqual(owners, {}, `outside every Management area; area of: ${JSON.stringify(owners)}`);
});
