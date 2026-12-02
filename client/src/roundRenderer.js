// Draws one round in the flat or the isometric view. A view only draws the
// state of the simulation and never changes it (tenure SHARED-RULES), so
// switching the view keeps position, health and weapons.

import { PROJECTIONS } from '/shared/projection.js';
import { assets } from './assets.js';
import { ENEMIES, TUNING } from '/shared/tuning.js';
import { ENEMY_RADIUS, PLAYER_RADIUS, heldWeapon } from '/shared/sim.js';
import { TILE_CHARS } from '/shared/room.js';
import { tellLine } from '/shared/sim.js';

const WALL_H = 26; // raised height of a wall in the isometric view, pixels
const COVER_H = 14;
const MARGIN = 28;

// Flat view: Style ServerRoom of the root intent, after docs/look/server-room-practice-range.jpg.
const F = {
  page: '#0d1113',
  floor: '#1f2c30',
  grid: '#2b3c41',
  wall: '#46606a',
  wallEdge: '#9fd4dc',
  wallDark: '#2e424a',
  rack: '#16262b',
  rackLight: '#6fb7c4',
  sign: '#1c2a2f',
  signText: '#e0a64a',
  deskTop: '#6f8b8a',
  deskFace: '#42605f',
  deskEdge: '#a6c6c3',
  exitClosed: '#5a2f2f',
  exitOpen: '#e0a64a',
  entrance: '#101719',
  ring: 'rgba(230, 240, 236, 0.75)',
  ringEnemy: 'rgba(95, 215, 230, 0.7)',
};

const SPRITES = {
  player: {
    rows: ['..hhhh..', '.hhhhhh.', '.hdhhdh.', '..hhhh..', '.oooooo.', 'oooooooo', 'oo.oo.oo', '.bb..bb.'],
    colors: { h: '#f3dcc0', d: '#3a2418', o: '#e8913a', b: '#6b4a2a' },
  },
  server: {
    rows: ['cccccccc', 'cddddddc', 'cdwddwdc', 'cddddddc', 'cllllllc', 'cddddddc', 'clllllc.', 'cccccccc'],
    colors: { c: '#2d6f7c', d: '#0d2a30', w: '#e8f6ff', l: '#4fe0f2' },
  },
  ally: {
    rows: ['..hhhh..', '.hhhhhh.', '.hdhhdh.', '..hhhh..', '.yyyyyy.', 'yyyyyyyy', 'yy.yy.yy', '.bb..bb.'],
    colors: { h: '#f3dcc0', d: '#3a2418', y: '#e8c24a', b: '#6b4a2a' },
  },
  grunt: {
    rows: ['..cccc..', '.cccccc.', 'cwdccdwc', 'cccccccc', 'cttttttc', '.cccccc.', 'cc.cc.cc', 'c..cc..c'],
    colors: { c: '#4fb7c6', w: '#e8f6ff', d: '#0d2a30', t: '#2c7f8d' },
  },
  drone: {
    rows: ['c......c', 'cc.cc.cc', '.cccccc.', 'cwdccdwc', 'cccccccc', '.cttttc.', '..c..c..', '........'],
    colors: { c: '#9fe8f2', w: '#ffffff', d: '#0d2a30', t: '#4fb7c6' },
  },
  'slide-bot': {
    rows: ['cccccccc', 'cwwwwwwc', 'cwddddwc', 'cwddddwc', 'cwwwwwwc', 'cccccccc', 'tt.tt.tt', 'tt.tt.tt'],
    colors: { c: '#6f8fd0', w: '#dfe9ff', d: '#2a3a66', t: '#3b4f86' },
  },
};

const C = {
  page: '#0b0f14',
  floorA: '#2a3a40',
  floorB: '#27363c',
  grid: '#31464d',
  wallTop: '#7d93a0',
  wallSide: '#4f6571',
  wallSide2: '#3c505a',
  coverTop: '#a98f5a',
  coverSide: '#7a6741',
  coverSide2: '#5f5033',
  exitClosed: '#6b3a3a',
  exitOpen: '#e0a64a',
  entrance: '#16202a',
  player: '#ffb454',
  playerEdge: '#fff0c8',
  shotPlayer: '#ffe08a',
  shotEnemy: '#ff5c5c',
  grunt: '#5fd7e6',
  drone: '#e8f6ff',
  'slide-bot': '#8fb6ff',
  chest: '#e0a64a',
  hpBack: '#10181e',
  hp: '#7ad07a',
  hpEnemy: '#5fd7e6',
};

export class RoundRenderer {
  /** @param view 'flat' or 'iso' */
  constructor(canvas, view) {
    this.canvas = canvas;
    this.view = view;
    this.proj = PROJECTIONS[view];
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.zoom = 1;
    this.origin = { x: 0, y: 0 };
    this.room = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * this.dpr));
    this.fit();
  }

  /** Scales and centres the room so that all of it is in the play field. */
  fit() {
    if (!this.room) return;
    const b = this.proj.bounds(this.room.width, this.room.height);
    const top = this.view === 'iso' ? b.minY - WALL_H : b.minY;
    const w = b.maxX - b.minX + MARGIN * 2;
    const h = b.maxY - top + MARGIN * 2;
    const cw = this.canvas.width / this.dpr;
    const ch = this.canvas.height / this.dpr;
    this.zoom = Math.max(0.2, Math.min(cw / w, ch / h));
    this.origin = {
      x: cw / 2 - ((b.minX + b.maxX) / 2) * this.zoom,
      y: ch / 2 - ((top + b.maxY) / 2) * this.zoom,
    };
  }

  setRoom(room, signText = '') {
    this.room = room;
    this.signText = signText;
    this.fit();
  }

  /** Pointer in CSS pixels of the canvas -> position in the room, in tiles. */
  pointerToTile(px, py) {
    return this.proj.fromScreen((px - this.origin.x) / this.zoom, (py - this.origin.y) / this.zoom);
  }

  pt(x, y, lift = 0) {
    const { sx, sy } = this.proj.toScreen(x, y);
    return [this.origin.x + sx * this.zoom, this.origin.y + (sy - lift) * this.zoom];
  }

  poly(points, fill, stroke) {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  tilePoly(tx, ty, lift = 0, w = 1, h = 1) {
    return [this.pt(tx, ty, lift), this.pt(tx + w, ty, lift), this.pt(tx + w, ty + h, lift), this.pt(tx, ty + h, lift)];
  }

  /** @param fx { flash: {id: seconds left}, hurt: seconds left, aimLine: bool } */
  draw(state, fx = {}) {
    const { ctx } = this;
    if (!this.room) this.setRoom(state.room);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = C.page;
    ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);

    const room = state.room;
    if (this.view === 'flat') {
      this.drawFlatRoom(state, fx);
      return;
    }
    // Floor first.
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        const c = room.tiles[ty][tx];
        if (c === TILE_CHARS.WALL || c === TILE_CHARS.COVER) continue;
        const open = c === TILE_CHARS.EXIT && state.exitOpen;
        const fill =
          c === TILE_CHARS.EXIT ? (open ? C.exitOpen : C.exitClosed) : c === TILE_CHARS.ENTRANCE ? C.entrance : (tx + ty) % 2 ? C.floorA : C.floorB;
        this.poly(this.tilePoly(tx, ty), fill, C.grid);
      }
    }

    // Things with a position, drawn from back to front.
    const items = [];
    const actors = [state.player, ...state.allies, ...state.enemies];
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        const c = room.tiles[ty][tx];
        if (c === TILE_CHARS.WALL || c === TILE_CHARS.COVER) {
          items.push({ depth: this.depth(tx + 0.5, ty + 0.5) - 0.01, kind: 'block', tx, ty, cover: c === TILE_CHARS.COVER });
        }
      }
    }
    for (const c of state.chests.filter((x) => !x.taken)) items.push({ depth: this.depth(c.x, c.y), kind: 'chest', c });
    if (state.server) items.push({ depth: this.depth(state.server.box.maxX - 0.5, state.server.box.maxY - 0.5) + 0.2, kind: 'server', srv: state.server });
    for (const e of state.enemies) items.push({ depth: this.depth(e.x, e.y), kind: 'enemy', e });
    for (const a of state.allies) items.push({ depth: this.depth(a.x, a.y), kind: 'ally', a });
    items.push({ depth: this.depth(state.player.x, state.player.y), kind: 'player' });
    items.sort((a, b) => a.depth - b.depth);

    for (const it of items) {
      if (it.kind === 'block') this.block(it, actors);
      else if (it.kind === 'chest') this.chest(it.c);
      else if (it.kind === 'enemy') this.enemy(it.e, fx);
      else if (it.kind === 'ally') this.allyIso(it.a, fx);
      else if (it.kind === 'server') this.serverIso(it.srv);
      else this.player(state.player, fx);
    }

    // The sign hangs on the back wall; drawn after the wall blocks so that the blocks next to it do not cover it.
    this.isoSign(1, 1, WALL_H);

    // Outlines behind blocks: nobody is hidden by the view (WALL-CUTAWAY).
    if (this.view === 'iso') for (const a of actors) this.outline(a);

    this.backShotLine(state);
    for (const s of state.shots) this.shot(s);
    if (fx.aimLine !== false) this.aimLine(state, fx);
    if (fx.hurt > 0) {
      ctx.fillStyle = `rgba(255, 92, 92, ${Math.min(0.35, fx.hurt)})`;
      ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    }
  }

  /** The flat view: straight top-down, pixel art, back wall as a band with the room sign (FLAT-VIEW). */
  drawFlatRoom(state, fx) {
    const { ctx } = this;
    const room = state.room;
    const T = 32 * this.zoom;
    ctx.fillStyle = F.page;
    ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    const rect = (tx, ty, w, h, fill) => {
      const [x, y] = this.pt(tx, ty);
      ctx.fillStyle = fill;
      ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w * T), Math.ceil(h * T));
    };

    // Floor with a lighter tile grid.
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        const c = room.tiles[ty][tx];
        if (c === TILE_CHARS.WALL) continue;
        const fill =
          c === TILE_CHARS.EXIT ? (state.exitOpen ? F.exitOpen : F.exitClosed) : c === TILE_CHARS.ENTRANCE ? F.entrance : F.floor;
        const tex = c === TILE_CHARS.EXIT ? (state.exitOpen ? 'door-exit-open' : 'door-exit-closed') : c === TILE_CHARS.ENTRANCE ? 'door-entrance' : 'floor';
        if (!this.tileTexture(tex, tx, ty)) {
          rect(tx, ty, 1, 1, fill);
          rect(tx, ty, 1, 0.03, F.grid);
          rect(tx, ty, 0.03, 1, F.grid);
        }
      }
    }

    // Walls: the back wall is a band seen face-on, side and front walls are low edges.
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        if (room.tiles[ty][tx] !== TILE_CHARS.WALL) continue;
        if (this.tileTexture(ty === 0 ? 'wall-back' : 'wall-side', tx, ty)) continue;
        if (ty === 0) {
          rect(tx, ty, 1, 1, F.wallDark);
          rect(tx, ty, 1, 0.08, F.wallEdge);
          if (tx > 5 && tx < room.width - 2) {
            rect(tx + 0.1, ty + 0.2, 0.8, 0.6, F.rack);
            for (let k = 0; k < 4; k++) rect(tx + 0.18, ty + 0.28 + k * 0.13, 0.64, 0.06, F.rackLight);
          }
        } else if (tx > 0 && tx < room.width - 1 && ty < room.height - 1) {
          // A wall inside the room (a shelf): a block with a lit top edge and a short front face.
          rect(tx, ty, 1, 0.78, F.wall);
          rect(tx, ty + 0.78, 1, 0.22, F.wallDark);
          rect(tx, ty, 1, 0.06, F.wallEdge);
        } else {
          rect(tx, ty, 1, 1, F.wallDark);
          if (tx === 0) rect(tx, ty, 0.45, 1, F.wall), rect(tx + 0.43, ty, 0.06, 1, F.wallEdge);
          else if (tx === room.width - 1) rect(tx + 0.55, ty, 0.45, 1, F.wall), rect(tx + 0.51, ty, 0.06, 1, F.wallEdge);
          else if (ty === room.height - 1) rect(tx, ty + 0.55, 1, 0.45, F.wall), rect(tx, ty + 0.51, 1, 0.06, F.wallEdge);
        }
      }
    }
    // The room sign on the back wall.
    const [sx, sy] = this.pt(1, 0.18);
    ctx.fillStyle = F.sign;
    ctx.fillRect(Math.round(sx), Math.round(sy), Math.ceil(4.6 * T), Math.ceil(0.64 * T));
    ctx.strokeStyle = F.wallEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.ceil(4.6 * T), Math.ceil(0.64 * T));
    ctx.fillStyle = F.signText;
    ctx.font = `bold ${Math.max(9, Math.round(0.36 * T))}px "Courier New", monospace`;
    ctx.textBaseline = 'middle';
    ctx.fillText((this.signText ?? '').toUpperCase(), Math.round(sx + 0.25 * T), Math.round(sy + 0.34 * T));

    // Desks (cover): top with a short front face.
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        if (room.tiles[ty][tx] !== TILE_CHARS.COVER) continue;
        if (this.tileTexture('desk', tx, ty)) continue;
        rect(tx, ty, 1, 0.78, F.deskTop);
        rect(tx, ty + 0.78, 1, 0.22, F.deskFace);
        rect(tx, ty, 1, 0.05, F.deskEdge);
      }
    }

    if (state.server) this.flatServer(state.server, fx);
    for (const c of state.chests.filter((x) => !x.taken)) this.chest(c);
    const order = [...state.enemies, ...state.allies, state.player].sort((a, b) => a.y - b.y);
    for (const a of order) this.flatActor(a, fx);
    for (const e of state.enemies) {
      const [x, y] = this.pt(e.x, e.y);
      this.healthBar(x, y - T * 0.62, ENEMIES[e.type].health, e.hp, C.hpEnemy, T * 0.8);
    }
    for (const a of state.allies) {
      const [x, y] = this.pt(a.x, a.y);
      this.healthBar(x, y - T * 0.62, TUNING.allyMaxHealth, a.hp, '#e8c24a', T * 0.7);
    }
    this.backShotLine(state);
    for (const s of state.shots) this.shot(s);
    this.flatCrosshair(state, fx);
    if (fx.hurt > 0) {
      ctx.fillStyle = `rgba(255, 92, 92, ${Math.min(0.3, fx.hurt)})`;
      ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    }
  }

  /** The Server: a 2 x 2 tile machine with its health bar (SERVER-LAST). */
  flatServer(srv, fx) {
    const { ctx } = this;
    const T = 32 * this.zoom;
    const b = srv.box;
    const [x, y] = this.pt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    const w = (b.maxX - b.minX) * T;
    const h = (b.maxY - b.minY) * T;
    if (!assets.draw(ctx, 'server', 'flat', x, y, this.zoom)) {
      const sprite = SPRITES.server;
      const px = Math.max(2, Math.round(Math.min(w, h) / 8));
      sprite.rows.forEach((row, ry) =>
        [...row].forEach((ch, rx) => {
          if (ch === '.') return;
          const blink = ch === 'l' && Math.floor(performance.now() / 400 + rx) % 3 === 0;
          ctx.fillStyle = (fx.flash?.server ?? 0) > 0 ? '#ffffff' : blink ? '#e8f6ff' : sprite.colors[ch];
          ctx.fillRect(Math.round(x - w / 2 + rx * px * (w / (8 * px))), Math.round(y - h / 2 + ry * px * (h / (8 * px))), Math.ceil(px * (w / (8 * px))), Math.ceil(px * (h / (8 * px))));
        }),
      );
    }
    this.healthBar(x, y - h / 2 - 10, TUNING.serverMaxHealth, srv.hp, '#4fe0f2', w);
  }

  /** Draws the texture of a tile of the flat view, if the texture team delivered one. */
  tileTexture(key, tx, ty) {
    const [x, y] = this.pt(tx, ty);
    return assets.draw(this.ctx, key, 'flat', x, y, this.zoom);
  }

  flatActor(a, fx) {
    const { ctx } = this;
    const T = 32 * this.zoom;
    const isPlayer = a.id === 'player';
    const kind = isPlayer ? 'player' : (a.type ?? 'ally');
    const [x, y] = this.pt(a.x, a.y);
    // A pale ring under the figure (Style ServerRoom: marker).
    ctx.strokeStyle = isPlayer ? F.ring : F.ringEnemy;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + T * 0.2, T * (kind === 'slide-bot' ? 0.6 : 0.46), T * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
    const flash = !isPlayer && (fx.flash?.[a.id] ?? 0) > 0;
    const hurt = isPlayer && (fx.hurt ?? 0) > 0.25;
    // A glitching Ally (a tell or a false tell, they look the same): torn rows in machine cyan.
    const glitching = fx.glitch?.[a.id] > 0;
    const phase = Math.floor(performance.now() / 70);
    // Each Ally may have its own texture (ALLY-LOOK): ally-1 for a1, and so on, else the shared "ally".
    const own = kind === 'ally' ? `ally-${String(a.id).replace(/\D/g, '')}` : kind;
    const key = assets.has(own, 'flat') ? own : kind;
    if (this.texturedActor(key, x, y, { white: flash || hurt, glitching, phase })) return this.flatMuzzle(a, x, y, 2);
    const sprite = SPRITES[kind];
    const size = (kind === 'slide-bot' ? 1.3 : 1) * 0.86;
    const px = Math.max(2, Math.round((T * size) / 8));
    sprite.rows.forEach((row, ry) => {
      const shift = glitching && (ry + phase) % 3 === 0 ? ((phase % 2) * 2 - 1) * px : 0;
      [...row].forEach((ch, rx) => {
        if (ch === '.') return;
        ctx.fillStyle = flash || hurt ? '#ffffff' : glitching && (rx + ry + phase) % 4 === 0 ? '#9fe8f2' : sprite.colors[ch];
        ctx.fillRect(Math.round(x + (rx - 4) * px + shift), Math.round(y + (ry - 5) * px), px, px);
      });
    });
    this.flatMuzzle(a, x, y, px);
  }

  /**
   * Draws a figure from its texture, if the texture team delivered one, and
   * keeps the hit flash (white) and the glitch tell (torn rows in machine cyan)
   * visible on it. Returns false when there is no texture.
   */
  texturedActor(key, x, y, { white, glitching, phase }) {
    const f = assets.frame(key, 'flat', performance.now() / 1000);
    if (!f) return false;
    const { ctx } = this;
    const src = f.canvas;
    const w = src.width;
    const h = src.height;
    const s = this.zoom;
    const sctx = src.getContext('2d');
    sctx.globalCompositeOperation = 'source-atop';
    if (white) {
      sctx.fillStyle = '#ffffff';
      sctx.fillRect(0, 0, w, h);
    } else if (glitching) {
      sctx.fillStyle = '#9fe8f2';
      for (let ry = phase % 3; ry < h; ry += 3) sctx.fillRect(0, ry, w, 1);
    }
    const left = x - f.anchor[0] * w * s;
    const top = y - f.anchor[1] * h * s;
    ctx.imageSmoothingEnabled = false;
    const band = 2;
    for (let ry = 0; ry < h; ry += band) {
      const shift = glitching && !white && (ry / band + phase) % 3 === 0 ? ((phase % 2) * 2 - 1) * 2 : 0;
      ctx.drawImage(src, 0, ry, w, band, Math.round(left + shift * s), Math.round(top + ry * s), Math.ceil(w * s), Math.ceil(band * s));
    }
    return true;
  }

  /** The muzzle shows where the avatar aims. */
  flatMuzzle(a, x, y, px) {
    if (a.id !== 'player') return;
    const T = 32 * this.zoom;
    const [ax, ay] = this.pt(a.aimX, a.aimY);
    const len = Math.hypot(ax - x, ay - y) || 1;
    this.ctx.fillStyle = '#ffe08a';
    this.ctx.fillRect(Math.round(x + ((ax - x) / len) * T * 0.5) - px / 2, Math.round(y + ((ay - y) / len) * T * 0.5) - px / 2, px, px);
  }

  flatCrosshair(state, fx = {}) {
    const { ctx } = this;
    const [x, y] = this.pt(state.player.aimX, state.player.aimY);
    if (fx.accuse) {
      // Accusing: shots may hit Allies now, so the crosshair gets an amber ring.
      ctx.strokeStyle = '#e0a64a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = fx.accuse ? '#ffe08a' : '#d9f4ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 10, y);
    ctx.lineTo(x + 10, y);
    ctx.moveTo(x, y - 10);
    ctx.lineTo(x, y + 10);
    ctx.stroke();
  }

  /** The red aim line of a back shot during its tell: from the Impostor to the player (threats are red). */
  backShotLine(state) {
    // An online view brings the line with it; a local round computes it.
    const line = state.tellLine !== undefined ? state.tellLine : tellLine(state);
    if (!line) return;
    const { ctx } = this;
    const lift = this.view === 'iso' ? 8 : 0;
    const [x0, y0] = this.pt(line.from.x, line.from.y, lift);
    const [x1, y1] = this.pt(line.to.x, line.to.y, lift);
    ctx.strokeStyle = Math.floor(performance.now() / 120) % 2 ? '#ff5c5c' : '#ffb1b1';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  depth(x, y) {
    return this.view === 'iso' ? x + y : y;
  }

  block({ tx, ty, cover }, actors) {
    const { ctx } = this;
    const h = cover ? COVER_H : WALL_H;
    const top = cover ? C.coverTop : C.wallTop;
    const s1 = cover ? C.coverSide : C.wallSide;
    const s2 = cover ? C.coverSide2 : C.wallSide2;
    // A block in front of a figure turns half transparent (WALL-CUTAWAY).
    const covers = this.view === 'iso' && actors.some((a) => tx + 0.5 > a.x - 0.2 && ty + 0.5 > a.y - 0.2 && tx - a.x < 2.2 && ty - a.y < 2.2);
    ctx.globalAlpha = covers ? 0.45 : 1;
    if (this.view === 'iso') {
      this.poly([this.pt(tx, ty + 1), this.pt(tx + 1, ty + 1), this.pt(tx + 1, ty + 1, h), this.pt(tx, ty + 1, h)], s1);
      this.poly([this.pt(tx + 1, ty), this.pt(tx + 1, ty + 1), this.pt(tx + 1, ty + 1, h), this.pt(tx + 1, ty, h)], s2);
      this.poly(this.tilePoly(tx, ty, h), top, C.grid);
    } else {
      const face = (cover ? 5 : 8) / 32; // short front face
      this.poly(this.tilePoly(tx, ty, 0, 1, 1), top, C.grid);
      this.poly([this.pt(tx, ty + 1 - face), this.pt(tx + 1, ty + 1 - face), this.pt(tx + 1, ty + 1), this.pt(tx, ty + 1)], s1);
    }
    ctx.globalAlpha = 1;
  }

  /** The room sign on the back wall, drawn on the south face of the wall (ROOM-NAMES). */
  isoSign(tx, faceY, wallH) {
    const { ctx } = this;
    const [ox, oy] = this.pt(tx + 0.15, faceY, wallH * 0.28);
    ctx.save();
    // Along the face one pixel to the right is half a pixel down (the 2:1 diamond), up stays up.
    ctx.transform(this.zoom, 0.5 * this.zoom, 0, this.zoom, ox, oy);
    const width = 4.6 * 32;
    const height = wallH * 0.55;
    ctx.fillStyle = '#1c2a2f';
    ctx.fillRect(0, -height, width, height);
    ctx.strokeStyle = '#9fd4dc';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, -height + 0.5, width - 1, height - 1);
    ctx.fillStyle = '#e0a64a';
    ctx.font = `bold ${Math.round(height * 0.62)}px "Courier New", monospace`;
    ctx.textBaseline = 'middle';
    ctx.fillText((this.signText ?? '').toUpperCase(), 6, -height / 2);
    ctx.restore();
  }

  chest(c) {
    const { ctx } = this;
    const [x, y] = this.pt(c.x, c.y);
    const [tx, ty] = this.view === 'flat' ? this.pt(Math.floor(c.x), Math.floor(c.y)) : [x, y];
    if (assets.draw(ctx, 'chest', this.view, tx, ty, this.zoom)) return;
    const r = 0.38 * this.proj.toScreen(1, 0).sx * this.zoom * (this.view === 'iso' ? 0.7 : 1);
    ctx.fillStyle = C.chest;
    ctx.fillRect(x - r, y - r * 0.8, r * 2, r * 1.4);
    ctx.fillStyle = '#6b4a14';
    ctx.fillRect(x - r, y - r * 0.2, r * 2, r * 0.25);
  }

  radiusPx(tiles) {
    return tiles * 32 * this.zoom * (this.view === 'iso' ? 0.85 : 1);
  }

  enemy(e, fx) {
    const { ctx } = this;
    const [x, y] = this.pt(e.x, e.y, this.view === 'iso' ? 8 : 0);
    const r = this.radiusPx(ENEMY_RADIUS * (e.type === 'slide-bot' ? 1.3 : 1));
    this.shadow(e.x, e.y, r);
    const flash = (fx.flash?.[e.id] ?? 0) > 0;
    ctx.fillStyle = flash ? '#ffffff' : (C[e.type] ?? C.grunt);
    ctx.beginPath();
    if (e.type === 'drone') {
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 2;
    ctx.stroke();
    this.healthBar(x, y - r - 8, ENEMIES[e.type].health, e.hp, C.hpEnemy, r * 2);
  }

  serverIso(srv) {
    const b = srv.box;
    const h = 40;
    this.poly([this.pt(b.minX, b.maxY), this.pt(b.maxX, b.maxY), this.pt(b.maxX, b.maxY, h), this.pt(b.minX, b.maxY, h)], '#2d6f7c');
    this.poly([this.pt(b.maxX, b.minY), this.pt(b.maxX, b.maxY), this.pt(b.maxX, b.maxY, h), this.pt(b.maxX, b.minY, h)], '#1f4f5a');
    this.poly([this.pt(b.minX, b.minY, h), this.pt(b.maxX, b.minY, h), this.pt(b.maxX, b.maxY, h), this.pt(b.minX, b.maxY, h)], '#4fe0f2', '#0d2a30');
    const [x, y] = this.pt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, h + 6);
    this.healthBar(x, y - 10, TUNING.serverMaxHealth, srv.hp, '#4fe0f2', 90);
  }

  allyIso(a, fx = {}) {
    const { ctx } = this;
    const [x, y] = this.pt(a.x, a.y, 8);
    const r = this.radiusPx(0.35);
    this.shadow(a.x, a.y, r);
    ctx.fillStyle = fx.glitch?.[a.id] > 0 && Math.floor(performance.now() / 70) % 2 ? '#9fe8f2' : '#e8c24a';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff0c8';
    ctx.lineWidth = 2;
    ctx.stroke();
    this.healthBar(x, y - r - 8, TUNING.allyMaxHealth, a.hp, '#e8c24a', r * 2);
  }

  player(p, fx) {
    const { ctx } = this;
    const [x, y] = this.pt(p.x, p.y, this.view === 'iso' ? 8 : 0);
    const r = this.radiusPx(PLAYER_RADIUS);
    this.shadow(p.x, p.y, r);
    ctx.fillStyle = (fx.hurt ?? 0) > 0.25 ? '#ffffff' : C.player;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.playerEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
    // The muzzle shows where the avatar aims.
    const [ax, ay] = this.pt(p.aimX, p.aimY);
    const [px, py] = this.pt(p.x, p.y);
    const len = Math.hypot(ax - px, ay - py) || 1;
    ctx.strokeStyle = C.playerEdge;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + ((ax - px) / len) * (r + 6), y + ((ay - py) / len) * (r + 6));
    ctx.stroke();
  }

  outline(a) {
    const { ctx } = this;
    const [x, y] = this.pt(a.x, a.y, 8);
    ctx.strokeStyle = a.id === 'player' ? C.playerEdge : a.type ? '#9fe8f2' : '#f3dcc0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, this.radiusPx(a.id === 'player' ? PLAYER_RADIUS : ENEMY_RADIUS), 0, Math.PI * 2);
    ctx.stroke();
  }

  shadow(wx, wy, r) {
    if (this.view !== 'iso') return;
    const { ctx } = this;
    const [x, y] = this.pt(wx, wy);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  healthBar(x, y, max, hp, color, width) {
    const { ctx } = this;
    const w = Math.max(18, width);
    ctx.fillStyle = C.hpBack;
    ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, w * (hp / max), 4);
  }

  shot(s) {
    const { ctx } = this;
    const [x, y] = this.pt(s.x, s.y, this.view === 'iso' ? 8 : 0);
    ctx.fillStyle = s.owner === 'player' ? C.shotPlayer : C.shotEnemy;
    const r = Math.max(2, 3 * this.zoom);
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  aimLine(state, fx = {}) {
    const { ctx } = this;
    const p = state.player;
    const w = heldWeapon(state);
    if (!w) return;
    const [x0, y0] = this.pt(p.x, p.y, this.view === 'iso' ? 8 : 0);
    const [x1, y1] = this.pt(p.aimX, p.aimY);
    ctx.strokeStyle = 'rgba(255, 224, 138, 0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = C.shotPlayer;
    ctx.beginPath();
    ctx.arc(x1, y1, 6, 0, Math.PI * 2);
    ctx.stroke();
    if (fx.accuse) {
      // Accusing: shots may hit Allies now, so the crosshair gets an amber ring.
      ctx.strokeStyle = '#e0a64a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x1, y1, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
