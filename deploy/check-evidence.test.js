// Tests of the delivery gate. Run: node --test deploy/check-evidence.test.js
// The Evidence is built from deploy/fixtures/qc-evidence-example.md, the
// Evidence format Deploy release reads. It is a proposal to Quality Control;
// their template .github/ISSUE_TEMPLATE/qc-evidence.md is theirs and not read here.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkEvidence, parseBody, parseLink } from './check-evidence.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, 'check-evidence.js');
const example = fs.readFileSync(path.join(here, 'fixtures', 'qc-evidence-example.md'), 'utf8');

const repository = 'nemicko/the-art-of-tenure';
const version = '668e2e12323c';
const digest = `sha256:${'ab'.repeat(32)}`;
const otherDigest = `sha256:${'cd'.repeat(32)}`;
const link = `https://github.com/${repository}/issues/41`;
const actor = 'deployer';
const expected = { version, digest, link, repository, actor };

// The example with other values: three lines and one outcome per gate.
function filled({ v = version, d = digest, verdict = 'Passed', outcome = () => 'Passed' } = {}) {
  return example
    .replace(/^Version: .*$/m, `Version: ${v}`)
    .replace(/^Digest: .*$/m, `Digest: ${d}`)
    .replace(/^Verdict: .*$/m, `Verdict: ${verdict}`)
    .replace(/^\| ([a-z-]+) \| (yes|no) \| Passed \|/gm, (_, gate, blocking) => `| ${gate} | ${blocking} | ${outcome(gate, blocking)} |`);
}

// The same Evidence with every value still a placeholder.
const unfilled = example
  .replace(/^Version: .*$/m, 'Version: <12-char version identifier>')
  .replace(/^Digest: .*$/m, 'Digest: sha256:<64 hex characters>')
  .replace(/^Verdict: .*$/m, 'Verdict: <Passed or Failed>')
  .replace(/^\| ([a-z-]+) \| (yes|no) \| Passed \|/gm, '| $1 | $2 | |');

function response(overrides = {}, body = filled()) {
  return {
    data: {
      repository: {
        issue: {
          number: 41,
          url: link,
          title: `QC evidence: ${version}`,
          body,
          createdAt: '2026-12-03T10:00:00Z',
          lastEditedAt: null,
          authorAssociation: 'COLLABORATOR',
          author: { login: 'qc-member' },
          repository: { nameWithOwner: repository },
          labels: { nodes: [{ name: 'qc-evidence' }] },
          userContentEdits: { totalCount: 0 },
          ...overrides,
        },
      },
    },
  };
}

function refused(res, pattern, exp = expected) {
  const errors = checkEvidence(res, exp);
  assert.ok(errors.some((e) => pattern.test(e)), `expected ${pattern}, got ${JSON.stringify(errors)}`);
}

test('the example of the Evidence format with verdict Passed is accepted', () => {
  assert.equal(filled(), example, 'the example names this version and digest and passes every gate');
  assert.deepEqual(checkEvidence(response(), expected), []);
});

test('Windows line endings in the issue text are accepted', () => {
  const body = filled().replace(/\r?\n/g, '\r\n');
  assert.deepEqual(checkEvidence(response({}, body), expected), []);
});

test('an Evidence with the placeholders left in is refused', () => {
  const errors = checkEvidence(response({}, unfilled), expected);
  assert.ok(errors.length >= 4, JSON.stringify(errors));
});

test('the example has the three lines and the blocking gates it lists', () => {
  const parsed = parseBody(filled());
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.fields, { Version: version, Digest: digest, Verdict: 'Passed' });
  assert.deepEqual(
    parsed.blocking.map((row) => row.gate),
    ['image-contract', 'version-visible', 'win-case', 'loss-case'],
  );
  assert.ok(parsed.blocking.every((row) => row.outcome === 'Passed'));
});

test('any gates Quality Control lists count; the check has no gate list of its own', () => {
  const body = filled().replace('| win-case | yes | Passed |', '| a-gate-qc-adds-later | yes | Passed |');
  assert.deepEqual(checkEvidence(response({}, body), expected), []);
  refused(response({}, body.replace('| a-gate-qc-adds-later | yes | Passed |', '| a-gate-qc-adds-later | yes | Failed |')), /blocking gate a-gate-qc-adds-later/);
});

test('an Evidence in the table form of the current QC template is refused and names the proposed format', () => {
  const body = [
    '| | |',
    '| --- | --- |',
    `| Version | \`${version}\` |`,
    `| Image digest | \`ghcr.io/${repository}@${digest}\` |`,
    '| **Verdict** | **Passed** |',
    '',
    '| Gate | Blocking | Outcome |',
    '| --- | --- | --- |',
    '| win-case | yes | Passed |',
  ].join('\n');
  const errors = checkEvidence(response({}, body), expected);
  assert.ok(errors.some((e) => /exactly one line "Version/.test(e)), JSON.stringify(errors));
  assert.ok(
    errors.some((e) => e.includes('not in the Evidence format Deploy release reads (deploy/fixtures/qc-evidence-example.md)') && e.includes('proposal to Quality Control')),
    JSON.stringify(errors),
  );
});

test('a complete Evidence does not mention the format proposal', () => {
  assert.ok(!checkEvidence(response({}, filled({ verdict: 'Failed' })), expected).some((e) => /Evidence format/.test(e)));
});

test('an Evidence opened by the Deployer who starts the delivery is refused (CHECKED-ONLY)', () => {
  refused(response({ author: { login: 'deployer' } }), /opened by deployer, who starts this delivery/);
  refused(response({ author: { login: 'Deployer' } }), /who starts this delivery/);
  refused(response(), /GITHUB_ACTOR/, { ...expected, actor: '' });
  refused(response({ author: { login: 'qc-member' } }), /opened by qc-member, who starts/, { ...expected, actor: ['deployer', 'qc-member'] });
});

test('verdict Failed is refused', () => {
  refused(response({}, filled({ verdict: 'Failed' })), /verdict of the Evidence is Failed/);
});

test('"Passed / Failed" left as in an old template is refused', () => {
  refused(response({}, filled({ verdict: 'Passed / Failed' })), /not in the Evidence format \(/);
});

test('an Evidence for another version is refused', () => {
  refused(response({ title: 'QC evidence: 0123456789ab' }, filled({ v: '0123456789ab' })), /title does not name version/);
  refused(response({}, filled({ v: '0123456789ab' })), /is for version 0123456789ab/);
  refused(response({ title: `QC evidence: ${version}0` }), /title does not name version/);
});

test('a digest other than the one that would be delivered is refused (SAME-BUILD)', () => {
  refused(response({}, filled({ d: otherDigest })), /not the one that would be delivered/);
  refused(response(), /not the one that would be delivered/, { ...expected, digest: otherDigest });
});

test('a digest written as a full image reference is refused', () => {
  refused(response({}, filled({ d: `ghcr.io/${repository}@${digest}` })), /not in the Evidence format \(/);
});

test('a failed, not run or empty blocking gate is refused even with verdict Passed', () => {
  for (const bad of ['Failed', 'Not run', '', 'Passed (mostly)']) {
    const body = filled({ outcome: (gate) => (gate === 'win-case' ? bad : 'Passed') });
    refused(response({}, body), /blocking gate win-case/);
  }
});

test('a failed gate that is not blocking does not refuse', () => {
  const body = filled({ outcome: (gate, blocking) => (blocking === 'no' ? 'Failed' : '**Passed**') });
  assert.deepEqual(checkEvidence(response({}, body), expected), []);
});

test('an Evidence without cases is refused', () => {
  refused(response({}, `Version: ${version}\nDigest: ${digest}\nVerdict: Passed\n`), /no case of a blocking gate/);
});

test('a second or hidden verdict line is refused or ignored', () => {
  refused(response({}, `${filled({ verdict: 'Failed' })}\nVerdict: Passed\n`), /exactly one line "Verdict/);
  refused(response({}, `${filled({ verdict: 'Failed' })}\n  verdict : Passed\n`), /exactly one line "Verdict/);
  const hidden = filled({ verdict: 'Failed' }).replace('```text', '<!--\nVerdict: Passed\n-->\n```text');
  refused(response({}, hidden), /verdict of the Evidence is Failed/);
  const unclosed = `${filled({ verdict: '' }).replace(/^Verdict:.*$/m, '')}\n<!--\nVerdict: Passed\n`;
  refused(response({}, unclosed), /exactly one line "Verdict: …", found 0/);
});

test('a missing label is refused', () => {
  refused(response({ labels: { nodes: [{ name: 'qc-delivery' }] } }), /label "qc-evidence"/);
});

test('an issue opened by someone outside the team is refused', () => {
  for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR']) {
    refused(response({ authorAssociation: association }), /no access to this repository/);
  }
  assert.deepEqual(checkEvidence(response({ authorAssociation: 'OWNER' }), expected), []);
});

test('an edited Evidence is refused', () => {
  refused(response({ lastEditedAt: '2026-12-03T11:00:00Z' }), /edited after it was recorded/);
  refused(response({ userContentEdits: { totalCount: 1 } }), /edited after it was recorded/);
});

test('a pull request, a missing issue or an issue of another repository is refused', () => {
  refused({ data: { repository: { issue: null } } }, /does not exist .* or it is a pull request/);
  refused({}, /does not exist/);
  refused(response({ repository: { nameWithOwner: 'someone/else' } }), /does not lead to issue #41/);
  refused(response({ number: 42 }), /does not lead to issue #41/);
});

test('only an issue link of this repository is a qc_evidence', () => {
  assert.deepEqual(parseLink(link, repository), { number: 41 });
  assert.deepEqual(parseLink(link.replace('nemicko', 'Nemicko'), repository), { number: 41 });
  for (const bad of [
    'https://github.com/someone/else/issues/41',
    `https://github.com/${repository}/pull/41`,
    `https://github.com/${repository}/issues/41#issuecomment-1`,
    `https://github.com/${repository}/issues/41/`,
    `https://github.com/${repository}/issues/041`,
    `http://github.com/${repository}/issues/41`,
    `https://github.com.evil.example/${repository}/issues/41`,
    `https://evil.example/?https://github.com/${repository}/issues/41`,
    `${link}\nhttps://example.com`,
    'https://example.com/passed',
    '',
    undefined,
  ]) {
    assert.ok(parseLink(bad, repository).error, String(bad));
  }
});

test('text of the issue cannot write workflow commands into the log', () => {
  const res = response({ title: 'x\n::add-mask::y %0A::error::z', author: { login: 'a\n::stop-commands::b' }, authorAssociation: 'NONE' });
  for (const error of checkEvidence(res, expected)) {
    assert.doesNotMatch(error, /[\r\n%]/);
    assert.doesNotMatch(error, /::/);
  }
});

test('the command line: number, check passes, check refuses with exit 1', () => {
  const env = { ...process.env, GITHUB_REPOSITORY: repository, QC_EVIDENCE: link, VERSION: version, IMAGE_DIGEST: digest, GITHUB_ACTOR: actor };
  assert.equal(execFileSync(process.execPath, [script, 'number'], { env, encoding: 'utf8' }).trim(), '41');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-'));
  try {
    const good = path.join(dir, 'good.json');
    fs.writeFileSync(good, JSON.stringify(response()));
    const ok = spawnSync(process.execPath, [script, 'check', good], { env, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Evidence #41 by qc-member: Passed for version 668e2e12323c/);

    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, JSON.stringify(response({}, filled({ verdict: 'Failed' }))));
    const no = spawnSync(process.execPath, [script, 'check', bad], { env, encoding: 'utf8' });
    assert.equal(no.status, 1);
    assert.match(no.stdout, /^::error title=QC evidence refused::the verdict of the Evidence is Failed$/m);

    const broken = path.join(dir, 'broken.json');
    fs.writeFileSync(broken, '');
    assert.equal(spawnSync(process.execPath, [script, 'check', broken], { env }).status, 1);
    assert.equal(spawnSync(process.execPath, [script, 'check', good], { env: { ...env, IMAGE_DIGEST: '' } }).status, 1);
    const own = spawnSync(process.execPath, [script, 'check', good], { env: { ...env, GITHUB_ACTOR: 'qc-member' }, encoding: 'utf8' });
    assert.equal(own.status, 1);
    assert.match(own.stdout, /^::error title=QC evidence refused::the Evidence was opened by qc-member, who starts this delivery/m);
    assert.equal(spawnSync(process.execPath, [script, 'check', good], { env: { ...env, GITHUB_ACTOR: '' } }).status, 1);
    assert.equal(spawnSync(process.execPath, [script, 'check', good], { env: { ...env, TRIGGERING_ACTOR: 'qc-member' } }).status, 1);
    assert.equal(spawnSync(process.execPath, [script, 'number'], { env: { ...env, QC_EVIDENCE: 'https://example.com' } }).status, 1);
    assert.equal(spawnSync(process.execPath, [script], { env }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
