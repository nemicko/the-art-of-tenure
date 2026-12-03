#!/usr/bin/env node
// Decides whether a link is a passed Evidence of Quality Control for exactly
// one version and one image digest. The Deploy release workflow delivers
// nothing unless this passes (tenure.release CHECKED-ONLY, SAME-BUILD,
// EVIDENCE-FORM). It guards the stable stage; the continuous stage has no Evidence.
//
//   node deploy/check-evidence.js number
//       prints the issue number of $QC_EVIDENCE, or fails when the link is not
//       an issue of $GITHUB_REPOSITORY
//   node deploy/check-evidence.js check <response.json>
//       checks the answer to deploy/evidence-query.graphql for that issue
//
// Environment: GITHUB_REPOSITORY (owner/name), QC_EVIDENCE (link), and for
// "check" also VERSION (12-char identifier), IMAGE_DIGEST (sha256:…, the
// digest that the tag :<version> resolves to), GITHUB_ACTOR (the Deployer who
// started the run) and, for a re-run, TRIGGERING_ACTOR (who started it again).
//
// The Evidence format it reads is deploy/fixtures/qc-evidence-example.md. It is
// a proposal to Quality Control for their template
// .github/ISSUE_TEMPLATE/qc-evidence.md; until they adopt it, every Evidence
// is refused with an error that says so. Which gates are blocking is Quality
// Control's decision: any row the Evidence lists with Blocking = yes counts.
//
// Tests: node --test deploy/check-evidence.test.js
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const LABEL = 'qc-evidence';
// GitHub's authorAssociation values of people with access to the repository.
const TEAM = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const VERSION_RE = /^[0-9a-f]{12}$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
// The three lines of the Evidence format that this check reads.
const FORMAT = 'deploy/fixtures/qc-evidence-example.md';
const FIELDS = {
  Version: /^Version: ([0-9a-f]{12})$/,
  Digest: /^Digest: (sha256:[0-9a-f]{64})$/,
  Verdict: /^Verdict: (Passed|Failed)$/,
};

// Text from an issue is written by whoever opened it. It goes into the log
// only shortened and without characters that could form a workflow command.
function shown(text) {
  return String(text).replace(/[^A-Za-z0-9 .:_@/<>-]/g, '?').replace(/:+/g, ':').slice(0, 80);
}

function sameName(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

// -> { number } or { error }
function parseLink(link, repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository || '')) {
    return { error: 'GITHUB_REPOSITORY is not set' };
  }
  const m = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/issues\/([1-9][0-9]{0,8})$/.exec(link || '');
  if (!m || !sameName(m[1], repository)) {
    return {
      error: `qc_evidence must be the link of a QC evidence issue of this repository: https://github.com/${repository}/issues/<number>`,
    };
  }
  return { number: Number(m[2]) };
}

// Text inside HTML comments is not shown to a reader and never counts.
function visible(body) {
  return String(body || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(-->|$)/g, '');
}

function cell(text) {
  return text.replace(/[*_`\s]/g, '');
}

// -> { fields: {Version, Digest, Verdict}, blocking: [{gate, outcome}], errors: [] }
function parseBody(body) {
  const lines = visible(body).split('\n');
  const fields = {};
  const errors = [];

  for (const [name, format] of Object.entries(FIELDS)) {
    const starts = new RegExp(`^\\s*${name}\\s*:`, 'i');
    const found = lines.filter((line) => starts.test(line));
    if (found.length !== 1) {
      errors.push(`the Evidence must have exactly one line "${name}: …", found ${found.length}`);
      continue;
    }
    const m = format.exec(found[0].trimEnd());
    if (!m) {
      errors.push(`the line "${shown(found[0].trim())}" is not in the Evidence format (${format.source})`);
      continue;
    }
    fields[name] = m[1];
  }

  const blocking = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
    if (cells.length < 3 || cell(cells[1]).toLowerCase() !== 'yes') continue;
    blocking.push({ gate: cell(cells[0]), outcome: cell(cells[2]) });
  }
  return { fields, blocking, errors };
}

// -> list of reasons why this issue must not be delivered; empty = deliver
function checkEvidence(response, { version, digest, link, repository, actor }) {
  if (!VERSION_RE.test(version || '')) return ['VERSION must be the 12-char version identifier'];
  if (!DIGEST_RE.test(digest || '')) return ['IMAGE_DIGEST must be sha256:<64 hex>'];
  const deployers = [].concat(actor || []).filter(Boolean);
  if (deployers.length === 0) return ['GITHUB_ACTOR, the Deployer who starts the run, is not set'];
  const parsed = parseLink(link, repository);
  if (parsed.error) return [parsed.error];

  const issue = response && response.data && response.data.repository && response.data.repository.issue;
  if (!issue) return [`issue #${parsed.number} does not exist in ${repository}, or it is a pull request`];

  const errors = [];
  const canonical = `https://github.com/${repository}/issues/${parsed.number}`;
  if (
    issue.number !== parsed.number ||
    !sameName(issue.url, canonical) ||
    !sameName(issue.repository && issue.repository.nameWithOwner, repository)
  ) {
    errors.push(`the link does not lead to issue #${parsed.number} of ${repository} (moved to another repository?)`);
  }

  const labels = ((issue.labels && issue.labels.nodes) || []).map((label) => label.name);
  if (!labels.includes(LABEL)) errors.push(`the issue does not carry the label "${LABEL}"`);

  if (!TEAM.includes(issue.authorAssociation)) {
    errors.push(
      `the issue was opened by ${shown(issue.author && issue.author.login)} (${shown(issue.authorAssociation)}), who has no access to this repository; an Evidence comes from a team member`,
    );
  }

  // The check is Quality Control's: the Deployer cannot deliver on an Evidence
  // of their own (CHECKED-ONLY).
  const own = deployers.find((name) => issue.author && sameName(issue.author.login, name));
  if (own) {
    errors.push(
      `the Evidence was opened by ${shown(own)}, who starts this delivery; the check of a stable release is Quality Control's, so it comes from someone else`,
    );
  }

  const title = String(issue.title || '');
  if (!new RegExp(`(^|[^0-9A-Za-z])${version}([^0-9A-Za-z]|$)`).test(title)) {
    errors.push(`the title does not name version ${version}: "${shown(title)}"`);
  }

  const edits = issue.userContentEdits ? issue.userContentEdits.totalCount : 0;
  if (issue.lastEditedAt || edits > 0) {
    errors.push(
      `the text of the Evidence was edited after it was recorded (${shown(issue.lastEditedAt)}); a new check is a new issue`,
    );
  }

  const body = parseBody(issue.body);
  errors.push(...body.errors);
  if (body.errors.length) {
    errors.push(
      `the Evidence is not in the Evidence format Deploy release reads (${FORMAT}): the lines "Version: <12 hex>", "Digest: sha256:<64 hex>" and "Verdict: Passed". That format is a proposal to Quality Control to adopt in .github/ISSUE_TEMPLATE/qc-evidence.md; until they do, no stable release can be delivered`,
    );
  }
  const { Version, Digest, Verdict } = body.fields;
  if (Version && Version !== version) {
    errors.push(`the Evidence is for version ${Version}, not for ${version}`);
  }
  if (Digest && Digest !== digest) {
    errors.push(
      `the Evidence names image digest ${Digest}, but :${version} is ${digest} now; the checked image is not the one that would be delivered`,
    );
  }
  if (Verdict && Verdict !== 'Passed') errors.push(`the verdict of the Evidence is ${Verdict}`);

  if (body.blocking.length === 0) {
    errors.push('the Evidence has no case of a blocking gate (table "Cases", column Blocking = yes)');
  }
  for (const row of body.blocking) {
    if (row.outcome !== 'Passed') {
      errors.push(`blocking gate ${shown(row.gate)} has the outcome "${shown(row.outcome) || 'empty'}", not Passed`);
    }
  }
  return errors;
}

function fail(errors) {
  for (const error of errors) console.log(`::error title=QC evidence refused::${error}`);
  console.log('Nothing was delivered. See deploy/README.md, "First delivery, step by step".');
  process.exit(1);
}

function main(argv, env) {
  const repository = env.GITHUB_REPOSITORY;
  const link = env.QC_EVIDENCE;
  if (argv[0] === 'number' && argv.length === 1) {
    const parsed = parseLink(link, repository);
    if (parsed.error) fail([parsed.error]);
    console.log(parsed.number);
    return;
  }
  if (argv[0] === 'check' && argv.length === 2) {
    let response;
    try {
      response = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
    } catch {
      fail(['the answer of GitHub for the Evidence issue could not be read']);
    }
    const errors = checkEvidence(response, {
      version: env.VERSION,
      digest: env.IMAGE_DIGEST,
      link,
      repository,
      actor: [env.GITHUB_ACTOR, env.TRIGGERING_ACTOR],
    });
    if (errors.length) fail(errors);
    const issue = response.data.repository.issue;
    console.log(
      `Evidence #${issue.number} by ${shown(issue.author && issue.author.login)}: Passed for version ${env.VERSION}, image ${env.IMAGE_DIGEST}, not edited since ${shown(issue.createdAt)}.`,
    );
    return;
  }
  console.error('usage: check-evidence.js number | check <response.json>');
  process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), process.env);
}

export { parseLink, parseBody, checkEvidence };
