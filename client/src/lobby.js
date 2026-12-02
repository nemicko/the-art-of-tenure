// The lobby screen of an online round: create a round or join one by its code,
// choose a role, and start. The round itself runs on the game server (T20b).

import { Net } from './net.js';

const $ = (id) => document.getElementById(id);
const ACTOR_LABEL = (id) => (id === 'player' ? 'Spieler' : id.startsWith('a') ? `Kollege ${id.slice(1)}` : `Gegner ${id}`);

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
    $('lobby-release').addEventListener('click', () => this.net?.send({ t: 'release' }));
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
      this.error(m.message);
      if (m.check === 'alias-key') this.onUnknownAlias?.();
    });
    net.on('state', (m) => this.game.applyView(m.view, m.events));
    net.on('outcome', (m) => this.game.applyOutcome(m));
    net.on('actor-lost', (m) => this.game.say(`${ACTOR_LABEL(m.actor)} ist ausgeschieden – du kannst eine neue Rolle wählen.`));
    net.on('closed', () => this.dropped(net));
    await net.connect({ alias: player.alias, key: player.key });
    this.net = net;
    this.wanted = true;
  }

  /** The connection broke: try to log in again for a while; the server keeps the role for 30 seconds. */
  async dropped(net) {
    if (this.net !== net || !this.wanted) return;
    this.net = null;
    for (let attempt = 1; attempt <= 10 && this.wanted; attempt++) {
      this.error(`Verbindung abgebrochen – verbinde neu (${attempt}/10) …`);
      await new Promise((r) => setTimeout(r, 2000));
      try {
        await this.connect();
        this.error('');
        return;
      } catch {
        // try again
      }
    }
    this.error('Die Verbindung zum Spielserver ist verloren.');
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
    const me = getMe(m, this.getPlayer().alias);
    $('lobby-members').innerHTML = m.members
      .map((x) => `<li>${escapeHtml(x.alias)}${x.alias === m.host ? ' (Gastgeber)' : ''} – ${x.actor ? ACTOR_LABEL(x.actor) : 'schaut zu'}</li>`)
      .join('');
    const isHost = m.host === this.getPlayer().alias;
    $('lobby-start-round').hidden = !isHost || m.started;
    $('lobby-claims').innerHTML = isHost || me?.actor
      ? ''
      : m.free.filter((id) => id.startsWith('a')).map((id) => `<button type="button" data-claim="${id}">${ACTOR_LABEL(id)} übernehmen</button>`).join('');
    $('lobby-release').hidden = isHost || !me?.actor;
    for (const b of $('lobby-claims').querySelectorAll('[data-claim]')) b.addEventListener('click', () => this.net.send({ t: 'claim', actor: b.dataset.claim }));
    if (m.started && !this.game.running) this.beginRound();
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
    this.show('level-screen');
  }

  error(text) {
    $('lobby-error').textContent = text;
  }
}

const getMe = (m, alias) => m.members.find((x) => x.alias === alias);
const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
