import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Lobby } from '../server/lobby.js';
import { GENERATOR_VERSION } from '../shared/levelGenerator.js';
import { checkClientMessage } from '../shared/protocol.js';
import { checkResult } from '../shared/resultRules.js';
import { snapshot } from '../shared/sim.js';
import { TUNING } from '../shared/tuning.js';

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));

/** A fake browser: it keeps every message it receives. */
const client = (alias) => {
  const c = { alias, got: [], send: (m) => c.got.push(m) };
  c.last = (t) => c.got.findLast((m) => m.t === t);
  return c;
};
const setup = (opts = {}) => {
  const results = [];
  const lobby = new Lobby({ roomsData, version: 'v-test', onResult: (r) => results.push(r), newCode: () => 'ABCD', newSeed: () => 'online1', ...opts });
  const host = client('Host');
  lobby.handle(host, { t: 'create' });
  return { lobby, host, results, session: () => lobby.sessions.get('ABCD') };
};
/** Puts the Allies on the free top row of room 1, out of the way of the player. */
const park = (state) => state.allies.forEach((a, i) => Object.assign(a, { x: 10.5 + i, y: 1.5 }));
const ticks = (lobby, n) => {
  for (let i = 0; i < n; i++) lobby.tick();
};

test('messages are checked before anything happens', () => {
  assert.ok(checkClientMessage(null));
  assert.ok(checkClientMessage({ t: 'nope' }));
  assert.ok(checkClientMessage({ t: 'join', code: 'x' }));
  assert.ok(checkClientMessage({ t: 'claim', actor: 'player' }), 'nobody claims the player');
  assert.ok(checkClientMessage({ t: 'input', moveX: 'left' }));
  assert.equal(checkClientMessage({ t: 'input', moveX: 1, aimX: 3.5, fire: true }), null);
  const { lobby } = setup();
  const stranger = client('Stranger');
  lobby.handle(stranger, { t: 'bogus' });
  assert.equal(stranger.last('error').check, 'bad-message');
  lobby.handle(stranger, { t: 'input', moveX: 1 });
  assert.equal(stranger.last('error').check, 'not-in-session');
});

test('a player creates a lobby with a code, another joins, both see who is there', () => {
  const { lobby, host } = setup();
  assert.equal(host.last('created').code, 'ABCD');
  const guest = client('Guest');
  lobby.handle(guest, { t: 'join', code: 'abcd' });
  const l = host.last('lobby');
  assert.deepEqual(l.members.map((m) => m.alias), ['Host', 'Guest']);
  assert.equal(l.members[0].actor, 'player', 'the host controls the player');
  assert.equal(l.members[1].actor, null);
  assert.deepEqual(l.free, ['a1', 'a2', 'a3']);
  lobby.handle(client('Late'), { t: 'join', code: 'ZZZZ' });
});

test('a wrong code, a second lobby for the same player and a full lobby are refused', () => {
  const { lobby, host } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ZZZZ' });
  assert.equal(g.last('error').check, 'no-such-code');
  lobby.handle(host, { t: 'create' });
  assert.equal(host.last('error').check, 'already-in');
  for (let i = 0; i < 9; i++) lobby.handle(client(`P${i}`), { t: 'join', code: 'ABCD' });
  const extra = client('Extra');
  lobby.handle(extra, { t: 'join', code: 'ABCD' });
  assert.equal(extra.last('error').check, 'full');
});

test('REMOTE-CONTROLLER: a guest takes an Ally, nobody takes it twice, the host keeps the player', () => {
  const { lobby, host, session } = setup();
  const g1 = client('G1');
  const g2 = client('G2');
  lobby.handle(g1, { t: 'join', code: 'ABCD' });
  lobby.handle(g2, { t: 'join', code: 'ABCD' });
  lobby.handle(g1, { t: 'claim', actor: 'a2' });
  assert.equal(session().members.get('G1').actor, 'a2');
  lobby.handle(g2, { t: 'claim', actor: 'a2' });
  assert.equal(g2.last('error').check, 'not-available');
  lobby.handle(host, { t: 'claim', actor: 'a1' });
  assert.equal(host.last('error').check, 'host-controls-the-player');
  lobby.handle(g1, { t: 'claim', actor: 'a3' });
  assert.equal(g1.last('error').check, 'already-controlling');
  assert.ok(!host.last('lobby').free.includes('a2'));
  lobby.handle(g1, { t: 'release' });
  assert.ok(host.last('lobby').free.includes('a2'));
});

test('only the host starts the round, and only once', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(g, { t: 'start' });
  assert.equal(g.last('error').check, 'not-host');
  lobby.handle(host, { t: 'start' });
  assert.equal(session().started, true);
  lobby.handle(host, { t: 'start' });
  assert.equal(host.last('error').check, 'already-started');
});

test('inputs: the host moves the player, the guest moves the claimed Ally, the other Allies stay computer-controlled', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(g, { t: 'claim', actor: 'a1' });
  lobby.handle(host, { t: 'start' });
  const s = session().state;
  park(s);
  const p0 = { x: s.player.x, y: s.player.y };
  const a1 = { x: s.allies[0].x, y: s.allies[0].y };
  const a2 = { x: s.allies[1].x, y: s.allies[1].y };
  lobby.handle(host, { t: 'input', moveX: 1, aimX: 9, aimY: 7 });
  lobby.handle(g, { t: 'input', moveY: 1 });
  ticks(lobby, 60);
  assert.ok(s.player.x > p0.x + 1, 'the player went right');
  assert.ok(Math.abs(s.allies[0].x - a1.x) < 0.01 && s.allies[0].y > a1.y + 1, 'the claimed Ally went down, as its guest said');
  assert.notDeepEqual({ x: s.allies[1].x, y: s.allies[1].y }, a2, 'a computer Ally follows the player');
});

test('a guest cannot move the player or another Actor', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  const s = session().state;
  const p = { x: s.player.x, y: s.player.y };
  lobby.handle(g, { t: 'input', moveX: 1 });
  ticks(lobby, 30);
  assert.equal(s.player.x, p.x, 'a guest without an Actor controls nothing');
});

test('a guest can take an enemy once the round runs', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  const enemy = session().state.enemies[0];
  lobby.handle(g, { t: 'claim', actor: enemy.id });
  assert.equal(session().members.get('G').actor, enemy.id);
  const x = enemy.x;
  lobby.handle(host, { t: 'input' });
  session().state.roomTick = 999;
  lobby.handle(g, { t: 'input', moveX: -1 });
  ticks(lobby, 30);
  assert.ok(enemy.x < x - 1, 'the enemy went where its guest sent it');
});

test('a human Impostor chooses its sabotage within the pace rules', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  const imp = session().state.impostorId;
  lobby.handle(g, { t: 'claim', actor: imp });
  const s = session().state;
  assert.equal(s.sabotage.manual, true);
  s.roomNumber = 3; s.enemies = []; s.time = 30; s.tick = 1800;
  ticks(lobby, 60 * 40);
  assert.equal(s.sabotage.started, 0, 'the simulation starts no sabotage by itself');
  lobby.handle(g, { t: 'input', sabotage: 'weapon-jam' });
  assert.equal(s.sabotage.active?.id, 'weapon-jam');
  lobby.handle(g, { t: 'input', sabotage: 'back-shot' });
  assert.equal(g.last('error').check, 'not-allowed-now', 'one at a time');
});

test('the Impostor cannot sabotage before the pace rules allow it', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  lobby.handle(g, { t: 'claim', actor: session().state.impostorId });
  lobby.handle(g, { t: 'input', sabotage: 'weapon-jam' });
  assert.equal(g.last('error').check, 'not-allowed-now');
  assert.equal(session().state.sabotage.started, 0);
});

test('VISIBLE-STATE: only the controller of the Impostor learns who it is, the others learn it at the end', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  const h = client('H');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(h, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  const imp = session().state.impostorId;
  lobby.handle(g, { t: 'claim', actor: imp });
  ticks(lobby, 2);
  lobby.broadcast();
  assert.equal(host.last('state').view.impostorId, null);
  assert.equal(h.last('state').view.impostorId, null);
  assert.equal(g.last('state').view.impostorId, imp);
  for (const c of [host, h]) {
    const text = JSON.stringify(c.got);
    assert.ok(!/impostor/i.test(text.replace(/"impostorId":null/g, '')), 'nothing else about the Impostor is sent');
  }
  // the end of the round reveals it to everyone
  session().state.penaltySeconds = TUNING.timeLimitSeconds;
  ticks(lobby, 1);
  assert.equal(host.last('outcome').impostorId, imp);
});

test('the state holds no secret even during a tell: two Allies glitch, no one is named', () => {
  const { lobby, host, session } = setup();
  lobby.handle(host, { t: 'start' });
  const s = session().state;
  s.roomNumber = 3; s.enemies = []; s.time = 25; s.tick = 1500;
  ticks(lobby, 60 * 3);
  lobby.broadcast();
  const v = host.last('state').view;
  assert.equal(v.impostorId, null);
  assert.ok(!('sabotage' in v) && !('glitchIds' in v));
});

test('an Actor that is gone leaves its player without a Controller', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  lobby.handle(g, { t: 'claim', actor: 'a3' });
  const s = session().state;
  s.allies = s.allies.filter((a) => a.id !== 'a3');
  ticks(lobby, 1);
  assert.equal(g.last('actor-lost').actor, 'a3');
  assert.equal(session().members.get('G').actor, null);
});

test('ONLINE-RESULT: the server stores the Result itself, once, and tells everyone the outcome', () => {
  const { lobby, host, results, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  session().state.penaltySeconds = TUNING.timeLimitSeconds + 1;
  ticks(lobby, 5);
  assert.equal(results.length, 1);
  assert.equal(results[0].alias, 'Host');
  assert.equal(results[0].version, 'v-test');
  assert.equal(checkResult(results[0], { generatorVersion: GENERATOR_VERSION }), null, 'the Result passes every check of SubmitResult');
  for (const c of [host, g]) assert.deepEqual(c.last('outcome').outcome, { result: 'loss', reason: 'timeLimit' });
  assert.equal(lobby.sessions.size, 0, 'the finished round is cleaned up');
  ticks(lobby, 5);
  assert.equal(results.length, 1);
  const again = client('Host');
  lobby.handle(again, { t: 'create' });
  assert.ok(again.last('created'), 'the host can start the next round');
});

test('a guest who leaves frees the Actor, a host who leaves ends the round', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(g, { t: 'claim', actor: 'a1' });
  lobby.handle(host, { t: 'start' });
  lobby.disconnect(g);
  assert.ok(session().freeActors().includes('a1'));
  assert.ok(!session().members.has('G'));
  lobby.disconnect(host);
  assert.equal(lobby.sessions.size, 0);
  assert.equal(lobby.where.size, 0);
});

test('two online rounds with the same seed and the same inputs are the same round', () => {
  const play = () => {
    const { lobby, host, session } = setup();
    const g = client('G');
    lobby.handle(g, { t: 'join', code: 'ABCD' });
    lobby.handle(g, { t: 'claim', actor: 'a2' });
    lobby.handle(host, { t: 'start' });
    for (let i = 0; i < 300; i++) {
      if (i % 50 === 0) {
        lobby.handle(host, { t: 'input', moveX: i % 100 ? 0 : 1, aimX: 9, aimY: 7, fire: i % 100 === 0 });
        lobby.handle(g, { t: 'input', moveY: i % 100 ? 1 : -1 });
      }
      lobby.tick();
    }
    return snapshot(session().state);
  };
  assert.deepEqual(play(), play());
});

test('single player stays: a round with only the host runs with computer Allies', () => {
  const { lobby, host, session } = setup();
  lobby.handle(host, { t: 'start' });
  const s = session().state;
  park(s);
  const a = { x: s.allies[0].x, y: s.allies[0].y };
  const p0 = s.player.x;
  lobby.handle(host, { t: 'input', moveX: 1 });
  ticks(lobby, 120);
  assert.ok(s.player.x > p0 + 1, 'the player moved');
  assert.notDeepEqual({ x: s.allies[0].x, y: s.allies[0].y }, a, 'the computer Allies follow');
});
