// Draws one round in the flat or the isometric view. A view only draws the
// state of the simulation and never changes it (tenure SHARED-RULES), so
// switching the view keeps position, health and weapons.

import { PROJECTIONS } from '/shared/projection.js';
import { ENEMIES } from '/shared/tuning.js';
import { ENEMY_RADIUS, PLAYER_RADIUS, heldWeapon } from '/shared/sim.js';
import { TILE_CHARS } from '/shared/room.js';

const WALL_H = 26; // raised height of a wall in the isometric view, pixels
const COVER_H = 14;
const MARGIN = 28;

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

  setRoom(room) {
    this.room = room;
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
    const actors = [state.player, ...state.enemies];
    for (let ty = 0; ty < room.height; ty++) {
      for (let tx = 0; tx < room.width; tx++) {
        const c = room.tiles[ty][tx];
        if (c === TILE_CHARS.WALL || c === TILE_CHARS.COVER) {
          items.push({ depth: this.depth(tx + 0.5, ty + 0.5) - 0.01, kind: 'block', tx, ty, cover: c === TILE_CHARS.COVER });
        }
      }
    }
    for (const c of state.chests.filter((x) => !x.taken)) items.push({ depth: this.depth(c.x, c.y), kind: 'chest', c });
    for (const e of state.enemies) items.push({ depth: this.depth(e.x, e.y), kind: 'enemy', e });
    items.push({ depth: this.depth(state.player.x, state.player.y), kind: 'player' });
    items.sort((a, b) => a.depth - b.depth);

    for (const it of items) {
      if (it.kind === 'block') this.block(it, actors);
      else if (it.kind === 'chest') this.chest(it.c);
      else if (it.kind === 'enemy') this.enemy(it.e, fx);
      else this.player(state.player, fx);
    }

    // Outlines behind blocks: nobody is hidden by the view (WALL-CUTAWAY).
    if (this.view === 'iso') for (const a of actors) this.outline(a);

    for (const s of state.shots) this.shot(s);
    if (fx.aimLine !== false) this.aimLine(state);
    if (fx.hurt > 0) {
      ctx.fillStyle = `rgba(255, 92, 92, ${Math.min(0.35, fx.hurt)})`;
      ctx.fillRect(0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    }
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

  chest(c) {
    const { ctx } = this;
    const [x, y] = this.pt(c.x, c.y);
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
    ctx.strokeStyle = a.id === 'player' ? C.playerEdge : '#9fe8f2';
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

  aimLine(state) {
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
  }
}
