// The lobby screen of an online round: create a round or join one by its code,
// and start. The server draws the roles (ROLE-DRAW); the round itself runs on the game server (T20b).

import { Net } from './net.js';

const $ = (id) => document.getElementById(id);
const ACTOR_LABEL = (id) => (id === 'player' ? 'Player' : id.startsWith('a') ? `Colleague ${id.slice(1)}` : `Enemy ${id}`);

export class Lobby {
  /** @param game the RoundGame; @param show(screenId) switches the screen; @param getPlayer() -> { alias, key } */
  constructor({ game, show, getPlayer, onUnknownAlias }) {
    this.game = game;
    this.show = show;
    this.getPlayer = getPlayer;
    this.onUnknownAlias = onUnknownAlias;
    this.net = null;
    this.wanted = false;
    this.info = null;
    game.onLeaveOnline = () => this.leave();
    $('lobby-create').addEventListener('click', () => this.ready((n) => n.send({ t: 'create', ...($('lobby-seed').value.trim() ? { seed: $('lobby-seed').value.trim() } : {}) })));
    $('lobby-join').addEventListener('click', () => this.ready((n) => n.send({ t: 'join', code: $('lobby-code').value.trim().toUpperCase() })));
    $('lobby-start-round').addEventListener('click', () => this.net?.send({ t: 'start' }));
    $('lobby-back').addEventListener('click', () => this.leave());
  }

  /** Shows the lobby screen and opens the connection. */
  async open() {
    this.show('lobby-screen');
    this.error('');
    $('lobby-room').hidden = true;
    $('lobby-entry').hidden = false;
    await this.connect().catch((err) => this.error(err.message));
  }

  async connect() {
    if (this.net?.open) return;
    const player = this.getPlayer();
    const net = new Net();
    net.on('lobby', (m) => this.onLobby(m));
    net.on('error', (m) => {
      if (m.check === 'not-in-session') return; // an input that was on its way when the round ended
      this.error(m.message);
      if (m.check === 'alias-key') this.onUnknownAlias?.();
    });
    net.on('state', (m) => this.game.applyView(m.view, m.events));
    net.on('outcome', (m) => this.game.applyOutcome(m));
    net.on('ended', (m) => this.ended(m.message));
    net.on('actor-lost', (m) => this.game.say(`${ACTOR_LABEL(m.actor)} is out – you get a new role as soon as one is free.`));
    net.on('closed', () => this.dropped(net));
    await net.connect({ alias: player.alias, key: player.key });
    this.net = net;
    this.wanted = true;
    if (this.game.running && this.game.mode === 'online') this.game.net = net; // a reconnect: inputs go over the new connection
  }

  /** The connection broke: try to log in again for a while; the server keeps the role for 30 seconds. */
  async dropped(net) {
    if (this.net !== net || !this.wanted) return;
    this.net = null;
    for (let attempt = 1; attempt <= 10 && this.wanted; attempt++) {
      this.error(`Connection lost – reconnecting (${attempt}/10) …`);
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const before = this.info;
        await this.connect();
        this.error('');
        // A round that still runs announces itself at once; otherwise it ended while we were away.
        await new Promise((r) => setTimeout(r, 1500));
        if (this.wanted && this.game.running && !this.game.state?.outcome && this.info === before) this.ended('The round has ended.');
        return;
      } catch {
        // try again
      }
    }
    this.error('The connection to the game server is lost.');
    this.game.stop();
    this.show('lobby-screen');
  }

  async ready(action) {
    this.error('');
    try {
      await this.connect();
      action(this.net);
    } catch (err) {
      this.error(err.message);
    }
  }

  onLobby(m) {
    this.info = m;
    $('lobby-entry').hidden = true;
    $('lobby-room').hidden = false;
    $('lobby-code-show').textContent = m.code;
    $('lobby-members').innerHTML = m.members.map((x) => `<li>${escapeHtml(x.alias)}${x.alias === m.host ? ' (host)' : ''}</li>`).join('');
    $('lobby-start-round').hidden = m.host !== this.getPlayer().alias || m.started;
    if (m.started && !this.game.running) this.beginRound();
  }

  /** The round is over without a result (the host left): back to the lobby entry with the reason. */
  ended(message) {
    this.game.stop();
    this.info = null;
    $('lobby-room').hidden = true;
    $('lobby-entry').hidden = false;
    this.show('lobby-screen');
    this.error(message);
  }

  beginRound() {
    this.show('round-screen');
    this.game.startOnline(this.net, this.getPlayer());
  }

  leave() {
    this.wanted = false;
    this.net?.send({ t: 'leave' });
    this.net?.close();
    this.net = null;
    this.game.stop();
    this.show('name-screen');
  }

  error(text) {
    $('lobby-error').textContent = text;
  }
}

const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
