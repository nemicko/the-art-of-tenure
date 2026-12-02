// Isometric canvas renderer for generated levels. Pure view: it draws the
// level, the player and placeholder markers, it does not know any gameplay
// rules. Input and movement live in game.js; the renderer only follows the
// player with the camera and zooms with the mouse wheel.

import { TILE, FACTION } from '/shared/levelGenerator.js';

const TILE_W = 64;
const TILE_H = 32;
const WALL_H = 28;
const COVER_H = 12;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;

const COLORS = {
  floor: ['#3a3f4f', '#363a49'],
  floorEdge: '#2c303c',
  wallTop: '#5b6275',
  wallLeft: '#454b5c',
  wallRight: '#3a3f4e',
  coverTop: '#8a7a55',
  coverLeft: '#6d6044',
  coverRight: '#5a4f38',
  [FACTION.HUMAN]: '#4f8cff',
  [FACTION.AI]: '#ff5c5c',
  player: '#ffc857',
  label: '#ffffff',
  labelOutline: 'rgba(0, 0, 0, 0.7)',
};

/** Tile coordinate -> isometric world pixel (top corner of the diamond). */
export function tileToIso(x, y) {
  return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) };
}

export class IsoRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.level = null;
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.player = null; // { x, y, name } in tile units, see setPlayer
    this.onFrame = null; // called every frame with dt in seconds, before drawing
    this.lastFrame = performance.now();
    this.dirty = true;

    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });

    requestAnimationFrame((t) => this.frame(t));
  }

  setLevel(level) {
    this.level = level;
    this.player = null;
    this.wallsToDraw = visibleWalls(level);
    this.entitiesByTile = new Map(level.entities.map((e) => [`${e.x},${e.y}`, e]));
    const spawn = level.entities.find((e) => e.faction === FACTION.HUMAN) ?? { x: 0, y: 0 };
    const iso = tileToIso(spawn.x, spawn.y);
    this.camera = { x: iso.x, y: iso.y + TILE_H / 2, zoom: 1 };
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

  /**
   * Sets the player to draw: { x, y, name } with x and y in tile units (the
   * centre of tile (3, 5) is 3.5, 5.5). The camera stays centred on the player.
   */
  setPlayer(player) {
    this.player = player;
    const iso = tileToIso(player.x, player.y);
    this.camera.x = iso.x;
    this.camera.y = iso.y;
    this.dirty = true;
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

    this.onFrame?.(dt);

    if (this.dirty) {
      this.draw();
      this.dirty = false;
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  draw() {
    const { ctx, canvas, level, camera, player } = this;
    const dpr = this.dpr ?? 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!level) return;

    const scale = camera.zoom * dpr;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2 - camera.x * scale, canvas.height / 2 - camera.y * scale);

    // Visible iso-space rectangle, for culling.
    const halfW = canvas.width / 2 / scale;
    const halfH = canvas.height / 2 / scale;
    const view = {
      left: camera.x - halfW - TILE_W,
      right: camera.x + halfW + TILE_W,
      top: camera.y - halfH - WALL_H - TILE_H,
      bottom: camera.y + halfH + TILE_H,
    };

    // Painter's order: back to front along x + y.
    for (let depth = 0; depth < level.width + level.height - 1; depth++) {
      for (let x = Math.max(0, depth - level.height + 1); x <= Math.min(depth, level.width - 1); x++) {
        const y = depth - x;
        const iso = tileToIso(x, y);
        if (iso.x < view.left || iso.x > view.right || iso.y < view.top || iso.y > view.bottom) continue;

        const tile = level.tiles[y][x];
        if (tile === TILE.WALL) {
          if (this.wallsToDraw.has(`${x},${y}`)) {
            drawBlock(ctx, iso, WALL_H, COLORS.wallTop, COLORS.wallLeft, COLORS.wallRight);
          }
          continue;
        }
        drawDiamond(ctx, iso.x, iso.y, COLORS.floor[(x + y) % 2], COLORS.floorEdge);
        if (tile === TILE.COVER) {
          drawBlock(ctx, iso, COVER_H, COLORS.coverTop, COLORS.coverLeft, COLORS.coverRight);
        }
        // The player replaces the human spawn marker once there is one.
        const entity = this.entitiesByTile.get(`${x},${y}`);
        if (entity && !(player && entity.faction === FACTION.HUMAN)) {
          drawMarker(ctx, iso.x, iso.y + TILE_H / 2, COLORS[entity.faction]);
        }
        // Drawn in the tile it stands on, so walls in front of it hide it correctly.
        if (player && Math.floor(player.x) === x && Math.floor(player.y) === y) {
          const centre = tileToIso(player.x, player.y);
          drawMarker(ctx, centre.x, centre.y, COLORS.player);
        }
      }
    }

    // The name goes on top of everything so no wall covers it.
    if (player?.name) {
      const centre = tileToIso(player.x, player.y);
      drawLabel(ctx, centre.x, centre.y - 34, player.name);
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

function diamondPath(ctx, x, y) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + TILE_W / 2, y + TILE_H / 2);
  ctx.lineTo(x, y + TILE_H);
  ctx.lineTo(x - TILE_W / 2, y + TILE_H / 2);
  ctx.closePath();
}

function drawDiamond(ctx, x, y, fill, stroke) {
  diamondPath(ctx, x, y);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawBlock(ctx, iso, height, top, left, right) {
  const { x, y } = iso;
  // Left face
  ctx.beginPath();
  ctx.moveTo(x - TILE_W / 2, y + TILE_H / 2 - height);
  ctx.lineTo(x, y + TILE_H - height);
  ctx.lineTo(x, y + TILE_H);
  ctx.lineTo(x - TILE_W / 2, y + TILE_H / 2);
  ctx.closePath();
  ctx.fillStyle = left;
  ctx.fill();
  // Right face
  ctx.beginPath();
  ctx.moveTo(x + TILE_W / 2, y + TILE_H / 2 - height);
  ctx.lineTo(x, y + TILE_H - height);
  ctx.lineTo(x, y + TILE_H);
  ctx.lineTo(x + TILE_W / 2, y + TILE_H / 2);
  ctx.closePath();
  ctx.fillStyle = right;
  ctx.fill();
  // Top face
  drawDiamond(ctx, x, y - height, top);
}

/** A figure standing on the point (cx, cy): shadow, head and body. */
function drawMarker(ctx, cx, cy, color) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy - 14, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(cx - 3, cy - 8, 6, 8);
}

/** Name tag centred above (cx, cy). */
function drawLabel(ctx, cx, cy, text) {
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = COLORS.labelOutline;
  ctx.strokeText(text, cx, cy);
  ctx.fillStyle = COLORS.label;
  ctx.fillText(text, cx, cy);
}
