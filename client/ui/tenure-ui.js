/* Copied unchanged from design/assets-preview/data/ui.js (Game Design, Style ServerRoom) for issue #40.
   Edit the design source and copy again; the client uses TenureAssets.ui.paint.* and .font. */
/* UI assets for "The Art of Tenure": HUD, warnings, repair UI, controls, type.
   Registers TenureAssets.ui = { components, render, ... } — pixel-crisp canvas drawers in Style ServerRoom.
   Every component draws at game scale (1 art pixel = 1 px); render() scales by whole numbers.
   Colours are palette tokens of TenureKit; a fallback palette keeps the drawers usable without the kit. */
window.TenureAssets = window.TenureAssets || {};
(function () {
  'use strict';

  // ---------------------------------------------------------------- palette
  var FALLBACK = {
    page: '#1b1d1f', panel: '#222628', line: '#3d4a4c', ink: '#ece8df', muted: '#8fa3a3',
    floor: ['#2b3b3d', '#293739'], floorEdge: '#33474a', wall: ['#5d7173', '#465759', '#3b4a4c'],
    wallEdge: '#9fc9c9', cover: ['#6f7f7a', '#56635f', '#48524f'], faculty: '#e8913a', cream: '#f2dcb0',
    skin: '#e9c49a', machine: '#4fd1d9', teal: '#2a9ca4', signal: '#f2b632', threat: '#e5484d'
  };
  // Colours the token table does not have, per palette set, kept close to the set.
  var EXTRA = {
    serverroom: { ok: '#6dbf6a', outline: '#0d1012', coat2: '#c9a46a', coat3: '#d98a4e' },   // coats: FEEDBACK (Ally 2 tan, Ally 3 orange)
    retro: { ok: '#00e436', outline: '#000000', coat2: '#ab5236', coat3: '#ffa300' }
  };

  function shade(hex, f) {
    if (window.TenureKit && typeof TenureKit.shade === 'function') return TenureKit.shade(hex, f);
    var n = parseInt(String(hex).slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    function c(v) { v = f <= 1 ? v * f : v + (255 - v) * (f - 1); return Math.max(0, Math.min(255, Math.round(v))); }
    return '#' + ((1 << 24) | (c(r) << 16) | (c(g) << 8) | c(b)).toString(16).slice(1);
  }

  /** The active palette, flattened: every token is one hex; arrays keep [0], extras added. */
  function pal() {
    var src = (window.TenureKit && TenureKit.palette) || FALLBACK;
    var set = (window.TenureKit && TenureKit.paletteSet) || 'serverroom';
    var p = {}, k;
    for (k in FALLBACK) {
      var v = src[k] != null ? src[k] : FALLBACK[k];
      p[k] = Array.isArray(v) ? v[0] : v;
      if (Array.isArray(v)) p[k + 'All'] = v;
    }
    var ex = EXTRA[set] || EXTRA.serverroom;
    for (k in ex) p[k] = src[k] != null ? src[k] : ex[k];
    p.deep = shade(p.page, 0.7);      // bar troughs, inner wells
    p.lineHi = shade(p.line, 1.35);   // keycap face edge
    return p;
  }

  // ---------------------------------------------------------------- bitmap fonts
  // 's': 3×5 (the name-tag font of PR #8, extended). 'm': 5×7 for HUD labels and numbers.
  function glyphs(table) {
    var out = {};
    for (var ch in table) out[ch] = table[ch].split('/');
    return out;
  }
  var FONT_S = glyphs({
    A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##', D: '##./#.#/#.#/#.#/##.',
    E: '###/#../##./#../###', F: '###/#../##./#../#..', G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#',
    I: '###/.#./.#./.#./###', J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
    M: '#...#/##.##/#.#.#/#...#/#...#', N: '#..#/##.#/#.##/#..#/#..#', O: '.#./#.#/#.#/#.#/.#.', P: '##./#.#/##./#../#..',
    Q: '.#./#.#/#.#/##./.##', R: '##./#.#/##./#.#/#.#', S: '.##/#../.#./..#/##.', T: '###/.#./.#./.#./.#.',
    U: '#.#/#.#/#.#/#.#/###', V: '#.#/#.#/#.#/#.#/.#.', W: '#...#/#...#/#.#.#/##.##/#...#', X: '#.#/#.#/.#./#.#/#.#',
    Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###',
    0: '###/#.#/#.#/#.#/###', 1: '.#./##./.#./.#./###', 2: '##./..#/.#./#../###', 3: '##./..#/.#./..#/##.',
    4: '#.#/#.#/###/..#/..#', 5: '###/#../##./..#/##.', 6: '.##/#../###/#.#/###', 7: '###/..#/.#./.#./.#.',
    8: '###/#.#/###/#.#/###', 9: '###/#.#/###/..#/##.',
    ' ': '.../.../.../.../...', '.': '././././#', '-': '.../.../###/.../...',
    '_': '.../.../.../.../###', '!': '#/#/#/./#', '?': '##./..#/.#./.../.#.', ':': './#/./#/.',
    '/': '..#/..#/.#./#../#..', '+': '.../.#./###/.#./...', '%': '#.#/..#/.#./#../#.#', "'": '#/#/././.',
    ',': './././#/#', '(': '.#/#./#./#./.#', ')': '#./.#/.#/.#/#.', '·': '././#/./.',
    '>': '#../.#./..#/.#./#..', '<': '..#/.#./#../.#./..#', '=': '.../###/.../###/...', '#': '#.#/###/#.#/###/#.#'
  });

  var FONT_M = glyphs({
    A: '.###./#...#/#...#/#####/#...#/#...#/#...#', B: '####./#...#/#...#/####./#...#/#...#/####.',
    C: '.###./#...#/#..../#..../#..../#...#/.###.', D: '####./#...#/#...#/#...#/#...#/#...#/####.',
    E: '#####/#..../#..../####./#..../#..../#####', F: '#####/#..../#..../####./#..../#..../#....',
    G: '.###./#...#/#..../#.###/#...#/#...#/.####', H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
    I: '###/.#./.#./.#./.#./.#./###', J: '..###/...#./...#./...#./...#./#..#./.##..',
    K: '#...#/#..#./#.#../##.../#.#../#..#./#...#', L: '#..../#..../#..../#..../#..../#..../#####',
    M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#', N: '#...#/#...#/##..#/#.#.#/#..##/#...#/#...#',
    O: '.###./#...#/#...#/#...#/#...#/#...#/.###.', P: '####./#...#/#...#/####./#..../#..../#....',
    Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#', R: '####./#...#/#...#/####./#.#../#..#./#...#',
    S: '.####/#..../#..../.###./....#/....#/####.', T: '#####/..#../..#../..#../..#../..#../..#..',
    U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.', V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
    W: '#...#/#...#/#...#/#.#.#/#.#.#/#.#.#/.#.#.', X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
    Y: '#...#/#...#/.#.#./..#../..#../..#../..#..', Z: '#####/....#/...#./..#../.#.../#..../#####',
    0: '.###./#...#/#..##/#.#.#/##..#/#...#/.###.', 1: '..#../.##../..#../..#../..#../..#../.###.',
    2: '.###./#...#/....#/...#./..#../.#.../#####', 3: '#####/...#./..#../...#./....#/#...#/.###.',
    4: '...#./..##./.#.#./#..#./#####/...#./...#.', 5: '#####/#..../####./....#/....#/#...#/.###.',
    6: '..##./.#.../#..../####./#...#/#...#/.###.', 7: '#####/....#/...#./..#../.#.../.#.../.#...',
    8: '.###./#...#/#...#/.###./#...#/#...#/.###.', 9: '.###./#...#/#...#/.####/....#/...#./.##..',
    ' ': '.../.../.../.../.../.../...', '-': '..../..../..../####/..../..../....',
    '+': '...../..#../..#../#####/..#../..#../.....', '/': '....#/....#/...#./..#../.#.../#..../#....',
    '%': '##..#/##..#/...#./..#../.#.../#..##/#..##', '(': '..#/.#./#../#../#../.#./..#', ')': '#../.#./..#/..#/..#/.#./#..',
    '?': '.###./#...#/....#/...#./..#../...../..#..', '>': '#.../.#../..#./...#/..#./.#../#...',
    '<': '...#/..#./.#../#.../.#../..#./...#', '=': '..../..../####/..../####/..../....',
    '↑': '..#../.###./#.#.#/..#../..#../..#../..#..', '↓': '..#../..#../..#../..#../#.#.#/.###./..#..',
    '←': '...../..#../.#.../#####/.#.../..#../.....', '→': '...../..#../...#./#####/...#./..#../.....',
    '.': '././././././#', ':': './#/./././#/.', '!': '#/#/#/#/#/./#', "'": '#/#/././././.',
    ',': '../../../../../.#/#.', '·': './././#/././.'
  });

  var FONTS = { s: { g: FONT_S, h: 5 }, m: { g: FONT_M, h: 7 } };

  function clean(text) {
    return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'SS')
      .replace(/[−–—]/g, '-').replace(/×/g, 'X').toUpperCase();
  }
  function glyphOf(f, ch) { return f.g[ch] || f.g['?']; }

  /** Width in pixels of text in font 's' or 'm' at scale 1. */
  function measure(text, font) {
    var f = FONTS[font || 'm'], s = clean(text), w = 0;
    for (var i = 0; i < s.length; i++) w += glyphOf(f, s[i])[0].length + 1;
    return Math.max(0, w - 1);
  }

  /**
   * Draw bitmap text. opts: { font: 's'|'m', scale: int, align: 'left'|'center'|'right', outline: colour|null }.
   * (x, y) is the top-left corner (or top-centre / top-right by align). Returns the width drawn.
   */
  function text(ctx, str, x, y, colour, opts) {
    opts = opts || {};
    var f = FONTS[opts.font || 'm'], sc = opts.scale || 1, s = clean(str);
    var w = measure(s, opts.font || 'm') * sc;
    var left = Math.round(opts.align === 'center' ? x - w / 2 : opts.align === 'right' ? x - w : x);
    function pass(dx, dy, fill) {
      ctx.fillStyle = fill;
      var cx = left;
      for (var i = 0; i < s.length; i++) {
        var g = glyphOf(f, s[i]);
        for (var r = 0; r < g.length; r++) {
          for (var c = 0; c < g[r].length; c++) {
            if (g[r][c] === '#') ctx.fillRect(cx + c * sc + dx, y + r * sc + dy, sc, sc);
          }
        }
        cx += (g[0].length + 1) * sc;
      }
    }
    if (opts.outline) [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) { pass(d[0] * sc, d[1] * sc, opts.outline); });
    pass(0, 0, colour);
    return w;
  }

  // ---------------------------------------------------------------- primitives
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
  /** Square box: optional fill, 1 px outline inside the bounds. */
  function box(ctx, x, y, w, h, fill, line) {
    if (fill) rect(ctx, x, y, w, h, fill);
    if (line) { rect(ctx, x, y, w, 1, line); rect(ctx, x, y + h - 1, w, 1, line); rect(ctx, x, y, 1, h, line); rect(ctx, x + w - 1, y, 1, h, line); }
  }
  /** Dotted 1 px outline (every other pixel) for empty places. */
  function dotted(ctx, x, y, w, h, c) {
    ctx.fillStyle = c;
    for (var i = 0; i < w; i += 2) { ctx.fillRect(x + i, y, 1, 1); ctx.fillRect(x + i, y + h - 1, 1, 1); }
    for (var j = 0; j < h; j += 2) { ctx.fillRect(x, y + j, 1, 1); ctx.fillRect(x + w - 1, y + j, 1, 1); }
  }
  /** Diagonal hazard stripes in a rect; offset shifts them (animate with t). */
  function stripes(ctx, x, y, w, h, a, b, offset, period) {
    period = period || 6; offset = Math.floor(offset || 0);
    for (var j = 0; j < h; j++) {
      for (var i = 0; i < w; i++) {
        var k = ((i + j + offset) % period + period) % period;
        ctx.fillStyle = k < period / 2 ? a : b;
        ctx.fillRect(x + i, y + j, 1, 1);
      }
    }
  }
  /** Draw a pixel picture: rows of chars, map char → colour; '.' and ' ' are empty. */
  function pic(ctx, rows, x, y, map, sc) {
    sc = sc || 1;
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < rows[r].length; c++) {
        var col = map[rows[r][c]];
        if (col) { ctx.fillStyle = col; ctx.fillRect(x + c * sc, y + r * sc, sc, sc); }
      }
    }
  }
  /** Shaded horizontal bar fill: top row lighter, bottom row darker. */
  function barFill(ctx, x, y, w, h, c) {
    if (w <= 0) return;
    rect(ctx, x, y, w, h, c);
    rect(ctx, x, y, w, 1, shade(c, 1.3));
    if (h > 2) rect(ctx, x, y + h - 1, w, 1, shade(c, 0.78));
  }
  function blink(t, hz) { return Math.floor(t * hz * 2) % 2 === 0; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(v) { v = clamp01(v); return 1 - (1 - v) * (1 - v); }

  function ringPx(ctx, cx, cy, r, c) {             // midpoint circle, 1 px
    ctx.fillStyle = c;
    var x = r, y = 0, err = 1 - r;
    while (x >= y) {
      [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]].forEach(function (q) { ctx.fillRect(cx + q[0], cy + q[1], 1, 1); });
      y++;
      if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; }
    }
  }
  function tok(P, spec) { var m = /^(\w+)\*([\d.]+)$/.exec(spec); return m ? shade(P[m[1]], +m[2]) : P[spec] || spec; }
  function rnd(seed) { var x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); }

  // ---------------------------------------------------------------- registry
  // Each component: { name, record, note, w, h, states: { id: { label, anim } }, draw(ctx, state, t, P) }.
  // Every drawer is parametric (paint* functions below); the demo states only choose values.
  var components = {};
  function def(id, spec) { spec.id = id; components[id] = spec; return spec; }

  // ================================================================ 1. HUD

  /** A bar with hit flash and a trail of the lost part (HIT-FEEDBACK). */
  function healthBar(ctx, P, x, y, w, h, frac, opts) {
    opts = opts || {};
    var fill = opts.fill || P.faculty;
    box(ctx, x, y, w, h, P.deep, opts.frame || P.line);
    var iw = w - 2, ih = h - 2, fw = Math.round(iw * clamp01(frac));
    if (opts.trail != null && opts.trail > frac) rect(ctx, x + 1, y + 1, Math.round(iw * clamp01(opts.trail)), ih, opts.trailColour || P.cream);
    barFill(ctx, x + 1, y + 1, fw, ih, opts.flash ? P.ink : fill);
    if (opts.seg) for (var sx = opts.seg; sx < iw; sx += opts.seg) rect(ctx, x + 1 + sx, y + 1, 1, ih, P.deep);
  }
  /** Hit timeline for demos: before → after at hitAt, flash 0.12 s, trail drains after 0.3 s. */
  function hitTimeline(t, loop, hitAt, before, after) {
    var u = t % loop;
    if (u < hitAt) return { v: before, trail: null, flash: false };
    var since = u - hitAt;
    return { v: after, trail: before - (before - after) * clamp01((since - 0.3) / 0.45), flash: since < 0.12 };
  }

  // --- health (120 × 17)
  function paintHealth(ctx, P, v, t) {
    var max = v.max || 100, hp = Math.max(0, v.hp), low = hp / max <= 0.25;
    var frame = v.flash ? P.ink : low && blink(t, 1.5) ? P.threat : P.line;
    box(ctx, 0, 0, 120, 17, P.panel, P.line);
    text(ctx, 'HEALTH', 4, 6, P.muted, { font: 's' });
    healthBar(ctx, P, 30, 4, 62, 9, hp / max, { trail: v.trail != null ? v.trail / max : null, flash: v.flash, seg: 6, frame: frame });
    text(ctx, String(Math.round(hp)), 116, 5, low ? P.threat : P.ink, { align: 'right' });
  }
  def('hud-health', {
    name: 'Health bar', w: 120, h: 17,
    record: 'tenure.gameplay#Requirement:HUD · #HIT-FEEDBACK · Record:Tuning[playerMaxHealth]',
    note: 'Player health out of 100, warm like the player, ten segments for reading at a glance. A Hit flashes the bar and leaves a cream trail of the lost part (HIT-FEEDBACK). Alarm state at 25 or less: the frame blinks red and the number turns red (THREAT-RED: alarms).',
    states: { full: { label: 'full 100' }, hit: { label: 'taking a hit −15', anim: true }, low: { label: 'low 20 (alarm)', anim: true } },
    draw: function (ctx, st, t, P) {
      if (st === 'hit') { var h = hitTimeline(t, 2.2, 0.5, 70, 55); paintHealth(ctx, P, { hp: h.v, trail: h.trail, flash: h.flash }, t); }
      else paintHealth(ctx, P, { hp: st === 'low' ? 20 : 100 }, t);
    }
  });

  // --- weapon places (76 × 35)
  var WEAPON_NAMES = { 'red-pen': 'RED PEN', 'chalk-shotgun': 'CHALK', 'citation-gun': 'CITATION' };
  // Placeholder HUD icons (16 × 12), guns first (FEEDBACK): k outline, c cream, f faculty, t ink, m muted, w wood.
  var ICONS = {
    'red-pen': ['................', '................', '..kkkkkkkkkkkk..', '.kccccccccccffk.', '.kccccccccccfftk', '.kkkkkkkkkkkkkk.',
      '..kmmmkk.k......', '..kmmmk.kk......', '.kmmmk..........', '.kmmmk..........', '.kkkk...........', '................'],
    'chalk-shotgun': ['................', '................', '................', '.........kkkkkkk', 'kkk..kkkkmmmmmmk', 'kwwkkcccckkkkkkk',
      'kwwwkcccckwwwwk.', 'kwwkkkkkkkkkkkk.', 'kkk..k.k........', '.....kk.........', '................', '................'],
    'citation-gun': ['................', '................', '..kkkkkkkkkkk...', '.kmmmmmmmmmmmkkk', 'kkmttttttttmmmmk', '.kmmmmmmmmmmmkkk',
      '..kkkmkkkckkk...', '....kmk.kck.....', '....kmk.kck.....', '....kkk.kck.....', '........kkk.....', '................']
  };
  var iconCache = {};
  function weaponIconFromKit(id) {
    var W = window.TenureAssets && TenureAssets.weapons, K = window.TenureKit;
    if (!W || !K) return null;
    try {
      var spr = W.sprites && (W.sprites[id + '-icon'] || W.sprites[id + '-hud']);
      if (spr && spr.getContext) return spr;
      var m = W.models && (W.models[id + '-icon'] || W.models[id + '-hud']);
      var r = K.renderFlat || K.renderIso;                  // the game is 2D: flat first
      if (!m || typeof r !== 'function') return null;
      var key = id + '|' + (K.paletteSet || '');
      if (!iconCache[key]) iconCache[key] = r.call(K, m, { scale: 1, outline: true, shadow: false });
      return iconCache[key];
    } catch (e) { return null; }
  }
  function weaponIcon(ctx, P, id, cx, cy, dim) {
    var c = weaponIconFromKit(id);
    if (c && c.width) {
      var s = c.width <= 28 && c.height <= 20 ? 1 : 0.5;
      ctx.globalAlpha = dim ? 0.55 : 1;
      ctx.drawImage(c, Math.round(cx - c.width * s / 2), Math.round(cy - c.height * s / 2), Math.round(c.width * s), Math.round(c.height * s));
      ctx.globalAlpha = 1;
      return;
    }
    var f = dim ? 0.6 : 1;
    pic(ctx, ICONS[id] || ICONS['red-pen'], Math.round(cx - 8), Math.round(cy - 6), {
      k: P.outline, c: shade(P.cream, f), f: shade(P.faculty, f), t: shade(P.ink, f), m: shade(P.muted, f), w: shade(P.faculty, 0.6 * f)
    });
  }
  /** One weapon place at (x, y), 32 × 26 plus its name. slot: { id, name, state: held | stowed | jammed } or null. */
  function weaponSlot(ctx, P, x, y, slot, t) {
    var w = 32, h = 26;
    if (!slot) {
      rect(ctx, x, y, w, h, P.panel); dotted(ctx, x, y, w, h, P.line);
      text(ctx, 'EMPTY', x + w / 2, y + 11, shade(P.muted, 0.8), { font: 's', align: 'center' });
      return;
    }
    var held = slot.state === 'held' || slot.state === 'jammed';
    box(ctx, x, y, w, h, held ? shade(P.panel, 1.15) : P.panel, held ? P.signal : P.line);
    weaponIcon(ctx, P, slot.id, x + w / 2, y + 12, slot.state !== 'held');
    if (slot.state === 'jammed') {
      stripes(ctx, x + 1, y + h - 6, w - 2, 5, P.signal, P.outline, -Math.floor(t * 10), 6);
      box(ctx, x + 6, y + 6, 20, 9, P.outline, null);
      text(ctx, 'JAM', x + w / 2, y + 8, blink(t, 2) ? P.signal : shade(P.signal, 0.7), { font: 's', align: 'center' });
    }
    if (held) rect(ctx, x + 10, y + h, 12, 2, P.signal);
    text(ctx, slot.name || WEAPON_NAMES[slot.id] || slot.id, x + w / 2, y + h + 4, held ? P.ink : P.muted, { font: 's', align: 'center' });
  }
  function paintWeapons(ctx, P, v, t) {
    var a = v.slots[0] || null, b = v.slots[1] || null;
    var jam = (a && a.state === 'jammed') || (b && b.state === 'jammed');
    weaponSlot(ctx, P, 0, 0, a, t); weaponSlot(ctx, P, 44, 0, b, t);
    keycap(ctx, P, 34, 8, 'Q', { font: 's', state: jam || !b ? 'off' : 'normal', w: 8, h: 9 });
  }
  def('hud-weapons', {
    name: 'Weapon places', w: 76, h: 35,
    record: 'tenure.gameplay#Requirement:HUD · #WEAPON-CHOICE · #WEAPON-JAM · #JAM-NO-SWAP · Record:Weapon',
    note: 'Two places; the held weapon has the amber frame and the marker under it, the other is dimmed; Q between them switches. Alarm state jammed: amber hazard stripes crawl along the held place, JAM blinks and Q is greyed (JAM-NO-SWAP). Icons are gun-shaped placeholders until data/weapons.js has a HUD icon (sprite or model “<id>-icon”), then that is used.',
    states: { start: { label: 'start: red pen, empty' }, both: { label: 'red pen held, chalk stowed' }, switched: { label: 'after Q: chalk held' }, jammed: { label: 'held weapon jammed (alarm)', anim: true } },
    draw: function (ctx, st, t, P) {
      var pen = { id: 'red-pen', state: st === 'jammed' ? 'jammed' : st === 'switched' ? 'stowed' : 'held' };
      var chalk = st === 'start' ? null : { id: 'chalk-shotgun', state: st === 'switched' ? 'held' : 'stowed' };
      paintWeapons(ctx, P, { slots: [pen, chalk] }, t);
    }
  });

  // --- tenure committee clock (96 × 27)
  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function parseTime(v) {
    if (typeof v === 'number') return v;
    var m = /^(\d+):(\d{1,2})$/.exec(String(v || '').trim());
    return m ? +m[1] * 60 + +m[2] : 0;
  }
  var GAVEL = ['kkkkkkkkk', 'kcccmccck', 'kcccmccck', 'kkkkkkkkk', '...kmk...', '...kmk...', '...kmk...', '.kkkkkkk.', 'kmmmmmmmk', 'kkkkkkkkk'];
  /** v: { remain (s), penalty: bool, flash: bool }. Last minute (≤ 60 s) is the alarm state. */
  function paintClock(ctx, P, v, t) {
    var last = v.remain <= 60, label = 'TENURE DECISION IN', labelCol = P.muted, digitCol = P.signal, frame = P.line, colonOn = true;
    if (last) { label = 'LAST MINUTE'; labelCol = P.threat; digitCol = P.threat; colonOn = blink(t, 1); frame = blink(t, 1) ? P.threat : P.line; }
    if (v.penalty) { label = '+60 S PENALTY'; labelCol = P.signal; frame = P.signal; }
    if (v.flash) digitCol = P.ink;
    box(ctx, 0, 0, 96, 27, P.panel, frame);
    text(ctx, label, 4, 4, labelCol, { font: 's' });
    pic(ctx, GAVEL, 6, 12, { k: P.outline, c: P.cream, m: P.muted });
    var str = fmtTime(v.remain), x = 42;
    for (var i = 0; i < 5; i++) {
      if (i === 2) { if (colonOn) text(ctx, ':', x, 10, digitCol, { scale: 2 }); x += 4; continue; }
      text(ctx, str[i], x, 10, digitCol, { scale: 2 }); x += 12;
    }
  }
  def('hud-clock', {
    name: 'Tenure committee clock', w: 96, h: 27,
    record: 'tenure.gameplay#Requirement:ROUND-TIME · #HUD · #IMPOSTOR-EXPOSE · Record:Tuning[timeLimitSeconds, wrongAccusationSeconds]',
    note: 'Remaining time until the tenure committee decides (600 s limit); time is amber (CONCEPT). Alarm state in the last minute: red digits, blinking colon and frame (THREAT-RED: alarms). A wrong accusation adds 60 s to the round time: the label flips to “+60 S PENALTY”, the digits flash and the countdown jumps down by a minute.',
    states: { normal: { label: 'normal', anim: true }, penalty: { label: '+60 s penalty pop', anim: true }, last: { label: 'last minute (alarm)', anim: true } },
    draw: function (ctx, st, t, P) {
      if (st === 'last') return paintClock(ctx, P, { remain: 47 - (t % 10) }, t);
      if (st === 'penalty') {
        var u = t % 4, at = 1.0;
        return paintClock(ctx, P, { remain: 310 - u - (u >= at ? 60 : 0), penalty: u >= at && u < at + 1.6, flash: u >= at && u < at + 0.15 }, t);
      }
      paintClock(ctx, P, { remain: 462 - (t % 10) }, t);
    }
  });

  // --- rooms cleared (88 × 17)
  function paintRooms(ctx, P, v, t) {
    var cleared = v.cleared || 0, locked = !!v.locked;
    box(ctx, 0, 0, 92, 17, P.panel, locked ? P.signal : P.line);
    text(ctx, 'ROOMS', 4, 6, P.muted, { font: 's' });
    for (var i = 0; i < 5; i++) {
      var x = 29 + i * 8, y = 5, last = i === 4, edge = last ? P.machine : P.line;
      if (i < cleared) { rect(ctx, x, y, 6, 7, P.signal); rect(ctx, x, y, 6, 1, shade(P.signal, 1.3)); }
      else if (i === cleared && locked) stripes(ctx, x, y, 6, 7, P.signal, P.outline, -Math.floor(t * 8), 4);
      else if (i === cleared) { box(ctx, x, y, 6, 7, P.deep, last ? P.machine : P.signal); if (blink(t, 1)) rect(ctx, x + 2, y + 2, 2, 3, last ? P.machine : P.signal); }
      else box(ctx, x, y, 6, 7, P.deep, edge);
    }
    text(ctx, cleared + '/5', 88, 5, P.ink, { align: 'right' });
  }
  def('hud-rooms', {
    name: 'Rooms cleared', w: 92, h: 17,
    record: 'tenure.gameplay#Requirement:HUD · #ROOM-ORDER · #ROOM-LOCK · Record:RoomPlan',
    note: 'Rooms cleared out of the five rooms of Record RoomPlan. Cleared rooms are amber like an open door light; the current room blinks; the fifth pip has the cold machine frame of the Server room. Alarm state: while exit-lock holds, the current pip carries hazard stripes and the frame turns amber (lasting state = signal, CONCEPT).',
    states: { r1: { label: 'room 1: 0 / 5', anim: true }, r3: { label: 'room 3: 2 / 5', anim: true }, locked: { label: 'exit locked (alarm)', anim: true }, final: { label: 'final room: 4 / 5', anim: true } },
    draw: function (ctx, st, t, P) { paintRooms(ctx, P, { cleared: st === 'r1' ? 0 : st === 'final' ? 4 : 2, locked: st === 'locked' }, t); }
  });

  // --- Server health (190 × 17)
  function paintServer(ctx, P, v, t) {
    var max = v.max || 1500, hp = Math.max(0, v.hp), half = hp <= max / 2;
    box(ctx, 0, 0, 190, 17, P.panel, half && v.called && blink(t, 1) ? P.signal : P.line);
    text(ctx, 'SERVER', 4, 6, P.muted, { font: 's' });
    healthBar(ctx, P, 32, 4, 126, 9, hp / max, { fill: P.machine, trail: v.trail != null ? v.trail / max : null, flash: v.flash, trailColour: shade(P.machine, 1.6), frame: v.flash ? P.ink : P.line });
    rect(ctx, 95, 2, 1, 2, P.signal); rect(ctx, 95, 13, 1, 2, P.signal);
    text(ctx, String(Math.round(hp)), 186, 5, P.ink, { align: 'right' });
  }
  def('hud-server', {
    name: 'Server health', w: 190, h: 17,
    record: 'tenure.gameplay#Requirement:SERVER-LAST · #HUD · Record:Tuning[serverMaxHealth]',
    note: 'Shown only in the final room. Cold machine cyan like the Server. The amber tick at half health marks when it calls two drones; alarm state: once called, the frame blinks amber. A Hit flashes the bar and leaves a pale trail.',
    states: { full: { label: 'full 1500' }, hit: { label: 'taking hits', anim: true }, half: { label: 'half: drones called (alarm)', anim: true } },
    draw: function (ctx, st, t, P) {
      if (st === 'hit') {
        var u = t % 1.8, step = Math.floor(u / 0.6), since = u - step * 0.6, hp = 1180 - 40 * step - (since > 0.2 ? 40 : 0);
        return paintServer(ctx, P, { hp: hp, flash: since > 0.2 && since < 0.3, trail: since > 0.2 ? hp + 40 - 40 * clamp01((since - 0.35) / 0.2) : null }, t);
      }
      paintServer(ctx, P, { hp: st === 'half' ? 750 : 1500, called: st === 'half' }, t);
    }
  });

  // --- Allies (52 px per card)
  // Allies (FEEDBACK, team decision): labelled Ally 1–3, same body, coat colour plus one subject prop each.
  // h hair, s skin, e eyes, m mouth, c coat, d coat fold, w white (lab-coat collar), b books, g laptop.
  var FACE_TOP = ['...hhhh...', '..hhhhhh..', '..hssssh..', '..sesses..', '..ssssss..', '...smss...', '....ss....'];
  var ALLIES = [
    { id: 'ally-1', name: 'ALLY 1', coat: 'cream', prop: 'lab coat', face: FACE_TOP.concat(['..cwccwc..', '.ccdccdcc.', '.ccdccdcc.']) },
    { id: 'ally-2', name: 'ALLY 2', coat: 'coat2', prop: 'cardigan, books', face: FACE_TOP.concat(['..cccccc..', '.cdcccbbb.', '.cdcccbbb.']) },
    { id: 'ally-3', name: 'ALLY 3', coat: 'coat3', prop: 'laptop', face: FACE_TOP.concat(['..cccccc..', '.ggggcccc.', '.ccdccdcc.']) }
  ];
  function allyMap(P, a) {
    var coat = tok(P, a.coat);
    return { h: shade(P.faculty, 0.45), s: P.skin, e: P.outline, m: shade(P.skin, 0.7), c: coat, d: shade(coat, 0.8), w: P.ink, b: shade(P.faculty, 0.7), g: P.muted };
  }
  /** Ally by index (0-based, as screens.html passes it), 'ally0'…'ally2', 'Ally 1'…'Ally 3', 'ally-1'…'ally-3' or the older archetype ids. */
  function allyOf(ref, i) {
    if (typeof ref === 'number') return ALLIES[ref] || ALLIES[i % 3];
    var r = String(ref || '').toLowerCase(), m;
    if ((m = /^ally\s+(\d)$/.exec(r))) return ALLIES[+m[1] - 1] || ALLIES[i % 3];
    if ((m = /^ally(\d)$/.exec(r))) return ALLIES[+m[1]] || ALLIES[i % 3];
    var legacy = ['postdoc', 'emeritus', 'adjunct'].filter(function (n) { return r.indexOf(n) >= 0; })[0];
    if (legacy) return ALLIES[['postdoc', 'emeritus', 'adjunct'].indexOf(legacy)];
    return ALLIES.filter(function (q) { return q.id === r; })[0] || ALLIES[i % 3];
  }
  function allyCard(ctx, P, x, y, a, hp, glitch, t) {
    box(ctx, x, y, 50, 16, P.panel, P.line);
    var map = allyMap(P, a);
    var ax = x + 3, ay = y + 3;
    if (glitch) {
      var g = Math.floor(t * 14), cy = {}; for (var kk in map) cy[kk] = P.machine;
      pic(ctx, a.face, ax + (rnd(g) < 0.5 ? -1 : 1), ay, cy);   // a cyan ghost: the colours of the machines
      for (var r = 0; r < a.face.length; r++) pic(ctx, [a.face[r]], ax + (rnd(g * 31 + r) < 0.35 ? (rnd(g + r) < 0.5 ? -2 : 2) : 0), ay + r, map);
    } else pic(ctx, a.face, ax, ay, map);
    var nm = a.name;
    if (glitch && blink(t, 3)) nm = nm.split('').map(function (c, i) { return rnd(Math.floor(t * 8) + i) < 0.3 ? '#' : c; }).join('');
    text(ctx, nm, x + 16, y + 3, glitch ? P.machine : P.ink, { font: 's' });
    healthBar(ctx, P, x + 16, y + 10, 31, 4, hp / 60, { frame: P.line });
  }
  /** v.list: [{ ally: index | id, hp, glitch }]. */
  function paintAllies(ctx, P, v, t) {
    v.list.forEach(function (it, i) {
      var a = allyOf(it.ally, i);
      allyCard(ctx, P, i * 52, 0, a, it.hp == null ? 60 : it.hp, !!it.glitch, t);
    });
  }
  def('hud-allies', {
    name: 'Ally status strip', w: 154, h: 16,
    record: 'tenure.gameplay#Requirement:HUD · #ALLIES · #IMPOSTOR-SABOTAGE · #FALSE-TELL · Record:Tuning[allyMaxHealth]',
    note: 'Health of every Ally that is not destroyed (60 max), warm like the faculty. Alarm state: a glitching colleague shows the same tell as its sprite (rows slip, a cyan ghost, the name flickers); genuine Allies glitch too (FALSE-TELL), so the strip never marks the Impostor. Labels Ally 1–3 with their coats (cream lab coat, tan cardigan with books, orange with laptop; team decision). A destroyed Ally leaves the strip.',
    states: { calm: { label: 'all calm' }, glitch: { label: 'one glitching (alarm)', anim: true }, two: { label: 'one accused (removed)' } },
    draw: function (ctx, st, t, P) {
      if (st === 'two') return paintAllies(ctx, P, { list: [{ ally: 0, hp: 60 }, { ally: 2, hp: 38 }] }, t);
      paintAllies(ctx, P, { list: [{ ally: 0, hp: 60 }, { ally: 1, hp: 42, glitch: st === 'glitch' && (t % 2.4) < 1.0 }, { ally: 2, hp: 60 }] }, t);
    }
  });

  // --- the composite: the HUD over a play field, as View GameScreen lays it out
  function floorDemo(ctx, P, w, h) {
    var fl = P.floorAll || [P.floor, P.floor];
    for (var j = 0; j < h; j += 32) for (var i = 0; i < w; i += 32) rect(ctx, i, j, 32, 32, fl[((i + j) / 32) % 2]);
    ctx.fillStyle = P.floorEdge;                       // flat view: 32 × 32 px tiles (FLAT-VIEW)
    for (var gx = 0; gx < w; gx += 32) ctx.fillRect(gx, 0, 1, h);
    for (var gy = 0; gy < h; gy += 32) ctx.fillRect(0, gy, w, 1);
  }
  def('hud-overlay', {
    name: 'HUD on the play field', w: 480, h: 270,
    record: 'tenure.gameplay#Requirement:HUD · View:GameScreen',
    note: 'All HUD parts together at game scale over a sample 2D floor (32 px tiles, 15 × 8.4 tiles shown): health and weapons top left, clock and rooms top right, Allies bottom left, a tell warning top centre. In the final room the Server bar takes the top centre. Panels stay at the edges so the fight stays visible.',
    states: { room: { label: 'room 3, a tell, jammed', anim: true }, final: { label: 'final room, last minute', anim: true } },
    draw: function (ctx, st, t, P) {
      floorDemo(ctx, P, 480, 270);
      var fin = st === 'final';
      drawInto(ctx, 'hud-health', fin ? 'hit' : 'full', t, 6, 6);
      drawInto(ctx, 'hud-weapons', fin ? 'both' : 'jammed', t, 6, 28);
      drawInto(ctx, 'hud-clock', fin ? 'last' : 'normal', t, 378, 6);
      drawInto(ctx, 'hud-rooms', fin ? 'final' : 'r3', t, 382, 37);
      drawInto(ctx, 'hud-allies', fin ? 'two' : 'glitch', t, 6, 248);
      if (fin) drawInto(ctx, 'hud-server', 'hit', t, 145, 6);
      else drawInto(ctx, 'warn-sabotage', 'back-shot', t, 140, 6);
    }
  });

  // ================================================================ 2. Warnings and accusation

  var WARN_ICONS = {
    jam: ['.........', '.xxxxxxx.', 'xxxxxxxxx', 'xxxx.....', '.xx..x.x.', '.xx...x..', '.xx..x.x.', '.........', '.........'],
    lock: ['...xxx...', '..x...x..', '..x...x..', '.xxxxxxx.', '.xxx.xxx.', '.xxx.xxx.', '.xxxx.xx.', '.xxxxxxx.', '.........'],
    back: ['....x....', '..xxxxx..', '.x..x..x.', '.x.....x.', 'xxxx.xxxx', '.x.....x.', '.x..x..x.', '..xxxxx..', '....x....'],
    info: ['....x....', '...xxx...', '...x.x...', '..xx.xx..', '..x...x..', '.xx.x.xx.', '.x.....x.', 'xxxx.xxxx', 'xxxxxxxxx']
  };
  var SABOTAGES = {
    'weapon-jam': { icon: 'jam', tell: 1.0, title: 'WEAPON JAM', sub: 'FIRMWARE UPDATE INCOMING', lastTitle: 'WEAPON JAMMED', lastSub: 'SPACE: REPAIR · Q AND E LOCKED', lasting: 3.0 },
    'exit-lock': { icon: 'lock', tell: 1.5, title: 'EXIT LOCK', sub: 'DOOR ACCESS UNDER REVIEW', lastTitle: 'EXIT LOCKED', lastSub: 'OPENS IN # S', lasting: 8.0 },
    'back-shot': { icon: 'back', tell: 1.5, title: 'BACK-SHOT', sub: 'SOMEONE AIMS AT YOUR BACK', lasting: 0 }
  };
  /** The tell warning: threat outline, no fill, pixel text (CONCEPT 3). frac = tell time left 0..1. */
  function tellBox(ctx, P, w, h, v, frac, t) {
    var c = blink(t, 4) || frac > 0.35 ? P.threat : shade(P.threat, 0.7);
    box(ctx, 0, 0, w, h, null, P.outline);           // dark rims keep the red line readable on any floor
    box(ctx, 2, 2, w - 4, h - 4, null, P.outline);
    box(ctx, 1, 1, w - 2, h - 2, null, c);
    pic(ctx, WARN_ICONS[v.icon] || WARN_ICONS.info, 7, v.sub ? 6 : Math.floor((h - 9) / 2), { x: c });
    text(ctx, v.title, 22, v.sub ? 4 : Math.floor((h - 7) / 2), c, { outline: P.outline });
    if (v.sub) text(ctx, v.sub, 22, 13, P.ink, { font: 's', outline: P.outline });
    if (frac != null) { rect(ctx, 4, h - 4, w - 8, 1, P.outline); rect(ctx, 4, h - 4, Math.round((w - 8) * clamp01(frac)), 1, c); }
  }
  /** A lasting sabotage state: signal with hazard stripes (CONCEPT 3). */
  function lastingBox(ctx, P, w, h, v, t) {
    box(ctx, 0, 0, w, h, P.panel, P.signal);
    stripes(ctx, 1, 1, 10, h - 2, P.signal, P.outline, -Math.floor(t * 10), 6);
    stripes(ctx, w - 11, 1, 10, h - 2, P.signal, P.outline, -Math.floor(t * 10), 6);
    rect(ctx, 11, 1, 1, h - 2, P.outline); rect(ctx, w - 12, 1, 1, h - 2, P.outline);
    pic(ctx, WARN_ICONS[v.icon] || WARN_ICONS.info, 16, v.sub ? 8 : Math.floor((h - 9) / 2), { x: P.signal });
    text(ctx, v.title, 30, v.sub ? 5 : Math.floor((h - 7) / 2), P.signal);
    if (v.sub) text(ctx, v.sub, 30, 15, P.ink, { font: 's' });
  }
  def('warn-sabotage', {
    name: 'Sabotage warnings', w: 200, h: 24, onFloor: true,
    record: 'tenure.gameplay#Requirement:IMPOSTOR-SABOTAGE · #THREAT-RED · #TELL-SOUND · Record:Sabotage[weapon-jam, exit-lock, back-shot]',
    note: 'The three first-playable sabotages. During the tell (1.0 / 1.5 / 1.5 s) a red outline box without fill and a draining tell bar; a damaging Hit on the Impostor in that time cancels the sabotage. Then the lasting state in amber with hazard stripes: jammed until repaired, exit locked for 8 s. Back-shot is instant: its result is the hit on the health bar. Drawn over the floor, top centre under the HUD row.',
    states: { 'weapon-jam': { label: 'weapon-jam: tell 1.0 s → jammed', anim: true }, 'exit-lock': { label: 'exit-lock: tell 1.5 s → locked 8 s', anim: true }, 'back-shot': { label: 'back-shot: tell 1.5 s → hit', anim: true } },
    draw: function (ctx, st, t, P) {
      var sab = SABOTAGES[st] || SABOTAGES['weapon-jam'];
      var u = t % (sab.tell + sab.lasting + 0.8);
      if (u < sab.tell) return tellBox(ctx, P, 200, 24, sab, 1 - u / sab.tell, t);
      var v = u - sab.tell;
      if (sab.lasting && v < sab.lasting) lastingBox(ctx, P, 200, 24, { icon: sab.icon, title: sab.lastTitle, sub: sab.lastSub.replace('#', String(Math.ceil(sab.lasting - v))) }, t);
    }
  });

  def('accuse-hint', {
    name: 'Accuse hint (Shift)', w: 200, h: 17,
    record: 'tenure.gameplay#Requirement:ACCUSE-UNLOCK · #TARGETS · #STRATEGIC-DECISION',
    note: 'Before the first tell Shift does nothing, and the hint says so in muted grey. Afterwards a quiet reminder; while Shift is held the hint turns amber: shots now hit colleagues, and an Ally destroyed this way is accused. Amber, not red: accusing is the player\'s choice, not a threat.',
    states: { locked: { label: 'Shift before the first tell' }, ready: { label: 'after the first tell' }, held: { label: 'Shift held', anim: true } },
    draw: function (ctx, st, t, P) {
      var held = st === 'held';
      box(ctx, 0, 0, 200, 17, P.panel, held ? P.signal : P.line);
      var w = keycap(ctx, P, 3, 3, 'SHIFT', { font: 's', state: st === 'locked' ? 'off' : held ? (blink(t, 1) ? 'active' : 'pressed') : 'normal', h: 10 });
      var x = 3 + w + 5;
      if (st === 'locked') text(ctx, 'ACCUSE LOCKED UNTIL THE FIRST TELL', x, 6, shade(P.muted, 0.85), { font: 's' });
      if (st === 'ready') text(ctx, 'HOLD TO ACCUSE A COLLEAGUE', x, 6, P.muted, { font: 's' });
      if (held) { text(ctx, 'ACCUSE:', x, 6, P.signal, { font: 's' }); text(ctx, 'YOUR SHOTS HIT COLLEAGUES', x + 31, 6, P.ink, { font: 's' }); }
    }
  });

  def('accuse-result', {
    name: 'Accusation result banners', w: 240, h: 36, onFloor: true,
    record: 'tenure.gameplay#Requirement:IMPOSTOR-EXPOSE · #ROUND-TIME · Record:Tuning[wrongAccusationDamage, wrongAccusationSeconds]',
    note: 'Announced when an accused Ally is destroyed. Exposed: the machine core shows, so the banner has the cold machine frame. Wrong: amber hazard stripes and the cost in numbers (−40 health, +60 s round time). Slides in and holds about 3 s. Dry admin humour, no real people.',
    states: { exposed: { label: 'Impostor exposed', anim: true }, wrong: { label: 'wrong accusation', anim: true } },
    draw: function (ctx, st, t, P) {
      var u = t % 3.6;
      ctx.save(); ctx.translate(0, Math.round(-36 * (1 - ease(u / 0.2))));
      if (st === 'exposed') {
        box(ctx, 0, 0, 240, 36, P.panel, P.machine);
        rect(ctx, 1, 1, 3, 34, P.machine); rect(ctx, 236, 1, 3, 34, P.machine);
        text(ctx, 'IMPOSTOR EXPOSED', 120, 5, P.ink, { scale: 2, align: 'center' });
        text(ctx, 'SABOTAGES END. THE COMMITTEE TAKES NOTE.', 120, 25, P.machine, { font: 's', align: 'center' });
      } else {
        box(ctx, 0, 0, 240, 36, P.panel, P.signal);
        stripes(ctx, 1, 1, 12, 34, P.signal, P.outline, -Math.floor(t * 10), 6);
        stripes(ctx, 227, 1, 12, 34, P.signal, P.outline, -Math.floor(t * 10), 6);
        text(ctx, 'WRONG ACCUSATION', 120, 5, P.ink, { scale: 2, align: 'center' });
        var parts = [['-40 HEALTH', P.signal], ['+60 S', P.signal], ['A COLLEAGUE IS GONE', P.muted]];
        var total = parts.reduce(function (a, q) { return a + measure(q[0], 's') + 12; }, -12), x = 120 - Math.round(total / 2);
        parts.forEach(function (q) { x += text(ctx, q[0], x, 25, q[1], { font: 's' }) + 12; });
      }
      ctx.restore();
    }
  });

  def('pickup-prompt', {
    name: 'Pickup prompt (chest)', w: 160, h: 28, onFloor: true,
    record: 'tenure.gameplay#Requirement:WEAPON-CHOICE · #JAM-NO-SWAP · Record:Weapon',
    note: 'Shown above an open chest in rooms 2 and 3. Pickups are coded amber (FEEDBACK: weapon in the chest = amber signal frame). With a free place E picks up; with both places full E replaces the held weapon; while jammed E does nothing and the prompt greys out.',
    states: { free: { label: 'free place' }, replace: { label: 'both places full' }, jammed: { label: 'weapon jammed' } },
    draw: function (ctx, st, t, P) {
      var jam = st === 'jammed', id = st === 'replace' ? 'citation-gun' : 'chalk-shotgun';
      box(ctx, 0, 0, 160, 28, P.panel, jam ? P.line : P.signal);
      box(ctx, 3, 3, 28, 22, P.deep, null);
      weaponIcon(ctx, P, id, 17, 14, jam);
      keycap(ctx, P, 36, 4, 'E', { font: 's', state: jam ? 'off' : 'active', w: 8, h: 9 });
      text(ctx, jam ? 'JAMMED: REPAIR FIRST' : st === 'replace' ? 'REPLACES RED PEN' : 'PICK UP', 48, 6, jam ? P.muted : P.signal, { font: 's' });
      text(ctx, id === 'citation-gun' ? 'CITATION GUN' : 'CHALK SHOTGUN', 36, 16, jam ? P.muted : P.ink);
    }
  });

  // --- outcome: who was who, with a timeline of glitches and sabotages (FEEDBACK: outcome reveal)
  function revealData(st) {
    var won = st === 'won', T = won ? 449 : 600, imp = won ? 0 : 2;
    var tells = won ? [[41, 'J'], [96, 'L'], [178, 'J'], [262, 'B'], [371, 'L']] : [[38, 'J'], [102, 'L'], [190, 'B'], [255, 'J'], [340, 'B'], [452, 'L'], [530, 'J']];
    var end = won ? 402 : null, wrong = won ? null : [1, 300];
    var g = [[], [], []], genuine = [0, 1, 2].filter(function (i) { return i !== imp; });
    tells.forEach(function (q, n) { g[imp].push(q[0]); var o = genuine[Math.floor(rnd(n + 3) * 2)]; if (!(wrong && o === wrong[0] && q[0] > wrong[1])) g[o].push(q[0]); else g[genuine[0] === o ? genuine[1] : genuine[0]].push(q[0]); });
    for (var s = 15; s < T; s += 15) {
      if (tells.some(function (q) { return Math.abs(q[0] - s) < 5; })) continue;
      var c = genuine[Math.floor(rnd(s) * 2)];
      if (wrong && c === wrong[0] && s > wrong[1]) c = genuine[0] === c ? genuine[1] : genuine[0];
      g[c].push(s);
    }
    return { T: T, imp: imp, tells: tells, end: end, wrong: wrong, glitches: g, won: won };
  }
  def('outcome-reveal', {
    name: 'Outcome: who was who', w: 300, h: 82,
    record: 'tenure.gameplay#Requirement:ROUND-OUTCOME · #IMPOSTOR-ONE · #FALSE-TELL · Record:Sabotage',
    note: 'For the outcome screen (FEEDBACK: reveal plus a short statistic). Each colleague with the verdict and a timeline of the round: every cyan tick is a glitch, drawn the same for everyone, as in the game. Under them the sabotages (J weapon-jam, L exit-lock, B back-shot) in red: the Impostor is the one whose glitches line up with them. ✕ marks when a colleague was destroyed.',
    states: { won: { label: 'won: Impostor exposed at 6:42' }, lost: { label: 'lost: wrong accusation, time up' } },
    draw: function (ctx, st, t, P) {
      var d = revealData(st), x0 = 100, x1 = 294, W = x1 - x0;
      function X(sec) { return x0 + Math.round(sec / d.T * W); }
      box(ctx, 0, 0, 300, 82, P.panel, P.line);
      text(ctx, 'WHO WAS WHO', 5, 4, P.signal, { font: 's' });
      text(ctx, 'ROUND ' + fmtTime(d.T).replace(/^0/, ''), 295, 4, P.muted, { font: 's', align: 'right' });
      for (var i = 0; i < 3; i++) {
        var a = ALLIES[i], y = 12 + i * 16, isImp = i === d.imp, wrongly = d.wrong && d.wrong[0] === i;
        pic(ctx, a.face, 4, y + 2, allyMap(P, a));
        if (isImp) for (var r = 0; r < a.face.length; r++) pic(ctx, [a.face[r].slice(5)], 9, y + 2 + r, { h: P.machine, s: P.teal, e: P.machine, m: P.teal, c: P.machine, d: P.teal, w: P.machine, b: P.teal, g: P.teal });
        text(ctx, a.name, 18, y + 2, P.ink, { font: 's' });
        var verdict = isImp ? (d.won ? 'IMPOSTOR · EXPOSED' : 'IMPOSTOR · HIDDEN') : wrongly ? 'GENUINE · YOU SHOT' : 'GENUINE';
        text(ctx, verdict, 18, y + 9, isImp ? P.machine : wrongly ? P.signal : P.muted, { font: 's' });
        var stop = isImp && d.end ? d.end : wrongly ? d.wrong[1] : d.T;
        rect(ctx, x0, y + 11, X(stop) - x0, 1, P.line);
        d.glitches[i].forEach(function (sec) { if (sec <= stop) rect(ctx, X(sec), y + 5, 1, 6, P.machine); });
        if (stop < d.T) text(ctx, 'X', X(stop) + 1, y + 6, isImp ? P.machine : P.signal, { font: 's' });
      }
      text(ctx, 'SABOTAGES', 18, 62, P.muted, { font: 's' });
      d.tells.forEach(function (q) { text(ctx, q[1], X(q[0]), 62, P.threat, { font: 's', align: 'center' }); });
      rect(ctx, x0, 70, W, 1, P.line);
      for (var m = 0; m <= d.T; m += 60) rect(ctx, X(m), 70, 1, 3, P.line);
      text(ctx, '0:00', x0, 74, P.muted, { font: 's' });
      text(ctx, fmtTime(d.T).replace(/^0/, ''), x1, 74, P.muted, { font: 's', align: 'right' });
    }
  });

  // --- event feed: "Ally 2 left the game" (FEEDBACK, team decision: log-out instead of death)
  /** lines: [{ text, kind: 'left' | 'impostor' | 'you', age 0..1 }] newest last; drawn bottom-up from (0, h). */
  function paintFeed(ctx, P, lines, h, t) {
    var y = h - 11;
    for (var i = lines.length - 1; i >= 0 && y >= 0; i--, y -= 12) {
      var ln = lines[i], tx = clean(ln.text), w = measure(tx, 'm') + 8 + (ln.kind === 'impostor' ? 8 : 0);
      var col = ln.kind === 'impostor' ? P.machine : P.signal;
      if (ln.age > 0.66) col = shade(col, 0.65);           // older lines dim, then leave (no transparency)
      rect(ctx, 0, y, w, 11, shade(P.page, 0.8));
      var x = 4;
      if (ln.kind === 'impostor') { rect(ctx, 4, y + 3, 5, 5, P.machine); rect(ctx, 5, y + 4, 3, 3, P.teal); x = 12; }
      text(ctx, tx, x, y + 2, col);
    }
  }
  def('event-feed', {
    name: 'Event feed (left the game)', w: 170, h: 36, onFloor: true,
    record: 'tenure.gameplay#Requirement:IMPOSTOR-EXPOSE · #STRATEGIC-DECISION · #ROUND-OUTCOME',
    note: 'A destroyed person logs out instead of dying (team decision): one line in amber pixel type at the bottom left of the play field, about 4 s, newer lines push older ones up and older lines dim. If it was the Impostor the line is machine cyan with a small core icon (“Ally 2 was the Impostor”). Sits above the Ally strip. Adapter: TenureAssets.ui.eventFeed({ lines }).',
    states: { one: { label: 'one line', anim: true }, stack: { label: 'lines stacking', anim: true }, impostor: { label: 'the Impostor', anim: true } },
    draw: function (ctx, st, t, P) {
      if (st === 'one') return paintFeed(ctx, P, (t % 5) < 4 ? [{ text: 'Ally 2 left the game', age: (t % 5) / 4 }] : [], 36, t);
      if (st === 'impostor') return paintFeed(ctx, P, [{ text: 'Ally 3 left the game', age: 0.8 }, { text: 'Ally 1 was the Impostor', kind: 'impostor', age: 0.2 }], 36, t);
      var u = t % 6, L = [];
      if (u > 0.3) L.push({ text: 'Ally 3 left the game', age: Math.min(1, (u - 0.3) / 4) });
      if (u > 1.8) L.push({ text: 'Ally 2 left the game', age: Math.min(1, (u - 1.8) / 4) });
      if (u > 3.3) L.push({ text: 'Ally 1 was the Impostor', kind: 'impostor', age: (u - 3.3) / 4 });
      paintFeed(ctx, P, L, 36, t);
    }
  });

  // ================================================================ 3. Repair (220 × 58)

  var REPAIR = { // Record RepairWay
    minigame: { hitsRequired: 3, green: 25, cross: 0.8, miss: 1.0 },
    wait: { seconds: 12 },
    mash: { presses: 25, decay: 2 }
  };
  var WAYS = [['minigame', '1', 'TIMING'], ['wait', '2', 'WAIT'], ['mash', '3', 'MASH']];
  var GREEN = [0.55, 0.80];
  /**
   * v: { way: 'minigame'|'wait'|'mash', hits, marker 0..1, green [a, b], wait 0..1, mash 0..1,
   *      hitFlash, missFlash, press (Space down), done }
   */
  function paintRepair(ctx, P, v, t) {
    var way = v.way || 'minigame', g = v.green || GREEN, hitsReq = v.hitsRequired || REPAIR.minigame.hitsRequired;
    box(ctx, 0, 0, 220, 58, P.panel, v.done ? P.ok : P.signal);
    text(ctx, v.done ? 'REPAIRED' : 'REPAIR', 5, 4, v.done ? P.ok : P.signal, { font: 's' });
    var hint = way === 'minigame' ? 'SPACE IN THE GREEN · YOU CANNOT MOVE' : way === 'mash' ? 'MASH SPACE · YOU CANNOT MOVE' : 'JUST WAIT · YOU CAN MOVE';
    text(ctx, hint, 215, 4, P.muted, { font: 's', align: 'right' });
    var bx = 6, by = 13, bw = 208, bh = 11;
    if (way === 'minigame') {
      box(ctx, bx, by, bw, bh, P.deep, v.missFlash ? P.signal : P.line);
      var zx = bx + 1 + Math.round((bw - 2) * g[0]), zw = Math.round((bw - 2) * (g[1] - g[0]));
      rect(ctx, zx, by + 1, zw, bh - 2, v.hitFlash ? P.ink : P.ok);
      rect(ctx, zx, by + 1, zw, 1, shade(P.ok, 1.3)); rect(ctx, zx, by + bh - 2, zw, 1, shade(P.ok, 0.75));
      var mx = bx + 1 + Math.round((bw - 4) * clamp01(v.marker || 0));
      rect(ctx, mx - 1, by - 2, 4, bh + 4, P.outline); rect(ctx, mx, by - 1, 2, bh + 2, P.ink);
      text(ctx, 'HITS', bx, 28, P.muted, { font: 's' });
      for (var i = 0; i < hitsReq; i++) { var px = bx + 18 + i * 7; if (i < (v.hits || 0)) rect(ctx, px, 28, 5, 5, P.ok); else box(ctx, px, 28, 5, 5, P.deep, P.line); }
      if (v.missFlash) text(ctx, 'MISS +1.0 S', bx + bw, 28, P.signal, { font: 's', align: 'right' });
    } else if (way === 'mash') {
      box(ctx, bx, by, bw, bh, P.deep, P.line);
      var n = REPAIR.mash.presses, filled = Math.floor((v.mash || 0) * n + 1e-6);
      for (var k = 0; k < n; k++) {
        var sx = bx + 2 + k * 8, col = k < filled ? P.signal : shade(P.deep, 1.25);
        if (k === filled - 1 && v.decaying && blink(t, 3)) col = shade(P.signal, 0.6);
        rect(ctx, sx, by + 2, 7, bh - 4, col); if (k < filled) rect(ctx, sx, by + 2, 7, 1, shade(P.signal, 1.3));
      }
      text(ctx, filled + '/' + n, bx, 28, P.ink, { font: 's' });
      text(ctx, 'FALLS 2 PER SECOND', bx + 26, 28, P.muted, { font: 's' });
      keycap(ctx, P, bx + bw - 34, 26, 'SPACE', { font: 's', state: v.press ? 'pressed' : 'normal', w: 34, h: 9 });
    } else {
      box(ctx, bx, by, bw, bh, P.deep, P.line);
      barFill(ctx, bx + 1, by + 1, Math.round((bw - 2) * clamp01(v.wait || 0)), bh - 2, P.muted);
      text(ctx, Math.ceil(REPAIR.wait.seconds * (1 - clamp01(v.wait || 0))) + ' S LEFT', bx, 28, P.ink, { font: 's' });
    }
    // the three ways as tabs; each keeps its own progress (JAM-REPAIR)
    WAYS.forEach(function (w, i) {
      var tx = 4 + i * 72, ty = 38, on = w[0] === way;
      box(ctx, tx, ty, 68, 17, on ? shade(P.panel, 1.2) : P.panel, on ? P.signal : P.line);
      keycap(ctx, P, tx + 2, ty + 1, w[1], { font: 's', state: on ? 'active' : 'normal', w: 9, h: 9 });
      text(ctx, w[2], tx + 14, ty + 3, on ? P.ink : P.muted, { font: 's' });
      var prog = w[0] === 'minigame' ? (v.hits || 0) / hitsReq : w[0] === 'mash' ? (v.mash || 0) : (v.wait || 0);
      var lab = w[0] === 'minigame' ? (v.hits || 0) + '/' + hitsReq : w[0] === 'mash' ? Math.floor((v.mash || 0) * 25 + 1e-6) + '/25' : Math.floor((v.wait || 0) * 12) + '/12 S';
      text(ctx, lab, tx + 65, ty + 3, on ? P.ink : P.muted, { font: 's', align: 'right' });
      box(ctx, tx + 3, ty + 11, 62, 4, P.deep, null);
      rect(ctx, tx + 3, ty + 11, Math.round(62 * clamp01(prog)), 4, w[0] === 'minigame' ? P.ok : w[0] === 'mash' ? P.signal : P.muted);
    });
  }
  // simulations of the three ways with the Record values
  function simMinigame(t, startHits) {
    var cross = REPAIR.minigame.cross, plan = ['hit', 'hit', 'miss', 'hit'], hits = startHits || 0, missFlash = false, hitFlash = false;
    var k = Math.floor(t / cross), f = (t % cross) / cross, marker = k % 2 === 0 ? f : 1 - f;
    for (var i = 0; i <= k && i < plan.length; i++) {
      var pressF = plan[i] === 'hit' ? 0.67 : 0.3, pressT = i * cross + cross * (i % 2 === 0 ? pressF : 1 - pressF);
      if (t >= pressT) {
        if (plan[i] === 'hit') { hits++; if (t - pressT < 0.12) hitFlash = true; } else if (t - pressT < REPAIR.minigame.miss) missFlash = true;
      }
      if (hits >= REPAIR.minigame.hitsRequired) break;
    }
    return { marker: marker, hits: Math.min(hits, REPAIR.minigame.hitsRequired), hitFlash: hitFlash, missFlash: missFlash, done: hits >= REPAIR.minigame.hitsRequired };
  }
  function simMash(t) {  // press 8/s for 2 s, stop 1.5 s (decay), press again until full
    var p = 0, dt = 1 / 60, press = false, decaying = false;
    for (var s = 0; s < t; s += dt) {
      var pressing = s < 2 || s >= 3.5, prev = Math.floor((s - dt) * 8), now = Math.floor(s * 8);
      if (pressing && now !== prev) p += 1;
      p = Math.max(0, p - REPAIR.mash.decay * dt);
      if (p >= REPAIR.mash.presses) return { mash: 1, done: true };
      press = pressing && (s * 8) % 1 < 0.5; decaying = !pressing;
    }
    return { mash: p / REPAIR.mash.presses, press: press, decaying: decaying };
  }
  def('repair-minigame', {
    name: 'Repair: timing minigame', w: 220, h: 58, onFloor: true,
    record: 'tenure.gameplay#Requirement:JAM-REPAIR · #REPAIR-TRADEOFF · Record:RepairWay[minigame]',
    note: 'Green zone 25 % of the bar; the marker crosses in 0.8 s and returns; 3 hits repair. A miss flashes the frame and adds 1.0 s, no hit is lost. The demo hits, hits, misses, hits (about 3.4 s). Green is the only colour outside the token table (proposal: one “ok” green per palette set).',
    states: { play: { label: 'playing (real time)', anim: true }, idle: { label: 'opened, no hit yet' } },
    draw: function (ctx, st, t, P) {
      if (st === 'idle') return paintRepair(ctx, P, { way: 'minigame', hits: 0, marker: 0.2 }, t);
      var u = t % 4.6, s = simMinigame(Math.min(u, 3.2));
      s.way = 'minigame'; if (u >= 3.2 && s.done) s.marker = 0.7;
      paintRepair(ctx, P, s, t);
    }
  });
  def('repair-wait', {
    name: 'Repair: wait', w: 220, h: 58, onFloor: true,
    record: 'tenure.gameplay#Requirement:JAM-REPAIR · #REPAIR-TRADEOFF · Record:RepairWay[wait]',
    note: '12 s, nothing to press, the player can move. Slow and calm: a grey bar, no accent colour while it runs.',
    states: { play: { label: 'waiting (real time, 12 s)', anim: true } },
    draw: function (ctx, st, t, P) { var u = t % 13.5; paintRepair(ctx, P, { way: 'wait', wait: Math.min(1, u / 12), done: u >= 12 }, t); }
  });
  def('repair-mash', {
    name: 'Repair: mash', w: 220, h: 58, onFloor: true,
    record: 'tenure.gameplay#Requirement:JAM-REPAIR · #REPAIR-TRADEOFF · Record:RepairWay[mash]',
    note: '25 presses, the progress falls by 2 per second; movement is locked. The demo presses 8 per second, pauses 1.5 s (the last segment blinks while it decays) and finishes.',
    states: { play: { label: 'mashing (real time)', anim: true } },
    draw: function (ctx, st, t, P) { var u = t % 9.5, s = simMash(u); s.way = 'mash'; paintRepair(ctx, P, s, t); }
  });
  def('repair-switch', {
    name: 'Repair: switching ways keeps progress', w: 220, h: 58, onFloor: true,
    record: 'tenure.gameplay#Requirement:JAM-REPAIR (switch without losing progress)',
    note: 'The player switches timing → wait → mash → timing; each tab keeps its own progress, and the first way to finish repairs the weapon. Proposal: keys 1 / 2 / 3 pick the way (the AIM rules do not name a key). Here a paused way neither advances nor decays.',
    states: { play: { label: 'switching (real time)', anim: true } },
    draw: function (ctx, st, t, P) {
      var u = t % 12, v;
      var m1 = simMinigame(u);                                  // one hit, then the player switches
      if (u < 2) v = { way: 'minigame', hits: Math.min(1, m1.hits), marker: m1.marker, hitFlash: m1.hitFlash && m1.hits <= 1 };
      else if (u < 5) v = { way: 'wait', hits: 1, wait: (u - 2) / 12 };
      else if (u < 7.5) { var ms = simMash(Math.min(u - 5, 1.9)); v = { way: 'mash', hits: 1, wait: 3 / 12, mash: ms.mash, press: ms.press }; }
      else {
        var m2 = simMinigame(Math.min(u - 7.5, 2.4), 1), keep = simMash(1.9).mash;
        v = { way: 'minigame', hits: Math.max(1, m2.hits), marker: m2.marker, hitFlash: m2.hitFlash, missFlash: m2.missFlash, wait: 3 / 12, mash: keep, done: m2.done };
      }
      paintRepair(ctx, P, v, t);
    }
  });

  // ================================================================ 4. Controls, mark, cursor, version

  /** A key name inside a thin outlined box. state: normal | pressed | off | active. Returns the width. */
  function keycap(ctx, P, x, y, label, o) {
    o = o || {};
    var font = o.font || 'm', fh = FONTS[font].h;
    var w = o.w || measure(label, font) + (font === 'm' ? 8 : 5), h = o.h || fh + (font === 'm' ? 6 : 4);
    var st = o.state || 'normal', dy = st === 'pressed' ? 1 : 0;
    var edge = st === 'off' ? P.line : st === 'active' ? P.signal : P.ink;
    var face = st === 'pressed' ? P.line : P.panel;
    var ink = st === 'off' ? shade(P.muted, 0.8) : st === 'active' ? P.signal : P.ink;
    if (!dy) rect(ctx, x + 1, y + h, w - 1, 1, P.outline);       // a 1 px base under the cap
    box(ctx, x, y + dy, w, h, face, edge);
    if (o.icon) o.icon(ctx, x + Math.floor(w / 2), y + dy + Math.floor(h / 2), ink, P);
    else text(ctx, label, x + Math.ceil(w / 2), y + dy + Math.floor((h - fh) / 2), ink, { font: font, align: 'center' });
    return w;
  }
  var MOUSE = ['.xxxxx.', 'x..x..x', 'x..x..x', 'xxxxxxx', 'x.....x', 'x.....x', 'x.....x', '.xxxxx.'];
  var MOUSE_L = ['.xxxxx.', 'xxxx..x', 'xxxx..x', 'xxxxxxx', 'x.....x', 'x.....x', 'x.....x', '.xxxxx.'];
  function mouseIcon(left) { return function (ctx, cx, cy, c) { pic(ctx, left ? MOUSE_L : MOUSE, cx - 3, cy - 4, { x: c }); }; }
  var LEGEND = {
    move: ['MOVE', ['W', 'A', 'S', 'D', '/', '↑', '←', '↓', '→']], aim: ['AIM', [{ icon: mouseIcon(false) }]], fire: ['FIRE', [{ icon: mouseIcon(true) }]],
    pickup: ['PICK UP', ['E']], 'switch': ['SWITCH', ['Q']], accuse: ['ACCUSE', ['SHIFT']], repair: ['REPAIR', ['SPACE']]
  };
  /** One line of key caps; v: { keys: [...], off: [...], active: [...], status, alert }. Returns the width used. */
  function paintLegend(ctx, P, v, t, w) {
    var x = 4, y = 3;
    if (w) { rect(ctx, 0, 0, w, 19, P.page); rect(ctx, 0, 0, w, 1, P.line); }
    v.keys.forEach(function (k) {
      var item = LEGEND[k]; if (!item) return;
      var off = (v.off || []).indexOf(k) >= 0, act = (v.active || []).indexOf(k) >= 0;
      x += text(ctx, item[0], x, y + 5, off ? shade(P.muted, 0.7) : P.muted, { font: 's' }) + 4;
      item[1].forEach(function (key) {
        if (key === '/') { x += text(ctx, '/', x, y + 3, P.muted) + 3; return; }
        var st = off ? 'off' : act ? (blink(t, 2) ? 'active' : 'pressed') : 'normal';
        x += keycap(ctx, P, x, y, typeof key === 'string' ? key : '', { state: st, icon: key.icon, w: key.icon ? 13 : undefined }) + 2;
      });
      x += 10;
    });
    if (v.status && w) text(ctx, v.status, w - 5, y + 5, v.alert ? P.threat : P.ink, { font: 's', align: 'right' });
    return x;
  }
  def('legend', {
    name: 'Controls legend (canvas)', w: 620, h: 19,
    record: 'tenure.gameplay#Requirement:CONTROLS-LEGEND · View:GameScreen (Layout)',
    note: 'One line under the play field with the status line at its right end. Keys appear once they apply: at the start only Move, Aim and Fire. Jammed: Q and E greyed (JAM-NO-SWAP), Space highlighted. The status line is red only for an alarm. The HTML version above is what the page uses; this canvas version is for screenshots and in-canvas screens.',
    states: {
      start: { label: 'room 1 start' },
      all: { label: 'all keys apply' },
      jammed: { label: 'weapon jammed (alarm)', anim: true }
    },
    draw: function (ctx, st, t, P) {
      if (st === 'start') return paintLegend(ctx, P, { keys: ['move', 'aim', 'fire'], status: 'CLEAR THE ROOM TO OPEN THE EXIT' }, t, 620);
      if (st === 'all') return paintLegend(ctx, P, { keys: ['move', 'aim', 'fire', 'pickup', 'switch', 'accuse', 'repair'], status: 'ROOM CLEAR · EXIT OPEN' }, t, 620);
      paintLegend(ctx, P, { keys: ['move', 'aim', 'fire', 'pickup', 'switch', 'accuse', 'repair'], off: ['pickup', 'switch'], active: ['repair'], status: 'WEAPON JAMMED', alert: true }, t, 620);
    }
  });

  def('keycaps', {
    name: 'Key caps', w: 256, h: 15,
    record: 'tenure#Style:ServerRoom (Shape: keycap) · tenure.gameplay#Requirement:CONTROLS-LEGEND',
    note: 'A key name inside a thin outlined box, ink on panel, with a 1 px dark base. Pressed: moves down 1 px onto the base. Active (the key to press now): amber. Off (does not apply now): grey line, muted label. Mouse keys as a 7 × 8 pixel mouse; Fire fills the left button.',
    states: { normal: { label: 'normal' }, pressed: { label: 'pressed' }, active: { label: 'active (press now)' }, off: { label: 'off (does not apply)' } },
    draw: function (ctx, st, t, P) {
      var x = 0;
      ['W', 'A', 'S', 'D', '↑', '←', '↓', '→', 'E', 'Q', 'SHIFT', 'SPACE'].forEach(function (k) { x += keycap(ctx, P, x, 0, k, { state: st, w: k === 'SPACE' ? 36 : undefined }) + 2; });
      x += keycap(ctx, P, x, 0, '', { state: st, icon: mouseIcon(false), w: 13 }) + 2;
      keycap(ctx, P, x, 0, '', { state: st, icon: mouseIcon(true), w: 13 });
    }
  });

  /** A canvas button. kind: primary | secondary | disabled; o: { hover, pressed, focus }. */
  function button(ctx, P, x, y, w, label, kind, o) {
    o = o || {};
    var h = 17, dy = o.pressed ? 1 : 0;
    var fill = kind === 'primary' ? (o.hover ? shade(P.signal, 1.15) : P.signal) : kind === 'disabled' ? P.page : (o.hover ? P.line : P.panel);
    var edge = kind === 'primary' ? shade(P.signal, 0.6) : kind === 'disabled' ? P.line : (o.hover ? P.ink : P.line);
    var ink = kind === 'primary' ? P.outline : kind === 'disabled' ? shade(P.muted, 0.7) : P.ink;
    if (o.focus) box(ctx, x - 2, y - 2, w + 4, h + 4, null, P.signal);
    if (!dy && kind !== 'disabled') rect(ctx, x + 1, y + h, w - 1, 1, P.outline);
    box(ctx, x, y + dy, w, h, fill, edge);
    text(ctx, label, x + Math.ceil(w / 2), y + dy + 5, ink, { align: 'center' });
  }
  def('buttons', {
    name: 'Buttons (canvas)', w: 300, h: 22,
    record: 'tenure#Style:ServerRoom (Shape: panel, keycap; Type: label) · View:GameScreen',
    note: 'Primary: amber fill, dark label (one per screen: start round, submit). Secondary: panel fill, line outline, ink label. Disabled: no fill, grey line, muted label. Hover: primary lightens, secondary takes the line colour as fill and an ink outline; pressed moves 1 px down; keyboard focus is a 1 px amber ring with a 1 px gap — no glow.',
    states: { normal: { label: 'normal' }, hover: { label: 'hover' }, pressed: { label: 'pressed' }, focus: { label: 'keyboard focus' } },
    draw: function (ctx, st, t, P) {
      var o = { hover: st === 'hover', pressed: st === 'pressed', focus: st === 'focus' };
      button(ctx, P, 2, 2, 96, 'START ROUND', 'primary', o);
      button(ctx, P, 104, 2, 96, 'LEADERBOARD', 'secondary', { hover: o.hover, pressed: o.pressed });
      button(ctx, P, 206, 2, 92, 'SUBMIT', 'disabled');
    }
  });

  def('panel', {
    name: 'Panels (canvas)', w: 260, h: 74,
    record: 'tenure#Style:ServerRoom (Shape: panel) · tenure.gameplay#Requirement:ROUND-OUTCOME',
    note: 'Square corners, panel fill, 1 px line outline, no glow. A small amber kicker label, an ink heading, rows of muted labels and ink numbers. Left: an outcome panel; right: a quiet info panel.',
    states: { both: { label: 'outcome panel · info panel' } },
    draw: function (ctx, st, t, P) {
      box(ctx, 0, 0, 150, 74, P.panel, P.line);
      text(ctx, 'ROUND WON', 6, 6, P.signal, { font: 's' });
      text(ctx, 'TENURE GRANTED', 6, 14, P.ink);
      [['ROUND TIME', '7:29'], ['ROOMS CLEARED', '5/5'], ['THE IMPOSTOR', 'ALLY 1'], ['COLLEAGUES LOST', '0']].forEach(function (r, i) {
        text(ctx, r[0], 6, 28 + i * 10, P.muted, { font: 's' });
        text(ctx, r[1], 144, 28 + i * 10, i === 2 ? P.faculty : P.ink, { font: 's', align: 'right' });
        if (i < 3) rect(ctx, 6, 35 + i * 10, 138, 1, shade(P.line, 0.8));
      });
      box(ctx, 158, 0, 102, 40, P.panel, P.line);
      text(ctx, 'STATUS', 164, 6, P.muted, { font: 's' });
      text(ctx, 'ROOM 3 OF 5', 164, 14, P.ink);
      text(ctx, 'LIBRARY', 164, 26, P.signal, { font: 's' });
    }
  });

  /** The mark: an amber crosshair reticle in a dark square tile with a thin outline (Style ServerRoom: Mark). */
  function paintMark(ctx, P, x, y, size) {
    var big = size >= 31, n = big ? 31 : 15, c = Math.floor(n / 2), r = big ? 8 : 4;
    box(ctx, x, y, n, n, shade(P.page, 0.75), P.line);
    ringPx(ctx, x + c, y + c, r, P.signal);
    ctx.fillStyle = P.signal;
    var a0 = big ? 3 : 1, a1 = big ? 11 : 2;        // small: short arms outside the ring only
    ctx.fillRect(x + c, y + a0, 1, a1 - a0 + 1); ctx.fillRect(x + c, y + n - 1 - a1, 1, a1 - a0 + 1);
    ctx.fillRect(x + a0, y + c, a1 - a0 + 1, 1); ctx.fillRect(x + n - 1 - a1, y + c, a1 - a0 + 1, 1);
    ctx.fillRect(x + c, y + c, 1, 1);
    if (big) { ctx.fillRect(x + c - 1, y + c, 3, 1); ctx.fillRect(x + c, y + c - 1, 1, 3); }
  }
  def('mark', {
    name: 'The mark', w: 50, h: 31,
    record: 'tenure#Style:ServerRoom (Mark: reticle) · View:GameScreen (Layout: the mark left of the title)',
    note: 'Amber crosshair with a ring inside a dark square tile with a 1 px outline. 31 px for the title row, 15 px for small places (favicon, footer). Odd sizes keep the cross on one centre pixel.',
    states: { both: { label: '31 px and 15 px' } },
    draw: function (ctx, st, t, P) { paintMark(ctx, P, 0, 0, 31); paintMark(ctx, P, 35, 16, 15); }
  });

  /** Game cursor 15 × 15: arms with a centre gap and a dark outline so it reads on any floor. */
  function paintCursor(ctx, P, x, y, mode) {
    var col = mode === 'accuse' ? P.signal : mode === 'jammed' ? P.muted : P.ink, c = 7, px = [];
    for (var i = 1; i <= 4; i++) px.push([c, c - 1 - i], [c, c + 1 + i], [c - 1 - i, c], [c + 1 + i, c]);
    if (mode !== 'jammed') px.push([c, c]);
    if (mode === 'accuse') [[1, 1], [2, 1], [1, 2], [13, 1], [12, 1], [13, 2], [1, 13], [2, 13], [1, 12], [13, 13], [12, 13], [13, 12]].forEach(function (q) { px.push(q); });
    if (mode === 'jammed') [[c - 1, c - 1], [c + 1, c + 1], [c - 1, c + 1], [c + 1, c - 1], [c, c]].forEach(function (q) { px.push(q); });
    var set = {}; px.forEach(function (q) { set[q[0] + ',' + q[1]] = 1; });
    ctx.fillStyle = P.outline;
    px.forEach(function (q) { [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) { var k = (q[0] + d[0]) + ',' + (q[1] + d[1]); if (!set[k]) ctx.fillRect(x + q[0] + d[0], y + q[1] + d[1], 1, 1); }); });
    px.forEach(function (q) { ctx.fillStyle = (mode === 'jammed' && Math.abs(q[0] - c) <= 1 && Math.abs(q[1] - c) <= 1) ? P.signal : col; ctx.fillRect(x + q[0], y + q[1], 1, 1); });
  }
  def('cursor', {
    name: 'Game cursor', w: 15, h: 15, onFloor: true,
    record: 'tenure.gameplay#Requirement:MOVE-AIM-FIRE · #TARGETS · #WEAPON-JAM',
    note: 'Replaces the system pointer over the play field. Ink cross with a centre gap and a 1 px dark outline. Shift held (accuse): amber with corner brackets, so the player knows shots now hit colleagues. Jammed: grey arms and an amber ✕ in the centre.',
    states: { normal: { label: 'aim' }, accuse: { label: 'Shift held: accuse' }, jammed: { label: 'weapon jammed' } },
    draw: function (ctx, st, t, P) { paintCursor(ctx, P, 0, 0, st); }
  });

  var VERSION = 'V0.1.0 · E27DFFE';
  def('version', {
    name: 'Version footer label', w: 90, h: 9,
    record: 'tenure.gameplay#Requirement:VERSION-PLACE',
    note: 'The running version identifier, bottom right of the start and outcome screens, muted pixel label. Sample value: package version and short commit; the real value comes from the build (client/src/version).',
    states: { footer: { label: 'footer' } },
    draw: function (ctx, st, t, P) { text(ctx, VERSION, 88, 2, P.muted, { font: 's', align: 'right' }); }
  });

  // ================================================================ 5. Type: the bitmap fonts
  def('font-sheet', {
    name: 'Bitmap fonts', w: 330, h: 74,
    record: 'tenure#Style:ServerRoom (Type: label)',
    note: '5 × 7 (variable width, 1 px spacing) for HUD labels and numbers, 3 × 5 (the name-tag font of PR #8, extended with : / + % ( ) · < > =) for small labels. Upper case only; accents are stripped, ß becomes SS, − and – become -. Use whole-number scales only. TenureAssets.ui.font.text(ctx, str, x, y, colour, { font: "s" | "m", scale, align, outline }).',
    states: { sheet: { label: 'glyph sheet' } },
    draw: function (ctx, st, t, P) {
      rect(ctx, 0, 0, 330, 74, P.panel);
      text(ctx, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 4, 4, P.ink);
      text(ctx, "0123456789 .,:!?'-+/%()·<>= ↑←↓→", 4, 14, P.ink);
      text(ctx, '07:42  -40  +60 S  1500  2/5', 4, 26, P.signal, { scale: 1 });
      text(ctx, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789', 4, 42, P.ink, { font: 's' });
      text(ctx, '.,:!?\'-+/%()·<>=#_', 4, 50, P.ink, { font: 's' });
      text(ctx, 'PRESS SPACE IN THE GREEN', 4, 60, P.muted, { font: 's' });
      text(ctx, 'NAME TAG', 180, 58, P.ink, { font: 's', outline: P.outline });
    }
  });

  // ---------------------------------------------------------------- render
  /** Draw component id in state at time t onto ctx at (x, y), game scale. */
  function drawInto(ctx, id, state, t, x, y) {
    var c = components[id]; if (!c) return;
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.rect(0, 0, c.w, c.h); ctx.clip();
    c.draw(ctx, state, t || 0, pal());
    ctx.restore();
  }
  function scaled(src, sc, out) {
    out = out || document.createElement('canvas');
    if (out.width !== src.width * sc || out.height !== src.height * sc) { out.width = src.width * sc; out.height = src.height * sc; }
    var ox = out.getContext('2d'); ox.imageSmoothingEnabled = false;
    ox.clearRect(0, 0, out.width, out.height);
    ox.drawImage(src, 0, 0, out.width, out.height);
    return out;
  }
  var base = {};
  /** Render a component: opts { state, t = 0, scale = 1, canvas } → HTMLCanvasElement (reuse canvas to animate). */
  function render(id, opts) {
    opts = opts || {};
    var c = components[id];
    if (!c) throw new Error('TenureAssets.ui: unknown component ' + id);
    var st = opts.state || Object.keys(c.states)[0];
    var b = base[id] || (base[id] = document.createElement('canvas'));
    if (b.width !== c.w || b.height !== c.h) { b.width = c.w; b.height = c.h; }
    var bx = b.getContext('2d'); bx.imageSmoothingEnabled = false;
    bx.clearRect(0, 0, c.w, c.h);
    c.draw(bx, st, opts.t || 0, pal());
    return scaled(b, Math.max(1, Math.round(opts.scale || 1)), opts.canvas);
  }
  /** Paint with a parametric painter into a new canvas of w × h, scaled by sc. */
  function paintCanvas(w, h, sc, fn) {
    var b = document.createElement('canvas'); b.width = w; b.height = h;
    var bx = b.getContext('2d'); bx.imageSmoothingEnabled = false;
    fn(bx, pal());
    var out = scaled(b, sc);
    out.style.imageRendering = 'pixelated';
    return out;
  }

  // ---------------------------------------------------------------- DOM adapters for screens.html
  // Each returns an element. Styles use the kit's CSS variables (--tk-*), so they follow the palette switch.
  var CSS = [
    '.tui-seg{display:inline-flex;border:1px solid var(--tk-line,#3d4a4c);background:var(--tk-panel,#222628)}',
    '.tui-seg button,.tui-btn,.tui-sound{font:18px/1 var(--tk-label,VT323,ui-monospace,monospace);text-transform:uppercase;letter-spacing:.04em;border-radius:0;cursor:pointer}',
    '.tui-seg button{padding:6px 12px;background:var(--tk-panel,#222628);color:var(--tk-muted,#8fa3a3);border:0}',
    '.tui-seg button+button{border-left:1px solid var(--tk-line,#3d4a4c)}',
    '.tui-seg button[aria-pressed="true"]{background:var(--tk-line,#3d4a4c);color:var(--tk-ink,#ece8df);box-shadow:inset 0 -2px 0 var(--tk-signal,#f2b632)}',
    '.tui-seg button:hover{color:var(--tk-ink,#ece8df)}',
    '.tui-btn,.tui-sound{padding:7px 14px;border:1px solid var(--tk-line,#3d4a4c);background:var(--tk-panel,#222628);color:var(--tk-ink,#ece8df);display:inline-flex;align-items:center;gap:8px}',
    '.tui-btn:hover,.tui-sound:hover{border-color:var(--tk-ink,#ece8df)}',
    '.tui-btn:active,.tui-sound:active{transform:translateY(1px)}',
    '.tui-btn:focus-visible,.tui-sound:focus-visible,.tui-seg button:focus-visible{outline:1px solid var(--tk-signal,#f2b632);outline-offset:2px}',
    '.tui-btn.primary{background:var(--tk-signal,#f2b632);border-color:var(--tk-signal,#f2b632);color:var(--tk-outline,#0d1012)}',
    '.tui-btn.primary:hover{filter:brightness(1.1)}',
    '.tui-btn:disabled{background:transparent;color:var(--tk-muted,#8fa3a3);border-color:var(--tk-line,#3d4a4c);opacity:.6;cursor:not-allowed;transform:none;filter:none}',
    '.tui-sound[aria-pressed="false"]{color:var(--tk-muted,#8fa3a3)}',
    '.tui-key{display:inline-block;min-width:22px;text-align:center;font:17px/1 var(--tk-label,VT323,ui-monospace,monospace);color:var(--tk-ink,#ece8df);border:1px solid var(--tk-ink,#ece8df);background:var(--tk-panel,#222628);padding:3px 6px;box-shadow:0 1px 0 var(--tk-outline,#0d1012);text-transform:uppercase}',
    '.tui-key.off{color:var(--tk-muted,#8fa3a3);border-color:var(--tk-line,#3d4a4c);opacity:.7}',
    '.tui-key.on{color:var(--tk-signal,#f2b632);border-color:var(--tk-signal,#f2b632)}',
    '.tui-legend{display:flex;align-items:center;flex-wrap:wrap;gap:6px 18px;font:17px/1 var(--tk-label,VT323,ui-monospace,monospace);color:var(--tk-muted,#8fa3a3);text-transform:uppercase;padding:8px 10px;border-top:1px solid var(--tk-line,#3d4a4c);background:var(--tk-page,#1b1d1f)}',
    '.tui-legend .grp{display:inline-flex;gap:4px;align-items:center}',
    '.tui-legend .grp.off{opacity:.45}',
    '.tui-status{margin-left:auto;color:var(--tk-ink,#ece8df)}',
    '.tui-status.alert{color:var(--tk-threat,#e5484d)}',
    '.tui-hud{position:absolute;inset:0;pointer-events:none}',
    '.tui-hud canvas,.tui-px{position:absolute;image-rendering:pixelated;image-rendering:crisp-edges}'
  ].join('\n');
  function ensureCss() {
    if (typeof document === 'undefined' || !document.head || document.getElementById('tui-css')) return;
    var s = document.createElement('style'); s.id = 'tui-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  /** The mark as a canvas no larger than size px (whole-number scale). */
  function markEl(a) {
    a = a || {}; var size = a.size || 31, n = size >= 31 ? 31 : 15, k = Math.max(1, Math.floor(size / n));
    return paintCanvas(n, n, k, function (ctx, P) { paintMark(ctx, P, 0, 0, n); });
  }
  var SPEAKER = ['...x.....', '..xx.....', 'xxxx.....', 'xxxx.....', 'xxxx.....', '..xx.....', '...x.....'];
  var WAVES = ['......x..', '.....x.x.', '.......x.', '.......x.', '.......x.', '.....x.x.', '......x..'];
  var MUTE = ['.........', '.........', '.....x.x.', '......x..', '.....x.x.', '.........', '.........'];
  /** Sound button (SOUND-TOGGLE): a: { on, onChange(on) }. */
  function soundToggleEl(a) {
    ensureCss(); a = a || {};
    var on = a.on !== false, b = el('button', 'tui-sound'); b.type = 'button';
    function paint() {
      b.innerHTML = ''; b.setAttribute('aria-pressed', String(on));
      b.appendChild(paintCanvas(9, 7, 2, function (ctx, P) { var c = on ? P.ink : P.muted; pic(ctx, SPEAKER, 0, 0, { x: c }); pic(ctx, on ? WAVES : MUTE, 0, 0, { x: c }); }));
      b.appendChild(document.createTextNode(on ? 'Sound on' : 'Sound off'));
    }
    paint();
    b.addEventListener('click', function () { on = !on; paint(); if (a.onChange) a.onChange(on); });
    return b;
  }
  var HTML_KEYS = {
    move: ['Move', ['W', 'A', 'S', 'D', 'or', '↑', '←', '↓', '→']], aim: ['Aim', ['Mouse']], fire: ['Fire', ['Left click']],
    accuse: ['Accuse', ['Shift']], pickup: ['Pick up', ['E']], 'switch': ['Switch', ['Q']], repair: ['Repair', ['Space']],
    submit: ['Submit result', ['Enter']], again: ['Play again', ['R']], board: ['Leaderboard', ['L']], start: ['Start', ['Enter']], back: ['Back', ['Esc']]
  };
  /** Controls legend (CONTROLS-LEGEND): a: { keys: [...], status, alert, disabled: [...], active: [...] }. */
  function controlsLegendEl(a) {
    ensureCss(); a = a || {};
    var f = el('div', 'tui-legend');
    (a.keys || ['move', 'aim', 'fire']).forEach(function (k) {
      var it = HTML_KEYS[k]; if (!it) return;
      var off = (a.disabled || []).indexOf(k) >= 0, on = (a.active || []).indexOf(k) >= 0;
      var g = el('span', 'grp' + (off ? ' off' : ''));
      g.appendChild(el('span', null, it[0]));
      it[1].forEach(function (key) { g.appendChild(key === 'or' ? el('span', null, '/') : el('kbd', 'tui-key' + (off ? ' off' : on ? ' on' : ''), key)); });
      f.appendChild(g);
    });
    if (a.status) f.appendChild(el('span', 'tui-status' + (a.alert ? ' alert' : ''), a.status));
    return f;
  }
  function place(cv, css) { cv.className = 'tui-px'; for (var k in css) cv.style[k] = css[k]; return cv; }
  /**
   * The HUD as an overlay (position: absolute; inset: 0) for a play field.
   * sc: { health, weapons: [{ id, held, jammed } | null], clock ('8:12' or seconds), penalty, roomsCleared, exitLocked,
   *       allies: [{ ally, hp, glitch }], server: { hp, max, down, called }, uiScale (default 2), t }
   */
  function hudEl(sc) {
    ensureCss(); sc = sc || {};
    var k = sc.uiScale || 2, t = sc.t || 0.3, root = el('div', 'tui-hud'), m = 6 * k;
    root.appendChild(place(paintCanvas(120, 17, k, function (ctx, P) { paintHealth(ctx, P, { hp: sc.health == null ? 100 : sc.health, max: 100 }, t); }), { left: m + 'px', top: m + 'px' }));
    var slots = (sc.weapons || [{ id: 'red-pen', held: true }]).slice(0, 2).map(function (w) { return w ? { id: w.id, state: w.jammed ? 'jammed' : w.held ? 'held' : 'stowed' } : null; });
    root.appendChild(place(paintCanvas(76, 35, k, function (ctx, P) { paintWeapons(ctx, P, { slots: slots }, t); }), { left: m + 'px', top: (m + 22 * k) + 'px' }));
    root.appendChild(place(paintCanvas(96, 27, k, function (ctx, P) { paintClock(ctx, P, { remain: parseTime(sc.clock == null ? 600 : sc.clock), penalty: !!sc.penalty }, t); }), { right: m + 'px', top: m + 'px' }));
    root.appendChild(place(paintCanvas(92, 17, k, function (ctx, P) { paintRooms(ctx, P, { cleared: sc.roomsCleared || 0, locked: !!sc.exitLocked }, t); }), { right: m + 'px', top: (m + 31 * k) + 'px' }));
    var al = sc.allies || [];
    if (al.length) root.appendChild(place(paintCanvas(al.length * 52 - 2, 16, k, function (ctx, P) { paintAllies(ctx, P, { list: al }, t); }), { left: m + 'px', bottom: m + 'px' }));
    if (sc.server && !sc.server.down) root.appendChild(place(paintCanvas(190, 17, k, function (ctx, P) { paintServer(ctx, P, { hp: sc.server.hp, max: sc.server.max || 1500, called: sc.server.called }, t); }), { left: '50%', top: m + 'px', transform: 'translateX(-50%)' }));
    return root;
  }
  /** The event feed, bottom left above the Ally strip. a: { lines: [{ text, kind }], uiScale, bottom }. */
  function eventFeedEl(a) {
    ensureCss(); a = a || {};
    var lines = (a.lines || []).slice(-4), k = a.uiScale || 2;
    var w = Math.max(40, Math.max.apply(null, lines.map(function (l) { return measure(l.text || '', 'm') + 16; }).concat([40])));
    var h = Math.max(11, lines.length * 12 - 1);
    var cv = paintCanvas(w, h, k, function (ctx, P) { paintFeed(ctx, P, lines, h, a.t || 0); });
    return place(cv, { left: (6 * k) + 'px', bottom: (a.bottom != null ? a.bottom : 26 * k) + 'px' });
  }
  /** A warning, top centre. a: { text, sub, kind: 'tell' | 'lasting' (default lasting), icon, sabotage, uiScale, top }. */
  function warningEl(a) {
    ensureCss(); a = a || {};
    var sab = SABOTAGES[a.sabotage] || {}, tx = a.text || sab.lastTitle || sab.title || 'WARNING', txl = tx.toLowerCase();
    var icon = a.icon || sab.icon || (/jam/.test(txl) ? 'jam' : /lock|exit|door/.test(txl) ? 'lock' : /back|aim/.test(txl) ? 'back' : 'info');
    var sub = a.sub || '', w = Math.max(measure(tx, 'm'), measure(sub, 's')) + (a.kind === 'tell' ? 30 : 42), h = sub ? 24 : 17, k = a.uiScale || 2;
    var cv = paintCanvas(w, h, k, function (ctx, P) {
      var v = { icon: icon, title: tx, sub: sub };
      if (a.kind === 'tell') tellBox(ctx, P, w, h, v, a.frac == null ? null : a.frac, a.t || 0.3); else lastingBox(ctx, P, w, h, v, a.t || 0.3);
    });
    return place(cv, { left: '50%', top: (a.top != null ? a.top : 46 * k) + 'px', transform: 'translateX(-50%)' });
  }
  /** The repair panel, bottom centre. r: { way, hits, hitsRequired, marker, green: [a, b], wait 0..1, mash 0..1, uiScale, bottom }. */
  function repairEl(r) {
    ensureCss(); r = r || {};
    var k = r.uiScale || 2;
    var cv = paintCanvas(220, 58, k, function (ctx, P) { paintRepair(ctx, P, r, r.t || 0.3); });
    return place(cv, { left: '50%', bottom: (r.bottom != null ? r.bottom : 30 * k) + 'px', transform: 'translateX(-50%)' });
  }

  TenureAssets.ui = {
    components: components,
    render: render,
    drawInto: drawInto,
    // parametric painters at game scale (ctx, P = palette(), values, t)
    paint: { health: paintHealth, weapons: paintWeapons, clock: paintClock, rooms: paintRooms, server: paintServer, allies: paintAllies,
      repair: paintRepair, feed: paintFeed, legend: paintLegend, mark: paintMark, cursor: paintCursor, button: button, keycap: keycap, tell: tellBox, lasting: lastingBox },
    // DOM adapters (screens.html looks these up by name)
    mark: markEl, soundToggle: soundToggleEl, controlsLegend: controlsLegendEl,
    hud: hudEl, warning: warningEl, repair: repairEl, eventFeed: eventFeedEl,
    font: { text: text, measure: measure, glyphs: { s: FONT_S, m: FONT_M } },
    draw: { box: box, rect: rect, stripes: stripes, pic: pic, healthBar: healthBar, dotted: dotted, ring: ringPx },
    palette: pal,
    format: { time: fmtTime, parseTime: parseTime },
    allies: ALLIES, version: VERSION
  };
})();
