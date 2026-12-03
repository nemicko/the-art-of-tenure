// Draws one round in the flat view (tenure.gameplay FLAT-VIEW). The view only draws the
// state of the simulation and never changes it (tenure SHARED-RULES), so
// switching the view keeps position, health and weapons.

import { PROJECTIONS } from '/shared/projection.js';
import { assets } from './assets.js';
import { ENEMIES, TUNING } from '/shared/tuning.js';
import { drawKitchenPropFlat } from './props.js';
import { ENEMY_RADIUS, PLAYER_RADIUS, heldWeapon } from '/shared/sim.js';
import { TILE_CHARS, isSolidAt } from '/shared/room.js';
import { tellLine } from '/shared/sim.js';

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

/** Back wall decor per room (proposal for Game Design, tenure.rotation_4 A8): the key, the first tile and a pixel nudge. */
const WALL_DECOR = Object.freeze({
  1: [{ key: 'decor-notes', tx: 8 }],
  2: [{ key: 'decor-poster', tx: 8 }],
  3: [{ key: 'decor-notes', tx: 9 }],
  4: [{ key: 'decor-poster', tx: 9 }, { key: 'decor-notes', tx: 21 }],
  5: [{ key: 'decor-graffiti', tx: 9 }],
});

export class RoundRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.proj = PROJECTIONS.flat;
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
    const top = b.minY;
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

  pt(x, y) {
    const { sx, sy } = this.proj.toScreen(x, y);
    return [this.origin.x + sx * this.zoom, this.origin.y + sy * this.zoom];
  }

  /** @param fx { flash: {id: seconds left}, hurt: seconds left, aimLine: bool } */
  draw(state, fx = {}) {
    const { ctx } = this;
    if (!this.room) this.setRoom(state.room);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = C.page;
    ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);

    this.drawFlatRoom(state, fx);
  }

  /** The room that does not move: floor, walls, sign, decor, cover and the coffee machine, drawn once into a layer (A12). */
  drawStaticLayer(state) {
    const real = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const key = `${this.zoom}|${this.dpr}|${w}|${h}|${state.exitOpen}|${assets.images.size}|${this.signText}|${this.origin.x}|${this.origin.y}`;
    if (this.layerRoom !== state.room || this.layerKey !== key) {
      this.layer ??= document.createElement('canvas');
      this.layer.width = w;
      this.layer.height = h;
      this.ctx = this.layer.getContext('2d');
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
      try {
        this.paintStatic(state);
      } finally {
        this.ctx = real;
      }
      this.layerRoom = state.room;
      this.layerKey = key;
    }
    real.save();
    real.setTransform(1, 0, 0, 1, 0, 0);
    real.drawImage(this.layer, 0, 0);
    real.restore();
  }

  paintStatic(state) {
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
        const tex = c === TILE_CHARS.EXIT ? (state.exitOpen ? 'door-exit-open' : 'door-exit-closed') : c === TILE_CHARS.ENTRANCE ? 'door-entrance' : this.floorKey(tx, ty);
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
    const signTexture = state.room?.number != null && this.tileTexture(`sign-${state.room.number}`, 1, 0);
    if (!signTexture) {
    ctx.fillStyle = F.sign;
    ctx.fillRect(Math.round(sx), Math.round(sy), Math.ceil(4.6 * T), Math.ceil(0.64 * T));
    ctx.strokeStyle = F.wallEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.ceil(4.6 * T), Math.ceil(0.64 * T));
    ctx.fillStyle = F.signText;
    ctx.font = `bold ${Math.max(9, Math.round(0.36 * T))}px "Courier New", monospace`;
    ctx.textBaseline = 'middle';
    ctx.fillText((this.signText ?? '').toUpperCase(), Math.round(sx + 0.25 * T), Math.round(sy + 0.34 * T));
    }

    // Wall decor on the back wall band (A8): notes, posters, graffiti, lamps and a loudspeaker. Never on a tile that is not wall.
    for (const d of WALL_DECOR[room.number] ?? []) {
      const wide = Math.max(1, Math.round((assets.manifest?.textures?.[d.key]?.flat?.frame?.[0] ?? 32) / 32));
      const free = Array.from({ length: wide }, (_, i) => room.tiles[0]?.[d.tx + i] === TILE_CHARS.WALL).every(Boolean);
      if (!free || !assets.has(d.key, 'flat')) continue;
      const [dx, dy] = this.pt(d.tx, 0);
      assets.draw(ctx, d.key, 'flat', dx + (d.nudge ?? 0) * this.zoom, dy, this.zoom);
    }

    // Desks (cover): top with a short front face.
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        if (room.tiles[ty][tx] !== TILE_CHARS.COVER) continue;
        if (this.tileTexture(assets.has(`cover-${room.number}`, 'flat') ? `cover-${room.number}` : 'desk', tx, ty)) continue;
        rect(tx, ty, 1, 0.78, F.deskTop);
        rect(tx, ty + 0.78, 1, 0.22, F.deskFace);
        rect(tx, ty, 1, 0.05, F.deskEdge);
      }
    }

    // The coffee machine of the faculty kitchen (marker K, room 1): a static prop (KITCHEN-PROPS).
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        if (room.tiles[ty][tx] === TILE_CHARS.COFFEE_MACHINE) this.tileTexture('coffee-machine', tx, ty);
      }
    }

  }

  /** The flat view: straight top-down, pixel art, back wall as a band with the room sign (FLAT-VIEW). */
  drawFlatRoom(state, fx) {
    const { ctx } = this;
    const room = state.room;
    const T = 32 * this.zoom;
    ctx.fillStyle = F.page;
    ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    this.drawStaticLayer(state);

    if (state.server) this.flatServer(state.server, fx);
    for (const c of state.chests) this.chest(c);
    for (const h of state.packs ?? []) this.healthPack(h);
    const cat = this.updateCat(state);
    const order = [...state.enemies, ...state.allies, state.player, cat].sort((a, b) => a.y - b.y);
    for (const a of order) {
      if (a === cat) {
        this.drawCat(cat);
        continue;
      }
      this.flatActor(a, fx);
      if (a.id === 'player') this.heldWeapon(a);
    }
    for (const entry of fx.logout ?? []) this.logoutFigure(entry);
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
    this.effects(fx);
    if (fx.prop) drawKitchenPropFlat(ctx, fx.prop, { at: (x, y) => this.pt(x, y), z: this.zoom, player: fx.prop.phase === 'done' ? state.player : null, local: state.room.number === fx.prop.room, dirY: fx.prop.tile.y < state.room.height / 2 ? 1 : -1 });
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
    const halfHealth = srv.hp <= TUNING.serverMaxHealth / 2 && assets.has('server-damaged', 'flat');
    // A strip for the event of the moment (ring, call, hit), the destroyed strip at zero health, else the idle one.
    const anim = fx.serverAnim;
    const now = performance.now();
    let key = halfHealth ? 'server-damaged' : 'server';
    let time = now / 1000;
    if (srv.hp <= 0 && assets.has('server-destroyed', 'flat')) {
      key = 'server-destroyed';
      this.destroyedAt ??= now;
      time = Math.min((now - this.destroyedAt) / 1000, 0.7); // holds the last frame
    } else if (anim && now - anim.start < anim.seconds * 1000 && assets.has(anim.key, 'flat')) {
      key = anim.key;
      time = (now - anim.start) / 1000;
    } else if (srv.hp > 0) this.destroyedAt = null;
    if (!assets.draw(ctx, key, 'flat', x, y, this.zoom, time)) {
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

  /** The floor tile at (tx, ty): the two floor looks as a checker, now and then a worn one. Fixed by the position, so it never flickers. */
  floorKey(tx, ty) {
    if ((tx * 7 + ty * 13) % 11 === 0 && assets.has('floor-worn', 'flat')) return 'floor-worn';
    return (tx + ty) % 2 && assets.has('floor-b', 'flat') ? 'floor-b' : 'floor';
  }

  /** Draws the texture of a tile of the flat view, if the texture team delivered one. */
  tileTexture(key, tx, ty) {
    const [x, y] = this.pt(tx, ty);
    return assets.draw(this.ctx, key, 'flat', x, y, this.zoom);
  }

  /**
   * The texture of an Actor for what it does: `<key>-shoot` while it attacks, `<key>-walk` while it moves,
   * else `<key>`. A missing strip falls back to the next one (task T18). The view keeps its own memory of
   * positions; it never writes into the state of the round.
   */
  stateKey(a, base) {
    this.track ??= new Map();
    const now = performance.now();
    const prev = this.track.get(a.id);
    const moved = prev ? Math.hypot(a.x - prev.x, a.y - prev.y) > 0.002 : false;
    const walkUntil = moved ? now + 120 : (prev?.walkUntil ?? 0);
    this.track.set(a.id, { x: a.x, y: a.y, walkUntil });
    const period = a.id === 'player' ? 0.25 : a.type ? (ENEMIES[a.type]?.attackSeconds ?? 1) : 0.5;
    const shooting = typeof a.cooldown === 'number' && a.cooldown > period - 0.2 && a.cooldown <= period + 1e-6 && (a.id === 'player' || a.type === 'drone');
    if (shooting && assets.has(`${base}-shoot`, 'flat')) return `${base}-shoot`;
    if (now < walkUntil && assets.has(`${base}-walk`, 'flat')) return `${base}-walk`;
    return base;
  }

  /**
   * LOG-OUT: a defeated person dissolves into warm pixels instead of dropping dead. The strip `<key>-logout`
   * is used when delivered; otherwise the figure fades while amber pixels rise. No death pose, no blood.
   */
  logoutFigure(entry) {
    const { ctx } = this;
    const T = 32 * this.zoom;
    const [x, y] = this.pt(entry.x, entry.y);
    const k = Math.max(0, entry.left / entry.seconds); // 1 at the start, 0 at the end
    const sprite = SPRITES.ally;
    const px = Math.max(2, Math.round((T * 0.86) / 8));
    const strip = `${entry.key}-logout`;
    if (assets.has(strip, 'flat')) {
      assets.draw(ctx, strip, 'flat', x, y, this.zoom, (1 - k) * entry.seconds);
      return;
    }
    ctx.globalAlpha = k;
    sprite.rows.forEach((row, ry) => [...row].forEach((ch, rx) => {
      if (ch === '.') return;
      ctx.fillStyle = sprite.colors[ch];
      ctx.fillRect(Math.round(x + (rx - 4) * px), Math.round(y + (ry - 5) * px - (1 - k) * T * 0.3), px, px);
    }));
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e0a64a';
    for (let i = 0; i < 14; i++) {
      const a = (i * 2.4 + entry.x * 7) % (Math.PI * 2);
      const r = (1 - k) * T * 0.6;
      ctx.globalAlpha = k;
      ctx.fillRect(Math.round(x + Math.cos(a) * r * 0.7), Math.round(y - (1 - k) * T * 0.9 + Math.sin(a) * r * 0.3), px, px);
    }
    ctx.globalAlpha = 1;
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
    const base = assets.has(own, 'flat') ? own : kind;
    const key = glitching && assets.has(`${base}-tell`, 'flat') ? `${base}-tell` : (flash || hurt) && assets.has(`${base}-hit`, 'flat') ? `${base}-hit` : this.stateKey(a, base);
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
    const time = performance.now() / 1000;
    const s = this.zoom;
    const { ctx } = this;
    if (!white && !glitching) return assets.draw(ctx, key, 'flat', x, y, s, time); // the usual case: one draw, no copy
    const f = assets.tinted(key, 'flat', time, white ? 'white' : 'glitch', phase);
    if (!f) return false;
    const src = f.canvas;
    const w = src.width;
    const h = src.height;
    const left = x - f.anchor[0] * w * s;
    const top = y - f.anchor[1] * h * s;
    ctx.imageSmoothingEnabled = false;
    if (white) {
      ctx.drawImage(src, Math.round(left), Math.round(top), Math.ceil(w * s), Math.ceil(h * s));
      return true;
    }
    const band = 2;
    for (let ry = 0; ry < h; ry += band) {
      const shift = (ry / band + phase) % 3 === 0 ? ((phase % 2) * 2 - 1) * 2 : 0;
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
    const [x0, y0] = this.pt(line.from.x, line.from.y);
    const [x1, y1] = this.pt(line.to.x, line.to.y);
    ctx.strokeStyle = Math.floor(performance.now() / 120) % 2 ? '#ff5c5c' : '#ffb1b1';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  chest(c) {
    const { ctx } = this;
    const [x, y] = this.pt(c.x, c.y);
    const [tx, ty] = this.pt(Math.floor(c.x), Math.floor(c.y));
    if (assets.draw(ctx, c.taken ? 'chest-empty' : 'chest', 'flat', tx, ty, this.zoom)) return;
    if (c.taken) return;
    const r = 0.38 * 32 * this.zoom;
    ctx.fillStyle = C.chest;
    ctx.fillRect(x - r, y - r * 0.8, r * 2, r * 1.4);
    ctx.fillStyle = '#6b4a14';
    ctx.fillRect(x - r, y - r * 0.2, r * 2, r * 0.25);
  }

  /**
   * PET-CAT: a cat runs behind the player. It lives only in this view: no body, no target, no shot stops at it,
   * and nothing in the round reads it. It keeps out of walls and cover, and jumps to the player when it is left behind.
   */
  updateCat(state) {
    const now = performance.now();
    const p = state.player;
    let cat = this.cat;
    if (!cat || cat.room !== state.roomNumber) {
      cat = this.cat = { x: p.x - 0.8, y: p.y, facing: 1, moving: false, room: state.roomNumber, at: now, isCat: true, id: 'cat' };
    }
    const dt = Math.min(0.1, (now - cat.at) / 1000);
    cat.at = now;
    const dx = p.x - cat.x;
    const dy = p.y - cat.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 7) {
      cat.x = p.x - 0.8; cat.y = p.y; // left behind: it catches up at once
    } else if (dist > 1.1) {
      const step = Math.min(dist - 1.0, 5.5 * dt);
      const nx = cat.x + (dx / dist) * step;
      const ny = cat.y + (dy / dist) * step;
      const open = (x, y) => !isSolidAt(state.room, x, y, state.exitOpen);
      if (open(nx, cat.y)) cat.x = nx;
      if (open(cat.x, ny)) cat.y = ny;
      cat.moving = true;
      if (Math.abs(dx) > 0.15) cat.facing = dx > 0 ? 1 : -1;
    } else cat.moving = false;
    return cat;
  }

  drawCat(cat) {
    const { ctx } = this;
    const [x, y] = this.pt(cat.x, cat.y);
    const key = cat.moving && assets.has('cat-walk', 'flat') ? 'cat-walk' : 'cat-idle';
    if (!assets.has(key, 'flat')) return; // no placeholder: a missing cat is simply not there
    ctx.save();
    ctx.translate(x, y);
    if (cat.facing < 0) ctx.scale(-1, 1);
    assets.draw(ctx, key, 'flat', 0, 0, this.zoom * 1.5, performance.now() / 1000);
    ctx.restore();
  }

  /** The held weapon in the hand of the player, turned towards the aim (the icon of the weapon, laid flat). */
  heldWeapon(p) {
    const w = p.weapons?.[p.held];
    if (!w || p.hp <= 0 || !assets.has(`weapon-${w}`, 'flat')) return;
    const { ctx } = this;
    const [x, y] = this.pt(p.x, p.y);
    const angle = Math.atan2(p.aimY - p.y, p.aimX - p.x);
    const left = Math.cos(angle) < 0;
    // A jammed weapon (WEAPON-JAM): the strip with the amber X, spark and smoke; it lies pointing at the viewer, so it turns by a quarter more.
    const jamKey = `weapon-${w}-jammed`;
    if (p.jam && assets.has(jamKey, 'flat')) {
      ctx.save();
      ctx.translate(Math.round(x + Math.cos(angle) * 0.42 * 32 * this.zoom), Math.round(y + Math.sin(angle) * 0.42 * 32 * this.zoom + 0.1 * 32 * this.zoom));
      ctx.rotate(angle - Math.PI / 2);
      assets.draw(ctx, jamKey, 'flat', 0, 0, this.zoom * 0.9, performance.now() / 1000);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(Math.round(x + Math.cos(angle) * 0.42 * 32 * this.zoom), Math.round(y + Math.sin(angle) * 0.42 * 32 * this.zoom + 0.1 * 32 * this.zoom));
    ctx.rotate(left ? angle + Math.PI : angle);
    if (left) ctx.scale(1, -1); // the gun never stands upside down
    assets.draw(ctx, `weapon-${w}`, 'flat', 0, 0, this.zoom * 0.7);
    ctx.restore();
  }

  /** A health pack on the floor (HEALTH-PACK): a cup of coffee that steams. */
  healthPack(h) {
    const { ctx } = this;
    const [x, y] = this.pt(h.x, h.y);
    if (assets.draw(ctx, 'health-pack', 'flat', x, y, this.zoom * 1.5, performance.now() / 1000)) return;
    const r = 0.22 * 32 * this.zoom;
    ctx.fillStyle = '#f2dcb0';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = '#9e6328';
    ctx.fillRect(x - r * 0.6, y - r * 0.9, r * 1.2, r * 0.5);
  }

  /** Short picture effects: muzzle flash, impacts, spawns, the chest and the door opening. They only look. */
  effects(fx) {
    const now = performance.now();
    for (const e of fx.effects ?? []) {
      const [x, y] = this.pt(e.x, e.y);
      assets.draw(this.ctx, e.key, 'flat', x, y, this.zoom * e.scale, (now - e.start) / 1000);
    }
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
    const [x, y] = this.pt(s.x, s.y);
    // The shots of the player and of the Allies are ink rounds, the others are red (threats).
    const ally = s.owner === 'ally' || /^a\d$/.test(s.owner);
    const key = ally && assets.has('shot-ally', 'flat') ? 'shot-ally' : s.owner === 'player' || ally ? 'shot-player' : 'shot-enemy';
    if (assets.draw(ctx, key, 'flat', x, y, this.zoom, performance.now() / 1000)) return;
    ctx.fillStyle = s.owner === 'player' ? C.shotPlayer : C.shotEnemy;
    const r = Math.max(2, 3 * this.zoom);
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

}
