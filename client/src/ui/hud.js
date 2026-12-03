// The pixel HUD of a round (Requirement HUD, issue #40 rows 1-6): health, weapon places, the committee
// clock, rooms cleared, Server health and the Ally strip, drawn with the painters of the asset preview
// (window.TenureAssets.ui.paint.*, loaded from client/ui/tenure-ui.js) onto small canvases over the
// play field, as View GameScreen and the "1 · HUD" cards of design/assets-preview/ui.html lay them out.
// It only reads the round state; the HTML HUD stays in the page (visually hidden) for tests and screen readers.
import { FINAL_ROOM, TUNING, WEAPON_LABELS } from '/shared/tuning.js';

const SHORT_NAMES = { 'red-pen': 'RED PEN', 'chalk-shotgun': 'CHALK', 'citation-gun': 'CITATION', 'beer-bottle': 'BEER' };

/** One component: a backing canvas at design size, shown at a whole-number scale. */
class Piece {
  constructor(root, w, h, place) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hud-px-piece';
    Object.assign(this.canvas.style, place);
    this.ctx = this.canvas.getContext('2d');
    this.size(w, h);
    root.appendChild(this.canvas);
  }

  size(w, h) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.ctx = this.canvas.getContext('2d');
    }
    this.w = w;
    this.h = h;
  }

  paint(k, show, fn) {
    this.canvas.hidden = !show;
    if (!show) return;
    this.canvas.style.width = `${this.w * k}px`;
    this.canvas.style.height = `${this.h * k}px`;
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.clearRect(0, 0, this.w, this.h);
    fn(this.ctx);
  }
}

/** A drop of a value: the bar flashes 0.12 s and a trail of the lost part drains after 0.3 s (HIT-FEEDBACK). */
class Drop {
  constructor() {
    this.last = null;
    this.from = null;
    this.to = null;
    this.at = 0;
  }

  track(value, now) {
    if (this.last != null && value < this.last) {
      this.from = this.trail(now) ?? this.last;
      this.to = value;
      this.at = now;
    } else if (this.last != null && value > this.last) this.from = null; // healed: no trail
    this.last = value;
  }

  trail(now) {
    if (this.from == null) return null;
    const since = now - this.at;
    const u = Math.min(1, Math.max(0, (since - 0.3) / 0.45));
    if (u >= 1) return null;
    return this.from - (this.from - this.to) * u;
  }

  flash(now) {
    return this.from != null && now - this.at < 0.12;
  }
}

export class PixelHud {
  constructor(stage) {
    this.ui = window.TenureAssets?.ui ?? null;
    this.root = document.createElement('div');
    this.root.className = 'hud-px';
    this.root.setAttribute('aria-hidden', 'true');
    stage.appendChild(this.root);
    this.stage = stage;
    this.k = 2;
    this.pieces = {};
    this.hp = new Drop();
    this.server = new Drop();
    this.penalty = { seconds: null, at: -10 };
  }

  /** Places the pieces for scale k (the corners of the play field, 6 design pixels in). */
  layout(k) {
    if (this.k === k && Object.keys(this.pieces).length) return;
    this.k = k;
    this.root.replaceChildren();
    const m = `${6 * k}px`;
    this.pieces = {
      health: new Piece(this.root, 120, 17, { left: m, top: m }),
      weapons: new Piece(this.root, 76, 35, { left: m, top: `${(6 + 22) * k}px` }),
      clock: new Piece(this.root, 96, 27, { right: m, top: m }),
      rooms: new Piece(this.root, 92, 17, { right: m, top: `${(6 + 31) * k}px` }),
      server: new Piece(this.root, 190, 17, { left: '50%', top: m, transform: 'translateX(-50%)' }),
      allies: new Piece(this.root, 154, 16, { left: m, bottom: m }),
    };
  }

  /** Draws the HUD for round state s. roulette: the held weapon is still on the wheel (CHEST-ROULETTE). */
  draw(s, { roulette = false } = {}) {
    const ui = this.ui;
    if (!ui || !s) return;
    const k = this.stage.clientWidth >= 900 ? 2 : 1;
    this.layout(k);
    const P = ui.palette();
    const now = performance.now() / 1000;
    const p = this.pieces;

    // 1 health: full, taking a hit (flash and trail), low (alarm at a quarter or less)
    this.hp.track(s.player.hp, now);
    p.health.paint(k, true, (ctx) =>
      ui.paint.health(ctx, P, { hp: s.player.hp, max: TUNING.playerMaxHealth, trail: this.hp.trail(now), flash: this.hp.flash(now) }, now));

    // 2 weapon places: held / stowed / jammed; an empty place shows EMPTY
    const jam = Boolean(s.player.jam);
    const slots = [0, 1].map((i) => {
      const w = s.player.weapons[i];
      if (!w) return null;
      const held = i === s.player.held;
      return { id: w, name: SHORT_NAMES[w] ?? String(WEAPON_LABELS[w] ?? w).toUpperCase(), state: held ? (jam ? 'jammed' : 'held') : 'stowed' };
    });
    p.weapons.paint(k, true, (ctx) => {
      ui.paint.weapons(ctx, P, { slots }, now);
      const h = s.player.held;
      if (roulette && slots[h]) {
        // the wheel has not stopped: the place shows no weapon yet
        const x = h === 0 ? 0 : 44;
        ui.draw.box(ctx, x + 1, 1, 30, 24, P.panel, null);
        ui.font.text(ctx, '?', x + 16, 9, P.signal, { align: 'center' });
        ctx.clearRect(x, 29, 32, 6);
        ui.font.text(ctx, '?', x + 16, 30, P.ink, { font: 's', align: 'center' });
      }
    });

    // 3 clock: remaining time, +60 s penalty pop after a wrong accusation, last minute alarm
    const penalty = s.penaltySeconds ?? 0;
    if (this.penalty.seconds != null && penalty > this.penalty.seconds) this.penalty.at = now;
    this.penalty.seconds = penalty;
    const left = TUNING.timeLimitSeconds - (s.time + penalty);
    const remain = Math.max(0, Number.isFinite(left) ? left : TUNING.timeLimitSeconds);
    const pop = now - this.penalty.at;
    p.clock.paint(k, true, (ctx) => ui.paint.clock(ctx, P, { remain, penalty: pop < 1.6, flash: pop < 0.15 }, now));

    // 4 rooms cleared out of the rooms of Record RoomPlan; exit-lock is the alarm state
    // Rooms are cleared in order, so the rooms before the current one count as cleared (a test round may
    // start in a later room; an online view carries no count).
    const cleared = Math.max(s.roomsCleared ?? 0, s.roomNumber - 1 + (s.roomsCleared == null && s.exitOpen && s.roomNumber < FINAL_ROOM ? 1 : 0));
    p.rooms.paint(k, true, (ctx) => ui.paint.rooms(ctx, P, { cleared, locked: Boolean(s.exitLocked) }, now));

    // 5 Server health, only in the final room; at half health it has called its drones
    if (s.server) this.server.track(s.server.hp, now);
    else this.server = new Drop();
    p.server.paint(k, Boolean(s.server), (ctx) => {
      const max = TUNING.serverMaxHealth;
      const called = s.server.dronesCalled ?? s.server.hp <= max / 2;
      ui.paint.server(ctx, P, { hp: s.server.hp, max, called, trail: this.server.trail(now), flash: this.server.flash(now) }, now);
    });

    // 6 Allies that are not destroyed, by their label Ally 1-3; a glitch looks the same for the Impostor
    // and a genuine Ally (FALSE-TELL), and nothing else about an Ally is drawn (IMPOSTOR-ONE)
    const list = (s.allies ?? []).map((a) => ({ ally: Number(String(a.id).replace(/\D/g, '')) - 1, hp: a.hp, glitch: (s.glitch?.[a.id] ?? 0) > 0 }));
    if (list.length) p.allies.size(list.length * 52 - 2, 16);
    p.allies.paint(k, list.length > 0, (ctx) => ui.paint.allies(ctx, P, { list }, now));
  }
}
