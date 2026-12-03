// Kitchen props: decorative props that answer Hits with a short animation of
// their own (tenure.gameplay KITCHEN-PROPS). Nothing here changes the round:
// no health, damage, time, weapon, sabotage or result is read or written.

const TILE_W = 64;
const TILE_H = 32;

export const PROP_HITS = 3;
const RISE_SECONDS = 2.4;
const SPEAK_SECONDS = 2.6;
const BURST_SECONDS = 1.6;
const CUE_SECONDS = 2.5;
const TRAIL_STEPS = 18;

const CUES = JSON.parse(atob('eyJhIjoiVGVudXJlIGdyYW50ZWQuIFByb3Zpc2lvbmFsbHkuIiwiYiI6Ik1pbm9yIHJldmlzaW9ucy4iLCJjIjoiUmV2aWV3ZXIgMiJ9'));

/**
 * State of the coffee machine prop for one round.
 * Call roundStart() when a round begins, hit() when a player shot ends on a
 * tile, roomCleared() when a room's exit opens and update() every frame.
 */
export function createKitchenProp({ tile, room = 1 }) {
  let hits = 0;
  let phase = 'idle';
  let t = 0;
  let cue = null;
  let cueLeft = 0;
  let trail = [];

  return {
    tile,
    room,
    get phase() { return phase; },
    get hits() { return hits; },
    get cue() { return cue; },
    get trail() { return trail; },
    get t() { return t; },
    get name() { return CUES.c; },

    roundStart() {
      hits = 0; phase = 'idle'; t = 0; cue = null; cueLeft = 0; trail = [];
    },

    /** Returns true when the shot counted for the prop. */
    hit(roomNumber, x, y) {
      if (phase !== 'idle' || roomNumber !== room || x !== tile.x || y !== tile.y) return false;
      hits += 1;
      if (hits >= PROP_HITS) { phase = 'rise'; t = 0; }
      return true;
    },

    roomCleared() {
      if (phase !== 'done') return;
      cue = CUES.b; cueLeft = CUE_SECONDS;
    },

    update(dt, player) {
      t += dt;
      if (phase === 'rise' && t >= RISE_SECONDS) { phase = 'speak'; t = 0; cue = CUES.a; cueLeft = SPEAK_SECONDS; }
      else if (phase === 'speak' && t >= SPEAK_SECONDS) { phase = 'burst'; t = 0; }
      else if (phase === 'burst' && t >= BURST_SECONDS) { phase = 'done'; t = 0; }
      if (cueLeft > 0) { cueLeft -= dt; if (cueLeft <= 0) cue = null; }
      if (phase === 'done' && player) {
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(last.x - player.x, last.y - player.y) > 0.08) trail.push({ x: player.x, y: player.y });
        if (trail.length > TRAIL_STEPS) trail.shift();
      }
    },
  };
}

const iso = (x, y) => ({ x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) });
const px = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

/** Draws the prop and its animation in world space (same transform as the room). */
export function drawKitchenProp(ctx, prop, { player, figure } = {}) {
  const base = iso(prop.tile.x, prop.tile.y);
  const cx = base.x;
  const cy = base.y + TILE_H / 2;

  // The machine itself.
  px(ctx, cx - 9, cy - 26, 18, 22, '#3b4a4c');
  px(ctx, cx - 7, cy - 24, 14, 6, '#4fd1d9');
  px(ctx, cx - 3, cy - 12, 6, 6, '#f2dcb0');
  for (let i = 0; i < Math.min(prop.hits, PROP_HITS); i++) px(ctx, cx - 7 + i * 5, cy - 30, 3, 2, '#f2b632');

  const steamUp = prop.phase === 'rise' ? Math.min(1, prop.t / RISE_SECONDS) : prop.phase === 'idle' || prop.phase === 'done' ? 0 : 1;
  if (steamUp > 0 && prop.phase !== 'done') {
    for (let i = 0; i < 10; i++) {
      const k = (i * 0.37 + prop.t * 0.6) % 1;
      ctx.globalAlpha = 0.5 * (1 - k);
      px(ctx, cx - 6 + Math.sin(i * 1.7 + prop.t * 3) * 6, cy - 32 - k * 70 * steamUp, 4, 4, '#ece8df');
    }
    ctx.globalAlpha = Math.min(1, steamUp * 1.2);
    const fy = cy - 60 - 50 * steamUp;
    if (figure) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(figure, cx - 24, fy - 24, 48, 48);
    } else {
      drawFigure(ctx, cx, fy);
    }
    ctx.globalAlpha = 1;
    if (prop.phase === 'speak' && prop.cue) bubble(ctx, cx + 30, fy - 30, prop.cue);
  }

  if (prop.phase === 'burst') {
    const colors = ['#f2b632', '#f2dcb0', '#4fd1d9', '#e8913a'];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = 20 + prop.t * 90 * (0.6 + (i % 5) / 10);
      px(ctx, cx + Math.cos(a) * r, cy - 110 + Math.sin(a) * r * 0.6 + prop.t * prop.t * 40, 4, 3, colors[i % 4]);
    }
  }

  if (prop.phase === 'done' && player) {
    const p = iso(player.x, player.y);
    const hx = p.x;
    const hy = p.y + TILE_H / 2 - 40;
    px(ctx, hx - 9, hy - 3, 18, 3, '#f2b632');
    px(ctx, hx - 5, hy - 6, 10, 3, '#c98f1c');
    px(ctx, hx + 7, hy, 1, 7, '#f2b632');
    const tail = prop.trail[0] ?? player;
    const d = iso(tail.x, tail.y);
    const dx = d.x - 14;
    const dy = d.y + TILE_H / 2;
    px(ctx, dx - 6, dy - 8, 12, 7, '#f2c94c');
    px(ctx, dx + 2, dy - 13, 7, 6, '#f2c94c');
    px(ctx, dx + 9, dy - 11, 4, 2, '#e8913a');
    px(ctx, dx + 5, dy - 12, 1, 1, '#1b1d1f');
  }
  if (prop.phase === 'done' && prop.cue) {
    const tail = prop.trail[0] ?? player ?? prop.tile;
    const d = iso(tail.x, tail.y);
    bubble(ctx, d.x - 4, d.y - 18, prop.cue);
  }
}

function drawFigure(ctx, cx, cy) {
  const rows = [
    '..cccccc..', '.cccccccc.', 'cc.cccc.cc', 'cccccccccc', 'cc.cccc.cc',
    'ccc....ccc', '.cccccccc.', '..cccccc..', '.cccccccc.', 'cccccccccc',
  ];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === 'c') px(ctx, cx - 20 + x * 4, cy - 20 + y * 4, 4, 4, '#f2dcb0');
  }));
}

function bubble(ctx, x, y, text) {
  ctx.font = '16px VT323, monospace';
  const w = Math.ceil(ctx.measureText(text).width) + 12;
  px(ctx, x, y - 16, w, 20, '#1b1d1f');
  ctx.strokeStyle = '#f2dcb0';
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) - 15.5, w - 1, 19);
  ctx.fillStyle = '#ece8df';
  ctx.fillText(text, x + 6, y);
}

/**
 * The flat view of the kitchen prop (FLAT-VIEW, KITCHEN-PROPS). `at(x, y)` gives the screen pixel of a point in room
 * tiles, `z` is the zoom. It draws only what the prop adds around the machine texture: the hit marks, steam, the rising
 * figure, its speech, the burst, and then the halo and the yellow companion that the group wears until the round ends.
 * Only a look: nothing here is read by the round.
 */
export function drawKitchenPropFlat(ctx, prop, { at, z = 1, player, local = true, dirY = 1 } = {}) {
  ctx.imageSmoothingEnabled = false;
  const [cx, cy] = at(prop.tile.x + 0.5, prop.tile.y + 0.5);
  const p = (x, y, w, h, c) => px(ctx, x, y, Math.max(1, Math.round(w * z)), Math.max(1, Math.round(h * z)), c);
  if (!local && prop.phase !== 'done') return; // away from the kitchen only the marks on the group remain
  if (local) for (let i = 0; i < Math.min(prop.hits, PROP_HITS); i++) p(cx + (-7 + i * 5) * z, cy - 20 * z, 3, 2, '#f2b632');

  const steamUp = !local ? 0 : prop.phase === 'rise' ? Math.min(1, prop.t / RISE_SECONDS) : prop.phase === 'idle' || prop.phase === 'done' ? 0 : 1;
  if (steamUp > 0) {
    for (let i = 0; i < 10; i++) {
      const k = (i * 0.37 + prop.t * 0.6) % 1;
      ctx.globalAlpha = 0.5 * (1 - k);
      p(cx + (-6 + Math.sin(i * 1.7 + prop.t * 3) * 6) * z, cy - (22 + k * 40 * steamUp) * z, 3, 3, '#ece8df');
    }
    ctx.globalAlpha = Math.min(1, steamUp * 1.2);
    const fy = cy + dirY * (24 + 28 * steamUp) * z; // towards the middle of the room, so that it stays on the screen
    const rows = ['..cccccc..', '.cccccccc.', 'cc.cccc.cc', 'cccccccccc', 'cc.cccc.cc', 'ccc....ccc', '.cccccccc.', '..cccccc..'];
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'c') p(cx + (-10 + x * 2) * z, fy + (-8 + y * 2) * z, 2, 2, '#f2dcb0'); }));
    ctx.globalAlpha = 1;
    if (prop.phase === 'speak' && prop.cue) bubble(ctx, cx + 16 * z, fy - 14 * z, prop.cue);
  }

  if (prop.phase === 'burst' && local) {
    const colors = ['#f2b632', '#f2dcb0', '#4fd1d9', '#e8913a'];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = (10 + prop.t * 50 * (0.6 + (i % 5) / 10)) * z;
      p(cx + Math.cos(a) * r, cy + dirY * 60 * z + Math.sin(a) * r * 0.6 + prop.t * prop.t * 24 * z, 2, 2, colors[i % 4]);
    }
  }

  if (prop.phase === 'done' && player) {
    const [hx, hy] = at(player.x, player.y);
    p(hx - 6 * z, hy - 20 * z, 12, 2, '#f2b632'); // the halo above the player
    p(hx - 3 * z, hy - 22 * z, 6, 2, '#c98f1c');
    const tail = prop.trail[0] ?? player;
    const [dx, dy] = at(tail.x, tail.y);
    p(dx - 14 * z, dy - 2 * z, 8, 5, '#f2c94c'); // the yellow duck that follows
    p(dx - 9 * z, dy - 6 * z, 5, 4, '#f2c94c');
    p(dx - 5 * z, dy - 5 * z, 3, 1, '#e8913a');
    p(dx - 7 * z, dy - 5 * z, 1, 1, '#1b1d1f');
    if (prop.cue) bubble(ctx, dx - 4 * z, dy - 14 * z, prop.cue);
  }
  if (prop.phase === 'done' && !player && prop.cue) bubble(ctx, cx, cy - 20 * z, prop.cue);
}
