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
  const lobby = new Lobby({ roomsData, version: 'v-test', onResult: (r) => results.push(r), newCode: () => 'ABCD', newSeed: () => 'online1', draw: () => null, ...opts });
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
  assert.ok(checkClientMessage({ t: 'claim', actor: 'player' }), 'nobody chooses a role');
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
  assert.ok(!('free' in l) && l.members.every((m) => !('actor' in m)), 'no roles in the lobby (CONTROLLER-HIDDEN)');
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

test('ROLE-DRAW: the start gives every guest a different free Actor, the host keeps the player, nobody chooses', () => {
  const { lobby, host, session } = setup({ draw: (free) => free.at(-1) });
  const guests = ['G1', 'G2', 'G3'].map(client);
  for (const g of guests) lobby.handle(g, { t: 'join', code: 'ABCD' });
  for (const t of ['claim', 'release']) {
    lobby.handle(guests[0], { t, actor: 'a1' });
    assert.equal(guests[0].last('error').check, 'bad-message');
  }
  assert.equal(session().members.get('G1').actor, null, 'no role before the start');
  lobby.handle(host, { t: 'start' });
  const actors = guests.map((g) => session().members.get(g.alias).actor);
  assert.equal(new Set(actors).size, 3);
  assert.ok(actors.every((id) => id && id !== 'player'));
  assert.equal(session().members.get('Host').actor, 'player');
});

test('ROLE-DRAW: the default draw reaches every Ally, the Impostor too, and every enemy', () => {
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const { lobby, host, session } = setup({ draw: undefined });
    lobby.handle(client('G'), { t: 'join', code: 'ABCD' });
    lobby.handle(host, { t: 'start' });
    seen.add(session().members.get('G').actor);
    if (i === 399) for (const a of [...session().state.allies, ...session().state.enemies]) assert.ok(seen.has(a.id), a.id);
  }
});

test('ROLE-DRAW: a late guest and a guest whose Actor is gone draw; who left and comes back only watches', () => {
  const { lobby, host, session } = setup({ draw: (free) => free[0] });
  lobby.handle(host, { t: 'start' });
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  ticks(lobby, 1);
  const first = session().members.get('G').actor;
  assert.equal(first, 'a1');
  session().state.allies = session().state.allies.filter((a) => a.id !== first);
  ticks(lobby, 1);
  assert.equal(g.last('actor-lost').actor, first);
  assert.equal(session().members.get('G').actor, 'a2');
  lobby.disconnect(g);
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  ticks(lobby, 2);
  assert.equal(session().members.get('G').actor, null, 'leaving and joining again is no second draw');
});

test('CONTROLLER-HIDDEN: during the round no message says who has which Actor, the outcome does', () => {
  const { lobby, host, session } = setup({ draw: (free) => free[0] });
  const g = client('G');
  const watcher = client('W');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  session().left.add('W');
  lobby.handle(watcher, { t: 'join', code: 'ABCD' });
  const shape = (c) => c.got.filter((m) => m.t === 'lobby').map((m) => [Object.keys(m).sort(), m.members.map((x) => Object.keys(x))]);
  ticks(lobby, 3);
  lobby.broadcast();
  lobby.drop(g);
  ticks(lobby, 3);
  lobby.reconnect(g);
  lobby.broadcast();
  for (const c of [host, watcher]) {
    for (const [keys, members] of shape(c)) {
      assert.deepEqual(keys, ['code', 'host', 'members', 'started', 't']);
      assert.ok(members.every((k) => k.length === 1 && k[0] === 'alias'));
    }
    for (const m of c.got.filter((x) => x.t === 'state')) {
      assert.ok(!('free' in m.view));
      assert.ok(!JSON.stringify({ ...m, view: { ...m.view, you: null } }).includes('"G"'), 'the guest is not named in a state');
      assert.deepEqual([...new Set(m.view.allies.map((a) => Object.keys(a).join()))], ['id,x,y,hp']);
    }
    assert.equal(c.last('actor-lost'), undefined);
  }
  assert.equal(g.last('state').view.you.actor, 'a1', 'the guest knows the own role');
  session().state.penaltySeconds = TUNING.timeLimitSeconds + 1;
  ticks(lobby, 1);
  for (const c of [host, g, watcher]) assert.deepEqual(c.last('outcome').controllers, [{ alias: 'G', actor: 'a1' }]);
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

test('inputs: the host moves the player, the guest moves the drawn Ally, the other Allies stay computer-controlled', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  session().give('G', 'a1');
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
  assert.ok(Math.abs(s.allies[0].x - a1.x) < 0.01 && s.allies[0].y > a1.y + 1, 'the drawn Ally went down, as its guest said');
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

test('a guest can have an enemy', () => {
  const { lobby, host, session } = setup();
  const g = client('G');
  lobby.handle(g, { t: 'join', code: 'ABCD' });
  lobby.handle(host, { t: 'start' });
  const enemy = session().state.enemies[0];
  session().give('G', enemy.id);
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
  session().give('G', imp);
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
  session().give('G', session().state.impostorId);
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
  session().give('G', imp);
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
  session().give('G', 'a3');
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
  session().give('G', 'a1');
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
    session().give('G', 'a2');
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

test('online-round: the guests are told when the host leaves, in the lobby, in the round and after being away too long', () => {
  for (const how of ['lobby', 'round', 'away']) {
    const { lobby, host } = setup();
    const g = client('G');
    lobby.handle(g, { t: 'join', code: 'ABCD' });
    if (how !== 'lobby') lobby.handle(host, { t: 'start' });
    if (how === 'away') {
      lobby.drop(host);
      for (let i = 0; i < 31 * 60; i++) {
        const s = lobby.sessions.get('ABCD')?.state;
        if (s) s.player.hp = 100;
        lobby.tick();
      }
    } else lobby.handle(host, { t: 'leave' });
    assert.match(g.last('ended')?.message ?? '', /host has left/, how);
    assert.equal(lobby.sessions.size, 0);
  }
});

test('online-round: the view holds the health packs of the room', () => {
  const { lobby, host, session } = setup();
  lobby.handle(host, { t: 'start' });
  session().state.packs.push({ id: 'h1-e1', x: 3, y: 4 });
  lobby.broadcast();
  assert.deepEqual(host.last('state').view.packs, [{ id: 'h1-e1', x: 3, y: 4 }]);
});
