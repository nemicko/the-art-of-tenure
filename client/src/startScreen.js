// Start screen and loading screen (Game Design): the boot of the machines while
// the textures load, and a quiet server room behind the title (View StartScreen,
// Style ServerRoom in aim/tenure/tenure.aim). Both only draw: neither touches the
// state of a round. Every texture falls back to a plain shape when it is missing.

import { assets } from './assets.js';

const C = {
  page: '#1b1d1f',
  floor: '#2b3b3d',
  floorEdge: '#33474a',
  wall: '#465759',
  wallEdge: '#9fc9c9',
  rack: '#26323a',
  faculty: '#e8913a',
  cream: '#f2dcb0',
  machine: '#4fd1d9',
  teal: '#2a9ca4',
  signal: '#f2b632',
};

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Loading screen ---------------------------------------------------------

// Each line waits for its task before it reports `ok`, so the bar shows real progress.
const BOOT_LINES = [
  { text: 'mounting campus map', done: 'ok' },
  { text: 'grading 4,812 essays with AI', done: 'done (all B+)' },
  { text: 'loading the server room', done: 'ok', task: 'textures' },
  { text: 'replacing the faculty', done: '87 %' },
  { text: 'loading fonts', done: 'ok', task: 'fonts' },
  { text: 'scanning for tenured staff', done: '1 found' },
];

/**
 * Plays the loading screen in `root` while the textures, the fonts and the
 * version load, and resolves when the start screen may show. `quick` skips the
 * typing (a second visit in the same session, or reduced motion). Any key or
 * click skips the rest of the show, never the loading itself.
 */
export async function runBoot(root, { quick = false } = {}) {
  const log = root.querySelector('.boot-log');
  const fill = root.querySelector('.boot-fill');
  const percent = root.querySelector('.boot-percent');
  log.textContent = '';
  root.hidden = false;

  const tasks = {
    textures: assets.loaded ? Promise.resolve() : assets.load(),
    fonts: document.fonts?.ready ?? Promise.resolve(),
  };
  const all = Promise.all(Object.values(tasks)).catch(() => {});

  let skipped = quick || reducedMotion();
  const skip = () => (skipped = true);
  window.addEventListener('keydown', skip, { once: true });
  root.addEventListener('pointerdown', skip, { once: true });

  const setProgress = (p) => {
    const v = Math.round(Math.min(1, p) * 100);
    fill.style.width = `${v}%`;
    percent.textContent = `${String(v).padStart(3, ' ')} %`;
  };

  setProgress(0);
  for (let i = 0; i < BOOT_LINES.length; i++) {
    const line = BOOT_LINES[i];
    const row = document.createElement('li');
    const label = `> ${line.text} `;
    row.textContent = label;
    log.append(row);
    if (!skipped) {
      for (let n = 0; n < 30 - line.text.length && !skipped; n += 3) {
        row.textContent += '...';
        await wait(28);
      }
    }
    if (line.task) await tasks[line.task]?.catch(() => {});
    if (!skipped) await wait(90);
    row.textContent = `${label.padEnd(34, '.')} ${line.done}`;
    row.classList.add('ok');
    setProgress((i + 1) / BOOT_LINES.length);
  }
  await all;

  const last = document.createElement('li');
  last.className = 'alert';
  last.textContent = '! unauthorised human detected. Welcome, professor.';
  log.append(last);
  if (!skipped) await wait(900);

  window.removeEventListener('keydown', skip);
  root.classList.add('leaving');
  await wait(skipped ? 120 : 380);
  root.hidden = true;
  root.classList.remove('leaving');
}

// --- The server room behind the title ---------------------------------------

/** A sprite from the texture manifest, or a plain block in its colour while it is missing. */
function sprite(ctx, key, x, y, s, t, fallback) {
  if (assets.draw(ctx, key, 'flat', x, y, s, t)) return;
  ctx.fillStyle = fallback;
  ctx.fillRect(Math.round(x - 10 * s), Math.round(y - 22 * s), 20 * s, 24 * s);
}

/**
 * The animated backdrop of the start screen: a dim top-down server room with
 * the Server and its racks at the back wall, drones and grunts on patrol and
 * the faculty standing together at the front. One colleague glitches now and
 * then: one of them is not who they seem.
 */
export class Backdrop {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.running = false;
    this.t0 = performance.now();
    this.frame = this.frame.bind(this);
    window.addEventListener('resize', () => this.running && this.resize());
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    if (reducedMotion()) {
      requestAnimationFrame(() => {
        this.resize();
        this.draw(4);
        this.running = false;
      });
      return;
    }
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  resize() {
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.canvas.width = Math.max(1, Math.round(w * ratio));
    this.canvas.height = Math.max(1, Math.round(h * ratio));
    // Whole pixels per texture pixel, so the pixel art stays sharp (about fourteen tiles high).
    this.scale = Math.max(1, Math.round(this.canvas.height / (32 * 14)));
  }

  frame(now) {
    if (!this.running) return;
    // The canvas has no size while its screen is hidden: measure again once it shows.
    const ratio = window.devicePixelRatio || 1;
    if (Math.abs(this.canvas.width - this.canvas.clientWidth * ratio) > 1 || Math.abs(this.canvas.height - this.canvas.clientHeight * ratio) > 1) this.resize();
    this.draw((now - this.t0) / 1000);
    requestAnimationFrame(this.frame);
  }

  draw(t) {
    const { ctx, canvas, scale: s } = this;
    const W = canvas.width;
    const H = canvas.height;
    const tile = 32 * s;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = C.page;
    ctx.fillRect(0, 0, W, H);

    // A slow drift of the camera along the room.
    const drift = Math.sin(t * 0.07) * tile * 0.75;
    const cols = Math.ceil(W / tile) + 3;
    const rows = Math.ceil(H / tile) + 1;
    const x0 = Math.round(-tile - (drift % tile));
    const cx = W / 2 - drift;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = x0 + c * tile;
        const y = r * tile;
        const key = r < 2 ? 'wall-back' : 'floor';
        if (!assets.draw(ctx, key, 'flat', x, y, s, t)) {
          ctx.fillStyle = r < 2 ? C.wall : (r + c) % 2 ? C.floor : '#293739';
          ctx.fillRect(x, y, tile, tile);
          ctx.strokeStyle = C.floorEdge;
          ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
        }
      }
    }
    ctx.fillStyle = C.wallEdge;
    ctx.fillRect(0, 2 * tile - s, W, s);

    // Racks along the back wall, with machine lights that blink at their own pace.
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * tile;
      if (Math.abs(x + tile / 2 - cx) < tile * 2.2) continue; // room for the Server
      ctx.fillStyle = C.rack;
      ctx.fillRect(x + 3 * s, Math.round(0.35 * tile), tile - 6 * s, Math.round(1.3 * tile));
      for (let i = 0; i < 4; i++) {
        const on = Math.sin(t * (1.3 + ((c * 7 + i * 3) % 5) * 0.4) + c * 1.7 + i) > 0.2;
        ctx.fillStyle = on ? (i === 3 && c % 3 === 0 ? C.signal : C.machine) : '#1f2a30';
        ctx.fillRect(x + (7 + i * 5) * s, Math.round(0.35 * tile) + 6 * s, 3 * s, 2 * s);
        ctx.fillRect(x + (7 + i * 5) * s, Math.round(0.35 * tile) + 16 * s, 3 * s, 2 * s);
      }
    }

    // The Server at the back wall, the goal of every round.
    sprite(ctx, 'server', cx, 2.35 * tile, s * 1.5, t, C.teal);

    // Drones hover in front of the Server, grunts patrol the middle of the room.
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const dx = side * (2.4 + i * 1.3) * tile + Math.sin(t * 0.6 + i) * tile * 0.6;
      const dy = (3.1 + (i % 2) * 0.8) * tile + Math.sin(t * 1.7 + i * 2) * 3 * s;
      sprite(ctx, 'drone', cx + dx, dy, s, t + i * 0.3, C.machine);
    }
    for (let i = 0; i < 5; i++) {
      const lane = (i - 2) * 3.6 * tile;
      const dx = lane + Math.sin(t * 0.45 + i * 1.9) * tile * 1.4;
      const dy = (4.9 + (i % 3) * 0.55) * tile;
      sprite(ctx, 'grunt', cx + dx, dy, s, t + i * 0.5, C.teal);
    }

    // The faculty: the player in front with the pale ring, three colleagues around.
    const fy = H - 1.6 * tile;
    const faculty = [
      ['ally-1', -1.6, 0.15],
      ['ally-2', 1.6, 0.15],
      ['ally-3', 0.0, -0.85],
    ];
    const glitching = Math.floor(t / 4.5) % 3; // the colleague who glitches this time
    const glitchNow = t % 4.5 > 3.9;
    faculty.forEach(([key, gx, gy], i) => {
      const x = cx + gx * tile;
      const y = fy + gy * tile;
      if (glitchNow && i === glitching) {
        // The glitch of a tell: the sprite jumps sideways and a cyan scan line runs through it.
        sprite(ctx, key, x + Math.round((Math.random() - 0.5) * 4) * s, y, s, t, C.faculty);
        ctx.fillStyle = 'rgba(79, 209, 217, 0.6)';
        ctx.fillRect(x - 12 * s, Math.round(y - (8 + Math.random() * 14) * s), 24 * s, 2 * s);
      } else {
        sprite(ctx, key, x, y, s, t, C.faculty);
      }
    });
    ctx.strokeStyle = 'rgba(242, 220, 176, 0.7)';
    ctx.lineWidth = s;
    ctx.beginPath();
    ctx.ellipse(cx, fy + 0.95 * tile, 11 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
    sprite(ctx, 'player', cx, fy + 0.95 * tile, s, t, C.faculty);

    // Now and then the player fires at the nearest drone.
    const shot = (t * 0.9) % 1;
    if (shot < 0.55) {
      const tx = cx - 2.4 * tile + Math.sin(t * 0.6) * tile * 0.6;
      const ty = 3.1 * tile;
      const px = cx + (tx - cx) * (shot / 0.55);
      const py = fy + 0.4 * tile + (ty - fy - 0.4 * tile) * (shot / 0.55);
      if (!assets.draw(ctx, 'shot-player', 'flat', px, py, s, t)) {
        ctx.fillStyle = C.faculty;
        ctx.fillRect(px - 2 * s, py - 2 * s, 4 * s, 4 * s);
      }
    }
  }
}
