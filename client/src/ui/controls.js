// The repair panel, the controls legend with key caps and the game cursor,
// drawn with the pixel painters of the asset preview (client/ui/tenure-ui.js,
// window.TenureAssets.ui) at a whole-number scale (issue #40 rows 11-13;
// tenure.gameplay JAM-REPAIR, REPAIR-TRADEOFF, CONTROLS-LEGEND, WEAPON-JAM).
// Everything shown here is read from the round state and the tuning; the old
// HTML of the panel and the legend stays in the page for tests and readers.

import { REPAIR } from '/shared/tuning.js';
import { markerPosition } from '/shared/sim.js';

const SCALE = 2; // whole-number scale of the UI pixels
const ui = () => window.TenureAssets?.ui ?? null;

// Physical keys held now, for the "pressed" state of the key caps.
const held = new Set();
const KEY_OF = {
  KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D', ArrowUp: '↑', ArrowLeft: '←', ArrowDown: '↓', ArrowRight: '→',
  KeyE: 'E', KeyQ: 'Q', ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT', Space: 'SPACE', Digit1: '1', Digit2: '2', Digit3: '3', KeyR: 'R',
};
let mouseDown = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => { if (KEY_OF[e.code]) held.add(KEY_OF[e.code]); });
  window.addEventListener('keyup', (e) => { if (KEY_OF[e.code]) held.delete(KEY_OF[e.code]); });
  window.addEventListener('mousedown', (e) => { if (e.button === 0) mouseDown = true; });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseDown = false; });
  window.addEventListener('blur', () => { held.clear(); mouseDown = false; });
}

/** A canvas of w × h UI pixels drawn at SCALE; returns its 2D context in UI pixels. */
function prepare(canvas, w, h) {
  if (canvas.width !== w * SCALE || canvas.height !== h * SCALE) {
    canvas.width = w * SCALE;
    canvas.height = h * SCALE;
    canvas.style.width = `${w * SCALE}px`;
    canvas.style.height = `${h * SCALE}px`;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

const blink = (t, hz) => Math.floor(t * hz * 2) % 2 === 0;

// --- Repair panel (Record RepairWay) ------------------------------------

let lastHits = 0;
let hitAt = -1;
let lastMash = 0;

/** Draws the repair panel of a jammed weapon into canvas, or nothing without a jam. */
export function drawRepair(canvas, jam, now) {
  const kit = ui();
  if (!kit || !canvas) return;
  if (!jam) {
    lastHits = 0;
    lastMash = 0;
    return;
  }
  const m = jam.minigame;
  if (m.hits > lastHits) hitAt = now;
  lastHits = m.hits;
  const half = REPAIR.minigame.greenZonePercent / 200;
  const mash = jam.mash.progress / REPAIR.mash.pressesRequired;
  const v = {
    way: jam.way,
    hits: m.hits,
    hitsRequired: REPAIR.minigame.hitsRequired,
    marker: markerPosition(jam),
    green: [0.5 - half, 0.5 + half],
    hitFlash: now - hitAt < 0.12,
    missFlash: m.lock > 0,
    wait: (REPAIR.wait.waitSeconds - jam.wait.left) / REPAIR.wait.waitSeconds,
    mash: Math.min(1, mash),
    press: held.has('SPACE'),
    decaying: jam.way === 'mash' && jam.mash.progress < lastMash,
  };
  lastMash = jam.mash.progress;
  const ctx = prepare(canvas, 220, 58);
  kit.paint.repair(ctx, kit.palette(), v, now);
}

// --- Controls legend (CONTROLS-LEGEND) ----------------------------------

const MOUSE = ['.xxxxx.', 'x..x..x', 'x..x..x', 'xxxxxxx', 'x.....x', 'x.....x', 'x.....x', '.xxxxx.'];
const MOUSE_L = ['.xxxxx.', 'xxxx..x', 'xxxx..x', 'xxxxxxx', 'x.....x', 'x.....x', 'x.....x', '.xxxxx.'];
const mouseIcon = (rows) => (ctx, cx, cy, c) => ui().draw.pic(ctx, rows, cx - 3, cy - 4, { x: c });

/**
 * The groups of the legend for the state of the round: which controls apply,
 * which are greyed (off), which is the key to press now (active).
 * s: round state; accuse: Shift held; nearChest: an untaken chest in reach.
 */
export function legendGroups(s, { nearChest = false } = {}) {
  const jam = s.player.jam;
  const playing = s.phase === 'playing';
  const moveLocked = Boolean(jam) && !REPAIR[jam.way].movementAllowed;
  const groups = [
    { label: 'MOVE', keys: ['W', 'A', 'S', 'D', '/', '↑', '←', '↓', '→'], off: moveLocked || !playing },
    { label: 'AIM', keys: [{ icon: MOUSE }], off: !playing },
    { label: 'FIRE', keys: [{ icon: MOUSE_L, mouse: true }], off: Boolean(jam) || !playing },
  ];
  if (s.chests.some((c) => !c.taken)) groups.push({ label: 'PICK UP', keys: ['E'], off: Boolean(jam) || !playing, active: nearChest && !jam });
  if (s.player.weapons.filter(Boolean).length > 1) groups.push({ label: 'SWITCH', keys: ['Q'], off: Boolean(jam) || !playing });
  if (s.sabotage.started >= 1) groups.push({ label: 'ACCUSE', keys: ['SHIFT'], off: !playing });
  if (jam) {
    groups.push({ label: 'REPAIR', keys: ['SPACE'], active: jam.way !== 'wait', off: jam.way === 'wait' });
    groups.push({ label: 'WAY', keys: ['1', '2', '3'], activeKey: { minigame: '1', wait: '2', mash: '3' }[jam.way] });
  }
  if (!playing) groups.push({ label: 'RESTART', keys: ['R'], active: true });
  return groups;
}

/** Draws the legend line into canvas; returns its width in UI pixels. */
export function drawLegend(canvas, groups, now) {
  const kit = ui();
  if (!kit || !canvas) return 0;
  const P = kit.palette();
  // measure on a scratch pass, then draw at the exact width
  const paint = (ctx) => {
    let x = 2;
    const y = 2;
    for (const g of groups) {
      x += kit.font.text(ctx, g.label, x, y + 5, g.off ? P.line : P.muted, { font: 's' }) + 4;
      for (const key of g.keys) {
        if (key === '/') { x += kit.font.text(ctx, '/', x, y + 3, P.muted) + 3; continue; }
        const name = typeof key === 'string' ? key : '';
        const down = key.mouse ? mouseDown : held.has(name);
        const act = g.active || (g.activeKey && g.activeKey === name);
        const state = g.off ? 'off' : down ? 'pressed' : act ? (blink(now, 2) ? 'active' : 'normal') : 'normal';
        x += kit.paint.keycap(ctx, P, x, y, name, { state, icon: key.icon ? mouseIcon(key.icon) : undefined, w: key.icon ? 13 : name === 'SPACE' ? 36 : undefined }) + 2;
      }
      x += 10;
    }
    return x;
  };
  const scratch = drawLegend.scratch ?? (drawLegend.scratch = document.createElement('canvas').getContext('2d'));
  const w = Math.max(20, paint(scratch));
  paint(prepare(canvas, w, 19));
  return w;
}

// --- Cursor --------------------------------------------------------------

const cursorUrls = {};
/** The CSS cursor of the play field: aim, accuse (Shift held after the first tell) or jammed. */
export function cursorFor(mode) {
  const kit = ui();
  if (!kit) return 'crosshair';
  if (!cursorUrls[mode]) {
    const c = document.createElement('canvas');
    const ctx = prepare(c, 15, 15);
    kit.paint.cursor(ctx, kit.palette(), 0, 0, mode);
    cursorUrls[mode] = `url(${c.toDataURL('image/png')}) ${7 * SCALE + 1} ${7 * SCALE + 1}, crosshair`;
  }
  return cursorUrls[mode];
}

/** The cursor mode for the state: jammed beats accuse beats aim. */
export const cursorMode = (s, accuse) => (s.player.jam ? 'jammed' : accuse && s.sabotage.started >= 1 ? 'accuse' : 'normal');
