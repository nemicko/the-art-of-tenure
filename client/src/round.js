// The playable round in the browser: keyboard and mouse become the input of
// the avatar's controller, the shared simulation runs in fixed steps, and
// either view draws the same state (tenure.gameplay MOVE-AIM-FIRE,
// WEAPON-CHOICE, HUD, VIEW-SWITCH).

import { allyControllers } from '/shared/allyControllers.js';
import { enemyControllers } from '/shared/enemyControllers.js';
import { DEMO_SCENE } from '/shared/demoScene.js';
import { DT, PLAYER_ID, createRound, inGreenZone, markerPosition, roundTime, startSabotage, step, timeLeft } from '/shared/sim.js';
import { randomSeed } from '/shared/rng.js';
import { REPAIR, ENEMY_LABELS, FINAL_ROOM, ROOM_PLAN, TUNING, WEAPONS, WEAPON_LABELS } from '/shared/tuning.js';
import { GENERATOR_VERSION } from '/shared/levelGenerator.js';
import { resultFromRound } from '/shared/resultRules.js';
import { api } from './api.js';
import { assets } from './assets.js';
import { soundFor } from './sounds.js';
import { RoundRenderer } from './roundRenderer.js';

const VIEW_KEY = 'tenure.roundView'; // separate from the level viewer's choice
const VIEWS = ['flat', 'iso'];
const $ = (id) => document.getElementById(id);

const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

function storedView() {
  try {
    return localStorage.getItem(VIEW_KEY);
  } catch {
    return null;
  }
}

const TELL_TEXT = {
  'weapon-jam': 'Jemand macht sich an deiner Waffe zu schaffen!',
  'exit-lock': 'Der Ausgang wird verriegelt!',
  'back-shot': 'Jemand zielt auf deinen Rücken!',
};

const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function formatTime(seconds) {
  const total = Math.ceil(seconds);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Short synthetic sounds; all of them stay silent while sound is off (SOUND-TOGGLE). */
class Sound {
  constructor(button) {
    this.button = button;
    this.ctx = null;
    this.played = [];
    let stored = null;
    try {
      stored = localStorage.getItem('tenure.sound');
    } catch {
      // Sound defaults to on.
    }
    this.on = stored !== 'off';
    button.addEventListener('click', () => this.set(!this.on));
    this.set(this.on);
  }

  set(on) {
    this.on = on;
    this.button.textContent = on ? 'Sound on' : 'Sound off';
    this.button.setAttribute('aria-pressed', String(on));
    try {
      localStorage.setItem('tenure.sound', on ? 'on' : 'off');
    } catch {
      // Not remembered.
    }
  }

  /** Plays a list of notes (see sounds.js); silent while sound is off. Every call is noted in `played` for tests. */
  play(name, notes) {
    if (!notes) return;
    if (this.on) {
      this.played.push(name);
      if (this.played.length > 100) this.played.shift();
    }
    for (const n of notes) {
      setTimeout(() => this.blip(n.f, n.d, n.type, n.gain), n.at * 1000);
    }
  }

  blip(freq, seconds = 0.05, type = 'square', gain = 0.04) {
    if (!this.on) return;
    try {
      this.ctx ??= new AudioContext();
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      amp.gain.value = gain;
      osc.connect(amp).connect(this.ctx.destination);
      osc.start();
      amp.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + seconds);
      osc.stop(this.ctx.currentTime + seconds);
    } catch {
      // No audio available.
    }
  }
}

export class RoundGame {
  constructor() {
    this.canvases = { iso: $('round-iso'), flat: $('round-flat') };
    this.renderers = { iso: new RoundRenderer(this.canvases.iso, 'iso'), flat: new RoundRenderer(this.canvases.flat, 'flat') };
    this.view = VIEWS.includes(storedView()) ? storedView() : 'flat';
    this.roomsData = null;
    this.state = null;
    this.running = false;
    this.pressed = new Set();
    this.edges = { pickup: false, switchWeapon: false, repairPress: false };
    this.repairWay = null;
    this.accuse = false; // Shift held
    this.mouse = { x: 0, y: 0, down: false, inside: false };
    this.fx = { flash: {}, hurt: 0, aimLine: true };
    this.last = 0;
    this.acc = 0;
    this.toast = { text: '', left: 0 };
    this.sound = new Sound($('sound-toggle'));
    this.player = null; // { alias, key } of the player, set by main.js
    this.testMode = null;
    $('test-restart').addEventListener('click', () => this.start('run'));
    for (const b of document.querySelectorAll('[data-sabotage]')) b.addEventListener('click', () => this.testSabotage(b.dataset.sabotage));
    this.submitted = false;
    this.bind();
    $('online-panel').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || this.mode !== 'online') return;
      if (b.dataset.claim) this.net.send({ t: 'claim', actor: b.dataset.claim });
      if (b.dataset.onlineSabotage) this.pendingSabotage = b.dataset.onlineSabotage;
    });
    for (const b of document.querySelectorAll('[data-round-view]')) {
      b.addEventListener('click', () => this.setView(b.dataset.roundView));
    }
    $('round-restart').addEventListener('click', () => this.restart());
    this.setView(this.view);
  }

  async load() {
    this.roomsData ??= await (await fetch('/rooms.json')).json();
    // Test mode is offered only when the game server was started with it (TEST-MODE).
    this.testMode ??= await fetch('/api/config').then((r) => r.json()).then((c) => Boolean(c.testMode)).catch(() => false);
    if (!assets.loaded) await assets.load();
  }

  /** @param mode 'demo' (the lecture hall alone) or 'run' (rooms 1 to 5) */
  async start(mode = this.mode ?? 'demo') {
    this.mode = mode;
    await this.load();
    this.restart();
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame((t) => this.frame(t));
    }
  }

  stop() {
    this.running = false;
    this.pressed.clear();
    this.mouse.down = false;
  }

  restart() {
    if (this.mode === 'online') {
      // An online round ends in the lobby, not with a new local round.
      this.stop();
      this.onLeaveOnline?.();
      return;
    }
    const fromUrl = new URLSearchParams(location.search).get('seed');
    $('test-panel').hidden = !this.testMode;
    if (this.mode === 'run' && this.testMode) {
      // A tester fixes the seed, the Impostor and the first room; the round is marked and never submitted.
      const seed = $('test-seed').value.trim() || fromUrl || randomSeed();
      this.state = createRound({
        roomsData: this.roomsData,
        seed,
        roomNumber: Number($('test-room').value) || 1,
        impostorId: $('test-impostor').value || undefined,
        testMode: true,
      });
      $('test-seed').value = seed;
    } else if (this.mode === 'run') {
      // A whole round: a fresh seed each time unless the URL fixes one (FRESH-ROUNDS).
      this.state = createRound({ roomsData: this.roomsData, seed: fromUrl ?? randomSeed() });
    } else {
      const { enemies, chestWeapon, roomNumber, variant, mirror } = DEMO_SCENE;
      this.state = createRound({ roomsData: this.roomsData, seed: fromUrl ?? DEMO_SCENE.seed, roomNumber, variant, mirror, enemies: [...enemies], chestWeapon, singleRoom: true });
    }
    this.syncRoom();
    this.fx = { flash: {}, hurt: 0, aimLine: true };
    this.acc = 0;
    $('round-overlay').hidden = true;
    this.submitted = false;
    $('round-submit').textContent = '';
    $('round-board').innerHTML = '';
    this.say('WASD bewegen · Maus zielen · Linksklick feuern');
    this.renderHud();
  }

  /** Hands the current room to both views and names it in the subtitle and on the sign. */
  syncRoom() {
    const name = ROOM_PLAN.find((r) => r.number === this.state.roomNumber)?.name ?? '';
    for (const r of Object.values(this.renderers)) {
      r.room = null;
      r.setRoom(this.state.room, name);
    }
    $('round-room').textContent = name;
  }

  setView(view) {
    if (!VIEWS.includes(view)) return;
    this.view = view;
    this.canvases.iso.hidden = view !== 'iso';
    this.canvases.flat.hidden = view !== 'flat';
    for (const b of document.querySelectorAll('[data-round-view]')) {
      b.setAttribute('aria-pressed', String(b.dataset.roundView === view));
    }
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // The choice is only not remembered.
    }
    this.renderers[view].resize();
  }

  // --- Devices: the human controller -------------------------------------

  bind() {
    window.addEventListener('keydown', (e) => {
      if (!this.running || e.target instanceof HTMLInputElement) return;
      if (KEYS[e.code]) {
        this.pressed.add(KEYS[e.code]);
        e.preventDefault();
      } else if (e.code === 'KeyE' && !e.repeat) this.edges.pickup = true;
      else if (e.code === 'KeyQ' && !e.repeat) this.edges.switchWeapon = true;
      else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.accuse = true;
      else if (e.code === 'Space') {
        this.edges.repairPress = !e.repeat || this.edges.repairPress;
        e.preventDefault();
      } else if (e.code === 'Digit1') this.repairWay = 'minigame';
      else if (e.code === 'Digit2') this.repairWay = 'wait';
      else if (e.code === 'Digit3') this.repairWay = 'mash';
      else if (e.code === 'KeyR' && this.state?.phase !== 'playing') this.restart();
    });
    window.addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.pressed.delete(KEYS[e.code]);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.accuse = false;
    });
    window.addEventListener('blur', () => {
      this.pressed.clear();
      this.accuse = false;
      this.mouse.down = false;
    });
    for (const canvas of Object.values(this.canvases)) {
      canvas.addEventListener('mousemove', (e) => this.onMouse(e, canvas));
      canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        this.onMouse(e, canvas);
        this.mouse.down = true;
        e.preventDefault();
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.down = false;
    });
  }

  onMouse(event, canvas) {
    const rect = canvas.getBoundingClientRect();
    this.mouse.x = event.clientX - rect.left;
    this.mouse.y = event.clientY - rect.top;
    this.mouse.inside = true;
  }

  // --- Online rounds (T20c): the game server runs the round, the browser sends inputs and draws the state ---

  /** Starts an online round: from now on `this.state` is what the server last sent. */
  async startOnline(net, player) {
    this.mode = 'online';
    this.net = net;
    this.player = player;
    this.state = null;
    this.pendingSabotage = null;
    this.sendAt = 0;
    $('round-overlay').hidden = true;
    $('round-submit').textContent = '';
    $('round-board').innerHTML = '';
    $('test-panel').hidden = true;
    this.say('Online-Runde – WASD bewegen · Maus zielen · Linksklick feuern');
    this.running = true;
    this.last = performance.now();
    if (!assets.loaded) await assets.load();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** The view of the server becomes the state the renderer and the HUD read (VISIBLE-STATE: nothing more is known). */
  applyView(view, events = []) {
    if (this.mode !== 'online') return;
    const roomChanged = this.state?.roomNumber !== view.roomNumber || !this.renderers.flat.room;
    this.state = {
      ...view,
      sabotage: { started: view.sabotageStarted, active: null },
      events,
      genuineAlliesDestroyed: 0,
      testMode: false,
    };
    if (roomChanged) this.syncRoom();
    this.consume();
  }

  applyOutcome(msg) {
    if (!this.state) return;
    this.state.outcome = msg.outcome;
    this.state.impostorId = msg.impostorId;
    $('round-overlay').hidden = true;
    this.showOutcome();
  }

  /** What the player of this browser controls and may do besides moving: claim a role, sabotage as the Impostor. */
  renderOnline() {
    const s = this.state;
    const panel = $('online-panel');
    panel.hidden = this.mode !== 'online' || !s;
    if (panel.hidden) return;
    const you = s.you;
    const role = you.actor ? (you.actor === 'player' ? 'Spieler' : you.actor.startsWith('a') ? `Kollege ${you.actor.slice(1)}` : `Gegner ${you.actor}`) : 'Zuschauer';
    const isImpostor = Boolean(you.actor) && s.impostorId === you.actor;
    const claims = !you.host && !you.actor ? s.free : [];
    const html = `<strong>${role}</strong>${isImpostor ? ' · Imposter' : ''}`
      + (isImpostor ? ['weapon-jam', 'exit-lock', 'back-shot'].map((id) => ` <button type="button" data-online-sabotage="${id}">${id}</button>`).join('') : '')
      + claims.map((id) => ` <button type="button" data-claim="${id}">${id.startsWith('a') ? `Kollege ${id.slice(1)}` : `Gegner ${id}`}</button>`).join('');
    if (panel.dataset.html !== html) {
      panel.innerHTML = html;
      panel.dataset.html = html;
    }
  }

  /** Sends the input of this player's Controller, about 30 times a second. */
  sendInput(now) {
    this.sendAt = now;
    const input = this.humanController();
    this.net.send({ t: 'input', ...input, ...(this.pendingSabotage ? { sabotage: this.pendingSabotage } : {}) });
    this.pendingSabotage = null;
  }

  /** TEST-MODE: starts a sabotage now, whatever the pace rules say. */
  testSabotage(id) {
    const why = startSabotage(this.state, id);
    this.say(why ? `Testmodus: ${id} startet nicht (${why})` : `Testmodus: ${id} gestartet`);
  }

  renderTestLog() {
    if (!this.testMode || !this.state) return;
    const lines = this.state.sabotageLog.map((e) => `${e.sabotage} · Raum ${e.room} · Tell ${e.tell} s${e.effect !== null ? ` · Wirkung ${e.effect} s` : ''}${e.end !== null ? ` · ${e.status} ${e.end} s` : ` · ${e.status}`}`);
    const text = `Impostor: Kollege ${this.state.impostorId.slice(1)} · Seed ${this.state.seed}\n${lines.join('\n')}`;
    if ($('test-log').textContent !== text) $('test-log').textContent = text;
  }

  /** The controller of the avatar: reads the devices once per simulation step. */
  humanController = () => {
    const p = this.pressed;
    const target = this.renderers[this.view].pointerToTile(this.mouse.x, this.mouse.y);
    const input = {
      moveX: (p.has('right') ? 1 : 0) - (p.has('left') ? 1 : 0),
      moveY: (p.has('down') ? 1 : 0) - (p.has('up') ? 1 : 0),
      fire: this.mouse.down && this.state.phase !== 'lost',
      pickup: this.edges.pickup,
      switchWeapon: this.edges.switchWeapon,
      repairPress: this.edges.repairPress,
      repairWay: this.repairWay,
      accuse: this.accuse,
    };
    if (this.mouse.inside) Object.assign(input, { aimX: target.x, aimY: target.y });
    this.edges.pickup = false;
    this.edges.switchWeapon = false;
    this.edges.repairPress = false;
    if (!this.state.player.jam) this.repairWay = null; // the next jam starts with waiting again
    return input;
  };

  // --- Loop ---------------------------------------------------------------

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.mode !== 'online' && this.acc >= DT && steps < 8) {
      this.acc -= DT;
      steps += 1;
      if (this.state.phase !== 'lost' && this.state.phase !== 'won' && this.state.phase !== 'cleared') {
        step(this.state, { [PLAYER_ID]: this.humanController, ...allyControllers(this.state), ...enemyControllers(this.state) });
        this.consume();
      }
    }
    for (const id of Object.keys(this.fx.flash)) this.fx.flash[id] = Math.max(0, this.fx.flash[id] - dt);
    this.fx.hurt = Math.max(0, this.fx.hurt - dt);
    this.toast.left = Math.max(0, this.toast.left - dt);
    this.fx.glitch = this.state.glitch;
    this.fx.accuse = this.accuse && this.state.sabotage.started >= 1;
    this.renderers[this.view].draw(this.state, this.fx);
    this.renderHud();
    this.renderTestLog();
    this.renderOnline();
    if (this.mode === 'online' && this.state && now - this.sendAt >= 33) this.sendInput(now);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Turns the events of the steps into feedback (HIT-FEEDBACK). */
  consume() {
    for (const ev of this.state.events.splice(0)) {
      this.sound.play(ev.type === 'tell' ? `tell:${ev.sabotage}` : ev.type, soundFor(ev));
      if (ev.type === 'hit') this.fx.flash[ev.target] = 0.12;
      else if (ev.type === 'player-hit') this.fx.hurt = 0.4;
      else if (ev.type === 'pickup') this.say(`${WEAPON_LABELS[ev.weapon]} aufgenommen – Q wechselt die Waffe`);
      else if (ev.type === 'switch') this.say(`Waffe: ${WEAPON_LABELS[ev.weapon]}`);
      else if (ev.type === 'defeated') this.say(`${ENEMY_LABELS[ev.enemy]} erledigt`);
      else if (ev.type === 'cleared') this.say(this.state.exitOpen ? `Raum gesäubert · +${ev.heal} Gesundheit · der Ausgang ist offen` : `Raum gesäubert · +${ev.heal} Gesundheit · aber der Ausgang bleibt zu – hier stimmt etwas nicht`);
      else if (ev.type === 'exit-opened') this.say('Der Ausgang öffnet sich');
      else if (ev.type === 'exit-locked') this.say('Der Ausgang ist verriegelt');
      else if (ev.type === 'exit-unlocked') this.say('Der Ausgang ist wieder offen');
      else if (ev.type === 'back-shot') this.say(`Rückenschuss! −${ev.damage} Gesundheit`);
      else if (ev.type === 'server-hit') this.fx.flash.server = 0.1;
      else if (ev.type === 'server-calls-drones') this.say('Server: Zur Unterstützung wurden zwei Kolleginnen aus der Abteilung Chatbots hinzugezogen.');
      else if (ev.type === 'exposed') this.say('Der Imposter ist enttarnt! Seine Sabotagen sind vorbei.');
      else if (ev.type === 'wrong-accusation') this.say(`Falsch angeklagt! −${ev.damage} Gesundheit, +${ev.seconds} s auf die Rundenzeit`);
      else if (ev.type === 'sabotage-cancelled') this.say('Sabotage unterbrochen – der Tell zählt trotzdem');
      else if (ev.type === 'tell') this.say(`Warnung: ${TELL_TEXT[ev.sabotage] ?? ev.sabotage}`);
      else if (ev.type === 'jammed') this.say('Deine Waffe ist blockiert – 1 Minigame · 2 Warten · 3 Tastenspam (Leertaste)');
      else if (ev.type === 'repaired') this.say('Waffe repariert');
      else if (ev.type === 'repair-miss') this.say('Daneben – das Minigame pausiert kurz');
      else if (ev.type === 'room-entered') {
        this.syncRoom();
        if (ev.room === FINAL_ROOM) this.say('Server: Wir freuen uns, Sie in unserem Rechenzentrum zu begrüßen. Ihre Stelle wird gerade optimiert.');
        else if (ev.room > 1 || this.state.tick > 0) this.say(`Raum ${ev.room}: ${ROOM_PLAN[ev.room - 1].name} – der Eingang schließt sich`);
      }
    }
    if (this.state.outcome && $('round-overlay').hidden) this.showOutcome();
  }

  say(text) {
    this.toast = { text, left: 4 };
    $('round-status').textContent = text;
  }

  showOutcome() {
    const o = this.state.outcome;
    const REASONS = {
      roomCleared: 'Alle Gegner im Raum sind besiegt.',
      serverDestroyed: 'Der Server ist zerstört – die Stellen der Fakultät sind gerettet.',
      health: 'Deine Gesundheit ist auf 0 gesunken.',
      timeLimit: 'Der Berufungsausschuss hat entschieden: Die Zeit ist abgelaufen.',
    };
    $('round-overlay').hidden = false;
    $('round-outcome').textContent = o.result === 'win' ? 'Geschafft' : 'Die Fakultät ist erledigt';
    const imposter = this.state.impostorId ? `Kollege ${this.state.impostorId.slice(1)}` : 'noch unbekannt';
    $('round-detail').textContent = `${REASONS[o.reason] ?? o.reason} Der Imposter war ${imposter}. Rundenzeit ${formatTime(roundTime(this.state))} · geräumte Räume ${this.state.roomsCleared}/${FINAL_ROOM - 1}`;
    $('round-restart').focus();
    if (this.mode === 'online') $('round-submit').textContent = 'Der Spielserver speichert das Ergebnis der Runde.';
    else if (this.state.testMode) $('round-submit').textContent = 'Testmodus: Das Ergebnis wird nicht gespeichert.';
    else if (this.mode === 'run') this.submitResult();
    else $('round-submit').textContent = 'Die Hörsaal-Demo kommt nicht in die Rangliste.';
  }

  /** Sends the finished round to the leaderboard once and shows the place and the best results (LEADERBOARD-RESULT). */
  async submitResult() {
    if (this.submitted || !this.player) return;
    this.submitted = true;
    const out = $('round-submit');
    out.textContent = 'Ergebnis wird gespeichert …';
    try {
      const { version } = await (await fetch('/version.json')).json().catch(() => ({ version: 'dev' }));
      const result = resultFromRound(this.state, { generatorVersion: GENERATOR_VERSION, version: String(version || 'dev').slice(0, 64) });
      const id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replaceAll('.', '');
      const saved = await api.submitResult({ id, alias: this.player.alias, key: this.player.key, ...result });
      out.textContent = `Gespeichert: Platz ${saved.place} in der Rangliste.`;
      const board = await api.leaderboard(8);
      $('round-board').innerHTML = board.results
        .map((r) => `<li class="${r.alias === this.player.alias && r.roundSeconds === saved.result.roundSeconds ? 'mine' : ''}"><b>${escapeHtml(r.alias)}</b> · ${r.outcome === 'win' ? 'Sieg' : 'Niederlage'} · ${formatTime(r.roundSeconds)} · Räume ${r.roomsCleared}/${FINAL_ROOM}</li>`)
        .join('');
    } catch (err) {
      this.submitted = false;
      out.textContent = `Das Ergebnis konnte nicht gespeichert werden: ${err.message}`;
      if (/Schlüssel/.test(err.message)) this.onUnknownAlias?.();
    }
  }

  // --- HUD ----------------------------------------------------------------

  /** The repair panel of a jammed weapon: three ways with their progress and the minigame bar. */
  renderRepair(s) {
    const jam = s.player.jam;
    $('repair-panel').hidden = !jam;
    s.player.weapons.forEach((w, i) => $(`hud-weapon-${i}`).classList.toggle('jammed', Boolean(jam) && i === s.player.held));
    if (!jam) return;
    const way = jam.way;
    for (const key of ['minigame', 'wait', 'mash']) $(`repair-${key}`).classList.toggle('active', key === way);
    $('repair-wait-fill').style.width = `${(100 * (REPAIR.wait.waitSeconds - jam.wait.left)) / REPAIR.wait.waitSeconds}%`;
    $('repair-mash-fill').style.width = `${Math.min(100, (100 * jam.mash.progress) / REPAIR.mash.pressesRequired)}%`;
    $('repair-minigame-fill').style.width = `${(100 * jam.minigame.hits) / REPAIR.minigame.hitsRequired}%`;
    const marker = markerPosition(jam);
    const bar = $('repair-bar');
    bar.hidden = way !== 'minigame';
    $('repair-marker').style.left = `${marker * 100}%`;
    $('repair-marker').classList.toggle('ok', inGreenZone(marker) && jam.minigame.lock === 0);
    $('repair-bar').classList.toggle('locked', jam.minigame.lock > 0);
  }


  renderHud() {
    const s = this.state;
    if (!s) return;
    const hp = s.player.hp;
    $('hud-hp-fill').style.width = `${(100 * hp) / TUNING.playerMaxHealth}%`;
    $('hud-hp-text').textContent = `${hp} / ${TUNING.playerMaxHealth}`;
    s.player.weapons.forEach((w, i) => {
      const el = $(`hud-weapon-${i}`);
      el.textContent = w ? `${i + 1} · ${WEAPON_LABELS[w]} (${WEAPONS[w].damage}×${WEAPONS[w].pellets}, ${WEAPONS[w].shotsPerSecond}/s)` : `${i + 1} · leer`;
      el.classList.toggle('active', i === s.player.held && Boolean(w));
      el.classList.toggle('empty', !w);
    });
    this.renderRepair(s);
    $('hud-server-block').style.visibility = s.server ? 'visible' : 'hidden';
    if (s.server) {
      $('hud-server-fill').style.width = `${(100 * s.server.hp) / TUNING.serverMaxHealth}%`;
      $('hud-server-text').textContent = `${s.server.hp} / ${TUNING.serverMaxHealth}`;
    }
    // Shift applies after the first tell; hidden by visibility so the layout never shifts.
    $('key-shift').style.visibility = $('key-shift-label').style.visibility = s.sabotage.started < 1 ? 'hidden' : 'visible';
    $('key-shift').classList.toggle('hot', this.accuse);
    $('hud-allies').innerHTML = s.allies
      .map((a) => `<span class="ally-hp" title="${a.id}"><i style="width:${(100 * a.hp) / TUNING.allyMaxHealth}%"></i></span>`)
      .join('');
    $('hud-enemies').textContent = `Raum ${s.roomNumber}/${FINAL_ROOM} · Gegner: ${s.enemies.length}`;
    $('hud-time').textContent = `Berufungsausschuss in ${formatTime(timeLeft(s))}`;
    $('hud-time').classList.toggle('late', timeLeft(s) < 60);
    const nearChest = s.chests.some((c) => !c.taken && Math.hypot(c.x - s.player.x, c.y - s.player.y) <= 1.6);
    $('key-e').classList.toggle('hot', nearChest);
  }
}
