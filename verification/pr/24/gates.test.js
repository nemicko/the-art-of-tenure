// QC acceptance tests for PR #24: work package O3 / handoff H8 (named gate tests),
// gate online-reconnect (tenure.online REMOTE-CONTROLLER, ProposedValue reconnectSeconds = 30 s),
// and gate online-round (SERVER-AUTHORITY, ONLINE-RESULT).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { ALLY_IDS } from '../../shared/sim.js';
import { startServer } from './support.js';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const GATES = ['online-round', 'online-visible-state', 'online-reconnect'];

// A child `node --test` inside a test file only runs its files when it does not see the parent's test context.
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'NODE_TEST_CONTEXT'));

test('[O3] npm test lists one passing test per online gate id in test/net.test.js or test/lobby.test.js (handoff H8 ready_when)', { timeout: 180000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', 'test/net.test.js', 'test/lobby.test.js'],
    { cwd: repo, env: childEnv, encoding: 'utf8', timeout: 170000 },
  );
  const lines = run.stdout.split('\n');
  const listed = lines.map((l) => /^(not )?ok \d+ - (.*)$/.exec(l)).filter(Boolean).map((m) => ({ ok: !m[1], name: m[2] }));
  assert.ok(listed.length > 0, `the test run lists tests; stderr: ${run.stderr.slice(0, 300)}`);
  const missing = [];
  for (const gate of GATES) {
    const named = listed.filter((t) => new RegExp(`(^|[^\\w-])${gate}([^\\w-]|$)`).test(t.name));
    if (named.length === 0) missing.push(`${gate}: no test name contains the gate id`);
    for (const t of named) if (!t.ok) missing.push(`${gate}: test "${t.name}" fails`);
  }
  assert.deepEqual(missing, [], missing.join('\n'));
});

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv.stop());

/** Runs `seconds` of simulation time without broadcasting; only the time away matters. */
function runSeconds(s, seconds) {
  for (let i = 0; i < Math.round(60 * seconds); i++) {
    s.player.hp = 100;
    srv.net.lobby.tick();
  }
}

async function dropGuest(session, guest) {
  guest.sock.terminate();
  const end = Date.now() + 3000;
  while (session.members.get(guest.alias)?.away === null && Date.now() < end) await new Promise((f) => setTimeout(f, 5));
  assert.notEqual(session.members.get(guest.alias).away, null, 'the server noticed the drop');
}

for (const [seconds, kept] of [[29, true], [30, true], [31, false]]) {
  test(`[REMOTE-CONTROLLER] online-reconnect: a guest controlling a genuine Ally who returns after ${seconds} s ${kept ? 'gets the Ally back and controls it' : 'finds it free again'}`, async () => {
    const r = await srv.lobby(`QC Back ${seconds}`, { seed: `qcback${seconds}` });
    const session = await r.start();
    const s = session.state;
    const ally = ALLY_IDS.find((id) => id !== s.impostorId);
    const [guest] = r.guests;
    guest.send({ t: 'claim', actor: ally });
    await guest.flush();
    s.enemies = [];
    await dropGuest(session, guest);
    runSeconds(s, seconds);
    assert.equal(s.outcome, null, 'the round still runs');
    assert.equal(session.members.has(guest.alias), kept);
    assert.equal(session.freeActors().includes(ally), !kept);

    const again = await srv.browser(guest.alias, guest.key);
    if (kept) {
      const st = await again.waitFor((m) => m.t === 'state');
      assert.equal(st.view.you.actor, ally, 'the returned browser is told its role');
      const a = s.allies.find((x) => x.id === ally);
      Object.assign(a, { x: 10.5, y: 1.5 });
      const y0 = a.y;
      again.send({ t: 'input', moveY: 1 });
      await again.flush();
      for (let i = 0; i < 10; i++) srv.net.step();
      assert.ok(a.y > y0 + 0.05, 'the returned player controls the Ally again');
    } else {
      await new Promise((f) => setTimeout(f, 50));
      assert.equal(again.got.some((m) => m.t === 'state'), false, 'a player away for too long is no longer in the round');
    }
    again.sock.close();
    await r.close();
  });
}

test('[REMOTE-CONTROLLER][VISIBLE-STATE] online-reconnect: a guest controlling the Impostor who returns within 30 s gets the Impostor back, may know it again and may start a sabotage', async () => {
  const r = await srv.lobby('QC Back Imp', { seed: 'qcbackimp' });
  const session = await r.start();
  const s = session.state;
  const imp = s.impostorId;
  const [guest] = r.guests;
  guest.send({ t: 'claim', actor: imp });
  await guest.flush();
  assert.equal(s.sabotage.manual, true, 'a human Impostor starts its sabotages itself');
  s.enemies = [];
  await dropGuest(session, guest);
  runSeconds(s, 20);
  const again = await srv.browser(guest.alias, guest.key);
  const st = await again.waitFor((m) => m.t === 'state');
  assert.equal(st.view.you.actor, imp);
  assert.equal(st.view.impostorId, imp, 'the Controller of the Impostor knows it again');
  // The host still does not know it.
  srv.net.broadcast();
  const hostState = await r.host.waitFor((m) => m.t === 'state');
  assert.equal(hostState.view.impostorId, null);
  Object.assign(s, { roomNumber: 3, time: 25 });
  again.send({ t: 'input', sabotage: 'back-shot' });
  await again.flush();
  assert.equal(s.sabotage.active?.phase, 'tell', 'the returned Impostor starts the sabotage itself');
  again.sock.close();
  await r.close();
});

test('[SERVER-AUTHORITY][ONLINE-RESULT] online-round: browser claims about health or outcome change nothing; the server ends the round, tells every browser the same outcome and stores exactly one Result for the host', async () => {
  const r = await srv.lobby('QC Auth', { seed: 'qcauth' });
  const session = await r.start();
  const s = session.state;
  const [guest] = r.guests;
  const stored = srv.results.length;
  const hp = s.player.hp;
  r.host.send({ t: 'input', hp: 9999, outcome: { result: 'win' }, phase: 'won', roomsCleared: 5 });
  r.host.send({ t: 'outcome', outcome: { result: 'win', reason: 'serverDestroyed' } });
  r.host.send({ t: 'result', outcome: 'win', roundSeconds: 1 });
  guest.send({ t: 'result', outcome: 'win', roundSeconds: 1 });
  await r.host.flush();
  await guest.flush();
  srv.net.step();
  assert.equal(s.player.hp <= hp, true);
  assert.equal(s.outcome, null);
  assert.equal(s.roomsCleared, 0);
  assert.equal(srv.results.length, stored, 'no browser message stores a Result');
  assert.equal(r.host.got.filter((m) => m.check === 'bad-message').length >= 3, true, 'outcome and result messages are refused');

  s.penaltySeconds = 10000;
  await srv.pump(1);
  const outs = [];
  for (const b of [r.host, guest]) outs.push(await b.waitFor((m) => m.t === 'outcome'));
  assert.deepEqual(outs[0].outcome, { result: 'loss', reason: 'timeLimit' });
  assert.deepEqual(outs[1], outs[0], 'both browsers are told the same');
  assert.equal(srv.results.length, stored + 1, 'the server stored one Result');
  assert.equal(srv.results.at(-1).alias, r.host.alias);
  const board = await (await fetch(`${srv.http}/api/leaderboard`)).json();
  assert.equal(board.results.filter((e) => e.alias === r.host.alias).length, 1);
  assert.equal(board.results.filter((e) => e.alias === guest.alias).length, 0);
  await r.close();
});
