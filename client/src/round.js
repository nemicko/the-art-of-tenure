// The playable round in the browser: keyboard and mouse become the input of
// the avatar's controller, the shared simulation runs in fixed steps, and
// the view draws the state (tenure.gameplay MOVE-AIM-FIRE,
// WEAPON-CHOICE, HUD, VIEW-SWITCH).

import { allyControllers } from '/shared/allyControllers.js';
import { enemyControllers } from '/shared/enemyControllers.js';
import { DEMO_SCENE } from '/shared/demoScene.js';
import { sceneRound } from '/shared/scene.js';
import { DT, PLAYER_ID, createRound, inGreenZone, markerPosition, roundTime, startSabotage, step, timeLeft } from '/shared/sim.js';
import { roundSeed } from '/shared/roundSeed.js';
import { REPAIR, ENEMY_LABELS, FINAL_ROOM, ROOM_PLAN, TUNING, WEAPONS, WEAPON_LABELS } from '/shared/tuning.js';
import { GENERATOR_VERSION } from '/shared/levelGenerator.js';
import { resultFromRound } from '/shared/resultRules.js';
import { api } from './api.js';
import { assets } from './assets.js';
import { soundFor } from './sounds.js';
import { RoundRenderer } from './roundRenderer.js';
import { Roulette } from './roulette.js';
import { PixelHud } from './ui/hud.js';
import { renderOutcome, renderOutcomeDetail } from './ui/outcome.js';
import { cursorFor, cursorMode, drawLegend, drawRepair, legendGroups } from './ui/controls.js';
import { Alerts, feedLine } from './ui/alerts.js';
import { createKitchenProp } from './props.js';

const $ = (id) => document.getElementById(id);

const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

const TELL_TEXT = {
  'weapon-jam': 'Someone is tampering with your weapon!',
  'exit-lock': 'The exit is being locked!',
  'back-shot': 'Someone is aiming at your back!',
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
    this.canvas = $('round-flat');
    this.renderer = new RoundRenderer(this.canvas); // the one view (FLAT-VIEW)
    this.roulette = new Roulette(this.canvas.parentElement); // the wheel of a weapon chest (CHEST-ROULETTE)
    this.pixelHud = new PixelHud(this.canvas.parentElement); // the pixel HUD over the play field (issue #40)
    this.alerts = new Alerts(this.canvas.parentElement); // warnings, accusation, banner, event feed (issue 40)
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
      if (b.dataset.onlineSabotage) this.pendingSabotage = b.dataset.onlineSabotage;
    });
    $('round-restart').addEventListener('click', () => this.restart());
    this.renderer.resize();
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
    const urlSeed = this.testMode ? new URLSearchParams(location.search).get('seed') : null; // TEST-MODE only (SEED-EVERY-ROUND)
    $('test-panel').hidden = !this.testMode;
    if (this.mode === 'run' && this.testMode) {
      // A tester fixes the seed, the Impostor and the first room; the round is marked and never submitted.
      const seed = roundSeed({ testMode: true, field: $('test-seed').value, urlSeed });
      this.state = createRound({
        roomsData: this.roomsData,
        seed,
        roomNumber: Number($('test-room').value) || 1,
        impostorId: $('test-impostor').value || undefined,
        testMode: true,
      });
      $('test-seed').value = seed;
    } else if (this.mode === 'endless') {
      // ENDLESS-MODE: random rooms without end, a boss every fifth room; the run is not stored.
      this.state = createRound({ roomsData: this.roomsData, seed: roundSeed(), endless: true });
    } else if (this.mode === 'run') {
      // A whole round: a fresh seed each time (FRESH-ROUNDS, SEED-EVERY-ROUND).
      this.state = createRound({ roomsData: this.roomsData, seed: roundSeed() });
    } else {
      // The lecture hall scene of Game Design: fixed tiles for the player and the enemies, no Allies (DEMO-SCOPE).
      this.state = sceneRound(this.roomsData, { ...DEMO_SCENE, seed: roundSeed({ testMode: this.testMode, urlSeed, fallback: DEMO_SCENE.seed }) });
    }
    this.syncRoom();
    this.fx = { flash: {}, hurt: 0, aimLine: true };
    this.seenEnemies = null; // spawn strips play again in a new round
    this.alerts.reset();
    this.fx.prop = this.makeKitchenProp(); // KITCHEN-PROPS: the coffee machine of room 1, again from the start
    this.acc = 0;
    $('round-overlay').hidden = true;
    this.submitted = false;
    $('round-submit').textContent = '';
    $('round-board').innerHTML = '';
    this.say('WASD move · mouse aim · left click fire');
    this.renderHud();
  }

  /** Hands the current room to the view and names it in the subtitle and on the sign. */
  syncRoom() {
    const name = ROOM_PLAN.find((r) => r.number === this.state.room.number)?.name ?? '';
    this.renderer.room = null;
    this.renderer.setRoom(this.state.room, name);
    $('round-room').textContent = name;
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
    {
      const canvas = this.canvas;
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
    this.fx = { flash: {}, hurt: 0, aimLine: true };
    this.seenEnemies = null;
    this.alerts.reset();
    this.renderer.room = null; // the first state hands over its room
    $('round-overlay').hidden = true;
    $('round-submit').textContent = '';
    $('round-board').innerHTML = '';
    $('test-panel').hidden = true;
    this.say('Online round – WASD move · mouse aim · left click fire');
    this.running = true;
    this.last = performance.now();
    if (!assets.loaded) await assets.load();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** The view of the server becomes the state the renderer and the HUD read (VISIBLE-STATE: nothing more is known). */
  applyView(view, events = []) {
    if (this.mode !== 'online') return;
    const roomChanged = this.state?.roomNumber !== view.roomNumber || !this.renderer.room;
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
    this.state.controllers = msg.controllers ?? [];
    $('round-overlay').hidden = true;
    this.showOutcome();
  }

  /** What the player of this browser controls and may do besides moving: sabotage as the Impostor. */
  renderOnline() {
    const s = this.state;
    const panel = $('online-panel');
    panel.hidden = this.mode !== 'online' || !s;
    if (panel.hidden) return;
    const you = s.you;
    const role = you.actor ? (you.actor === 'player' ? 'Player' : you.actor.startsWith('a') ? `Colleague ${you.actor.slice(1)}` : `Enemy ${you.actor}`) : 'Spectator';
    const isImpostor = Boolean(you.actor) && s.impostorId === you.actor;
    const html = `<strong>${role}</strong>${isImpostor ? ' · Impostor' : ''}`
      + (isImpostor ? ['weapon-jam', 'exit-lock', 'back-shot'].map((id) => ` <button type="button" data-online-sabotage="${id}">${id}</button>`).join('') : '');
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
    this.say(why ? `Test mode: ${id} does not start (${why})` : `Test mode: ${id} started`);
  }

  renderTestLog() {
    if (!this.testMode || !this.state) return;
    const lines = this.state.sabotageLog.map((e) => `${e.sabotage} · room ${e.room} · tell ${e.tell} s${e.effect !== null ? ` · effect ${e.effect} s` : ''}${e.end !== null ? ` · ${e.status} ${e.end} s` : ` · ${e.status}`}`);
    const text = `Impostor: colleague ${this.state.impostorId.slice(1)} · seed ${this.state.seed}\n${lines.join('\n')}`;
    if ($('test-log').textContent !== text) $('test-log').textContent = text;
  }

  /** The controller of the avatar: reads the devices once per simulation step. */
  humanController = () => {
    const p = this.pressed;
    const target = this.renderer.pointerToTile(this.mouse.x, this.mouse.y);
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
    if (!this.state) {
      // An online round whose first state is still on its way.
      requestAnimationFrame((t) => this.frame(t));
      return;
    }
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
    this.trackSpawns();
    if (this.state.room?.number === 1 && !this.fx.prop) this.fx.prop = this.makeKitchenProp();
    this.fx.prop?.update(dt, this.state.player);
    const clock = performance.now();
    this.fx.effects = (this.fx.effects ?? []).filter((e) => (clock - e.start) / 1000 < e.seconds);
    for (const entry of this.fx.logout ?? []) entry.left -= dt;
    this.fx.logout = (this.fx.logout ?? []).filter((e) => e.left > 0);
    this.fx.accuse = this.accuse && this.state.sabotage.started >= 1;
    this.renderer.draw(this.state, this.fx);
    this.roulette.draw();
    this.renderHud();
    this.alerts.update(this.state, dt, { accuse: this.accuse, canAccuse: this.mode !== 'online' || this.state.you?.actor === PLAYER_ID });
    this.renderTestLog();
    this.renderOnline();
    if (this.mode === 'online' && this.state && now - this.sendAt >= 33) this.sendInput(now);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** A short picture effect from a strip of the manifest (impact, flash, spawn, chest, door); the view only. */
  addEffect(key, x, y, { tile = false, scale = 1 } = {}) {
    const def = assets.manifest?.textures?.[key]?.flat;
    if (!def || !assets.has(key, 'flat')) return;
    const seconds = def.fps > 0 ? def.frames / def.fps : 0.3;
    (this.fx.effects ??= []).push({ key, x, y, tile, scale, start: performance.now(), seconds });
  }

  /** The kitchen prop for the coffee machine of the current room, or null when the room has none (room 1 only). */
  makeKitchenProp() {
    const room = this.state?.room;
    if (!room || room.number !== 1) return null;
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        if (room.tiles[ty][tx] === 'K') {
          const prop = createKitchenProp({ tile: { x: tx, y: ty }, room: 1 });
          prop.roundStart();
          return prop;
        }
      }
    }
    return null;
  }

  /** The strip the Server plays for an event; a ring or a call is not cut short by a hit (view only). */
  serverAnimation(key, strong) {
    const def = assets.manifest?.textures?.[key]?.flat;
    if (!def || !assets.has(key, 'flat')) return;
    const now = performance.now();
    const cur = this.fx.serverAnim;
    if (!strong && cur && cur.strong && now - cur.start < cur.seconds * 1000) return;
    this.fx.serverAnim = { key, start: now, seconds: def.frames / Math.max(1, def.fps), strong };
  }

  /** The spawn strip of an enemy that appears in the room (new id in the state). */
  trackSpawns() {
    const s = this.state;
    if (this.seenRoom !== s.roomNumber || !this.seenEnemies) {
      this.seenRoom = s.roomNumber;
      this.seenEnemies = new Set();
    }
    for (const e of s.enemies) {
      if (this.seenEnemies.has(e.id)) continue;
      this.seenEnemies.add(e.id);
      this.addEffect(`${e.type}-spawn`, e.x, e.y);
    }
  }

  /** Turns the events of the steps into feedback (HIT-FEEDBACK). */
  consume() {
    for (const ev of this.state.events.splice(0)) {
      this.sound.play(ev.type === 'tell' ? `tell:${ev.sabotage}` : ev.type, soundFor(ev));
      this.alerts.event(ev);
      if (ev.type === 'fire') {
        const pl = this.state.player;
        const len = Math.hypot(pl.aimX - pl.x, pl.aimY - pl.y) || 1;
        this.addEffect(`fx-flash-${ev.weapon}`, ev.x + ((pl.aimX - pl.x) / len) * 0.55, ev.y + ((pl.aimY - pl.y) / len) * 0.55, { scale: 2 });
      } else if (ev.type === 'wall') {
        if (this.fx.prop?.hit(this.state.room.number, Math.floor(ev.x), Math.floor(ev.y))) this.addEffect('coffee-hit', this.fx.prop.tile.x, this.fx.prop.tile.y, { tile: true });
        const variant = { 'red-pen': 'ink', 'chalk-shotgun': 'chalk', 'citation-gun': 'card' }[ev.weapon];
        this.addEffect(variant && assets.has(`fx-impact-wall-${variant}`, 'flat') ? `fx-impact-wall-${variant}` : 'fx-impact-wall', ev.x, ev.y, { scale: 2 });
      } else if (ev.type === 'back-shot') this.addEffect('fx-shot-back', this.state.player.x, this.state.player.y, { scale: 3 });
      else if (ev.type === 'server-hit') this.addEffect('fx-impact-enemy', ev.x, ev.y, { scale: 2 });
      else if (ev.type === 'ally-hit') this.addEffect('fx-impact-person', ev.x, ev.y, { scale: 2 });
      else if (ev.type === 'defeated') this.addEffect(`${ev.enemy}-logout`, ev.x, ev.y);
      else if (ev.type === 'cleared') this.fx.prop?.roomCleared();
      else if (ev.type === 'exit-opened') {
        this.state.room.tiles.forEach((row, ty) => [...row].forEach((ch, tx) => { if (ch === 'X') this.addEffect('door-exit-opening', tx, ty, { tile: true }); }));
      } else if (ev.type === 'pack-dropped') this.say('A coffee was left behind');
      else if (ev.type === 'pack-taken') this.say(`Coffee! +${ev.heal} health`);
      if (ev.type === 'hit') {
        this.fx.flash[ev.target] = 0.12;
        this.addEffect('fx-impact-enemy', ev.x, ev.y, { scale: 2 });
      }
      else if (ev.type === 'player-hit') {
        this.fx.hurt = 0.4;
        this.addEffect('fx-impact-person', ev.x, ev.y, { scale: 2 });
      }
      else if (ev.type === 'pickup') {
        this.roulette.start(ev.weapon);
        this.addEffect('chest-open', Math.floor(ev.x), Math.floor(ev.y), { tile: true });
        this.say(`${WEAPON_LABELS[ev.weapon]} picked up – Q switches the weapon`);
      }
      else if (ev.type === 'switch') this.say(`Weapon: ${WEAPON_LABELS[ev.weapon]}`);
      else if (ev.type === 'defeated') this.say(`${ENEMY_LABELS[ev.enemy]} defeated`);
      else if (ev.type === 'cleared') this.say(this.state.exitOpen ? `Room cleared · +${ev.heal} health · the exit is open` : `Room cleared · +${ev.heal} health · but the exit stays shut – something is wrong here`);
      else if (ev.type === 'exit-opened') this.say('The exit opens');
      else if (ev.type === 'exit-locked') this.say('The exit is locked');
      else if (ev.type === 'exit-unlocked') this.say('The exit is open again');
      else if (ev.type === 'back-shot') this.say(`Back shot! −${ev.damage} health`);
      else if (ev.type === 'server-hit') {
        this.fx.flash.server = 0.1;
        this.serverAnimation('server-hit', false);
      } else if (ev.type === 'server-ring') this.serverAnimation('server-ring', true);
      else if (ev.type === 'server-volley') {
        this.serverAnimation('server-call', true);
        this.say('Server: Targeted feedback incoming');
      } else if (ev.type === 'server-scatter') {
        this.serverAnimation('server-ring', true);
        this.say('Server: Please enjoy a spread of opinions');
      }
      else if (ev.type === 'server-calls-drones') {
        this.serverAnimation('server-call', true);
        this.say('Server: To support you, two colleagues from the chatbot department have been called in.');
      }
      else if (ev.type === 'exposed') {
        this.say('The Impostor is exposed! Its sabotages are over.');
        this.logOut(ev);
      }
      else if (ev.type === 'wrong-accusation') {
        this.logOut(ev);
        this.say(`Wrongly accused! −${ev.damage} health, +${ev.seconds} s on the round time`);
      } else if (ev.type === 'sabotage-cancelled') this.say('Sabotage interrupted – the tell still counts');
      else if (ev.type === 'tell') this.say(`Warning: ${TELL_TEXT[ev.sabotage] ?? ev.sabotage}`);
      else if (ev.type === 'jammed') this.say('Your weapon is jammed – 1 minigame · 2 wait · 3 mash (Space)');
      else if (ev.type === 'repaired') this.say('Weapon repaired');
      else if (ev.type === 'repair-miss') this.say('Missed – the minigame pauses briefly');
      else if (ev.type === 'room-entered') {
        this.syncRoom();
        if (this.state.endless) this.fx.prop = this.state.room.number === 1 ? this.makeKitchenProp() : null; // the kitchen comes back in an endless run
        if (this.state.room.number === FINAL_ROOM) this.say('Server: We are delighted to welcome you to our data centre. Your position is currently being optimised.');
        else if (ev.room > 1 || this.state.tick > 0) this.say(`Room ${ev.room}: ${ROOM_PLAN[this.state.room.number - 1].name} – the entrance closes`);
      }
    }
    if (this.state.outcome && $('round-overlay').hidden) this.showOutcome();
  }

  /** LOG-OUT: the person dissolves and "<name> left the game" appears in amber at the bottom left. */
  logOut(ev) {
    if (ev.x === undefined) return;
    this.fx.logout = [...(this.fx.logout ?? []), { key: `ally-${String(ev.ally).replace(/\D/g, '')}`, x: ev.x, y: ev.y, left: 0.7, seconds: 0.7 }];
    const li = document.createElement('li');
    li.textContent = feedLine(ev).text;
    $('logout-feed').append(li);
    setTimeout(() => li.remove(), 5000);
  }

  say(text) {
    this.toast = { text, left: 4 };
    $('round-status').textContent = text;
  }

  showOutcome() {
    const o = this.state.outcome;
    const REASONS = {
      roomCleared: 'All enemies in the room are defeated.',
      serverDestroyed: 'The Server is destroyed – the faculty positions are saved.',
      health: 'Your health has dropped to 0.',
      timeLimit: 'The tenure committee has decided: time is up.',
    };
    $('round-overlay').hidden = false;
    $('round-outcome').textContent = o.result === 'win' ? 'Done' : 'The faculty is finished';
    const imposter = this.state.impostorId ? `colleague ${this.state.impostorId.slice(1)}` : 'still unknown';
    renderOutcomeDetail($('round-detail'), { reason: REASONS[o.reason] ?? o.reason, impostor: imposter, time: formatTime(roundTime(this.state)), cleared: this.state.roomsCleared, total: this.state.endless ? null : FINAL_ROOM - 1 }); // endless: no total (#63)
    renderOutcome(this.state, { seconds: roundTime(this.state), alias: this.player?.alias });
    $('round-restart').focus();
    if (this.mode === 'online') $('round-submit').textContent = `The game server stores the result of the round.${this.controllersText()}`;
    else if (this.state.testMode) $('round-submit').textContent = 'Test mode: the result is not stored.';
    else if (this.state.endless) $('round-submit').textContent = 'Endless run: the result is not stored.';
    else if (this.mode === 'run') this.submitResult();
    else $('round-submit').textContent = 'The lecture hall demo does not go on the leaderboard.';
  }

  /** CONTROLLER-HIDDEN: who played whom is shown only here, at the end. */
  controllersText() {
    const list = (this.state.controllers ?? []).map((c) => `${c.alias}: ${c.actor.startsWith('a') ? `colleague ${c.actor.slice(1)}` : `enemy ${c.actor}`}`);
    return list.length ? ` Played by people – ${list.join(', ')}.` : '';
  }

  /** Sends the finished round to the leaderboard once and shows the place and the best results (LEADERBOARD-RESULT). */
  async submitResult() {
    if (this.submitted || !this.player) return;
    this.submitted = true;
    const out = $('round-submit');
    out.textContent = 'Storing the result …';
    try {
      const { version } = await (await fetch('/version.json')).json().catch(() => ({ version: 'dev' }));
      const result = resultFromRound(this.state, { generatorVersion: GENERATOR_VERSION, version: String(version || 'dev').slice(0, 64) });
      const id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replaceAll('.', '');
      const saved = await api.submitResult({ id, alias: this.player.alias, key: this.player.key, ...result });
      out.textContent = `Stored: place ${saved.place} on the leaderboard.`;
      const board = await api.leaderboard(8);
      $('round-board').innerHTML = board.results
        .map((r) => `<li class="${r.alias === this.player.alias && r.roundSeconds === saved.result.roundSeconds ? 'mine' : ''}"><b>${escapeHtml(r.alias)}</b> · ${r.outcome === 'win' ? 'Win' : 'Loss'} · ${formatTime(r.roundSeconds)} · rooms ${r.roomsCleared}/${FINAL_ROOM}</li>`)
        .join('');
    } catch (err) {
      this.submitted = false;
      out.textContent = `The result could not be stored: ${err.message}`;
      if (/key/i.test(err.message)) this.onUnknownAlias?.();
    }
  }

  // --- HUD ----------------------------------------------------------------

  /** The repair panel of a jammed weapon: three ways with their progress and the minigame bar. */
  renderRepair(s) {
    const jam = s.player.jam;
    $('repair-panel').hidden = !jam;
    drawRepair($('repair-canvas'), jam, performance.now() / 1000);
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
      el.textContent = w && i === s.player.held && this.roulette.active ? `${i + 1} · …` : w ? `${i + 1} · ${WEAPON_LABELS[w]} (${WEAPONS[w].damage >= 1e9 ? '∞' : WEAPONS[w].damage}×${WEAPONS[w].pellets}, ${WEAPONS[w].shotsPerSecond}/s)` : `${i + 1} · empty`;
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
    $('hud-enemies').textContent = `Room ${s.roomNumber}${s.endless ? '' : `/${FINAL_ROOM}`} · Enemies: ${s.enemies.length}`;
    $('hud-time').textContent = s.endless ? `Time ${formatTime(roundTime(s))}` : `Tenure committee decides in ${formatTime(timeLeft(s))}`;
    $('hud-time').classList.toggle('late', !s.endless && timeLeft(s) < 60);
    const nearChest = s.chests.some((c) => !c.taken && Math.hypot(c.x - s.player.x, c.y - s.player.y) <= 1.6);
    $('key-e').classList.toggle('hot', nearChest);
    this.pixelHud.draw(s, { roulette: this.roulette.active });
    drawLegend($('legend-canvas'), legendGroups(s, { nearChest }), performance.now() / 1000);
    const cursor = cursorFor(cursorMode(s, this.accuse));
    if (this.canvas.parentElement.style.cursor !== cursor) this.canvas.parentElement.style.cursor = cursor;
  }
}
