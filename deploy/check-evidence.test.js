// Tests of the delivery gate. Run: node --test deploy/check-evidence.test.js
// The Evidence is built from the real issue template, so the template and the
// check cannot drift apart unnoticed.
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
const template = fs
  .readFileSync(path.join(here, '..', '.github', 'ISSUE_TEMPLATE', 'qc-evidence.md'), 'utf8')
  .replace(/^---[\s\S]*?\n---\r?\n/, '');

const repository = 'nemicko/the-art-of-tenure';
const version = '668e2e12323c';
const digest = `sha256:${'ab'.repeat(32)}`;
const otherDigest = `sha256:${'cd'.repeat(32)}`;
const link = `https://github.com/${repository}/issues/41`;
const expected = { version, digest, link, repository };

// The template as Quality Control fills it in: three lines and one outcome per gate.
function filled({ v = version, d = digest, verdict = 'Passed', outcome = () => 'Passed' } = {}) {
  return template
    .replace('<12-char version identifier>', v)
    .replace('sha256:<64 hex characters>', d)
    .replace('<Passed or Failed>', verdict)
    .replace(/^\| ([a-z-]+) \| (yes|no) \| \|/gm, (_, gate, blocking) => `| ${gate} | ${blocking} | ${outcome(gate, blocking)} |`);
}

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

test('a filled template with verdict Passed is accepted', () => {
  assert.deepEqual(checkEvidence(response(), expected), []);
});

test('Windows line endings in the issue text are accepted', () => {
  const body = filled().replace(/\r?\n/g, '\r\n');
  assert.deepEqual(checkEvidence(response({}, body), expected), []);
});

test('the template as it is, not filled in, is refused', () => {
  const errors = checkEvidence(response({}, template), expected);
  assert.ok(errors.length >= 4, JSON.stringify(errors));
});

test('the template has the three lines and blocking gates', () => {
  const parsed = parseBody(filled());
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.fields, { Version: version, Digest: digest, Verdict: 'Passed' });
  assert.ok(parsed.blocking.length >= 10);
  assert.ok(parsed.blocking.every((row) => row.outcome === 'Passed'));
});

test('verdict Failed is refused', () => {
  refused(response({}, filled({ verdict: 'Failed' })), /verdict of the Evidence is Failed/);
});

test('"Passed / Failed" left as in an old template is refused', () => {
  refused(response({}, filled({ verdict: 'Passed / Failed' })), /not in the form of the template/);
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
  refused(response({}, filled({ d: `ghcr.io/${repository}@${digest}` })), /not in the form of the template/);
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
  const env = { ...process.env, GITHUB_REPOSITORY: repository, QC_EVIDENCE: link, VERSION: version, IMAGE_DIGEST: digest };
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
    assert.equal(spawnSync(process.execPath, [script, 'number'], { env: { ...env, QC_EVIDENCE: 'https://example.com' } }).status, 1);
    assert.equal(spawnSync(process.execPath, [script], { env }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
