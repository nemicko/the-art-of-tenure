// Flat 2D canvas renderer for generated levels (tenure.gameplay FLAT-VIEW).
// Same interface as IsoRenderer: a pure view that draws the level and
// placeholder markers and knows no gameplay rules.

import { TILE, FACTION } from '/shared/levelGenerator.js';

const T = 32; // one tile, 32 x 32 pixels
const WALL_FACE = 20; // front face of a wall whose south side is open
const COVER_FACE = 8;
const PAN_SPEED = 600; // screen pixels per second
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;

// Same palette as isoRenderer.js, so both views show one level the same way.
const COLORS = {
  floor: ['#3a3f4f', '#363a49'],
  floorEdge: '#2c303c',
  wallTop: '#5b6275',
  wallFace: '#454b5c',
  coverTop: '#8a7a55',
  coverFace: '#5a4f38',
  [FACTION.HUMAN]: '#4f8cff',
  [FACTION.AI]: '#ff5c5c',
};

export class FlatRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.level = null;
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.keys = new Set();
    this.lastFrame = performance.now();
    this.dirty = true;

    new ResizeObserver(() => this.resize()).observe(canvas);
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });

    requestAnimationFrame((t) => this.frame(t));
  }

  setLevel(level) {
    this.level = level;
    this.wallsToDraw = visibleWalls(level);
    this.entitiesByTile = new Map(level.entities.map((e) => [`${e.x},${e.y}`, e]));
    const spawn = level.entities.find((e) => e.faction === FACTION.HUMAN) ?? { x: 0, y: 0 };
    this.camera = { x: (spawn.x + 0.5) * T, y: (spawn.y + 0.5) * T, zoom: 1 };
    this.dirty = true;
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth, clientHeight } = this.canvas;
    this.canvas.width = Math.round(clientWidth * dpr);
    this.canvas.height = Math.round(clientHeight * dpr);
    this.dpr = dpr;
    this.dirty = true;
  }

  onKey(event, down) {
    if (event.target instanceof HTMLInputElement) return;
    const dir = {
      KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    }[event.code];
    if (!dir) return;
    event.preventDefault();
    if (down) this.keys.add(dir);
    else this.keys.delete(dir);
  }

  onWheel(event) {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.001);
    this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.camera.zoom * factor));
    this.dirty = true;
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (this.keys.size) {
      const step = (PAN_SPEED * dt) / this.camera.zoom;
      if (this.keys.has('up')) this.camera.y -= step;
      if (this.keys.has('down')) this.camera.y += step;
      if (this.keys.has('left')) this.camera.x -= step;
      if (this.keys.has('right')) this.camera.x += step;
      this.dirty = true;
    }

    if (this.dirty) {
      this.draw();
      this.dirty = false;
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  draw() {
    const { ctx, canvas, level, camera } = this;
    const dpr = this.dpr ?? 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!level) return;

    const scale = camera.zoom * dpr;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2 - camera.x * scale, canvas.height / 2 - camera.y * scale);

    // Visible tile range, for culling.
    const halfW = canvas.width / 2 / scale;
    const halfH = canvas.height / 2 / scale;
    const x0 = Math.max(0, Math.floor((camera.x - halfW) / T) - 1);
    const x1 = Math.min(level.width - 1, Math.ceil((camera.x + halfW) / T) + 1);
    const y0 = Math.max(0, Math.floor((camera.y - halfH) / T) - 1);
    const y1 = Math.min(level.height - 1, Math.ceil((camera.y + halfH + WALL_FACE) / T) + 1);

    // Floor first, then walls, cover and markers row by row from the top, so a
    // front face covers what stands behind it.
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (level.tiles[y][x] === TILE.WALL) continue;
        ctx.fillStyle = COLORS.floor[(x + y) % 2];
        ctx.fillRect(x * T, y * T, T, T);
        ctx.strokeStyle = COLORS.floorEdge;
        ctx.lineWidth = 1;
        ctx.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const tile = level.tiles[y][x];
        if (tile === TILE.WALL) {
          if (!this.wallsToDraw.has(`${x},${y}`)) continue;
          const open = level.tiles[y + 1]?.[x] !== undefined && level.tiles[y + 1][x] !== TILE.WALL;
          drawBlock(ctx, x, y, open ? WALL_FACE : 0, COLORS.wallTop, COLORS.wallFace);
          continue;
        }
        if (tile === TILE.COVER) drawBlock(ctx, x, y, COVER_FACE, COLORS.coverTop, COLORS.coverFace);
        const entity = this.entitiesByTile.get(`${x},${y}`);
        if (entity) drawMarker(ctx, x, y, COLORS[entity.faction]);
      }
    }
  }
}

/** Walls next to walkable tiles; the rest is empty space and is not drawn. */
function visibleWalls(level) {
  const result = new Set();
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (level.tiles[y][x] !== TILE.WALL) continue;
      outer: for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const t = level.tiles[y + dy]?.[x + dx];
          if (t !== undefined && t !== TILE.WALL) {
            result.add(`${x},${y}`);
            break outer;
          }
        }
      }
    }
  }
  return result;
}

/** A tile-sized block seen from above: top face raised by `face`, front face below it. */
function drawBlock(ctx, x, y, face, top, front) {
  if (face > 0) {
    ctx.fillStyle = front;
    ctx.fillRect(x * T, y * T + T - face, T, face);
  }
  ctx.fillStyle = top;
  ctx.fillRect(x * T, y * T - face, T, T);
}

function drawMarker(ctx, x, y, color) {
  const cx = (x + 0.5) * T;
  const cy = (y + 0.5) * T + 6;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 11, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy - 14, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(cx - 3, cy - 8, 6, 8);
}
