// QC acceptance tests for PR #26 (Deployment E3, Handoff H6): the smoke test checks
// retention through /api/aliases, /api/results and /api/leaderboard, not /api/levels.
// verification/pr/run.sh 26 copies this file to test/qc-pr26/ of the PR head, so the
// paths below are relative to that place.
//
// Part A reads the scripts (runs everywhere). Part B drives deploy/checks.sh against a
// fake game server started here; it needs bash, curl and jq and is skipped where they are
// missing (the node:22-alpine runner). verification/pr/26/docker-check.sh runs Part B on
// the host and the real smoke test against real images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const SMOKE = path('../../deploy/smoke-test.sh');
const CHECKS = path('../../deploy/checks.sh');
const DEPLOY_DIR = path('../../deploy/');
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const code = (src) => src.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'); // without comment lines

const have = (cmd) => {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const missingTools = ['bash', 'curl', 'jq'].filter((t) => !have(t));
const SKIP_HTTP = missingTools.length
  ? `needs ${missingTools.join(', ')} (missing here, e.g. node:22-alpine); run verification/pr/26/docker-check.sh on the host`
  : false;

// ---------------------------------------------------------------- Part A: static

test('[E3] deploy/checks.sh exists and smoke-test.sh sources it', () => {
  assert.ok(existsSync(CHECKS), 'deploy/checks.sh is missing');
  assert.match(code(read(SMOKE)), /source\s+"\$\(dirname "\$0"\)\/checks\.sh"/, 'smoke-test.sh does not source checks.sh');
});

test('[H6] smoke-test.sh and checks.sh do not use /api/levels (ready_when of H6)', () => {
  for (const f of [SMOKE, CHECKS]) assert.doesNotMatch(read(f), /api\/levels/, `${f} names api/levels`);
});

test('[O5] nothing under deploy/ names /api/levels or /api/players (done of O5 greps deploy)', () => {
  const hits = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (!/\.(png|jpg|ico)$/.test(e) && /api\/(levels|players)/.test(readFileSync(p, 'utf8'))) hits.push(p);
    }
  };
  walk(DEPLOY_DIR);
  assert.deepEqual(hits, []);
});

test('[E3] the checks call only /api/health, /api/aliases, /api/results and /api/leaderboard', () => {
  const src = code(read(SMOKE)) + code(read(CHECKS));
  const used = new Set([...src.matchAll(/\/api\/([a-z]+)/g)].map((m) => m[1]));
  for (const need of ['aliases', 'results', 'leaderboard']) assert.ok(used.has(need), `does not use /api/${need}`);
  const extra = [...used].filter((u) => !['health', 'aliases', 'results', 'leaderboard'].includes(u));
  assert.deepEqual(extra, [], `uses other endpoints: ${extra.join(', ')}`);
});

test('[RESULTS-KEPT] smoke-test.sh creates before replacing the container and checks after, on the same volume', () => {
  const src = code(read(SMOKE));
  const at = (re) => {
    const m = src.match(re);
    assert.ok(m, `missing: ${re}`);
    return m.index;
  };
  const create = at(/^results_create\b/m);
  const stop = at(/^docker stop "\$name"/m);
  const rm = at(/^docker rm "\$name"/m);
  const restart = src.indexOf('\nstart\n', rm);
  const kept = at(/^results_kept "\$url" "\$version" "\$smoke_alias" "\$smoke_key"/m);
  assert.ok(create < stop && stop < rm && rm < restart && restart < kept, 'order create, stop, rm, start, kept');
  assert.match(src, /-v "\$volume:\/data"/, 'the container does not mount the named volume at /data');
  assert.equal((src.match(/^volume=/gm) || []).length, 1, 'the volume is named once, so both containers share it');
  assert.doesNotMatch(src.slice(stop, kept), /volume rm/, 'the volume is removed between the containers');
});

test('[image-contract] smoke-test.sh keeps the server limits, non-root and the exact version.json', () => {
  const smoke = code(read(SMOKE));
  const checks = code(read(CHECKS));
  assert.match(smoke, /--memory 192m/);
  assert.match(smoke, /--cap-drop ALL/);
  assert.match(smoke, /8080/);
  assert.match(smoke, /id -u\) != 0 \]\] \|\| fail/);
  assert.match(smoke, /^check_static "\$url" "\$version" "\$revision"/m);
  assert.ok(checks.includes(String.raw`[[ $got == "{\"version\":\"$version\",\"revision\":\"$revision\"}" ]]`), 'version.json not compared exactly');
  assert.match(smoke, /^set -euo pipefail/m);
});

test('[E3] both scripts parse with bash -n', { skip: have('bash') ? false : 'bash missing here (node:22-alpine)' }, () => {
  for (const f of [SMOKE, CHECKS]) execFileSync('bash', ['-n', f]);
});

// ---------------------------------------------------------------- Part B: fake server

let rules = null;
let GEN = 1;
try {
  rules = await import(new URL('../../shared/resultRules.js', import.meta.url));
  ({ GENERATOR_VERSION: GEN } = await import(new URL('../../shared/levelGenerator.js', import.meta.url)));
} catch {
  /* fall back to field checks below */
}

/** A tiny stand-in for the game server. `bad` names the defect it simulates. */
async function fakeServer(bad = {}) {
  let aliases = new Map(); // lower-case alias -> { alias, key }
  let results = []; // stored Results with id
  const requests = [];
  const missing = new Set(bad.missing ?? []);
  const json = (res, status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  const rankKey = (r) => [r.outcome === 'win' ? 0 : 1, r.outcome === 'win' ? r.roundSeconds : -r.roomsCleared, r.roundSeconds];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      requests.push(`${req.method} ${u.pathname}`);
      if (missing.has(u.pathname) || /^\/api\/(levels|players)/.test(u.pathname)) return json(res, 404, { error: 'Unbekannter API-Pfad.' });
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return json(res, 400, { error: 'Invalid JSON.' });
      }
      const route = `${req.method} ${u.pathname}`;
      if (route === 'GET /api/health') return json(res, 200, bad.healthNoGen ? { ok: true, version: '0.1.0' } : { ok: true, version: '0.1.0', generatorVersion: GEN });
      if (route === 'GET /version.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(bad.versionJson ?? '{"version":"v1","revision":"r1"}');
      }
      if (route === 'GET /') {
        if (bad.noStartPage) return json(res, 404, {});
        res.writeHead(200, { 'Content-Type': 'text/html' });
        return res.end('<!DOCTYPE html><title>The Art of Tenure</title>');
      }
      if (route === 'GET /shared/rng.js') {
        if (bad.noShared) return json(res, 404, {});
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        return res.end('export {};');
      }
      if (route === 'POST /api/aliases') {
        const alias = String(body.alias ?? '').trim();
        if (alias.length < 2 || alias.length > 24) return json(res, 400, { error: 'name' });
        if (aliases.has(alias.toLowerCase())) return json(res, 409, { error: 'This alias is already taken.' });
        const key = `k${Math.random().toString(36).slice(2)}`;
        aliases.set(alias.toLowerCase(), { alias, key });
        return json(res, 201, { alias, key });
      }
      if (route === 'POST /api/results') {
        if (bad.testMode) return json(res, 403, { error: 'No results are stored in test mode.', check: 'test-mode' });
        const p = aliases.get(String(body.alias ?? '').toLowerCase());
        if (!p || p.key !== body.key) return json(res, 403, { error: 'Alias or key do not match.', check: 'alias-key' });
        if (typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(body.id)) return json(res, 400, { check: 'id' });
        const failed = rules ? rules.checkResult(body, { generatorVersion: GEN }) : null;
        if (failed) return json(res, 400, { error: failed.message, check: failed.check });
        const { key: _k, ...stored } = { ...body, alias: p.alias };
        const known = results.find((r) => r.id === body.id);
        if (known) {
          if (rules && !rules.sameResult(known, body)) return json(res, 409, { check: 'submit-once' });
          if (bad.retryStoresAgain) results.push(stored);
          return json(res, 200, { result: stored });
        }
        if (!bad.dropResults) results.push(stored);
        return json(res, 201, { result: stored });
      }
      if (route === 'GET /api/leaderboard') {
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get('limit')) || 50));
        const sorted = [...results].sort((a, b) => {
          const ka = rankKey(a), kb = rankKey(b);
          for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
          return 0;
        });
        if (bad.leaderboardNotList) return json(res, 200, { top: [] });
        return json(res, 200, { results: sorted.slice(0, limit).map(({ id, ...r }) => r) });
      }
      json(res, 404, { error: 'not found' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    results: () => results,
    seed(n) {
      // n better Results of other players, as on a long-used database.
      for (let i = 0; i < n; i++) results.push({ id: `seed-${i}xxxx`, alias: `p${i}`, outcome: 'loss', lossReason: 'health', roundSeconds: 30, roomsCleared: 1, genuineAlliesDestroyed: 0, impostorEnd: 'undetected', seed: 'other', generatorVersion: GEN, version: 'v1' });
    },
    /** A new container on the same volume, with the simulated defect. */
    recreate() {
      if (bad.wipe) {
        aliases = new Map();
        results = [];
      }
      if (bad.loseResults) results = [];
      if (bad.loseAliases) aliases = new Map();
      if (bad.newKeys) for (const v of aliases.values()) v.key = 'rotated';
      if (bad.afterRecreate) Object.assign(bad, bad.afterRecreate);
      missing.clear();
      for (const m of bad.missing ?? []) missing.add(m);
    },
    close: () => new Promise((r) => server.close(r)),
  };
}

/** Runs deploy/checks.sh asynchronously (the fake server lives in this process). */
function runChecks(args) {
  return new Promise((resolve) => {
    const child = spawn('bash', [CHECKS, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
const passes = (out) => [...out.matchAll(/^PASS (\S+)/gm)].map((m) => m[1]);

/** create, recreate, kept against one fake server; returns both runs. */
async function roundTrip(bad = {}) {
  const s = await fakeServer(bad);
  try {
    const create = await runChecks(['create', s.url, 'v1']);
    const m = create.stdout.match(/^alias=(\S+) key=(\S+)$/m);
    s.recreate();
    const kept = m ? await runChecks(['kept', s.url, 'v1', m[1], m[2]]) : null;
    return { s, create, kept, alias: m?.[1] };
  } finally {
    await s.close();
  }
}

const H = { skip: SKIP_HTTP };

test('[RESULTS-KEPT] create and kept pass against a server that keeps its data (no /api/levels, /api/players)', H, async () => {
  const { s, create, kept, alias } = await roundTrip();
  assert.equal(create.code, 0, create.stderr);
  assert.deepEqual(passes(create.stdout), ['alias-registered', 'result-submitted', 'result-in-leaderboard']);
  assert.match(alias, /^smoke-[0-9a-f]{12}$/);
  assert.equal(kept.code, 0, kept.stderr);
  assert.deepEqual(passes(kept.stdout), ['results-kept', 'alias-kept', 'key-kept']);
  assert.equal(s.results().filter((r) => r.alias === alias).length, 1, 'the retry stored the Result again');
  assert.deepEqual(s.requests.filter((r) => /\/api\/(levels|players)/.test(r)), []);
});

test('[RESULT-PLAUSIBLE] the smoke Result passes shared/resultRules.js checkResult', H, async () => {
  assert.ok(rules, 'shared/resultRules.js could not be loaded');
  const s = await fakeServer();
  try {
    const r = await runChecks(['create', s.url, 'v1']);
    assert.equal(r.code, 0, r.stderr);
    const stored = s.results()[0];
    assert.equal(rules.checkResult(stored, { generatorVersion: GEN }), null);
    assert.equal(stored.seed, 'smoke');
  } finally {
    await s.close();
  }
});

test('[RESULTS-KEPT] kept fails when the data is wiped by recreating the container', H, async () => {
  const { create, kept } = await roundTrip({ wipe: true });
  assert.equal(create.code, 0, create.stderr);
  assert.notEqual(kept.code, 0);
  assert.match(kept.stderr, /RESULTS-KEPT/);
  assert.ok(!passes(kept.stdout).includes('results-kept'));
});

test('[RESULTS-KEPT] kept fails when only the Results are lost and the Aliases stay', H, async () => {
  const { kept } = await roundTrip({ loseResults: true });
  assert.notEqual(kept.code, 0);
  assert.match(kept.stderr, /0 times .*RESULTS-KEPT/);
});

test('[ALIAS-KEY] kept fails when the Alias can be registered again after recreating', H, async () => {
  const { kept } = await roundTrip({ loseAliases: true });
  assert.notEqual(kept.code, 0);
  assert.deepEqual(passes(kept.stdout), ['results-kept']);
  assert.match(kept.stderr, /could be registered again.*ALIAS-KEY/);
});

test('[ALIAS-KEY] kept fails when the old key is no longer accepted', H, async () => {
  const { kept } = await roundTrip({ newKeys: true });
  assert.notEqual(kept.code, 0);
  assert.deepEqual(passes(kept.stdout), ['results-kept', 'alias-kept']);
  assert.match(kept.stderr, /HTTP 403.*ALIAS-KEY/);
});

test('[SUBMIT-ONCE] kept fails when the retry with the old key stores the Result again', H, async () => {
  const { kept } = await roundTrip({ retryStoresAgain: true });
  assert.notEqual(kept.code, 0);
  assert.match(kept.stderr, /stored the result again \(2 times\)/);
  assert.ok(!passes(kept.stdout).includes('key-kept'));
});

test('[E3] create fails when the Result is accepted but not shown in the leaderboard', H, async () => {
  const s = await fakeServer({ dropResults: true });
  try {
    const r = await runChecks(['create', s.url, 'v1']);
    assert.notEqual(r.code, 0);
    assert.deepEqual(passes(r.stdout), ['alias-registered', 'result-submitted']);
    assert.match(r.stderr, /0 times in the leaderboard/);
  } finally {
    await s.close();
  }
});

for (const ep of ['/api/aliases', '/api/results', '/api/leaderboard', '/api/health']) {
  test(`[E3] create fails when ${ep} is missing`, H, async () => {
    const s = await fakeServer({ missing: [ep] });
    try {
      const r = await runChecks(['create', s.url, 'v1']);
      assert.notEqual(r.code, 0);
      assert.match(r.stderr, /FAIL/);
      assert.ok(!passes(r.stdout).includes('result-in-leaderboard'));
    } finally {
      await s.close();
    }
  });
}

test('[E3] kept fails when /api/leaderboard is missing after recreating', H, async () => {
  const { kept } = await roundTrip({ afterRecreate: { missing: ['/api/leaderboard'] } });
  assert.notEqual(kept.code, 0);
  assert.match(kept.stderr, /\/api\/leaderboard: HTTP 404/);
});

test('[E3] create fails when /api/leaderboard does not answer a leaderboard', H, async () => {
  const s = await fakeServer({ leaderboardNotList: true });
  try {
    const r = await runChecks(['create', s.url, 'v1']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /not a leaderboard/);
  } finally {
    await s.close();
  }
});

test('[E3] create fails when /api/health has no generatorVersion', H, async () => {
  const s = await fakeServer({ healthNoGen: true });
  try {
    const r = await runChecks(['create', s.url, 'v1']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no generatorVersion/);
  } finally {
    await s.close();
  }
});

test('[TEST-MODE] create fails against a server in test mode, which stores no Results', H, async () => {
  const s = await fakeServer({ testMode: true });
  try {
    const r = await runChecks(['create', s.url, 'v1']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /submit result: HTTP 403/);
  } finally {
    await s.close();
  }
});

test('[E3] every command fails with "no answer" when no server listens', H, async () => {
  const s = await fakeServer();
  const url = s.url;
  await s.close();
  for (const args of [['create', url, 'v1'], ['kept', url, 'v1', 'smoke-x', 'k']]) {
    const r = await runChecks(args);
    assert.notEqual(r.code, 0, args[0]);
    assert.match(r.stderr, /no answer/, args[0]);
  }
  const st = await runChecks(['static', url, 'v1', 'r1']);
  assert.notEqual(st.code, 0);
});

test('[image-contract] static passes against the exact version.json, start page and shared code', H, async () => {
  const s = await fakeServer();
  try {
    const r = await runChecks(['static', s.url, 'v1', 'r1']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(passes(r.stdout), ['version-json', 'start-page', 'shared-code']);
  } finally {
    await s.close();
  }
});

for (const [name, bad, msg] of [
  ['a version.json with an extra field', { versionJson: '{"version":"v1","revision":"r1","x":1}' }, /version.json is/],
  ['a version.json of another version', { versionJson: '{"version":"v2","revision":"r1"}' }, /version.json is/],
  ['no start page', { noStartPage: true }, /start page missing/],
  ['no shared code', { noShared: true }, /shared code missing/],
]) {
  test(`[image-contract] static fails with ${name}`, H, async () => {
    const s = await fakeServer(bad);
    try {
      const r = await runChecks(['static', s.url, 'v1', 'r1']);
      assert.notEqual(r.code, 0);
      assert.match(r.stderr, msg);
    } finally {
      await s.close();
    }
  });
}

test('[E3] the CLI refuses an unknown command with exit 2', H, async () => {
  const r = await runChecks(['bogus']);
  assert.equal(r.code, 2);
});

test(
  '[RESULTS-KEPT] create/kept find the smoke Result in a leaderboard with 200 better Results (README: also runs against npm start)',
  { skip: SKIP_HTTP, todo: 'known limit: board_count reads only the top 200 of /api/leaderboard; a loss with 0 rooms ranks below them' },
  async () => {
    const s = await fakeServer();
    s.seed(200);
    try {
      const r = await runChecks(['create', s.url, 'v1']);
      assert.equal(r.code, 0, r.stderr);
    } finally {
      await s.close();
    }
  },
);
