// The wheel of a weapon chest (tenure.gameplay CHEST-ROULETTE, proposed). The weapon of the
// chest is already drawn with the seed of the round; the wheel only shows it: it spins and slowly
// stops on that weapon. A gold result ends with a golden flash. The view never writes into the state.

import { WEAPON_LABELS, WEAPON_RARITY } from '/shared/tuning.js';
import { assets } from './assets.js';

const SEGMENTS = 20; // one gold segment among 19 common ones, near the chance of 5 %
const SPIN_SECONDS = 3.4;
const HOLD_SECONDS = 1.4;
const COMMON = ['chalk-shotgun', 'citation-gun'];
const GOLD = Object.keys(WEAPON_RARITY).find((w) => WEAPON_RARITY[w] === 'gold');
const COLORS = { page: '#1b1d1f', a: '#2b3b3d', b: '#33474a', edge: '#9fc9c9', gold: '#f2b632', goldDark: '#b8841c', text: '#ece8df' };

function layout() {
  // index 0 is the gold segment, the others alternate between the common weapons
  return Array.from({ length: SEGMENTS }, (_, i) => (i === 0 ? GOLD : COMMON[i % COMMON.length]));
}

export class Roulette {
  constructor(host) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'roulette';
    this.canvas.width = 260;
    this.canvas.height = 300;
    this.canvas.hidden = true;
    host.append(this.canvas);
    this.segments = layout();
    this.run = null;
  }

  get active() {
    return this.run !== null;
  }

  /** Starts a spin that stops on `weapon`. */
  start(weapon, now = performance.now()) {
    const candidates = this.segments.map((w, i) => (w === weapon ? i : -1)).filter((i) => i >= 0);
    const target = candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : 0;
    const per = (Math.PI * 2) / SEGMENTS;
    const jitter = (Math.random() - 0.5) * per * 0.7; // stops somewhere inside the segment, never in the middle
    // The pointer is at the top (angle -90 degrees). The centre of segment i lies at i * per + per / 2 from the wheel's own zero.
    const end = Math.PI * 2 * 5 - (target * per + per / 2) + jitter;
    this.run = { weapon, start: now, end, gold: WEAPON_RARITY[weapon] === 'gold' };
    this.canvas.hidden = false;
  }

  /** Draws the wheel; returns true while it is shown. */
  draw(now = performance.now()) {
    const run = this.run;
    if (!run) return false;
    const t = (now - run.start) / 1000;
    if (t > SPIN_SECONDS + HOLD_SECONDS) {
      this.run = null;
      this.canvas.hidden = true;
      return false;
    }
    const k = Math.min(1, t / SPIN_SECONDS);
    const angle = run.end * (1 - Math.pow(1 - k, 3)); // fast at first, then slower and slower
    const ctx = this.canvas.getContext('2d');
    const cx = this.canvas.width / 2;
    const cy = 140;
    const r = 110;
    const per = (Math.PI * 2) / SEGMENTS;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    const stopped = k >= 1;
    const glow = run.gold && stopped ? 0.5 + 0.5 * Math.sin((t - SPIN_SECONDS) * 12) : 0;

    ctx.fillStyle = 'rgba(27, 29, 31, 0.88)';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.strokeStyle = glow ? COLORS.gold : COLORS.edge;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, this.canvas.width - 2, this.canvas.height - 2);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 2 + angle);
    for (let i = 0; i < SEGMENTS; i++) {
      const isGold = this.segments[i] === GOLD;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, i * per, (i + 1) * per);
      ctx.closePath();
      ctx.fillStyle = isGold ? COLORS.gold : i % 2 ? COLORS.a : COLORS.b;
      ctx.fill();
      ctx.strokeStyle = COLORS.page;
      ctx.lineWidth = 1;
      ctx.stroke();
      // the icon of the weapon, laid along the radius
      ctx.save();
      ctx.rotate(i * per + per / 2);
      ctx.translate(r * 0.66, 0);
      ctx.rotate(Math.PI / 2);
      assets.draw(ctx, `weapon-${this.segments[i]}`, 'flat', 0, 0, 0.9);
      ctx.restore();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.page;
    ctx.fill();
    ctx.strokeStyle = COLORS.edge;
    ctx.stroke();
    // the pointer: an amber arrow at the top
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - r - 12);
    ctx.lineTo(cx + 10, cy - r - 12);
    ctx.lineTo(cx, cy - r + 6);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.page;
    ctx.stroke();

    ctx.font = '16px "VT323", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.text;
    ctx.fillText(stopped ? WEAPON_LABELS[run.weapon] : 'Opening the chest …', cx, 280);
    if (glow) {
      ctx.fillStyle = `rgba(242, 182, 50, ${0.25 * glow})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    return true;
  }
}
