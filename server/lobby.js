// Lobbies and online rounds (aim/tenure/online). The Lobby turns messages of
// authenticated browsers (shared/protocol.js) into actions of a Session and
// answers them. It knows nothing about sockets: a client is { alias, send(message) }.

import { randomInt } from 'node:crypto';
import { MAX_MEMBERS, checkClientMessage } from '../shared/protocol.js';
import { isValidSeed, randomSeed } from '../shared/rng.js';
import { Session } from './session.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0, 1, I, O

export const defaultCode = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export class Lobby {
  /**
   * roomsData : the parsed design/rooms/rooms.json
   * onResult  : called with the Result of a finished online round (the game server stores it, ONLINE-RESULT)
   * newCode, newSeed : injectable for tests
   */
  constructor({ roomsData, version = 'dev', onResult = () => {}, newCode = defaultCode, newSeed = randomSeed, maxSessions = 100 }) {
    this.roomsData = roomsData;
    this.version = version;
    this.onResult = onResult;
    this.newCode = newCode;
    this.newSeed = newSeed;
    this.maxSessions = maxSessions;
    this.sessions = new Map(); // code -> Session
    this.where = new Map(); // alias -> code
  }

  /** Handles one message of a client. Never throws on bad input; the client gets an error message. */
  handle(client, msg) {
    const bad = checkClientMessage(msg);
    if (bad) return this.#error(client, bad, 'bad-message');
    const session = this.#sessionOf(client);

    switch (msg.t) {
      case 'create': return this.#create(client, msg);
      case 'join': return this.#join(client, msg);
      case 'leave': return this.disconnect(client);
      default:
    }
    if (!session) return this.#error(client, 'You are not in a round.', 'not-in-session');

    if (msg.t === 'claim') {
      const why = session.claim(client.alias, msg.actor);
      if (why) return this.#error(client, `This role is not possible (${why}).`, why);
    } else if (msg.t === 'release') session.release(client.alias);
    else if (msg.t === 'start') {
      if (client.alias !== session.host) return this.#error(client, 'Only the player who created the round starts it.', 'not-host');
      const why = session.start();
      if (why) return this.#error(client, `The round is already running (${why}).`, why);
    } else if (msg.t === 'input') return session.setInput(client.alias, msg);
    this.#announce(session);
    return undefined;
  }

  #create(client, msg) {
    if (this.where.has(client.alias)) return this.#error(client, 'You are already in a round.', 'already-in');
    if (this.sessions.size >= this.maxSessions) return this.#error(client, 'Too many rounds are running.', 'busy');
    if (msg.seed != null && !isValidSeed(msg.seed)) return this.#error(client, 'This seed is not accepted.', 'seed');
    let code = this.newCode();
    for (let i = 0; this.sessions.has(code) && i < 50; i++) code = this.newCode();
    const session = new Session({
      roomsData: this.roomsData,
      seed: msg.seed ?? this.newSeed(),
      host: client,
      version: this.version,
      onFinish: (result) => this.onResult(result),
    });
    this.sessions.set(code, session);
    this.where.set(client.alias, code);
    session.code = code;
    client.send({ t: 'created', code });
    this.#announce(session);
  }

  #join(client, msg) {
    if (this.where.has(client.alias)) return this.#error(client, 'You are already in a round.', 'already-in');
    const session = this.sessions.get(msg.code.toUpperCase());
    if (!session) return this.#error(client, 'There is no such code.', 'no-such-code');
    const why = session.addMember(client);
    if (why) return this.#error(client, why === 'full' ? `The round is full (${MAX_MEMBERS}).` : 'You are already in.', why);
    this.where.set(client.alias, session.code);
    this.#announce(session);
    return undefined;
  }

  /** A client left or its connection dropped. The host leaving ends the round. */
  disconnect(client) {
    const session = this.#sessionOf(client);
    if (!session) return;
    const ended = session.removeMember(client.alias);
    this.where.delete(client.alias);
    if (ended === 'host-left') {
      for (const alias of [...this.where.keys()]) if (this.where.get(alias) === session.code) this.where.delete(alias);
      this.sessions.delete(session.code);
      return;
    }
    this.#announce(session);
  }

  /**
   * The connection of a client dropped. In a running round the player may come back for a while
   * (the computer plays their role meanwhile); in a lobby that has not started they are simply gone.
   */
  drop(client) {
    const session = this.#sessionOf(client);
    if (!session) return;
    if (!session.started) return this.disconnect(client);
    session.setAway(client.alias);
    this.#announce(session);
    return undefined;
  }

  /** A player logged in again while still in a round: they get their role and the current state back. */
  reconnect(client) {
    const session = this.#sessionOf(client);
    if (!session || !session.comeBack(client.alias, client.send)) return false;
    this.#announce(session);
    if (session.started) client.send({ t: 'state', view: session.viewFor(session.members.get(client.alias)), events: [] });
    return true;
  }

  /** Advances every running round by one step. The transport calls this at the simulation rate. */
  tick() {
    for (const [code, session] of this.sessions) {
      session.tick();
      for (const alias of session.expired()) this.disconnect({ alias, send: () => {} }); // away for too long
      if (session.finished) {
        for (const alias of [...this.where.keys()]) if (this.where.get(alias) === code) this.where.delete(alias);
        this.sessions.delete(code);
      }
    }
  }

  /** Sends the state to everyone of every running round. The transport calls this at the send rate. */
  broadcast() {
    for (const session of this.sessions.values()) session.broadcast();
  }

  #sessionOf(client) {
    const code = this.where.get(client.alias);
    return code ? this.sessions.get(code) : undefined;
  }

  #announce(session) {
    const members = [...session.members.values()].map((m) => ({ alias: m.alias, actor: m.actor }));
    const msg = { t: 'lobby', code: session.code, started: session.started, host: session.host, members, free: session.freeActors() };
    for (const m of session.members.values()) m.send(msg);
  }

  #error(client, message, check) {
    client.send({ t: 'error', message, check });
  }
}
