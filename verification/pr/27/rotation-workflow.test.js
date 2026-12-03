// QC acceptance tests of PR #27: .github/workflows/rotation-check.yml (AUTO-OVERSIGHT, DAILY-SYNC).
// The repository has no YAML library, so a small parser for the block subset GitHub workflows use
// reads the file; anything it does not understand fails the test instead of being skipped.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, WORKFLOW, fixture, read, run } from './helpers.js';

/** Block-style YAML: maps, `- ` sequences, `|` literal blocks, plain and quoted scalars. */
function parseYaml(src) {
  assert.ok(!src.includes('\t'), 'no tab characters (YAML forbids tabs in indentation)');
  const lines = src.split(/\r?\n/).map((raw, n) => ({ raw, n: n + 1 }));
  const meaningful = (l) => l.raw.trim() !== '' && !/^\s*#/.test(l.raw);
  let i = 0;
  const indent = (l) => l.raw.length - l.raw.trimStart().length;
  const scalar = (v) => {
    v = v.replace(/\s+#.*$/, '').trim();
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(v)) return JSON.parse(v);
    if (v === '') return null;
    if (/^-?\d+$/.test(v)) return Number(v);
    if (v === 'true' || v === 'false') return v === 'true';
    assert.ok(!/^[[{&*!|>%@`]/.test(v) || v.startsWith('${{'), `line value not in the parsed subset: ${v}`);
    return v;
  };
  const skip = () => { while (i < lines.length && !meaningful(lines[i])) i++; };
  function literal(base) {
    const body = [];
    let blockIndent = null;
    while (i < lines.length && (lines[i].raw.trim() === '' || indent(lines[i]) > base)) {
      if (lines[i].raw.trim() !== '') blockIndent ??= indent(lines[i]);
      body.push(lines[i].raw.slice(blockIndent ?? 0));
      i++;
    }
    return body.join('\n').replace(/\n+$/, '\n');
  }
  function value(rest, base) {
    if (rest === '|') return literal(base);
    if (rest !== '') return scalar(rest);
    skip();
    if (i >= lines.length || indent(lines[i]) <= base && !lines[i].raw.trimStart().startsWith('- ')) return null;
    return node(indent(lines[i]));
  }
  function node(level) {
    skip();
    const seq = lines[i].raw.trimStart().startsWith('- ');
    const out = seq ? [] : {};
    while (true) {
      skip();
      if (i >= lines.length) break;
      const l = lines[i];
      const ind = indent(l);
      if (ind < level) break;
      assert.equal(ind, level, `line ${l.n}: unexpected indentation`);
      let text = l.raw.trim();
      if (seq) {
        assert.ok(text.startsWith('- '), `line ${l.n}: sequence item expected`);
        const inner = text.slice(2);
        const m = /^([\w-]+):(?:\s+(.*))?$/.exec(inner);
        if (!m) { i++; out.push(scalar(inner)); continue; }
        // a map inside a sequence item: rewrite the line as the first key at level + 2
        lines[i] = { raw: `${' '.repeat(level + 2)}${inner}`, n: l.n };
        out.push(node(level + 2));
        continue;
      }
      const m = /^([\w-]+):(?:\s+(.*))?$/.exec(text);
      assert.ok(m, `line ${l.n}: "key: value" expected, got ${text}`);
      assert.ok(!(m[1] in out), `line ${l.n}: duplicate key ${m[1]}`);
      i++;
      out[m[1]] = value((m[2] ?? '').trim(), ind);
    }
    return out;
  }
  const doc = node(0);
  skip();
  assert.equal(i, lines.length, `unparsed rest from line ${lines[i]?.n}`);
  return doc;
}

const wf = parseYaml(read(WORKFLOW));
const steps = (job) => wf.jobs[job].steps;
const runOf = (job) => steps(job).map((s) => s.run ?? '').join('\n');

test('[AUTO-OVERSIGHT] rotation-check.yml parses as YAML with name, triggers and two jobs', () => {
  assert.equal(wf.name, 'Rotation check');
  assert.deepEqual(Object.keys(wf.on).sort(), ['pull_request', 'schedule', 'workflow_dispatch']);
  assert.deepEqual(Object.keys(wf.jobs).sort(), ['check', 'overview']);
  for (const [name, job] of Object.entries(wf.jobs)) {
    assert.equal(job['runs-on'], 'ubuntu-latest', name);
    assert.ok(Array.isArray(job.steps) && job.steps.length > 0, name);
    for (const s of job.steps) assert.ok(s.uses || s.run, `${name}: every step uses or runs something`);
  }
});

test('[AUTO-OVERSIGHT] (a) on every pull request the check job runs the script with --check, --branch and --files', () => {
  assert.equal(wf.jobs.check.if, "github.event_name == 'pull_request'");
  assert.equal(wf.on.pull_request, null, 'no branch or path filter: every pull request');
  const fetch = steps('check').find((s) => s.uses === 'actions/checkout@v4');
  assert.equal(fetch.with['fetch-depth'], 0, 'the base branch is fetched for the diff');
  const run = runOf('check');
  assert.match(run, /git diff --name-only "origin\/\$BASE\.\.\.HEAD" > "\$RUNNER_TEMP\/changed\.txt"/);
  assert.match(run, /node scripts\/rotation-status\.js --check --branch "\$BRANCH" --files "\$RUNNER_TEMP\/changed\.txt"/);
  assert.ok(existsSync(join(ROOT, 'scripts/rotation-status.js')));
});

test('[AUTO-OVERSIGHT] (a) the exit code of the script survives the pipe into tee (bash -o pipefail)', () => {
  const step = steps('check').find((s) => /rotation-status\.js --check/.test(s.run ?? ''));
  if (/\|\s*tee/.test(step.run)) assert.equal(step.shell, 'bash', 'an explicit `shell: bash` runs with -eo pipefail');
});

test('[AUTO-OVERSIGHT] (a) the command line of the check job is accepted by the script and passes on the records of the PR', () => {
  const f = fixture({ 'changed.txt': 'README.md\nscripts/rotation-status.js\n' });
  const r = run(['--check', '--branch', 'management/takeover-process', '--files', f['changed.txt']]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /has no package id/, 'the PR branch itself is reported, not refused (BRANCH-NAME)');
});

test('[DAILY-SYNC] (b) the overview runs twice a day and on request, not on pull requests', () => {
  assert.equal(wf.jobs.overview.if, "github.event_name != 'pull_request'");
  assert.equal(wf.on.schedule.length, 1);
  const [min, hour, dom, mon, dow] = wf.on.schedule[0].cron.split(/\s+/);
  assert.ok(/^\d+$/.test(min) && dom === '*' && mon === '*' && dow === '*');
  assert.equal(hour.split(',').length, 2, 'two runs a day');
  assert.ok('workflow_dispatch' in wf.on, 'on request');
});

test('[AUTO-OVERSIGHT] (b) the overview job writes one issue labelled management, "Management overview", from --report and the open pull requests', () => {
  const run = runOf('overview');
  assert.match(run, /node scripts\/rotation-status\.js --report > "\$RUNNER_TEMP\/report\.md"/);
  assert.match(run, /gh pr list --state open/);
  assert.match(run, /gh issue list --label management --state open/);
  assert.match(run, /gh issue edit "\$number" --body-file "\$RUNNER_TEMP\/report\.md"/);
  assert.match(run, /gh issue create --label management --title "Management overview"/);
  assert.equal(wf.jobs.overview.permissions.issues, 'write');
  assert.equal(wf.permissions.contents, 'read', 'least privilege at the top level');
  assert.equal(wf.jobs.check.permissions, undefined, 'the pull request job gets no write permission');
});

test('[AUTO-OVERSIGHT] (b) the --report the overview uses exits 0 even when the records have an error', () => {
  const f = fixture({ 'bad.aim': '## Record: WorkPackage\n\n### Rows\n\n- **O1** — x\n  - role: Online\n  - depends: Z9\n  - status: Open\n\n## Record: Handoff\n\n### Rows\n\n## Record: Decision\n\n### Rows\n\n' });
  const r = run(['--report', '--file', f['bad.aim']]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /## Errors in the records \(1\)/);
});

test('[AUTO-OVERSIGHT] the Node version of the workflow satisfies package.json engines', () => {
  const engines = JSON.parse(read(join(ROOT, 'package.json'))).engines?.node ?? '>=0';
  const min = Number(/>=\s*(\d+)/.exec(engines)?.[1] ?? 0);
  for (const job of Object.keys(wf.jobs)) {
    const setup = steps(job).find((s) => s.uses?.startsWith('actions/setup-node'));
    assert.ok(setup && Number(setup.with['node-version']) >= min, job);
  }
});
