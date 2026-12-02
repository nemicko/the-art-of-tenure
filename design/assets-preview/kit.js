/* The Art of Tenure — asset preview kit (classic script, global `TenureKit`).
 * API: see CONTRACT.md. Voxel models are rasterised into small pixel buffers
 * (pure functions, testable in Node) and then scaled by an integer into a canvas.
 *
 * Coordinates: x right, y towards the viewer, z up. One tile = 16 x 16 voxels.
 *   flat: voxel -> px = 2x, py = 2y - z   (2 x 2 top face + 1 px front face per voxel) — THE GAME VIEW (2D)
 *   iso : voxel -> px = 2(x - y), py = x + y - 2z   (kept for compatibility, shown nowhere by default)
 * Light from top-left: top x1.0, left (+y face) x0.8, right (+x face) x0.62.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- palettes
  var SETS = {
    serverroom: {
      page: '#1b1d1f', panel: '#222628', line: '#3d4a4c', ink: '#ece8df', muted: '#8fa3a3',
      floor: ['#2b3b3d', '#293739'], floorEdge: '#33474a',
      wall: ['#5d7173', '#465759', '#3b4a4c'], wallEdge: '#9fc9c9',
      cover: ['#6f7f7a', '#56635f', '#48524f'],
      faculty: '#e8913a', cream: '#f2dcb0', skin: '#e9c49a',
      machine: '#4fd1d9', teal: '#2a9ca4',
      signal: '#f2b632', threat: '#e5484d',
      outline: '#0d1012', stageLight: '#cdd4cf'
    },
    // PR #8 (development/player-and-movement): PICO-8 colours on the same tokens.
    retro: {
      page: '#0b0a1f', panel: '#1d2b53', line: '#83769c', ink: '#fff1e8', muted: '#c2c3c7',
      floor: ['#1a2347', '#1d2750'], floorEdge: '#141b38',
      wall: ['#3b3560', '#2f2a50', '#241f45'], wallEdge: '#8a82c4',
      cover: ['#ab5236', '#7a3a20', '#5a2a18'],
      faculty: '#ffa300', cream: '#fff1e8', skin: '#ffccaa',
      machine: '#29adff', teal: '#065ab5',
      signal: '#ffec27', threat: '#ff004d',
      outline: '#05040f', stageLight: '#c2c3c7'
    }
  };
  var SET_LABELS = { serverroom: 'ServerRoom', retro: 'Retro (PR #8)' };
  var PAGES = ['index', 'characters', 'enemies', 'weapons', 'environment', 'ui', 'screens'];
  var KEY_SET = 'tenure-kit-palette', KEY_BG = 'tenure-kit-bg';
  var FACE = { top: 1.0, left: 0.8, right: 0.62 };
  var hasDoc = typeof document !== 'undefined';

  function store(key, value) {
    try {
      if (value === undefined) return global.localStorage.getItem(key);
      global.localStorage.setItem(key, value);
    } catch (e) { /* file:// without storage: the choice just does not persist */ }
    return null;
  }

  var warned = {};
  function warnOnce(msg) {
    if (warned[msg]) return;
    warned[msg] = true;
    if (global.console) console.warn('[TenureKit] ' + msg);
  }

  var Kit = { TILE: 16, sets: SETS, pages: PAGES };
  Kit.paletteSet = SETS[store(KEY_SET)] ? store(KEY_SET) : 'serverroom';
  Kit.palette = SETS[Kit.paletteSet];

  var listeners = [];   // page listeners (onPaletteChange)
  var autoCards = [];   // showAsset cards re-render themselves

  Kit.onPaletteChange = function (fn) { if (typeof fn === 'function') listeners.push(fn); };

  /** Switch the palette set, remember it, update CSS variables and re-render. */
  Kit.setPalette = function (name) {
    if (!SETS[name] || name === Kit.paletteSet) return;
    Kit.paletteSet = name;
    Kit.palette = SETS[name];
    store(KEY_SET, name);
    applyCssVars();
    var hadListener = listeners.length > 0 || autoCards.length > 0;
    listeners.slice().forEach(function (fn) {
      try { fn(name); } catch (e) { if (global.console) console.error(e); }
    });
    autoCards = autoCards.filter(function (c) { return c.el.isConnected; });
    autoCards.forEach(function (c) { if (c.set !== name) c.rebuild(); });   // cards the page did not rebuild itself
    // A page that registered nothing still has to show the new colours.
    if (!hadListener && hasDoc && global.location) global.location.reload();
  };

  function applyCssVars() {
    if (!hasDoc) return;
    var p = Kit.palette, st = document.documentElement.style;
    Object.keys(p).forEach(function (k) {
      if (Array.isArray(p[k])) p[k].forEach(function (c, i) { st.setProperty('--tk-' + k + '-' + i, c); });
      else st.setProperty('--tk-' + k, p[k]);
    });
    document.documentElement.setAttribute('data-tk-palette', Kit.paletteSet);
    var btns = document.querySelectorAll('[data-tk-set]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('tk-on', btns[i].getAttribute('data-tk-set') === Kit.paletteSet);
    }
  }

  // ------------------------------------------------------------------ colour
  function toRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h.slice(0, 6), 16);
    if (h.length < 6 || isNaN(n)) { warnOnce('bad colour "' + hex + '"'); return [255, 0, 255]; }
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(rgb) {
    return '#' + rgb.map(function (v) {
      v = Math.max(0, Math.min(255, Math.round(v)));
      return (v < 16 ? '0' : '') + v.toString(16);
    }).join('');
  }

  /** darker < 1 < lighter. Below 1 multiplies, above 1 mixes towards white. */
  Kit.shade = function (hex, factor) {
    var f = typeof factor === 'number' ? factor : 1;
    return toHex(toRgb(hex).map(function (v) {
      return f <= 1 ? v * f : v + (255 - v) * Math.min(1, f - 1);
    }));
  };

  /** Resolve a palette token or hex. Also accepts 'wall.1' (array index),
   *  'machine*0.7' (shaded token, stays themed) and a function returning a colour. */
  Kit.color = function (spec, i) {
    if (typeof spec === 'function') spec = spec(Kit.palette);
    if (Array.isArray(spec)) spec = spec[Math.min(i || 0, spec.length - 1)];
    if (typeof spec !== 'string' || !spec) { warnOnce('missing colour'); return '#ff00ff'; }
    if (spec.charAt(0) === '#') return spec;
    var factor = 1, star = spec.indexOf('*');
    if (star > 0) { factor = parseFloat(spec.slice(star + 1)) || 1; spec = spec.slice(0, star); }
    var m = /^([A-Za-z]+)[.:](\d+)$/.exec(spec);
    if (m) { spec = m[1]; i = parseInt(m[2], 10); }
    var v = Kit.palette[spec];
    if (v === undefined) { warnOnce('unknown palette token "' + spec + '"'); return '#ff00ff'; }
    if (Array.isArray(v)) v = v[Math.min(i || 0, v.length - 1)];
    return factor === 1 ? v : Kit.shade(v, factor);
  };

  /** Top / left / right face colours of one colour spec. The 3-colour tokens
   *  (wall, cover) carry their own hand-picked face colours. */
  function faceColors(spec) {
    var raw = typeof spec === 'function' ? spec(Kit.palette) : spec;
    var tok = typeof raw === 'string' ? Kit.palette[raw] : raw;
    if (Array.isArray(tok) && tok.length === 3) return tok.map(toRgb);
    var base = Kit.color(raw);
    return [toRgb(base), toRgb(Kit.shade(base, FACE.left)), toRgb(Kit.shade(base, FACE.right))];
  }

  // ------------------------------------------------------------------ models
  var parsedCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  /** List the problems of a model (empty list = fine). */
  Kit.validate = function (model) {
    var out = [];
    if (!model || typeof model !== 'object') return ['model is not an object'];
    var tag = 'model "' + (model.id || '?') + '": ';
    if (typeof model.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(model.id)) out.push(tag + 'id should be kebab-case');
    var s = model.size;
    if (!Array.isArray(s) || s.length !== 3 || s.some(function (n) { return !(n > 0) || n % 1 !== 0; })) {
      out.push(tag + 'size must be [w, d, h] of positive integers');
      return out;
    }
    if (!model.colors || typeof model.colors !== 'object') out.push(tag + 'colors map is missing');
    if (!Array.isArray(model.layers)) { out.push(tag + 'layers is missing'); return out; }
    if (model.layers.length !== s[2]) out.push(tag + 'has ' + model.layers.length + ' layers, size says h = ' + s[2]);
    var unknown = {};
    model.layers.forEach(function (layer, z) {
      if (!Array.isArray(layer)) { out.push(tag + 'layer ' + z + ' is not a list of strings'); return; }
      if (layer.length !== s[1]) out.push(tag + 'layer ' + z + ' has ' + layer.length + ' rows, size says d = ' + s[1]);
      layer.forEach(function (row, y) {
        if (typeof row !== 'string') { out.push(tag + 'layer ' + z + ' row ' + y + ' is not a string'); return; }
        if (row.length !== s[0]) out.push(tag + 'layer ' + z + ' row ' + y + ' is ' + row.length + ' wide, size says w = ' + s[0]);
        for (var x = 0; x < row.length; x++) {
          var ch = row.charAt(x);
          if (ch !== '.' && ch !== ' ' && !(model.colors && model.colors[ch] !== undefined)) unknown[ch] = true;
        }
      });
    });
    Object.keys(unknown).forEach(function (ch) { out.push(tag + 'char "' + ch + '" has no entry in colors'); });
    if (model.origin && (!Array.isArray(model.origin) || model.origin.length !== 2)) out.push(tag + 'origin must be [ox, oy]');
    return out;
  };

  /** Model -> { w, d, h, lift, origin, cells } (cells: char or '' per voxel). Cached; warns once. */
  function parse(model) {
    var hit = parsedCache && model && typeof model === 'object' && parsedCache.get(model);
    if (hit) return hit;
    Kit.validate(model).forEach(warnOnce);
    var s = (model && Array.isArray(model.size) && model.size.length === 3) ? model.size : [1, 1, 1];
    var w = Math.max(1, s[0] | 0), d = Math.max(1, s[1] | 0), h = Math.max(1, s[2] | 0);
    var cells = new Array(w * d * h), layers = (model && model.layers) || [];
    for (var z = 0; z < h; z++) for (var y = 0; y < d; y++) {
      var row = (layers[z] && typeof layers[z][y] === 'string') ? layers[z][y] : '';
      for (var x = 0; x < w; x++) {
        var ch = row.charAt(x);
        cells[x + w * (y + d * z)] = (ch === '.' || ch === ' ') ? '' : ch;
      }
    }
    var o = model && Array.isArray(model.origin) ? model.origin : [w / 2, d / 2];
    var p = { w: w, d: d, h: h, cells: cells, lift: Math.max(0, (model && model.lift) | 0), origin: [+o[0] || 0, +o[1] || 0] };
    if (parsedCache && model && typeof model === 'object') parsedCache.set(model, p);
    return p;
  }
  function at(p, x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= p.w || y >= p.d || z >= p.h) return '';
    return p.cells[x + p.w * (y + p.d * z)];
  }
  /** Build layers (strings) from a parsed grid. */
  function toLayers(p) {
    var layers = [];
    for (var z = 0; z < p.h; z++) {
      var layer = [];
      for (var y = 0; y < p.d; y++) {
        var row = '';
        for (var x = 0; x < p.w; x++) row += p.cells[x + p.w * (y + p.d * z)] || '.';
        layer.push(row);
      }
      layers.push(layer);
    }
    return layers;
  }
  function cloneModel(model, extra) {
    var m = {}, k;
    for (k in model) if (Object.prototype.hasOwnProperty.call(model, k)) m[k] = model[k];
    m.colors = {};
    for (k in (model.colors || {})) m.colors[k] = model.colors[k];
    for (k in (extra || {})) {
      if (k === 'colors') for (var c in extra.colors) m.colors[c] = extra.colors[c];
      else m[k] = extra[k];
    }
    return m;
  }

  /** New model with single voxels changed. edits: [{x, y, z, c}], c '.' removes.
   *  Optional third argument overrides fields (id, name, lift, extra colors). */
  Kit.variant = function (model, edits, overrides) {
    var p = parse(model), cells = p.cells.slice();
    (edits || []).forEach(function (e) {
      if (!e || e.x < 0 || e.y < 0 || e.z < 0 || e.x >= p.w || e.y >= p.d || e.z >= p.h ||
          e.x % 1 || e.y % 1 || e.z % 1) {
        warnOnce('variant of "' + model.id + '": edit outside the model ' + JSON.stringify(e));
        return;
      }
      cells[e.x + p.w * (e.y + p.d * e.z)] = (e.c === '.' || e.c === ' ' || !e.c) ? '' : String(e.c).charAt(0);
    });
    var m = cloneModel(model, overrides);
    m.layers = toLayers({ w: p.w, d: p.d, h: p.h, cells: cells });
    return m;
  };

  /** New model turned by quarter turns, clockwise seen from above.
   *  0 = front (faces the viewer, +y), 1 = faces left (-x), 2 = back, 3 = faces right (+x). */
  Kit.rotate = function (model, quarterTurns) {
    var q = (((quarterTurns | 0) % 4) + 4) % 4, m = model;
    for (var i = 0; i < q; i++) {
      var p = parse(m), nw = p.d, nd = p.w, cells = new Array(nw * nd * p.h);
      for (var z = 0; z < p.h; z++) for (var y = 0; y < p.d; y++) for (var x = 0; x < p.w; x++) {
        cells[(p.d - 1 - y) + nw * (x + nd * z)] = p.cells[x + p.w * (y + p.d * z)];
      }
      m = cloneModel(m, { size: [nw, nd, p.h], origin: [p.d - p.origin[1], p.origin[0]] });
      m.layers = toLayers({ w: nw, d: nd, h: p.h, cells: cells });
    }
    return q ? m : model;
  };

  /** Helper for simple models: fn(x, y, z) returns a colour char or '.'. */
  Kit.make = function (id, size, colors, fn, extra) {
    var layers = [];
    for (var z = 0; z < size[2]; z++) {
      var layer = [];
      for (var y = 0; y < size[1]; y++) {
        var row = '';
        for (var x = 0; x < size[0]; x++) row += fn(x, y, z) || '.';
        layer.push(row);
      }
      layers.push(layer);
    }
    return cloneModel({ id: id, name: id, record: '', size: size, colors: colors, layers: layers }, extra);
  };

  // -------------------------------------------------------------- rasterisers
  // A buffer is { w, h, data (RGBA bytes at game scale), anchor: {x, y} } where the
  // anchor is the pixel of the model's origin on the floor (for placing sprites on tiles).
  // The buffer always spans the model's whole size box (+1 px margin), so all frames
  // and variants of one model line up.
  var ISO_TOP = [[-1, 0], [0, 0], [-1, 1], [0, 1]];
  var ISO_LEFT = [[-2, 1], [-2, 2], [-1, 2], [-1, 3]];
  var ISO_RIGHT = [[1, 1], [1, 2], [0, 2], [0, 3]];

  function newBuffer(w, h) { return { w: w, h: h, data: new Uint8ClampedArray(w * h * 4) }; }
  function put(buf, x, y, rgb, a) {
    if (x < 0 || y < 0 || x >= buf.w || y >= buf.h) return;
    var i = (x + y * buf.w) * 4;
    buf.data[i] = rgb[0]; buf.data[i + 1] = rgb[1]; buf.data[i + 2] = rgb[2]; buf.data[i + 3] = a;
  }
  function faceTable(model) {
    var t = {}, colors = (model && model.colors) || {};
    Object.keys(colors).forEach(function (ch) { t[ch] = faceColors(colors[ch]); });
    return t;
  }
  var MISSING = [[255, 0, 255], [204, 0, 204], [158, 0, 158]];

  /** 1 px outline in the outline colour around the opaque silhouette (4-neighbourhood). */
  function addOutline(buf) {
    var w = buf.w, h = buf.h, d = buf.data, rgb = toRgb(Kit.palette.outline), marks = [];
    function solid(x, y) { return x >= 0 && y >= 0 && x < w && y < h && d[(x + y * w) * 4 + 3] === 255; }
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) marks.push(x, y);
    }
    for (var i = 0; i < marks.length; i += 2) put(buf, marks[i], marks[i + 1], rgb, 254);
    return buf;
  }
  var SHADOW = [0, 0, 0], SHADOW_A = 90, FLAT_SHADOW_A = 70;
  function wantShadow(p, opts) { return opts.shadow === undefined ? p.lift > 0 : !!opts.shadow; }
  function footprint(p, x, y) {     // is any voxel above this floor cell?
    for (var z = 0; z < p.h; z++) if (at(p, x, y, z)) return true;
    return false;
  }

  /** Isometric raster. Painter's order z, y, x ascending is exact here: the view ray
   *  is (1, 1, 1), so a voxel can only be hidden by voxels with larger x, y or z. */
  function rasterIso(model, opts) {
    opts = opts || {};
    var p = parse(model), faces = faceTable(model);
    var buf = newBuffer(2 * (p.w + p.d) + 2, p.w + p.d + 2 * p.h + 2 * p.lift + 2);
    var offX = 2 * p.d + 1, offY = 2 * (p.h - 1) + 2 * p.lift + 1, x, y, z, k;
    if (wantShadow(p, opts)) {
      for (y = 0; y < p.d; y++) for (x = 0; x < p.w; x++) if (footprint(p, x, y)) {
        for (k = 0; k < 4; k++) put(buf, offX + 2 * (x - y) + ISO_TOP[k][0], offY + x + y + 2 + ISO_TOP[k][1], SHADOW, SHADOW_A);
      }
    }
    for (z = 0; z < p.h; z++) for (y = 0; y < p.d; y++) for (x = 0; x < p.w; x++) {
      var ch = at(p, x, y, z);
      if (!ch) continue;
      var top = !at(p, x, y, z + 1), left = !at(p, x, y + 1, z), right = !at(p, x + 1, y, z);
      if (!top && !left && !right) continue;       // fully covered voxel
      var f = faces[ch] || MISSING, px = offX + 2 * (x - y), py = offY + x + y - 2 * (z + p.lift);
      for (k = 0; k < 4; k++) {
        if (top) put(buf, px + ISO_TOP[k][0], py + ISO_TOP[k][1], f[0], 255);
        if (left) put(buf, px + ISO_LEFT[k][0], py + ISO_LEFT[k][1], f[1], 255);
        if (right) put(buf, px + ISO_RIGHT[k][0], py + ISO_RIGHT[k][1], f[2], 255);
      }
    }
    if (opts.outline !== false) addOutline(buf);
    buf.anchor = { x: offX + 2 * (p.origin[0] - p.origin[1]), y: offY + p.origin[0] + p.origin[1] + 2 };
    return buf;
  }

  /** Flat raster, THE GAME VIEW (2D top-down with a 2.5D look): 2 x 2 px top face per voxel, and every voxel of height
   *  lifts the top by zStep px and shows zStep px of front face (default 1; 0 = strict
   *  plan view, 2 = full front elevation). Painter's order z, then y ascending. */
  function rasterFlat(model, opts) {
    opts = opts || {};
    var p = parse(model), faces = faceTable(model);
    // voxel = px per voxel from above (2 = 32 px tiles, 3 = 48 px tiles); zStep = px of front face per voxel of height
    var v = Math.max(1, Math.min(8, opts.voxel === undefined ? 2 : opts.voxel | 0));
    var zs = opts.zStep === undefined ? Math.round(v / 2) : Math.max(0, Math.min(v, opts.zStep | 0));
    var offX = 1, offY = (p.h + p.lift) * zs + 1, x, y, z, i, j;
    var buf = newBuffer(v * p.w + 2 + v, v * p.d + offY + 1 + v);
    function block(px, py, w, h, rgb, a) { for (j = 0; j < h; j++) for (i = 0; i < w; i++) put(buf, px + i, py + j, rgb, a); }
    // Soft contact shadow: the footprint, one voxel towards bottom-right (light from top-left), so a
    // sliver shows outside the outline. Default for everything that stands (3 voxels or more).
    if (opts.shadow === undefined ? p.h + p.lift >= 3 : !!opts.shadow) {
      for (y = 0; y < p.d; y++) for (x = 0; x < p.w; x++) if (footprint(p, x, y)) {
        block(offX + v * x + v, offY + v * y + v, v, v, SHADOW, FLAT_SHADOW_A);
      }
    }
    for (z = 0; z < p.h; z++) for (y = 0; y < p.d; y++) for (x = 0; x < p.w; x++) {
      var ch = at(p, x, y, z);
      if (!ch) continue;
      var f = faces[ch] || MISSING, px = offX + v * x, py = offY + v * y - (z + 1 + p.lift) * zs;
      if (!at(p, x, y, z + 1) || zs === 0) block(px, py, v, v, f[0], 255);
      if (!at(p, x, y + 1, z)) block(px, py + v, v, zs, f[1], 255);
    }
    if (opts.outline !== false) addOutline(buf);
    buf.anchor = { x: offX + v * p.origin[0], y: offY + v * p.origin[1] };
    return buf;
  }
  Kit.raster = { iso: rasterIso, flat: rasterFlat };   // pure; used by the headless tests

  /** Buffer -> canvas, enlarged by an integer factor without smoothing. */
  function toCanvas(buf, scale) {
    var s = Math.max(1, Math.round(scale || 1));
    var c = document.createElement('canvas');
    c.width = buf.w * s; c.height = buf.h * s;
    c.className = 'tk-px';
    var ctx = c.getContext('2d'), img = ctx.createImageData(c.width, c.height), src = buf.data, dst = img.data;
    for (var y = 0; y < buf.h; y++) for (var x = 0; x < buf.w; x++) {
      var i = (x + y * buf.w) * 4;
      if (!src[i + 3]) continue;
      for (var dy = 0; dy < s; dy++) for (var dx = 0; dx < s; dx++) {
        var j = ((x * s + dx) + (y * s + dy) * c.width) * 4;
        dst[j] = src[i]; dst[j + 1] = src[i + 1]; dst[j + 2] = src[i + 2]; dst[j + 3] = src[i + 3] === 254 ? 255 : src[i + 3];
      }
    }
    ctx.putImageData(img, 0, 0);
    c.tkAnchor = { x: buf.anchor.x * s, y: buf.anchor.y * s };  // origin on the floor, canvas px
    c.tkScale = s;
    return c;
  }

  /** Not a game view any more (team decision: 2D only); kept for compatibility. */
  Kit.renderIso = function (model, opts) { opts = opts || {}; return toCanvas(rasterIso(model, opts), opts.scale); };
  /** The game view. opts: { scale = 1, outline = true, shadow (default: models 3+ voxels high),
   *  voxel = 2 (px per voxel; 3 = 48 px tiles), zStep (px of front face per voxel of height; default voxel / 2) } */
  Kit.renderFlat = function (model, opts) { opts = opts || {}; return toCanvas(rasterFlat(model, opts), opts.scale); };

  function ctx2d(canvas) {
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }
  /** Frames side by side on one canvas. opts: { view: 'flat' (default) | 'iso', scale, outline, gap } */
  Kit.sheet = function (models, opts) {
    opts = opts || {};
    var render = opts.view === 'iso' ? Kit.renderIso : Kit.renderFlat;   // the game is 2D: flat is the default
    var frames = (models || []).map(function (m) { return render(m, opts); });
    var gap = opts.gap | 0, w = 0, h = 1;
    frames.forEach(function (f) { w += f.width + gap; h = Math.max(h, f.height); });
    var c = document.createElement('canvas');
    c.width = Math.max(1, w - gap); c.height = h; c.className = 'tk-px';
    var ctx = ctx2d(c), x = 0;
    frames.forEach(function (f) { ctx.drawImage(f, x, h - f.height); x += f.width + gap; });
    c.tkFrames = frames;
    return c;
  };

  /** Play canvases as an animation in a canvas (or in a new canvas inside a host
   *  element). loop = false stops on the last frame. Returns { stop(), canvas }. */
  Kit.player = function (canvasOrHost, frames, fps, loop) {
    var canvas = canvasOrHost;
    if (!canvas || String(canvas.tagName).toLowerCase() !== 'canvas') {
      canvas = document.createElement('canvas');
      if (canvasOrHost && canvasOrHost.appendChild) canvasOrHost.appendChild(canvas);
    }
    canvas.classList.add('tk-px');
    frames = (frames || []).filter(Boolean);
    var w = 1, h = 1, i = 0, timer = null, seen = false;
    frames.forEach(function (f) { w = Math.max(w, f.width); h = Math.max(h, f.height); });
    canvas.width = w; canvas.height = h;
    var ctx = ctx2d(canvas);
    function draw() {
      ctx.clearRect(0, 0, w, h);
      if (frames[i]) ctx.drawImage(frames[i], Math.floor((w - frames[i].width) / 2), h - frames[i].height);
    }
    function stop() { if (timer !== null) { clearInterval(timer); timer = null; } }
    draw();
    if (frames.length > 1) {
      timer = setInterval(function () {
        if (canvas.isConnected) seen = true; else if (seen) return stop();  // page was rebuilt
        if (i + 1 >= frames.length && loop === false) return stop();
        i = (i + 1) % frames.length;
        draw();
      }, 1000 / Math.max(1, fps || 8));
    }
    return { stop: stop, canvas: canvas };
  };

  Kit.downloadPNG = function (canvas, filename) {
    var name = filename || 'asset.png';
    function save(url) {
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    }
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        var url = URL.createObjectURL(blob);
        save(url);
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      }, 'image/png');
    } else save(canvas.toDataURL('image/png'));
  };

  // -------------------------------------------------------------------- page
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function setBackground(mode) {
    document.body.classList.toggle('tk-light', mode === 'light');
    store(KEY_BG, mode);
    var btns = document.querySelectorAll('[data-tk-bg]');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('tk-on', btns[i].getAttribute('data-tk-bg') === mode);
  }

  /** Keycap-style button. */
  Kit.button = function (label, onClick) {
    var b = el('button', 'tk-key', label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };

  /** Build header, nav, palette switch and background toggle; returns <main>.
   *  opts: { title, subtitle, current } — current is the page name, e.g. 'enemies'. */
  Kit.page = function (opts) {
    opts = opts || {};
    var old = document.querySelectorAll('.tk-header, .tk-main, .tk-footer');
    for (var i = 0; i < old.length; i++) old[i].remove();
    document.body.classList.add('tk-body');
    document.title = 'The Art of Tenure — Asset preview' + (opts.title ? ' · ' + opts.title : '');

    var header = el('header', 'tk-header');
    var brand = el('a', 'tk-brand');
    brand.href = 'index.html';
    brand.appendChild(el('span', 'tk-mark'));
    brand.appendChild(el('span', 'tk-title', 'The Art of Tenure'));
    brand.appendChild(el('span', 'tk-sub', 'Asset preview'));
    header.appendChild(brand);

    var nav = el('nav', 'tk-nav');
    PAGES.forEach(function (name) {
      var a = el('a', 'tk-navlink' + (name === opts.current ? ' tk-on' : ''), name);
      a.href = name + '.html';
      nav.appendChild(a);
    });
    header.appendChild(nav);

    var tools = el('div', 'tk-tools');
    tools.appendChild(el('span', 'tk-label', 'palette'));
    Object.keys(SETS).forEach(function (name) {
      var b = Kit.button(SET_LABELS[name] || name, function () { Kit.setPalette(name); });
      b.setAttribute('data-tk-set', name);
      tools.appendChild(b);
    });
    tools.appendChild(el('span', 'tk-label', 'background'));
    ['dark', 'light'].forEach(function (mode) {
      var b = Kit.button(mode, function () { setBackground(mode); });
      b.setAttribute('data-tk-bg', mode);
      tools.appendChild(b);
    });
    header.appendChild(tools);
    document.body.appendChild(header);

    var main = el('main', 'tk-main');
    if (opts.title || opts.subtitle) {
      var head = el('div', 'tk-pagehead');
      if (opts.title) head.appendChild(el('h1', 'tk-h1', opts.title));
      if (opts.subtitle) head.appendChild(el('p', 'tk-intro', opts.subtitle));
      main.appendChild(head);
    }
    document.body.appendChild(main);
    document.body.appendChild(el('footer', 'tk-footer', 'The Art of Tenure · asset preview · local draft, not the final look'));
    applyCssVars();
    setBackground(store(KEY_BG) === 'light' ? 'light' : 'dark');
    return main;
  };

  /** A titled section with a responsive card grid. Returns the <section>. */
  Kit.section = function (main, title, intro) {
    var s = el('section', 'tk-section');
    if (title) {
      s.appendChild(el('h2', 'tk-h2', title));
      s.id = 'tk-' + String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }
    if (intro) s.appendChild(el('p', 'tk-intro', intro));
    s.appendChild(el('div', 'tk-grid'));
    (main || document.body).appendChild(s);
    return s;
  };

  /** A framed card in a section's grid. Returns { el, body }. */
  Kit.card = function (section, opts) {
    opts = opts || {};
    var card = el('article', 'tk-card');
    if (opts.title) card.appendChild(el('h3', 'tk-h3', opts.title));
    if (opts.record) card.appendChild(el('code', 'tk-record', opts.record));
    var body = el('div', 'tk-cardbody');
    card.appendChild(body);
    if (opts.note) card.appendChild(el('p', 'tk-note', opts.note));
    var grid = section && section.querySelector ? (section.querySelector('.tk-grid') || section) : document.body;
    grid.appendChild(card);
    return { el: card, body: body };
  };

  /** A canvas (or any element) with a caption, on the floor-coloured stage. */
  Kit.figure = function (parent, node, caption) {
    var f = el('figure', 'tk-fig');
    var stage = el('div', 'tk-stage');
    stage.appendChild(node);
    f.appendChild(stage);
    if (caption) f.appendChild(el('figcaption', 'tk-cap', caption));
    if (parent) parent.appendChild(f);
    return f;
  };

  /** anim option of showAsset -> [{ label, frames (models), fps, loop }] */
  function normaliseAnims(anim, fps) {
    if (!anim) return [];
    var list = Array.isArray(anim) && anim.length && anim[0] && anim[0].frames ? anim : [anim];
    return list.map(function (a) {
      if (Array.isArray(a)) return { label: 'anim', frames: a, fps: fps || 8, loop: true };
      return { label: a.id || a.name || 'anim', frames: a.frames || [], fps: a.fps || fps || 8, loop: a.loop !== false };
    }).filter(function (a) { return a.frames.length; });
  }

  /** Standard asset card in the game's 2D view: flat x4, flat x1 (game scale), optional
   *  animation(s), the four facings (down, up, left, right) and PNG downloads. opts: { title, record, note, anim, fps, facings = true }.
   *  anim: a list of frame models, an animation object, or a list of animation objects.
   *  The card re-renders itself when the palette changes. Returns { el, body, rebuild }. */
  Kit.showAsset = function (section, model, opts) {
    opts = opts || {};
    var card = Kit.card(section, {
      title: opts.title || model.name || model.id,
      record: opts.record !== undefined ? opts.record : model.record,
      note: opts.note
    });
    var players = [];
    function rebuild() {
      players.forEach(function (pl) { pl.stop(); });
      players = [];
      handle.set = Kit.paletteSet;
      card.body.textContent = '';
      var row = el('div', 'tk-row');
      card.body.appendChild(row);
      var flat1 = Kit.renderFlat(model, { scale: 1 });
      Kit.figure(row, Kit.renderFlat(model, { scale: 4 }), '×4');
      Kit.figure(row, flat1, '×1 game scale');
      var keys = el('div', 'tk-keys');
      keys.appendChild(Kit.button('PNG', function () { Kit.downloadPNG(flat1, model.id + '.png'); }));
      normaliseAnims(opts.anim, opts.fps).forEach(function (a) {
        var hold = a.loop ? 0 : Math.max(1, Math.round(a.fps * 0.8));   // one-shots pause, then replay
        var frames = a.frames.map(function (m) { return Kit.renderFlat(m, { scale: 4 }); });
        for (var i = 0; i < hold; i++) frames.push(frames[frames.length - 1]);
        var pl = Kit.player(null, frames, a.fps, true);
        players.push(pl);
        Kit.figure(row, pl.canvas, a.label + ' · ' + a.frames.length + ' f @ ' + a.fps + ' fps' + (a.loop ? '' : ' · once'));
        keys.appendChild(Kit.button('PNG ' + a.label, function () {
          Kit.downloadPNG(Kit.sheet(a.frames, { scale: 1 }), (a.label === 'anim' ? model.id + '-anim' : a.label) + '-sheet.png');
        }));
      });
      if (opts.facings !== false) {
        var turns = [0, 2, 1, 3].map(function (q) { return Kit.rotate(model, q); });   // down, up, left, right
        Kit.figure(card.body, Kit.sheet(turns, { scale: 2, gap: 6 }), '×2 · facing down, up, left, right');
      }
      card.body.appendChild(keys);
    }
    var handle = { el: card.el, body: card.body, rebuild: rebuild };
    try { rebuild(); } catch (e) {
      card.body.appendChild(el('p', 'tk-note tk-error', 'Could not render "' + (model && model.id) + '": ' + e.message));
      if (global.console) console.error(e);
    }
    autoCards.push(handle);
    return handle;
  };

  if (hasDoc) {
    applyCssVars();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyCssVars);
  }
  global.TenureKit = Kit;
  if (typeof module !== 'undefined' && module.exports) module.exports = Kit;
})(typeof window !== 'undefined' ? window : globalThis);
