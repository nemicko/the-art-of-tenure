// QC acceptance tests for PR #24: tenure.online VISIBLE-STATE, gate online-visible-state
// ("No message to a browser names the Impostor before its player may know it, neither by a
// field nor by the order of fields") and tenure.gameplay Record Sabotage row back-shot.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ALLY_IDS, startSabotage } from '../../shared/sim.js';
import { points, sessionAt, startServer } from './support.js';

const SEEDS = Array.from({ length: 40 }, (_, i) => `qc-glitch-${i}`);
const pairKey = (ids) => [...ids].sort().join('+');

/**
 * Collects, for every unordered pair of glitching Allies, the JSON a browser receives in `glitch`,
 * split by which of the two is the Impostor. If the JSON differs between the two choices, the
 * message tells the Impostor apart.
 */
function collect(makeTell) {
  const byPair = new Map(); // 'a1+a2' -> Map(impostor -> Set(json))
  for (const seed of SEEDS) {
    for (const imp of ALLY_IDS) {
      const { session, s, hostView } = sessionAt({ seed, impostorId: imp });
      makeTell(s, session);
      const ids = s.sabotage.active?.glitchIds;
      assert.ok(ids && ids.length === 2, `seed ${seed}: a tell with two glitching Allies runs`);
      const view = hostView();
      assert.equal(view.impostorId, null, 'the host does not know the Impostor yet');
      const json = JSON.stringify(view.glitch);
      const key = pairKey(Object.keys(view.glitch).filter((id) => ids.includes(id)));
      if (!byPair.has(key)) byPair.set(key, new Map());
      const m = byPair.get(key);
      if (!m.has(imp)) m.set(imp, new Set());
      m.get(imp).add(json);
    }
  }
  return byPair;
}

function assertNoOrderLeak(byPair) {
  let compared = 0;
  for (const [pair, m] of byPair) {
    const [x, y] = pair.split('+');
    if (!m.has(x) || !m.has(y)) continue;
    compared += 1;
    assert.deepEqual(
      [...m.get(x)].sort(),
      [...m.get(y)].sort(),
      `glitch of the pair ${pair} looks different when ${x} or ${y} is the Impostor: ${[...m.get(x)]} vs ${[...m.get(y)]}`,
    );
  }
  assert.equal(compared, 3, 'every pair of Allies was seen with either one as the Impostor');
}

test('[VISIBLE-STATE] glitch order: the two glitching Allies of a tell look the same whichever is the Impostor (40 seeds x 3 Impostors, tell started by a human Impostor)', () => {
  const byPair = collect((s) => assert.equal(startSabotage(s, 'weapon-jam'), null));
  assertNoOrderLeak(byPair);
});

test('[VISIBLE-STATE] glitch order: the same holds for tells the computer Impostor starts in the running simulation (40 seeds x 3 Impostors)', () => {
  const byPair = collect((s, session) => {
    // The simulation starts a sabotage itself at the first step where the pace rules allow it.
    for (let i = 0; i < 5 && !s.sabotage.active; i++) session.tick();
  });
  assertNoOrderLeak(byPair);
});

test('[VISIBLE-STATE] glitch values: during a tell the Impostor and its partner have the same glitch time, also when a false tell ran before', () => {
  for (const seed of SEEDS.slice(0, 15)) {
    for (const imp of ALLY_IDS) {
      const { s, hostView } = sessionAt({ seed, impostorId: imp });
      const genuine = ALLY_IDS.filter((id) => id !== imp);
      s.glitch[genuine[0]] = 0.5; // a false tell is still running
      assert.equal(startSabotage(s, 'weapon-jam'), null);
      const [i, p] = s.sabotage.active.glitchIds;
      const view = hostView();
      const keys = Object.keys(view.glitch);
      assert.deepEqual(keys, [...keys].sort(), 'the order of the glitches does not depend on the Impostor');
      assert.equal(view.glitch[i], view.glitch[p], `seed ${seed}: Impostor ${i} and partner ${p} glitch for the same time`);
    }
  }
});

test('[VISIBLE-STATE] back-shot: during the tell the red aim line runs from both glitching Allies, so it does not single out the Impostor (Record Sabotage back-shot)', () => {
  const failures = [];
  for (const imp of ALLY_IDS) {
    const { s, hostView } = sessionAt({ seed: `qc-backshot-${imp}`, impostorId: imp });
    s.allies.forEach((a, i) => Object.assign(a, { x: 4.5 + 3 * i, y: 5.5 })); // three distinct places
    assert.equal(startSabotage(s, 'back-shot'), null, 'the back-shot tell starts');
    assert.equal(s.sabotage.active.phase, 'tell');
    const glitching = s.sabotage.active.glitchIds;
    assert.equal(glitching.length, 2, 'two Allies glitch during the tell');
    const view = hostView();
    assert.equal(view.impostorId, null);
    assert.notEqual(view.tellLine, null, 'the aim line is shown during the tell');
    const shown = points(view.tellLine);
    for (const id of glitching) {
      const a = s.allies.find((x) => x.id === id);
      if (!shown.some((pt) => pt.x === a.x && pt.y === a.y)) {
        failures.push(`Impostor ${imp}: no aim line from glitching Ally ${id}${id === imp ? ' (Impostor)' : ' (genuine partner)'}; tellLine = ${JSON.stringify(view.tellLine)}`);
      }
    }
  }
  assert.deepEqual(failures, [], `the aim line names the Impostor:\n${failures.join('\n')}`);
});

// --- Over the real WebSocket protocol ---

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv.stop());

const SECRET_KEYS = /^(glitchIds|perAction|sabotageLog|seed|rng|manual|impostorExposed|genuine.*)$/i;

/** Walks a message; calls visit(pathPattern, value, isKey) for every value and key. Array indices become []. */
function walk(value, path, visit) {
  if (Array.isArray(value)) return value.forEach((v) => walk(v, `${path}[]`, visit));
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const ally = ALLY_IDS.includes(k);
      visit(`${path}.${ally ? '{ally}' : k}`, k, true);
      walk(v, `${path}.${ally ? '{ally}' : k}`, visit);
    }
    return undefined;
  }
  return visit(path, value, false);
}

test('[VISIBLE-STATE] no message to the host, to a guest with a genuine Ally or to a guest without a role names the Impostor before the end, by field, by key or by order (3 seeds, real WebSockets)', async () => {
  const findings = [];
  for (const seed of ['qcvis1', 'qcvis2', 'qcvis3']) {
    const r = await srv.lobby(`QC Vis ${seed}`, { seed, guests: 2 });
    const session = await r.start();
    const s = session.state;
    const imp = s.impostorId;
    const genuine = ALLY_IDS.filter((id) => id !== imp);
    const [withAlly, spectator] = r.guests;
    withAlly.send({ t: 'claim', actor: genuine[0] });
    await withAlly.flush();
    Object.assign(s, { roomNumber: 3, enemies: [], time: 25, tick: 1500 });
    let tells = 0;
    for (let i = 0; i < 160; i++) {
      s.player.hp = 100;
      await srv.pump(3);
      if (s.sabotage.active?.phase === 'tell' && Object.keys(s.glitch).length >= 2) tells += 1;
    }
    assert.ok(tells > 0, `seed ${seed}: the computer Impostor started at least one tell`);
    s.penaltySeconds = 10000; // the round ends; now the Impostor may be named
    await srv.pump(1);
    for (const b of [r.host, withAlly, spectator]) {
      const out = await b.waitFor((m) => m.t === 'outcome');
      assert.equal(out.impostorId, imp, 'the end of the round names the Impostor');
    }

    for (const [who, b] of [['host', r.host], ['guest with genuine Ally', withAlly], ['guest without role', spectator]]) {
      const end = b.got.findIndex((m) => m.t === 'outcome' || (m.t === 'state' && m.view.outcome));
      const before = b.got.slice(0, end);
      assert.ok(before.some((m) => m.t === 'state' && Object.keys(m.view.glitch).length >= 2), `${who} saw a tell`);
      const impPaths = new Set();
      const genuinePaths = new Set();
      for (const m of before) {
        walk(m, m.t, (path, value, isKey) => {
          const name = path.split('.').at(-1);
          if (!isKey && /impostor/i.test(name) && value !== null) findings.push(`${seed} ${who}: ${path} = ${value}`);
          if (isKey && SECRET_KEYS.test(value)) findings.push(`${seed} ${who}: secret field ${path}`);
          if (value === imp) impPaths.add(path);
          if (genuine.includes(value)) genuinePaths.add(path);
        });
        if (m.t === 'state') {
          const keys = Object.keys(m.view.glitch);
          if (keys.join() !== [...keys].sort().join()) findings.push(`${seed} ${who}: glitch keys in order ${keys}`);
        }
      }
      for (const p of impPaths) if (!genuinePaths.has(p)) findings.push(`${seed} ${who}: only the Impostor ever appears at ${p}`);
    }
    await r.close();
  }
  assert.deepEqual(findings, [], findings.join('\n'));
});
