// Sabotage warnings, the accusation prompt, the banner of an exposed Impostor or a
// wrong accusation and the event feed, drawn with the pixel painters of the asset
// preview (TenureAssets.ui, design/assets-preview/ui.html section 2; GitHub issue 40,
// rows 7 to 10). The overlay only shows state of the simulation and its events
// (tenure.gameplay IMPOSTOR-SABOTAGE, ACCUSE-UNLOCK, IMPOSTOR-EXPOSE, LOG-OUT,
// THREAT-RED). Nothing here names the Impostor before it is exposed (FALSE-TELL,
// VISIBLE-STATE): a tell box names the sabotage, never an Ally.

import { SABOTAGE } from '/shared/tuning.js';

/** Texts of the warnings, as on the cards of section 2 of the asset preview. */
const WARN = {
  'weapon-jam': { icon: 'jam', title: 'WEAPON JAM', sub: 'FIRMWARE UPDATE INCOMING', lastTitle: 'WEAPON JAMMED', lastSub: 'SPACE: REPAIR · Q AND E LOCKED' },
  'exit-lock': { icon: 'lock', title: 'EXIT LOCK', sub: 'DOOR ACCESS UNDER REVIEW', lastTitle: 'EXIT LOCKED', lastSub: 'OPENS IN # S' },
  'back-shot': { icon: 'back', title: 'BACK-SHOT', sub: 'SOMEONE AIMS AT YOUR BACK' },
};
const WARN_W = 200;
const WARN_H = 24;
const HINT_W = 200;
const HINT_H = 17;
const BANNER_W = 240;
const BANNER_H = 36;
const BANNER_SECONDS = 3.2; // slides in (0.2 s) and holds about 3 s (card accuse-result)
const FEED_SECONDS = 5; // as long as the line of #logout-feed stays
const FEED_LINES = 4;

const allyNumber = (id) => String(id).replace(/\D/g, '');

/** The line of the event feed for a destroyed Ally (LOG-OUT). */
export function feedLine(ev) {
  return ev.type === 'exposed'
    ? { text: `Ally ${allyNumber(ev.ally)} was the Impostor`, kind: 'impostor' }
    : { text: `Ally ${allyNumber(ev.ally)} left the game`, kind: 'left' };
}

export class Alerts {
  /** @param stage the element over the play field (position: relative) */
  constructor(stage) {
    this.ui = window.TenureAssets?.ui ?? null;
    this.layer = document.createElement('div');
    this.layer.className = 'alerts';
    this.layer.setAttribute('aria-hidden', 'true');
    this.canvas = {};
    for (const name of ['warning', 'banner', 'hint', 'feed']) {
      const c = document.createElement('canvas');
      c.className = `alerts-${name}`;
      c.hidden = true;
      this.layer.append(c);
      this.canvas[name] = c;
    }
    stage.append(this.layer);
    this.keys = {};
    this.k = 2;
    // The scale follows the size of the play field; read on resize only, never in the frame.
    const measure = () => { this.k = Math.max(1, Math.min(3, Math.floor((this.layer.clientWidth || 960) / 560))); };
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(this.layer);
    measure();
    this.reset();
  }

  reset() {
    this.t = 0;
    this.tell = null; // online: { id, left, total } from the tell event
    this.exitLeft = null; // online: seconds the exit stays locked, from the exit-locked event
    this.exitLocked = false; // online: the view carries no exitLocked
    this.banner = null;
    this.lines = [];
  }

  /** One event of the simulation (called from RoundGame.consume). */
  event(ev) {
    if (ev.type === 'tell') this.tell = { id: ev.sabotage, left: ev.seconds, total: ev.seconds };
    else if (ev.type === 'sabotage-cancelled' || ev.type === 'jammed' || ev.type === 'exit-locked' || ev.type === 'back-shot') this.tell = null;
    if (ev.type === 'exit-locked') {
      this.exitLocked = true;
      this.exitLeft = SABOTAGE['exit-lock'].effectSeconds;
    } else if (ev.type === 'exit-unlocked') {
      this.exitLocked = false;
      this.exitLeft = null;
    }
    if (ev.type === 'exposed') {
      this.tell = null;
      this.exitLocked = false;
      this.banner = { kind: 'exposed', age: 0 };
    } else if (ev.type === 'wrong-accusation') this.banner = { kind: 'wrong', age: 0, damage: ev.damage, seconds: ev.seconds };
    if (ev.type === 'exposed' || ev.type === 'wrong-accusation') {
      this.lines = [...this.lines, { ...feedLine(ev), age: 0 }].slice(-FEED_LINES);
    }
  }

  /**
   * Draws the overlay for this frame.
   * @param s the round state (local or the view of the game server)
   * @param dt seconds since the last frame
   * @param o { accuse: Shift held, canAccuse: this browser plays the player, online }
   */
  update(s, dt, o = {}) {
    if (!this.ui || !s) return;
    this.t += dt;
    if (this.tell) this.tell.left -= dt;
    if (this.tell && this.tell.left <= 0) this.tell = null;
    if (this.exitLeft !== null) this.exitLeft = Math.max(0, this.exitLeft - dt);
    if (this.banner) this.banner.age += dt;
    if (this.banner && this.banner.age >= BANNER_SECONDS) this.banner = null;
    for (const l of this.lines) l.age += dt;
    this.lines = this.lines.filter((l) => l.age < FEED_SECONDS);
    const k = this.k; // a whole number, so every pixel stays crisp (LOOK)
    const over = Boolean(s.outcome);
    this.drawWarning(s, k, over);
    this.drawBanner(k, over);
    this.drawHint(s, k, o, over);
    this.drawFeed(k);
  }

  /**
   * Sizes a canvas to w × h art pixels at scale k and returns its context, drawing in art pixels.
   * Returns null when the picture would not change (same key), so a frame paints only what moved.
   */
  ctx(name, w, h, k, key) {
    const c = this.canvas[name];
    const full = `${w}x${h}@${k}|${key}`;
    if (!c.hidden && this.keys[name] === full) return null;
    this.keys[name] = full;
    if (c.width !== w * k || c.height !== h * k) {
      c.width = w * k;
      c.height = h * k;
      c.style.width = `${w * k}px`;
      c.style.height = `${h * k}px`;
    }
    c.hidden = false;
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = false;
    g.setTransform(k, 0, 0, k, 0, 0);
    return g;
  }

  /** IMPOSTOR-SABOTAGE: the tell box in threat red, then the lasting state in signal amber. */
  drawWarning(s, k, over) {
    const act = s.sabotage?.active;
    let tell = null;
    if (act) tell = act.phase === 'tell' ? { id: act.id, left: act.left, total: SABOTAGE[act.id].tellSeconds } : null;
    else if (!s.sabotage || !('perAction' in s.sabotage)) tell = this.tell; // the online view has no sabotage in progress
    const locked = s.exitLocked ?? this.exitLocked;
    let exitLeft = this.exitLeft;
    if (act?.id === 'exit-lock' && act.phase === 'effect') exitLeft = act.left;
    const c = this.canvas.warning;
    if (over || (!tell && !s.player?.jam && !locked)) {
      c.hidden = true;
      return;
    }
    c.style.top = `${46 * k}px`;
    if (tell && WARN[tell.id]) {
      const w = WARN[tell.id];
      const frac = Math.max(0, tell.left) / tell.total;
      const g = this.ctx('warning', WARN_W, WARN_H, k, `tell|${tell.id}|${Math.round(frac * (WARN_W - 8))}|${Math.floor(this.t * 8) % 2}`);
      if (g) this.ui.paint.tell(g, this.ui.palette(), WARN_W, WARN_H, { icon: w.icon, title: w.title, sub: w.sub }, frac, this.t);
      return;
    }
    let v;
    if (s.player?.jam) v = { icon: WARN['weapon-jam'].icon, title: WARN['weapon-jam'].lastTitle, sub: WARN['weapon-jam'].lastSub };
    else {
      const w = WARN['exit-lock'];
      v = { icon: w.icon, title: w.lastTitle, sub: exitLeft === null ? '' : w.lastSub.replace('#', String(Math.max(1, Math.ceil(exitLeft - 1e-6)))) };
    }
    const g = this.ctx('warning', WARN_W, WARN_H, k, `lasting|${v.title}|${v.sub}|${Math.floor(this.t * 10) % 6}`);
    if (g) this.ui.paint.lasting(g, this.ui.palette(), WARN_W, WARN_H, v, this.t);
  }

  /** IMPOSTOR-EXPOSE: the machine banner of an exposed Impostor, the amber banner of a wrong accusation. */
  drawBanner(k, over) {
    const c = this.canvas.banner;
    const b = this.banner;
    if (!b || over) {
      c.hidden = true;
      return;
    }
    c.style.top = `${(46 + 28) * k}px`;
    const g = this.ctx('banner', BANNER_W, BANNER_H, k, `${b.kind}|${Math.round(Math.min(1, b.age / 0.2) * BANNER_H)}|${Math.floor(this.t * 10) % 6}`);
    if (!g) return;
    const P = this.ui.palette();
    if (b.kind === 'exposed') {
      this.ui.components['accuse-result'].draw(g, 'exposed', b.age, P);
      return;
    }
    // The card with the cost of this accusation from the event (Record Tuning), not the card's sample numbers.
    const { box, rect, stripes } = this.ui.draw;
    const { text, measure } = this.ui.font;
    const slide = Math.min(1, b.age / 0.2);
    g.translate(0, Math.round(-BANNER_H * (1 - (1 - (1 - slide) * (1 - slide)))));
    box(g, 0, 0, BANNER_W, BANNER_H, P.panel, P.signal);
    stripes(g, 1, 1, 12, 34, P.signal, P.outline, -Math.floor(this.t * 10), 6);
    stripes(g, 227, 1, 12, 34, P.signal, P.outline, -Math.floor(this.t * 10), 6);
    rect(g, 13, 1, 1, 34, P.outline);
    rect(g, 226, 1, 1, 34, P.outline);
    text(g, 'WRONG ACCUSATION', 120, 5, P.ink, { scale: 2, align: 'center' });
    const parts = [[`-${b.damage} HEALTH`, P.signal], [`+${b.seconds} S`, P.signal], ['A COLLEAGUE IS GONE', P.muted]];
    let x = 120 - Math.round(parts.reduce((a, q) => a + measure(q[0], 's') + 12, -12) / 2);
    for (const [t, col] of parts) x += text(g, t, x, 25, col, { font: 's' }) + 12;
  }

  /** ACCUSE-UNLOCK: Shift is locked before the first tell, ready after it, amber while held. */
  drawHint(s, k, o, over) {
    const c = this.canvas.hint;
    // SOLO-ROUND: without Allies there is nobody to accuse.
    if (over || !o.canAccuse || !(s.allies?.length > 0)) {
      c.hidden = true;
      return;
    }
    const started = (s.sabotage?.started ?? 0) >= 1;
    const st = !started ? 'locked' : o.accuse ? 'held' : 'ready';
    const g = this.ctx('hint', HINT_W, HINT_H, k, `${st}|${st === 'held' ? Math.floor(this.t * 2) % 2 : ''}`);
    if (g) this.ui.components['accuse-hint'].draw(g, st, this.t, this.ui.palette());
  }

  /** LOG-OUT: "Ally 2 left the game" in amber, "Ally 2 was the Impostor" in machine cyan; older lines dim. */
  drawFeed(k) {
    const c = this.canvas.feed;
    if (!this.lines.length) {
      c.hidden = true;
      return;
    }
    const lines = this.lines.map((l) => ({ text: l.text, kind: l.kind, age: l.age / FEED_SECONDS }));
    const w = Math.max(40, ...lines.map((l) => this.ui.font.measure(l.text, 'm') + 16));
    const h = lines.length * 12 - 1;
    const g = this.ctx('feed', w, h, k, lines.map((l) => `${l.kind}:${l.text}:${l.age > 0.66}`).join('|'));
    if (g) this.ui.paint.feed(g, this.ui.palette(), lines, h, this.t);
  }
}
