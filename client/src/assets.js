// Textures delivered by the texture team (client/assets/README.md). The game
// never depends on them: a texture that is not listed or fails to load is
// drawn as its placeholder by the renderer (docs/tasks/T01.md).

const BASE = '/assets/';

class Assets {
  constructor() {
    this.manifest = null;
    this.images = new Map(); // `${key}:${view}` -> HTMLImageElement
    this.loaded = false;
    this.tints = new Map(); // `${key}:${view}:${frame}:${tint}` -> { canvas, anchor }, made once (A12)
  }

  /** Loads the manifest and every listed image. Never throws; problems go to the console. */
  async load() {
    try {
      const res = await fetch(`${BASE}manifest.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`manifest.json: ${res.status}`);
      this.manifest = await res.json();
    } catch (err) {
      console.warn('Textures not available, using placeholders:', err.message);
      this.manifest = { textures: {} };
    }
    const jobs = [];
    for (const [key, def] of Object.entries(this.manifest.textures ?? {})) {
      for (const [view, file] of [['flat', def.file]]) { // the game is 2D only (FLAT-VIEW)
        if (typeof file === 'string' && file) jobs.push(this.loadImage(key, view, file));
      }
    }
    await Promise.all(jobs);
    this.loaded = true;
  }

  loadImage(key, view, file) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.images.set(`${key}:${view}`, img);
        resolve();
      };
      img.onerror = () => {
        console.warn(`Texture ${file} for "${key}" (${view}) could not be loaded, using the placeholder.`);
        resolve();
      };
      img.src = `${BASE}textures/${file}`;
    });
  }

  has(key, view) {
    return this.images.has(`${key}:${view}`);
  }

  /**
   * Draws the texture `key` for `view` with its anchor at (x, y). `scale` maps
   * texture pixels to screen pixels. Returns false when there is none, so the
   * caller draws the placeholder.
   */
  draw(ctx, key, view, x, y, scale, time = 0) {
    const img = this.images.get(`${key}:${view}`);
    const cfg = this.manifest?.textures?.[key]?.[view];
    if (!img || !cfg) return false;
    const [w, h] = cfg.frame;
    const frames = Math.max(1, cfg.frames ?? 1);
    const frame = cfg.fps > 0 && frames > 1 ? Math.floor(time * cfg.fps) % frames : 0;
    const [ax, ay] = cfg.anchor ?? [0.5, 0.5];
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, frame * w, 0, w, h, Math.round(x - ax * w * scale), Math.round(y - ay * h * scale), Math.ceil(w * scale), Math.ceil(h * scale));
    return true;
  }

  /**
   * A tinted copy of one frame, made once and kept: `white` (the hit flash) or `glitch` with a row phase 0 to 2 (the
   * torn rows of a tell). The renderer used to make a canvas for every figure in every frame (A12).
   */
  tinted(key, view, time, tint, phase = 0) {
    const img = this.images.get(`${key}:${view}`);
    const cfg = this.manifest?.textures?.[key]?.[view];
    if (!img || !cfg) return null;
    const [w, h] = cfg.frame;
    const frames = Math.max(1, cfg.frames ?? 1);
    const index = cfg.fps > 0 && frames > 1 ? Math.floor(time * cfg.fps) % frames : 0;
    const id = `${key}:${view}:${index}:${tint}${tint === 'glitch' ? phase % 3 : ''}`;
    let hit = this.tints.get(id);
    if (!hit) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext('2d');
      c.drawImage(img, index * w, 0, w, h, 0, 0, w, h);
      c.globalCompositeOperation = 'source-atop';
      if (tint === 'white') {
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, w, h);
      } else if (tint === 'glitch') {
        c.fillStyle = '#9fe8f2';
        for (let ry = phase % 3; ry < h; ry += 3) c.fillRect(0, ry, w, 1);
      }
      hit = { canvas, anchor: cfg.anchor ?? [0.5, 0.5] };
      this.tints.set(id, hit);
    }
    return hit;
  }

  /**
   * The current frame of `key` for `view` copied onto its own canvas, with its
   * anchor, or null when there is none. The renderer tints this copy for the
   * hit flash and the glitch tell, which a texture must not hide (HIT-FEEDBACK,
   * FALSE-TELL).
   */
  frame(key, view, time = 0) {
    const img = this.images.get(`${key}:${view}`);
    const cfg = this.manifest?.textures?.[key]?.[view];
    if (!img || !cfg) return null;
    const [w, h] = cfg.frame;
    const frames = Math.max(1, cfg.frames ?? 1);
    const index = cfg.fps > 0 && frames > 1 ? Math.floor(time * cfg.fps) % frames : 0;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, index * w, 0, w, h, 0, 0, w, h);
    return { canvas, anchor: cfg.anchor ?? [0.5, 0.5] };
  }
}

export const assets = new Assets();
