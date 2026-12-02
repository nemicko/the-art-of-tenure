// Retro pixel-art renderer for generated levels. Pure view: it draws the level,
// the lamps, the player and the bots, it does not know any gameplay rules.
// Input and movement live in game.js.
//
// The picture is drawn small, one tile = 16 "art pixels", and the browser
// scales the canvas up without smoothing (see style.css, image-rendering), so
// every art pixel is a crisp square like on an old console. Colours come from
// a 16 colour palette (PICO-8). The mouse wheel changes the pixel size.
//
// The facility is dark: a dark layer covers the level and is cut open by the
// wall lamps, a faint glow around the player and the flashlight cone. Walls
// stop the light (shared/light.js). The dark layer is rastered in a few steps
// with an ordered dither, like old games faked shading.

import { TILE, FACTION } from '/shared/levelGenerator.js';
import { LAMP_RADIUS, lampsForLevel } from '/shared/lamps.js';
import { AMBIENT_RADIUS, FLASHLIGHT, lightPolygon } from '/shared/light.js';

const ART_TILE = 16; // art pixels per tile (and 32 world pixels, so 1 art pixel = 2 world pixels)
const PIXEL_SIZES = [2, 3, 4]; // screen pixels per art pixel; the mouse wheel steps through these
const DEFAULT_PIXEL_SIZE = 2;

// PICO-8 palette. Sprites use these characters, '.' is transparent.
const PALETTE = {
  0: '#000000', 1: '#1d2b53', 2: '#7e2553', 3: '#008751',
  4: '#ab5236', 5: '#5f574f', 6: '#c2c3c7', 7: '#fff1e8',
  8: '#ff004d', 9: '#ffa300', a: '#ffec27', b: '#00e436',
  c: '#29adff', d: '#83769c', e: '#ff77a8', f: '#ffccaa',
};

const COLORS = {
  void: '#05040f',
  floor: ['#1a2347', '#1d2750'],
  floorEdge: '#141b38',
  floorSpeck: ['#2a3566', '#232d58'],
  wall: '#3b3560',
  wallMortar: '#241f45',
  wallLight: '#8a82c4',
  crate: '#ab5236',
  crateEdge: '#3a1a10',
  crateLight: '#e08a52',
  crateMark: '#7a3a20',
  shadow: 'rgba(0, 0, 0, 0.4)',
  label: '#fff1e8',
};

// Darkness: how dark the unlit level is and in how many steps it fades out.
const DARK_RGB = [8, 6, 26];
const DARK_ALPHA = 0.8; // 0 = bright, 1 = black
const DARK_LEVELS = 4;
// 4x4 Bayer matrix as thresholds between 0 and 1, for the dither.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);

const LAMP_STOPS = [[0, 1], [0.5, 0.85], [1, 0]];
const GLOW_STOPS = [[0, 1], [0.55, 0.7], [1, 0]];
const BEAM_STOPS = [[0, 1], [0.6, 0.8], [1, 0]];

// --- Sprites (10 wide, 14 tall; the legs are the last two rows) --------------

const HEAD_TORSO_FRONT = [
  '...0000...',
  '..044440..',
  '.05444450.',
  '.05ffff50.',
  '.050ff050.',
  '.05ffff50.',
  '..0ffff0..',
  '0999999990',
  '0949999490',
  '0f966669f0',
  '0f96cc69f0',
  '.04444440.',
];
const HEAD_TORSO_BACK = [
  '...0000...',
  '..044440..',
  '.04444440.',
  '.05444450.',
  '.05444450.',
  '.05444450.',
  '..044440..',
  '0999999990',
  '0994444990',
  '0f956659f0',
  '0f956659f0',
  '.04444440.',
];
const HEAD_TORSO_SIDE = [
  '....0000..',
  '...044440.',
  '..0445440.',
  '..0445ff0.',
  '..0445f0f0',
  '...055fff0',
  '....0fff0.',
  '..09999990',
  '..094999f0',
  '..09596660',
  '..0959cc60',
  '..04444440',
];
const LEGS_FRONT = {
  idle: ['.01100110.', '.05500550.'],
  a: ['.01100110.', '.05500....'],
  b: ['.01100110.', '....00550.'],
};
const LEGS_SIDE = {
  idle: ['...011110.', '...055550.'],
  a: ['...0110110', '..055..055'],
  b: ['...0110110', '...0550550'],
};
const PLAYER_SPRITES = {
  down: { rows: HEAD_TORSO_FRONT, legs: LEGS_FRONT },
  up: { rows: HEAD_TORSO_BACK, legs: LEGS_FRONT },
  side: { rows: HEAD_TORSO_SIDE, legs: LEGS_SIDE },
};

// A walking computer (12 wide): the screen shows two red eyes that look at the player.
const COMPUTER_BODY = [
  '..00000000..',
  '.0666666660.',
  '.0611111160.',
  '.0611111160.',
  '.0611111160.',
  '.0611111160.',
  '.0666666660.',
  '..05555550..',
];
const COMPUTER_LEGS = {
  idle: ['...05....50.', '...00....00.'],
  a: ['...05....50.', '....0....00.'],
  b: ['...05....50.', '...00.....0.'],
};

// --- Tiny 3x5 pixel font for the name tag -----------------------------------

const FONT = Object.fromEntries(
  Object.entries({
    A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##', D: '##./#.#/#.#/#.#/##.',
    E: '###/#../##./#../###', F: '###/#../##./#../#..', G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#',
    I: '###/.#./.#./.#./###', J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
    M: '#.#/###/###/#.#/#.#', N: '##./#.#/#.#/#.#/#.#', O: '.#./#.#/#.#/#.#/.#.', P: '##./#.#/##./#../#..',
    Q: '.#./#.#/#.#/##./.##', R: '##./#.#/##./#.#/#.#', S: '.##/#../.#./..#/##.', T: '###/.#./.#./.#./.#.',
    U: '#.#/#.#/#.#/#.#/###', V: '#.#/#.#/#.#/#.#/.#.', W: '#.#/#.#/###/###/#.#', X: '#.#/#.#/.#./#.#/#.#',
    Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
    0: '###/#.#/#.#/#.#/###', 1: '.#./##./.#./.#./###', 2: '##./..#/.#./#../###', 3: '##./..#/.#./..#/##.',
    4: '#.#/#.#/###/..#/..#', 5: '###/#../##./..#/##.', 6: '.##/#../###/#.#/###', 7: '###/..#/.#./.#./.#.',
    8: '###/#.#/###/#.#/###', 9: '###/#.#/###/..#/##.',
    ' ': '.../.../.../.../...', '.': '.../.../.../.../.#.', '-': '.../.../###/.../...', _: '.../.../.../.../###',
    '!': '.#./.#./.#./.../.#.', '?': '##./..#/.#./.../.#.',
  }).map(([key, value]) => [key, value.split('/')]),
);

export class TopDownRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.dark = document.createElement('canvas'); // the dark layer, built off screen first
    this.darkCtx = this.dark.getContext('2d', { willReadFrequently: true });
    this.level = null;
    this.player = null; // { x, y, name, facing, moving } in tile units, see setPlayer
    this.enemies = []; // the live list of bots, see setEnemies
    this.lamps = [];
    this.camera = { x: 0, y: 0 }; // tile units
    this.pixelIndex = PIXEL_SIZES.indexOf(DEFAULT_PIXEL_SIZE);
    this.wheel = 0;
    this.time = 0; // seconds, drives the animation
    this.onFrame = null; // called every frame with dt in seconds, before drawing
    this.lastFrame = performance.now();

    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });

    requestAnimationFrame((t) => this.frame(t));
  }

  setLevel(level) {
    this.level = level;
    this.player = null;
    this.enemies = [];
    this.wallsToDraw = visibleWalls(level);
    // The light of a lamp does not depend on anything that moves, so it is worked out once.
    this.lamps = lampsForLevel(level).map((lamp) => ({
      ...lamp,
      rim: lightPolygon(level, lamp.lightX, lamp.lightY, 0, Math.PI * 2, LAMP_RADIUS, 64),
    }));
    const spawn = level.entities.find((e) => e.faction === FACTION.HUMAN) ?? { x: 0, y: 0 };
    this.camera = { x: spawn.x + 0.5, y: spawn.y + 0.5 };
  }

  /** The bots to draw. The list is read every frame, so it can keep changing. */
  setEnemies(bots) {
    this.enemies = bots;
  }

  /**
   * Sets the player to draw: { x, y, name, facing, moving } with x and y in tile
   * units (the centre of tile (3, 5) is 3.5, 5.5), facing in radians (0 = right,
   * PI / 2 = down) and moving true while walking. The camera follows the player.
   */
  setPlayer(player) {
    this.player = player;
    this.camera.x = player.x;
    this.camera.y = player.y;
  }

  /** The canvas is small and gets scaled up, so one canvas pixel is one art pixel. */
  resize() {
    const size = PIXEL_SIZES[this.pixelIndex];
    const width = Math.max(1, Math.ceil(this.canvas.clientWidth / size));
    const height = Math.max(1, Math.ceil(this.canvas.clientHeight / size));
    this.canvas.width = width;
    this.canvas.height = height;
    this.dark.width = width;
    this.dark.height = height;
  }

  onWheel(event) {
    event.preventDefault();
    this.wheel += event.deltaY;
    if (Math.abs(this.wheel) < 60) return;
    const step = this.wheel < 0 ? -1 : 1; // wheel up: bigger pixels, closer
    this.wheel = 0;
    const next = Math.min(PIXEL_SIZES.length - 1, Math.max(0, this.pixelIndex - step));
    if (next === this.pixelIndex) return;
    this.pixelIndex = next;
    this.resize();
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;

    this.onFrame?.(dt);
    // Redrawn every frame: lamps flicker and lights blink even when nothing moves.
    this.draw();
    requestAnimationFrame((t) => this.frame(t));
  }

  draw() {
    const { ctx, canvas, level, camera, player } = this;
    const width = canvas.width;
    const height = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.void;
    ctx.fillRect(0, 0, width, height);
    if (!level) return;

    // Whole numbers only, so the picture never shimmers between art pixels.
    const tx = Math.round(width / 2 - camera.x * ART_TILE);
    const ty = Math.round(height / 2 - camera.y * ART_TILE);
    ctx.setTransform(1, 0, 0, 1, tx, ty);

    const minX = Math.max(0, Math.floor(-tx / ART_TILE));
    const maxX = Math.min(level.width - 1, Math.floor((width - tx) / ART_TILE));
    const minY = Math.max(0, Math.floor(-ty / ART_TILE));
    const maxY = Math.min(level.height - 1, Math.floor((height - ty) / ART_TILE));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const tile = level.tiles[y][x];
        if (tile === TILE.WALL) {
          if (this.wallsToDraw.has(`${x},${y}`)) {
            drawWall(ctx, x, y, {
              top: isOpen(level, x, y - 1),
              right: isOpen(level, x + 1, y),
              bottom: isOpen(level, x, y + 1),
              left: isOpen(level, x - 1, y),
            });
          }
          continue;
        }
        drawFloor(ctx, x, y);
        if (tile === TILE.COVER) drawCrate(ctx, x, y);
      }
    }

    // Everything that stands on the floor, the one further down in front.
    const things = this.enemies.map((bot) => ({ y: bot.y, bot }));
    if (player) things.push({ y: player.y, player });
    things.sort((a, b) => a.y - b.y);
    for (const thing of things) {
      if (thing.bot) this.drawBot(ctx, thing.bot, width, height, tx, ty);
      else this.drawPlayer(ctx, thing.player);
    }

    this.drawDarkness(player, tx, ty);

    // Light sources and the name are drawn on top of the darkness.
    ctx.setTransform(1, 0, 0, 1, tx, ty);
    for (const lamp of this.lamps) drawLamp(ctx, lamp, this.time);
    if (player?.name) {
      const x = Math.round(player.x * ART_TILE);
      const y = Math.round(player.y * ART_TILE);
      drawText(ctx, player.name, x, y - 21, COLORS.label);
    }
  }

  drawPlayer(ctx, player) {
    const x = Math.round(player.x * ART_TILE);
    const y = Math.round(player.y * ART_TILE);
    const facing = player.facing ?? Math.PI / 2;
    const horizontal = Math.abs(Math.cos(facing)) >= Math.abs(Math.sin(facing));
    const sprite = PLAYER_SPRITES[horizontal ? 'side' : Math.sin(facing) > 0 ? 'down' : 'up'];
    const step = player.moving ? (Math.floor(this.time * 8) % 2 === 0 ? 'a' : 'b') : 'idle';
    const bob = player.moving && step === 'b' ? 1 : 0;
    const flip = horizontal && Math.cos(facing) < 0;

    drawShadow(ctx, x, y + 5, 5);
    drawSprite(ctx, [...sprite.rows, ...sprite.legs[step]], x - 5, y - 9 - bob, flip);
  }

  drawBot(ctx, bot, width, height, tx, ty) {
    const x = Math.round(bot.x * ART_TILE);
    const y = Math.round(bot.y * ART_TILE);
    if (x + tx < -24 || x + tx > width + 24 || y + ty < -24 || y + ty > height + 24) return;

    const step = bot.moving ? (Math.floor(this.time * 6 + bot.id) % 2 === 0 ? 'a' : 'b') : 'idle';
    const bob = bot.moving && step === 'b' ? 1 : 0;
    // The eyes of a computer follow the player.
    const look = this.player
      ? { x: sign(this.player.x - bot.x), y: sign(this.player.y - bot.y) }
      : { x: 0, y: 1 };

    if (bot.kind === 'computer') {
      drawShadow(ctx, x, y + 3, 6);
      drawSprite(ctx, [...COMPUTER_BODY, ...COMPUTER_LEGS[step]], x - 6, y - 8 - bob, false);
      ctx.fillStyle = PALETTE[8];
      ctx.fillRect(x - 6 + 4 + look.x, y - 8 - bob + 3 + look.y, 1, 2);
      ctx.fillRect(x - 6 + 7 + look.x, y - 8 - bob + 3 + look.y, 1, 2);
    } else if (bot.kind === 'rack') {
      drawShadow(ctx, x, y + 5, 6);
      drawRack(ctx, x - 5, y - 9 - bob, 10, step, this.time, bot.id);
    } else {
      drawShadow(ctx, x, y + 5, 10);
      drawRack(ctx, x - 10, y - 9 - bob, 9, step, this.time, bot.id);
      drawRack(ctx, x + 1, y - 9 - bob, 9, step === 'a' ? 'b' : step === 'b' ? 'a' : 'idle', this.time, bot.id + 3);
    }
  }

  /**
   * Covers the level with darkness and cuts the light out of it: every lamp,
   * a faint glow around the player and the flashlight cone in the facing
   * direction. The result is rastered into a few steps with an ordered dither.
   */
  drawDarkness(player, tx, ty) {
    const { ctx, canvas, level, dark } = this;
    const d = this.darkCtx;
    const width = canvas.width;
    const height = canvas.height;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.globalAlpha = 1;
    d.clearRect(0, 0, width, height);
    d.fillStyle = `rgb(${DARK_RGB.join(',')})`;
    d.fillRect(0, 0, width, height);

    // Erase the darkness where there is light. Only the alpha of what is drawn matters here.
    d.setTransform(1, 0, 0, 1, tx, ty);
    d.globalCompositeOperation = 'destination-out';
    for (const lamp of this.lamps) {
      const cx = lamp.lightX * ART_TILE;
      const cy = lamp.lightY * ART_TILE;
      const reach = LAMP_RADIUS * ART_TILE;
      if (cx + reach < -tx || cx - reach > width - tx || cy + reach < -ty || cy - reach > height - ty) continue;
      const flicker = 0.9 + 0.1 * Math.sin(this.time * 7 + lamp.id * 2.1) * Math.sin(this.time * 3.3 + lamp.id);
      fillLight(d, cx, cy, reach, lamp.rim, LAMP_STOPS, flicker);
    }
    if (player) {
      const facing = player.facing ?? Math.PI / 2;
      const glow = lightPolygon(level, player.x, player.y, 0, Math.PI * 2, AMBIENT_RADIUS, 48);
      fillLight(d, player.x * ART_TILE, player.y * ART_TILE, AMBIENT_RADIUS * ART_TILE, glow, GLOW_STOPS, 1);
      for (const { halfAngle, reach, strength } of FLASHLIGHT.layers) {
        const tiles = FLASHLIGHT.range * reach;
        const rim = lightPolygon(level, player.x, player.y, facing - halfAngle, facing + halfAngle, tiles, 28);
        fillLight(d, player.x * ART_TILE, player.y * ART_TILE, tiles * ART_TILE, rim, BEAM_STOPS, strength);
      }
    }
    d.globalCompositeOperation = 'source-over';
    d.globalAlpha = 1;

    ditherDarkness(d, width, height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(dark, 0, 0);
  }
}

function sign(value) {
  return Math.abs(value) < 0.3 ? 0 : Math.sign(value);
}

/** True for tiles a wall edge can light up against: inside the level and not a wall. */
function isOpen(level, x, y) {
  const tile = level.tiles[y]?.[x];
  return tile !== undefined && tile !== TILE.WALL;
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

// --- Light -------------------------------------------------------------------

/**
 * Fills the area a lamp reaches (the polygon rim, in tile units) with a colour
 * that fades out with distance. stops are [offset 0..1, alpha].
 */
function fillLight(ctx, cx, cy, radius, rim, stops, strength) {
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  for (const [offset, alpha] of stops) gradient.addColorStop(offset, `rgba(0, 0, 0, ${alpha})`);
  ctx.globalAlpha = strength;
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  for (const point of rim) ctx.lineTo(point.x * ART_TILE, point.y * ART_TILE);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * Turns the smooth dark layer into DARK_LEVELS steps. Between two steps the
 * pixels alternate in a fixed pattern (ordered dither), so the edge of a light
 * looks like a retro game and not like a gradient.
 */
function ditherDarkness(d, width, height) {
  const image = d.getImageData(0, 0, width, height);
  const data = image.data;
  const max = Math.round(DARK_ALPHA * 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3];
      if (alpha === 0) continue;
      const position = (Math.min(alpha, max) / max) * DARK_LEVELS;
      const step = Math.floor(position);
      const level = step + (position - step > BAYER[(y & 3) * 4 + (x & 3)] ? 1 : 0);
      data[i] = DARK_RGB[0];
      data[i + 1] = DARK_RGB[1];
      data[i + 2] = DARK_RGB[2];
      data[i + 3] = Math.round((Math.min(level, DARK_LEVELS) * max) / DARK_LEVELS);
    }
  }
  d.putImageData(image, 0, 0);
}

// --- Tiles ------------------------------------------------------------------

function drawFloor(ctx, tileX, tileY) {
  const x = tileX * ART_TILE;
  const y = tileY * ART_TILE;
  ctx.fillStyle = COLORS.floor[(tileX + tileY) % 2];
  ctx.fillRect(x, y, ART_TILE, ART_TILE);
  ctx.fillStyle = COLORS.floorEdge;
  ctx.fillRect(x, y + ART_TILE - 1, ART_TILE, 1);
  ctx.fillRect(x + ART_TILE - 1, y, 1, ART_TILE);
  // A few specks, always in the same places for the same tile.
  const hash = (Math.imul(tileX, 73856093) ^ Math.imul(tileY, 19349663)) >>> 0;
  ctx.fillStyle = COLORS.floorSpeck[hash & 1];
  ctx.fillRect(x + 1 + (hash % 13), y + 1 + ((hash >> 4) % 13), 1, 1);
  ctx.fillRect(x + 1 + ((hash >> 8) % 13), y + 1 + ((hash >> 12) % 13), 2, 1);
}

/** A brick wall; every side that faces a room has a light edge. */
function drawWall(ctx, tileX, tileY, open) {
  const x = tileX * ART_TILE;
  const y = tileY * ART_TILE;
  ctx.fillStyle = COLORS.wall;
  ctx.fillRect(x, y, ART_TILE, ART_TILE);
  ctx.fillStyle = COLORS.wallMortar;
  for (let row = 0; row < 4; row++) {
    ctx.fillRect(x, y + row * 4, ART_TILE, 1);
    const offset = (row % 2) * 4;
    ctx.fillRect(x + offset, y + row * 4 + 1, 1, 3);
    ctx.fillRect(x + offset + 8, y + row * 4 + 1, 1, 3);
  }
  ctx.fillStyle = COLORS.wallLight;
  if (open.top) ctx.fillRect(x, y, ART_TILE, 2);
  if (open.bottom) ctx.fillRect(x, y + ART_TILE - 2, ART_TILE, 2);
  if (open.left) ctx.fillRect(x, y, 2, ART_TILE);
  if (open.right) ctx.fillRect(x + ART_TILE - 2, y, 2, ART_TILE);
}

/** A wooden crate. */
function drawCrate(ctx, tileX, tileY) {
  const x = tileX * ART_TILE + 2;
  const y = tileY * ART_TILE + 2;
  const size = ART_TILE - 4;
  ctx.fillStyle = COLORS.shadow;
  ctx.fillRect(x + 1, y + 2, size, size);
  ctx.fillStyle = COLORS.crateEdge;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = COLORS.crate;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  ctx.fillStyle = COLORS.crateLight;
  ctx.fillRect(x + 1, y + 1, size - 2, 1);
  ctx.fillRect(x + 1, y + 1, 1, size - 2);
  ctx.fillStyle = COLORS.crateMark;
  for (let i = 2; i < size - 2; i++) {
    ctx.fillRect(x + i, y + i, 1, 1);
    ctx.fillRect(x + size - 1 - i, y + i, 1, 1);
  }
}

/** A wall lamp: a small yellow light that flickers a little. */
function drawLamp(ctx, lamp, time) {
  const x = lamp.x * ART_TILE + 8 + lamp.dx * 5;
  const y = lamp.y * ART_TILE + 8 + lamp.dy * 5;
  const flicker = Math.sin(time * 7 + lamp.id * 2.1) * Math.sin(time * 3.3 + lamp.id);
  ctx.fillStyle = 'rgba(255, 236, 39, 0.25)';
  ctx.fillRect(x - 4, y - 2, 9, 5);
  ctx.fillRect(x - 2, y - 4, 5, 9);
  ctx.fillStyle = flicker < -0.6 ? PALETTE[9] : PALETTE.a;
  ctx.fillRect(x - 1, y - 1, 3, 3);
  ctx.fillStyle = PALETTE[7];
  ctx.fillRect(x, y, 1, 1);
}

// --- Sprites ----------------------------------------------------------------

/** Draws a sprite given as rows of palette characters at whole pixel (x, y). */
function drawSprite(ctx, rows, x, y, flip) {
  for (let row = 0; row < rows.length; row++) {
    const line = rows[row];
    for (let col = 0; col < line.length; col++) {
      const colour = PALETTE[line[col]];
      if (!colour) continue;
      ctx.fillStyle = colour;
      ctx.fillRect(x + (flip ? line.length - 1 - col : col), y + row, 1, 1);
    }
  }
}

/** A flat oval under a sprite. */
function drawShadow(ctx, cx, cy, halfWidth) {
  ctx.fillStyle = COLORS.shadow;
  ctx.fillRect(cx - halfWidth + 1, cy - 1, halfWidth * 2 - 2, 1);
  ctx.fillRect(cx - halfWidth, cy, halfWidth * 2, 1);
  ctx.fillRect(cx - halfWidth + 1, cy + 1, halfWidth * 2 - 2, 1);
}

/** A server rack with three slots whose lights change, and two small feet. */
function drawRack(ctx, x, y, width, step, time, seed) {
  ctx.fillStyle = PALETTE[0];
  ctx.fillRect(x, y, width, 12);
  ctx.fillStyle = PALETTE[5];
  ctx.fillRect(x + 1, y + 1, width - 2, 10);
  ctx.fillStyle = PALETTE[6];
  ctx.fillRect(x + 1, y + 1, width - 2, 1);
  for (let slot = 0; slot < 3; slot++) {
    const sy = y + 2 + slot * 3;
    ctx.fillStyle = PALETTE[1];
    ctx.fillRect(x + 2, sy, width - 4, 2);
    // Each light cycles through red, green and off, at its own pace.
    const state = Math.floor(time * 2.5 + seed * 1.7 + slot * 2.3) % 3;
    if (state < 2) {
      ctx.fillStyle = state === 0 ? PALETTE[8] : PALETTE.b;
      ctx.fillRect(x + width - 4, sy, 1, 1);
    }
  }
  ctx.fillStyle = PALETTE[0];
  const lift = step === 'a' ? [0, 1] : step === 'b' ? [1, 0] : [0, 0];
  ctx.fillRect(x + 1, y + 12, 2, 2 - lift[0]);
  ctx.fillRect(x + width - 3, y + 12, 2, 2 - lift[1]);
}

/** Text in a tiny 3x5 font with a black outline, centred on cx, top edge at y. */
function drawText(ctx, text, cx, y, colour) {
  const clean = text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').toUpperCase();
  const glyphs = [...clean].map((character) => FONT[character] ?? FONT['?']);
  const left = Math.round(cx - (glyphs.length * 4 - 1) / 2);
  const pass = (dx, dy, fill) => {
    ctx.fillStyle = fill;
    glyphs.forEach((glyph, index) => {
      glyph.forEach((line, row) => {
        for (let col = 0; col < 3; col++) {
          if (line[col] === '#') ctx.fillRect(left + index * 4 + col + dx, y + row + dy, 1, 1);
        }
      });
    });
  };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) pass(dx, dy, PALETTE[0]);
  pass(0, 0, colour);
}
