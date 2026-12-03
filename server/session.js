// One online round on the game server (aim/tenure/online). The session runs the
// shared simulation, gives every Actor the input of its Controller, a human
// browser or the computer, and tells each player only what they may observe.
// It knows nothing about sockets: a member is { alias, send(message) }.

import { randomInt } from 'node:crypto';
import { allyControllers } from '../shared/allyControllers.js';
import { enemyControllers } from '../shared/enemyControllers.js';
import { GENERATOR_VERSION } from '../shared/levelGenerator.js';
import { MAX_MEMBERS } from '../shared/protocol.js';
import { resultFromRound } from '../shared/resultRules.js';
import { PLAYER_ID, createRound, requestSabotage, step, tellLine } from '../shared/sim.js';

export const AWAY_SECONDS = 30; // how long a dropped player may come back
const EDGE_FIELDS = ['pickup', 'switchWeapon', 'repairPress']; // one step only
const HIDDEN_EVENT_FIELDS = []; // events carry no secret; the Impostor is named only in 'exposed'

// Not the generator of the round: its seed may be known to a player.
const drawActor = (free) => free[randomInt(free.length)];

export class Session {
  constructor({ roomsData, seed, host, version = 'dev', onFinish = () => {}, draw = drawActor }) {
    this.roomsData = roomsData;
    this.seed = seed;
    this.version = version;
    this.onFinish = onFinish;
    this.draw = draw; // (free actor ids) -> one of them
    this.hadController = []; // { alias, actor }: told to the browsers only at the end (CONTROLLER-HIDDEN)
    this.left = new Set(); // who left the running round: they only watch when they join again (ROLE-DRAW)
    this.members = new Map(); // alias -> { alias, send, actor }
    this.inputs = new Map(); // actor id -> latest input
    this.pendingEvents = [];
    this.started = false;
    this.finished = false;
    this.host = host.alias;
    this.state = null;
    this.addMember(host, PLAYER_ID);
  }

  addMember(client, actor = null) {
    if (this.members.size >= MAX_MEMBERS) return 'full';
    if (this.members.has(client.alias)) return 'already-in';
    this.members.set(client.alias, { alias: client.alias, send: client.send, actor, away: null, watchOnly: this.left.has(client.alias) });
    return null;
  }

  /** The connection of a player dropped: the player keeps the role for a while, the computer plays it meanwhile. */
  setAway(alias) {
    const m = this.members.get(alias);
    if (!m) return;
    m.away = 0;
    m.send = () => {};
    if (m.actor) this.inputs.delete(m.actor); // no stale input keeps the Actor walking
  }

  /** A returning player gets a new connection and its role back. */
  comeBack(alias, send) {
    const m = this.members.get(alias);
    if (!m) return false;
    m.away = null;
    m.send = send;
    return true;
  }

  /** Players away for longer than AWAY_SECONDS; the Lobby removes them. */
  expired() {
    return [...this.members.values()].filter((m) => m.away !== null && m.away !== undefined && m.away > AWAY_SECONDS * 60).map((m) => m.alias);
  }

  /** The Allies and enemies that have no human Controller. Never sent to a browser (CONTROLLER-HIDDEN). */
  freeActors() {
    const taken = new Set([...this.members.values()].map((m) => m.actor));
    const ids = this.state ? [...this.state.allies.map((a) => a.id), ...this.state.enemies.map((e) => e.id)] : ['a1', 'a2', 'a3'];
    return ids.filter((id) => !taken.has(id));
  }

  /** The server gives a player the Controller of an Actor (ROLE-DRAW). */
  give(alias, actor) {
    const m = this.members.get(alias);
    m.actor = actor;
    this.hadController.push({ alias, actor });
    this.#syncManual();
  }

  /** ROLE-DRAW: every guest without a role draws a free Ally or living enemy, the Impostor included. */
  #drawRoles() {
    for (const m of this.members.values()) {
      if (m.actor || m.alias === this.host || m.watchOnly || m.away !== null) continue;
      const free = this.freeActors();
      const actor = free.length ? this.draw(free) : null;
      if (actor) this.give(m.alias, actor);
    }
  }

  #release(alias) {
    const m = this.members.get(alias);
    if (!m || !m.actor || alias === this.host) return;
    this.inputs.delete(m.actor);
    m.actor = null;
    this.#syncManual();
  }

  removeMember(alias) {
    if (alias === this.host) {
      // The host leaving ends the round: nobody else controls the player.
      for (const m of this.members.values()) {
        if (m.alias !== alias && !this.finished) m.send({ t: 'ended', message: 'The host has left. The round is over.' });
      }
      this.members.clear();
      this.finished = true;
      return 'host-left';
    }
    if (this.started) this.left.add(alias);
    this.#release(alias);
    this.members.delete(alias);
    return null;
  }

  start() {
    if (this.started) return 'already-started';
    this.state = createRound({ roomsData: this.roomsData, seed: this.seed });
    this.#drawRoles();
    this.#syncManual();
    this.started = true;
    return null;
  }

  /** A human Impostor starts its sabotages itself, otherwise the simulation does (REMOTE-CONTROLLER). */
  #syncManual() {
    if (!this.state) return;
    this.state.sabotage.manual = [...this.members.values()].some((m) => m.actor === this.state.impostorId);
  }

  setInput(alias, msg) {
    const m = this.members.get(alias);
    if (!m || !m.actor || !this.started) return;
    const { t, sabotage, ...input } = msg; // eslint-disable-line no-unused-vars
    const previous = this.inputs.get(m.actor) ?? {};
    const merged = { ...previous, ...input };
    // Presses of earlier messages that no step has used yet are not lost.
    for (const f of EDGE_FIELDS) merged[f] = Boolean(input[f] || previous[f]);
    this.inputs.set(m.actor, merged);
    if (sabotage && m.actor === this.state.impostorId) {
      const why = requestSabotage(this.state, sabotage);
      if (why) m.send({ t: 'error', message: `The sabotage does not start (${why}).`, check: why });
    }
  }

  #takeInput(actor) {
    const input = this.inputs.get(actor) ?? {};
    const copy = { ...input };
    for (const f of EDGE_FIELDS) if (input[f]) input[f] = false; // used once
    return copy;
  }

  /** One fixed simulation step. */
  tick() {
    if (!this.started || this.finished) return;
    const humans = new Set([...this.members.values()].map((m) => m.actor).filter(Boolean));
    const computer = { ...allyControllers(this.state), ...enemyControllers(this.state) };
    const controllers = {};
    for (const [id, ctl] of Object.entries(computer)) if (!humans.has(id)) controllers[id] = ctl;
    for (const id of humans) controllers[id] = () => this.#takeInput(id);

    for (const m of this.members.values()) if (m.away !== null && m.away !== undefined) m.away += 1;

    step(this.state, controllers);
    this.pendingEvents.push(...this.state.events.splice(0).map((e) => this.#publicEvent(e)));

    // An actor that is gone (an Ally destroyed, an enemy defeated) leaves its player without a Controller.
    const alive = new Set([PLAYER_ID, ...this.state.allies.map((a) => a.id), ...this.state.enemies.map((e) => e.id)]);
    for (const m of this.members.values()) {
      if (m.actor && !alive.has(m.actor)) {
        const lost = m.actor;
        this.inputs.delete(lost);
        m.actor = null;
        m.send({ t: 'actor-lost', actor: lost });
      }
    }
    if (!this.state.outcome) this.#drawRoles();
    this.#syncManual();

    if (this.state.outcome && !this.finished) this.#finish();
  }

  #publicEvent(e) {
    const copy = { ...e };
    for (const f of HIDDEN_EVENT_FIELDS) delete copy[f];
    return copy;
  }

  #finish() {
    this.finished = true;
    const result = resultFromRound(this.state, { generatorVersion: GENERATOR_VERSION, version: this.version });
    // ONLINE-RESULT: the game server stores the Result itself; no browser submits it.
    this.onFinish({ alias: this.host, ...result });
    for (const m of this.members.values()) {
      m.send({ t: 'outcome', outcome: this.state.outcome, impostorId: this.state.impostorId, result, controllers: this.hadController });
    }
  }

  /** Sends every member the state they may observe (VISIBLE-STATE). */
  broadcast() {
    if (!this.started) return;
    const events = this.pendingEvents.splice(0);
    for (const m of this.members.values()) m.send({ t: 'state', view: this.viewFor(m), events });
  }

  /**
   * What one player may observe. It is an explicit list, not a copy of the state, so that nothing
   * is sent by accident: in particular the browser never learns which Ally is the Impostor before
   * the player does (the controller of the Impostor, after it is exposed, or when the round is over).
   */
  viewFor(member) {
    const s = this.state;
    const knowsImpostor = member.actor === s.impostorId || s.impostorExposed || Boolean(s.outcome);
    return {
      you: { alias: member.alias, actor: member.actor, host: member.alias === this.host },
      tick: s.tick,
      time: s.time,
      penaltySeconds: s.penaltySeconds,
      phase: s.phase,
      roomNumber: s.roomNumber,
      roomsCleared: s.roomsCleared,
      exitOpen: s.exitOpen,
      room: { number: s.room.number, width: s.room.width, height: s.room.height, tiles: s.room.tiles },
      player: { x: s.player.x, y: s.player.y, aimX: s.player.aimX, aimY: s.player.aimY, hp: s.player.hp, weapons: [...s.player.weapons], held: s.player.held, jam: s.player.jam },
      allies: s.allies.map((a) => ({ id: a.id, x: a.x, y: a.y, hp: a.hp })),
      enemies: s.enemies.map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp })),
      chests: s.chests.map((c) => ({ id: c.id, x: c.x, y: c.y, weapon: c.weapon, taken: c.taken })),
      packs: s.packs.map((h) => ({ id: h.id, x: h.x, y: h.y })),
      shots: s.shots.map((x) => ({ id: x.id, owner: x.owner.startsWith('a') ? 'ally' : x.owner, x: x.x, y: x.y })),
      server: s.server ? { x: s.server.x, y: s.server.y, hp: s.server.hp, box: s.server.box } : null,
      // A tell and a false tell look the same. Sorted, because the simulation enters the Impostor first
      // and the order of the keys would name it.
      glitch: Object.fromEntries(Object.entries(s.glitch).sort(([a], [b]) => (a < b ? -1 : 1))),
      // The red aim line of a back shot is part of the tell (it shows where the shot comes from).
      tellLine: tellLine(s),
      sabotageStarted: s.sabotage.started, // Shift works after the first tell
      impostorId: knowsImpostor ? s.impostorId : null,
      outcome: s.outcome,
    };
  }
}
