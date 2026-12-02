// Enemies of "The Art of Tenure": grunt (auto-grader), drone (chatbot drone),
// slide-bot (projector robot), the Server, and the spawn effect.
// Voxel models in the format of CONTRACT.md (16 voxels per tile), built with a
// small box builder below. Every animation frame is TenureKit.variant(base, edits)
// of its base model; the edits are the voxel difference to the posed frame.
// Machines are cyan, teal and cold white; red ('threat') only on attacking eyes,
// inked stamps, firing muzzles, enemy shots and alarms (THREAT-RED).
(function () {
  'use strict';
  var root = window.TenureAssets = window.TenureAssets || {};

  // ---------------------------------------------------------------- builder

  function Grid(w, d, h) {
    this.w = w; this.d = d; this.h = h;
    this.v = [];
    for (var i = 0; i < w * d * h; i++) this.v.push('.');
  }
  Grid.prototype.inside = function (x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.d && z < this.h;
  };
  Grid.prototype.idx = function (x, y, z) { return (z * this.d + y) * this.w + x; };
  Grid.prototype.set = function (x, y, z, c) {
    if (this.inside(x, y, z)) this.v[this.idx(x, y, z)] = c;
    return this;
  };
  Grid.prototype.get = function (x, y, z) {
    return this.inside(x, y, z) ? this.v[this.idx(x, y, z)] : '.';
  };
  // Inclusive box; corners in any order.
  Grid.prototype.box = function (x0, y0, z0, x1, y1, z1, c) {
    var ax = Math.min(x0, x1), bx = Math.max(x0, x1);
    var ay = Math.min(y0, y1), by = Math.max(y0, y1);
    var az = Math.min(z0, z1), bz = Math.max(z0, z1);
    for (var z = az; z <= bz; z++) for (var y = ay; y <= by; y++) for (var x = ax; x <= bx; x++) this.set(x, y, z, c);
    return this;
  };
  // Replace colour a by b inside a box (whole grid when no box is given).
  Grid.prototype.recolor = function (a, b, x0, y0, z0, x1, y1, z1) {
    if (x0 === undefined) { x0 = 0; y0 = 0; z0 = 0; x1 = this.w - 1; y1 = this.d - 1; z1 = this.h - 1; }
    for (var z = z0; z <= z1; z++) for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      if (this.get(x, y, z) === a) this.set(x, y, z, b);
    }
    return this;
  };
  // Move every voxel matching pred(x,y,z,c) by (dx,dy,dz); the moved voxels win.
  Grid.prototype.shift = function (pred, dx, dy, dz) {
    var moved = [];
    for (var z = 0; z < this.h; z++) for (var y = 0; y < this.d; y++) for (var x = 0; x < this.w; x++) {
      var c = this.get(x, y, z);
      if (c !== '.' && pred(x, y, z, c)) { moved.push([x + dx, y + dy, z + dz, c]); this.set(x, y, z, '.'); }
    }
    for (var i = 0; i < moved.length; i++) this.set(moved[i][0], moved[i][1], moved[i][2], moved[i][3]);
    return this;
  };
  // Filled disc in one layer around (cx, cy).
  Grid.prototype.disc = function (cx, cy, r, z, c) {
    for (var y = 0; y < this.d; y++) for (var x = 0; x < this.w; x++) {
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r + r * 0.6) this.set(x, y, z, c);
    }
    return this;
  };
  Grid.prototype.clone = function () {
    var g = new Grid(this.w, this.d, this.h);
    g.v = this.v.slice();
    return g;
  };
  Grid.prototype.layers = function () {
    var out = [];
    for (var z = 0; z < this.h; z++) {
      var rows = [];
      for (var y = 0; y < this.d; y++) {
        var s = '';
        for (var x = 0; x < this.w; x++) s += this.v[this.idx(x, y, z)];
        rows.push(s);
      }
      out.push(rows);
    }
    return out;
  };

  // Small deterministic random numbers for scatter (sparks, paper, debris).
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function kit() { return window.TenureKit; }

  function localVariant(m, edits) {
    var layers = m.layers.map(function (l) { return l.map(function (r) { return r.split(''); }); });
    edits.forEach(function (e) {
      if (layers[e.z] && layers[e.z][e.y] && e.x >= 0 && e.x < layers[e.z][e.y].length) layers[e.z][e.y][e.x] = e.c;
    });
    var out = {};
    for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) out[k] = m[k];
    out.layers = layers.map(function (l) { return l.map(function (r) { return r.join(''); }); });
    return out;
  }

  function variant(m, edits) {
    var K = kit();
    return K && typeof K.variant === 'function' ? K.variant(m, edits) : localVariant(m, edits);
  }

  function makeModel(meta, g) {
    var m = {
      id: meta.id,
      name: meta.name,
      record: meta.record || '',
      size: [g.w, g.d, g.h],
      colors: meta.colors,
      layers: g.layers()
    };
    if (meta.origin) m.origin = meta.origin;
    m.lift = meta.lift || 0;
    if (meta.note) m.note = meta.note;
    if (meta.screen) m.screen = meta.screen;
    return m;
  }

  // A frame = variant of the base model with the voxel difference to the posed grid.
  function frameOf(base, baseGrid, g, props) {
    var edits = [];
    for (var z = 0; z < g.h; z++) for (var y = 0; y < g.d; y++) for (var x = 0; x < g.w; x++) {
      var c = g.get(x, y, z);
      if (c !== baseGrid.get(x, y, z)) edits.push({ x: x, y: y, z: z, c: c });
    }
    var f = variant(base, edits);
    if (props) for (var k in props) if (Object.prototype.hasOwnProperty.call(props, k)) f[k] = props[k];
    return f;
  }

  // Hit flash: the whole silhouette in cold white for one frame, then back.
  function flashOf(base) {
    var f = variant(base, []);
    var cols = {};
    for (var ch in base.colors) if (Object.prototype.hasOwnProperty.call(base.colors, ch)) cols[ch] = 'ink';
    f.colors = cols;
    return f;
  }

  // "Printed" spawn: the machine appears layer by layer from the floor up,
  // the newest layer drawn in bright machine cyan.
  function spawnFrames(base, baseGrid, steps, props) {
    var frames = [];
    var top = 0;
    for (var z = 0; z < baseGrid.h; z++) for (var i = 0; i < baseGrid.w * baseGrid.d; i++) {
      if (baseGrid.v[z * baseGrid.w * baseGrid.d + i] !== '.') top = z;
    }
    for (var s = 1; s <= steps; s++) {
      var cut = Math.round(top * s / steps);
      var g = baseGrid.clone();
      for (var zz = 0; zz < g.h; zz++) for (var yy = 0; yy < g.d; yy++) for (var xx = 0; xx < g.w; xx++) {
        var c = g.get(xx, yy, zz);
        if (c === '.') continue;
        if (zz > cut) g.set(xx, yy, zz, '.');
        else if (zz === cut && s < steps) g.set(xx, yy, zz, 'A');
      }
      frames.push(frameOf(base, baseGrid, g, props));
    }
    frames.push(variant(base, []));
    frames.forEach(function (f) {
      if (!f.colors.A) {
        var cols = {};
        for (var k in f.colors) if (Object.prototype.hasOwnProperty.call(f.colors, k)) cols[k] = f.colors[k];
        cols.A = MACHINE_COLORS.A;
        f.colors = cols;
      }
    });
    return frames;
  }

  function anim(id, name, model, fps, loop, frames, note) {
    return { id: id, name: name, model: model, fps: fps, loop: loop, frames: frames, note: note || '' };
  }

  // Colour keys shared by all machines: tokens only (CONCEPT.md: shaded tokens like
  // 'teal*0.7' stay themed), so the palette switch recolours everything.
  // At most five body colours plus the dark per model; 'r' only on attack parts.
  var MACHINE_COLORS = {
    a: 'machine',      // bright cyan: lit details (eyes, LEDs, scan lines)
    b: 'teal',         // casing
    w: 'wallEdge',     // pale cold white-cyan casing
    i: 'ink',          // paper, slides, text lines
    l: 'line',         // dark joints and frames
    d: 'teal*0.62',    // deep teal for recessed parts
    k: 'outline',      // screens, slots (themed dark)
    r: 'threat',       // red: attack parts, shots, alarms only
    s: 'signal',       // amber: hazard stripes, sparks
    A: 'machine*1.4'   // spawn print head (brighter than the casing)
  };
  function colorsOf(keys) {
    var c = {};
    keys.split('').forEach(function (ch) { c[ch] = MACHINE_COLORS[ch]; });
    c.A = MACHINE_COLORS.A;
    return c;
  }

  // ------------------------------------------------------------------ grunt
  // The auto-grader: a boxy exam scanner on short legs. 10 x 10 x 16.
  // Face = a scanner window with the scan line as its eye; exams wait in the tray on
  // top, a graded sheet hangs out of the front slot; the right arm carries the
  // red-ink stamp (its contact attack). Red only while it attacks (FEEDBACK [enemies] 3).
  // pose: legL / legR [dy, dz], bob, lean (forward in y), scan (row 0..2 or -1 = off),
  //       eye ('a' normal, 'r' attacking), stamp ('rest' | 'up' | 'slam'), flutter
  function gruntGrid(p) {
    p = p || {};
    var g = new Grid(10, 10, 16);
    var bob = p.bob || 0, ln = p.lean || 0;
    function leg(lx, pose) {
      var dy = pose ? pose[0] : 0, dz = pose ? pose[1] : 0;
      g.box(lx, 4 + dy, dz + 1, lx + 1, 5 + dy, 3 + bob, 'l');
      g.box(lx, 3 + dy, dz, lx + 1, 6 + dy, dz, 'b');
    }
    leg(2, p.legL);
    leg(6, p.legR);
    var z0 = 4 + bob, fy = 7 + ln;
    g.box(2, 3 + ln, z0, 7, 6 + ln, z0, 'l');                        // hip
    g.box(1, 2 + ln, z0 + 1, 8, 7 + ln, z0 + 7, 'b');                // body
    g.box(1, 2 + ln, z0 + 7, 8, 7 + ln, z0 + 7, 'a');                // lit top rim
    g.box(2, 3 + ln, z0 + 7, 7, 6 + ln, z0 + 7, 'w');                // lid
    g.box(1, 2 + ln, z0 + 1, 8, 7 + ln, z0 + 1, 'd');                // dark base band
    // front: output slot with a graded sheet, scanner window with the scan line
    g.box(3, fy, z0 + 2, 6, fy, z0 + 2, 'k');
    g.box(3, fy + 1, z0 + 2, 6, fy + 1, z0 + 2, 'i');
    g.box(2, fy, z0 + 4, 7, fy, z0 + 6, 'k');
    if (p.scan !== -1) {
      var sz = z0 + 4 + (p.scan === undefined ? 1 : p.scan);
      g.box(2, fy, sz, 7, fy, sz, p.eye || 'a');
    }
    g.box(1, fy + 1, z0 + 7, 8, fy + 1, z0 + 7, 'w');                // visor: a frown
    // barcode label on the right side
    g.box(8, 3 + ln, z0 + 3, 8, 6 + ln, z0 + 4, 'i');
    g.box(8, 4 + ln, z0 + 3, 8, 4 + ln, z0 + 4, 'k');
    g.box(8, 6 + ln, z0 + 3, 8, 6 + ln, z0 + 4, 'k');
    // paper tray on top with ungraded exams
    g.box(2, 2 + ln, z0 + 8, 7, 4 + ln, z0 + 8, 'l');
    g.box(3, 2 + ln, z0 + 9, 6, 3 + ln, z0 + 9, 'i');
    var fl = p.flutter ? 1 : 0;
    g.box(3 + fl, 2 + ln, z0 + 10, 5 + fl, 2 + ln, z0 + 10, 'i');
    // left arm
    g.box(0, 4 + ln, z0 + 3, 0, 5 + ln, z0 + 6, 'l');
    g.box(0, 4 + ln, z0 + 2, 0, 5 + ln, z0 + 2, 'w');
    // right arm and the red-ink stamp
    var st = p.stamp || 'rest';
    if (st === 'rest') {
      g.box(9, 4 + ln, z0 + 5, 9, 5 + ln, z0 + 6, 'l');
      g.box(9, 6 + ln, z0 + 4, 9, 7 + ln, z0 + 4, 'l');
      g.box(9, 8, z0 + 2, 9, 8, z0 + 3, 'l');
      g.box(8, 8, z0, 9, 9, z0 + 1, 'w');
      g.box(8, 8, z0 - 1, 9, 9, z0 - 1, p.pad || 'k');               // inked red only while attacking
    } else if (st === 'up') {
      g.box(9, 4 + ln, z0 + 5, 9, 5 + ln, z0 + 8, 'l');
      g.box(9, 6 + ln, z0 + 8, 9, 7 + ln, z0 + 8, 'l');
      g.box(8, 8, z0 + 10, 9, 9, z0 + 11, 'w');
      g.box(9, 8, z0 + 9, 9, 8, z0 + 9, 'l');
      g.box(8, 8, z0 + 9, 8, 9, z0 + 9, 'r');
      g.set(9, 9, z0 + 9, 'r');
    } else {
      g.box(9, 4 + ln, z0 + 5, 9, 5 + ln, z0 + 6, 'l');
      g.box(9, 6 + ln, z0 + 3, 9, 7 + ln, z0 + 4, 'l');
      g.box(9, 8, 3, 9, 8, z0 + 2, 'l');
      g.box(8, 8, 1, 9, 9, 2, 'w');
      g.box(8, 8, 0, 9, 9, 0, 'r');
      g.box(6, 9, 0, 7, 9, 0, 'r');                                   // red ink splash
    }
    return g;
  }

  // Death in 5 frames: sparks and eye out, the tray pops, the body breaks into the
  // casing and the tray, both fall, a low scrap pile with graded exams stays.
  function gruntDestroyedGrid(step) {
    var g;
    if (step === 0) {
      g = gruntGrid({ scan: -1 });
      g.box(2, 3, 13, 3, 3, 13, 'a').box(7, 7, 9, 7, 7, 10, 'a');    // sparks
      g.shift(function (x, y, z) { return z >= 12; }, 0, 0, 1);       // tray jumps
      return g;
    }
    g = new Grid(10, 10, 16);
    if (step === 1) {
      g.box(2, 4, 0, 3, 5, 2, 'l').box(6, 4, 0, 7, 5, 2, 'l');
      g.box(2, 3, 0, 3, 6, 0, 'b').box(6, 3, 0, 7, 6, 0, 'b');
      g.box(2, 3, 3, 7, 6, 3, 'l');
      g.box(1, 2, 4, 8, 7, 10, 'b').box(1, 2, 4, 8, 7, 4, 'd');
      g.box(1, 2, 10, 8, 7, 10, 'a').box(2, 3, 10, 7, 6, 10, 'w');
      g.box(2, 7, 7, 7, 7, 9, 'k');
      g.box(3, 7, 5, 6, 7, 5, 'k');
      g.box(8, 8, 0, 9, 9, 1, 'w');
      g.box(1, 1, 13, 6, 3, 13, 'l');                                 // tray flies off
      g.box(1, 4, 15, 2, 4, 15, 'i').box(6, 0, 14, 7, 0, 14, 'i').box(8, 5, 12, 9, 5, 12, 'i');
      return g;
    }
    if (step === 2) {
      g.box(2, 4, 0, 3, 5, 1, 'l').box(6, 5, 0, 7, 6, 0, 'l');
      g.box(1, 2, 1, 8, 7, 7, 'b').box(1, 2, 1, 8, 7, 1, 'd');
      g.box(1, 2, 7, 8, 7, 7, 'a').box(2, 3, 7, 7, 6, 7, 'w');
      g.box(2, 7, 4, 7, 7, 6, 'k');
      g.box(8, 8, 0, 9, 9, 1, 'w');
      g.box(0, 0, 10, 5, 2, 10, 'l');
      g.box(0, 5, 12, 1, 5, 12, 'i').box(7, 0, 11, 8, 0, 11, 'i').box(8, 4, 9, 9, 4, 9, 'i').box(4, 9, 8, 5, 9, 8, 'i');
      return g;
    }
    if (step === 3) {
      // the casing tips over backwards, face up; the tray lands behind it
      g.box(1, 1, 0, 8, 6, 4, 'b').box(1, 1, 4, 8, 6, 4, 'a');
      g.box(2, 2, 4, 7, 5, 4, 'w').box(2, 6, 1, 7, 6, 3, 'k');
      g.box(3, 4, 4, 6, 4, 4, 'k');
      g.box(1, 7, 0, 2, 8, 0, 'l').box(6, 8, 0, 7, 9, 0, 'l');
      g.box(8, 8, 0, 9, 9, 1, 'w');
      g.box(0, 0, 2, 5, 0, 3, 'l');
      g.box(0, 5, 7, 1, 5, 7, 'i').box(7, 0, 6, 8, 0, 6, 'i').box(8, 7, 4, 9, 7, 4, 'i').box(3, 9, 3, 4, 9, 3, 'i');
      return g;
    }
    // step 4: a low scrap pile with graded exams around it
    g.box(2, 2, 0, 7, 6, 2, 'b').box(2, 2, 0, 7, 6, 0, 'd').box(2, 2, 2, 7, 6, 2, 'a');
    g.box(3, 3, 2, 6, 5, 2, 'w').box(4, 4, 2, 5, 4, 2, 'k');
    g.box(1, 7, 0, 2, 8, 0, 'l').box(7, 0, 0, 8, 1, 0, 'l').box(8, 7, 0, 9, 8, 0, 'w');
    g.box(0, 1, 0, 3, 1, 0, 'l');
    g.box(0, 4, 0, 0, 5, 0, 'i').box(1, 9, 0, 2, 9, 0, 'i').box(4, 8, 0, 5, 8, 0, 'i');
    g.box(8, 3, 0, 9, 3, 0, 'i').box(3, 0, 0, 4, 0, 0, 'i').box(6, 8, 0, 6, 9, 0, 'i');
    g.box(8, 9, 0, 9, 9, 0, 'w');                                      // the stamp, face down
    return g;
  }

  function buildGrunt(out) {
    var g0 = gruntGrid({});
    var base = makeModel({
      id: 'grunt',
      name: 'Grunt (auto-grader)',
      record: 'tenure.gameplay#Record:Enemy[grunt]',
      colors: colorsOf('abwildkr')
    }, g0);
    out.models.grunt = base;
    var F = function (p) { return frameOf(base, g0, gruntGrid(p)); };
    out.animations['grunt-idle'] = anim('grunt-idle', 'grunt idle', 'grunt', 2, true,
      [F({ scan: 1 }), F({ scan: 2 })],
      'The scan line steps through its window, looking for something to grade.');
    out.animations['grunt-walk'] = anim('grunt-walk', 'grunt run', 'grunt', 8, true, [
      F({ legL: [1, 1], legR: [-1, 0] }),
      F({ bob: 1, flutter: 1 }),
      F({ legL: [-1, 0], legR: [1, 1] }),
      F({ bob: 1, flutter: 1 })
    ], 'Contact, pass, contact, pass: short quick steps, the body bobs, the top exam flutters. 3 tiles per second.');
    out.animations['grunt-attack'] = anim('grunt-attack', 'grunt stamp', 'grunt', 12, false, [
      F({ stamp: 'up', eye: 'r', scan: 2 }),
      F({ stamp: 'slam', eye: 'r', scan: 1, lean: 1, bob: -1 }),
      F({ stamp: 'rest', scan: 1, pad: 'r' })
    ], 'Wind-up: eye red, stamp up. Slam: GRADED, in red ink. Settle. One stamp per attackSeconds (1.0 s).');
    out.animations['grunt-hit'] = anim('grunt-hit', 'grunt hit', 'grunt', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal.');
    out.animations['grunt-destroyed'] = anim('grunt-destroyed', 'grunt destroyed', 'grunt', 10, false,
      [0, 1, 2, 3, 4].map(function (s) { return frameOf(base, g0, gruntDestroyedGrid(s)); }),
      'Sparks and the eye goes out, the tray pops, the casing tips over, a scrap pile with graded exams stays.');
    out.animations['grunt-spawn'] = anim('grunt-spawn', 'grunt spawn', 'grunt', 12, false,
      spawnFrames(base, g0, 7), 'Printed layer by layer from the floor up; the cyan line is the print head.');
  }


  // ------------------------------------------------------------------ drone
  // The chatbot drone: a hovering disc with one eye and a speech bubble on a stalk.
  // 11 x 11 x 12, lift 6. Before every shot the typing dots fill red one by one and
  // the bubble grows (DRONE-FIRE: the player sees it aim for droneAimSeconds = 0.5 s).
  // pose: lights (0..3 rim light step), eye ('a' | 'r' | 'k'), bubble (0 none, 1 normal,
  //       2 bigger, 3 biggest), dots (red dots 0..3), back (recoil in y), flash, tilt
  function droneGrid(p) {
    p = p || {};
    var g = new Grid(11, 11, 12);
    var c = 5;
    g.disc(c, c, 3, 0, 'd');                                         // underside
    g.disc(c, c, 1, 0, 'a');                                         // thruster glow
    g.disc(c, c, 5, 1, 'b');                                         // rim
    g.disc(c, c, 5, 2, 'w');                                         // top plate
    g.disc(c, c, 3, 3, 'b');                                         // dome
    g.disc(c, c, 1, 4, 'w');
    // rim lights run around the disc
    var ring = [[5, 0], [9, 2], [10, 6], [8, 9], [2, 9], [0, 6], [1, 2], [5, 10]];
    var step = p.lights || 0;
    ring.forEach(function (q, i) { if ((i + step) % 4 === 0 && q[1] !== 10) g.set(q[0], q[1], 1, 'a'); });
    // the eye on the front of the rim
    g.box(4, 10, 1, 6, 10, 2, 'k');
    g.set(5, 10, 1, p.eye || 'a').set(5, 10, 2, p.eye || 'a');
    // speech bubble on a stalk, typing dots on its front
    var b = p.bubble === undefined ? 1 : p.bubble;
    g.box(5, 5, 5, 5, 5, 5, 'l');
    if (b > 0) {
      var x0 = 3 - b, x1 = 7 + b, z0 = 6, z1 = 8 + b;
      g.box(x0, 4, z0, x1, 5, z1, 'i');
      [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].forEach(function (q) { g.box(q[0], 4, q[1], q[0], 5, q[1], '.'); });
      g.box(3, 5, 5, 4, 5, 5, 'i');                                  // bubble tail
      var dz = Math.round((z0 + z1) / 2);
      var red = p.dots || 0;
      [3, 5, 7].forEach(function (x, i) { g.box(x, 5, dz, x, 5, dz, i < red ? 'r' : 'b'); });
    }
    if (p.tilt) {                                                    // lean into the move
      g.shift(function (x, y, z) { return z <= 4 && y >= 7; }, 0, 0, -1 + (p.tilt > 0 ? 0 : 0));
      g.shift(function (x, y, z) { return z >= 5; }, 0, -1, 0);
    }
    if (p.back) g.shift(function () { return true; }, 0, -p.back, 0);
    if (p.flash) {
      g.box(4, 10, 1, 6, 10, 2, 'r');
      g.set(5, 10, 1, 'i').set(5, 10, 2, 'i');
    }
    return g;
  }

  function droneDestroyedGrid(step) {
    var g;
    if (step === 0) {
      g = droneGrid({ eye: 'k', bubble: 1 });
      g.box(2, 3, 3, 3, 3, 3, 'a').box(8, 7, 2, 8, 7, 3, 'a');
      return g;
    }
    if (step === 1) {                                                // the bubble pops
      g = droneGrid({ eye: 'k', bubble: 0 });
      g.box(1, 4, 9, 2, 4, 9, 'i').box(8, 4, 10, 9, 4, 10, 'i').box(4, 3, 11, 5, 3, 11, 'i').box(6, 5, 7, 7, 5, 7, 'i');
      g.box(9, 6, 3, 9, 6, 4, 'a');
      return g;
    }
    g = new Grid(11, 11, 12);
    if (step === 2) {                                                // tilts and falls
      g.disc(5, 5, 5, 3, 'b').disc(5, 5, 5, 4, 'w').disc(5, 5, 3, 5, 'b');
      g.shift(function (x, y, z) { return x >= 6; }, 0, 0, -2);
      g.shift(function (x, y, z) { return x >= 3 && x < 6; }, 0, 0, -1);
      g.box(0, 2, 9, 1, 2, 9, 'i').box(9, 3, 8, 10, 3, 8, 'i').box(4, 1, 10, 5, 1, 10, 'i');
      return g;
    }
    if (step === 3) {                                                // hits the floor
      g.disc(5, 5, 5, 0, 'b').disc(5, 5, 5, 1, 'w').disc(5, 5, 3, 2, 'b');
      g.shift(function (x, y, z) { return x <= 3; }, 0, 0, 1);
      g.box(4, 10, 0, 6, 10, 0, 'k');
      g.box(0, 1, 3, 1, 1, 3, 'i').box(9, 2, 2, 10, 2, 2, 'i').box(3, 0, 4, 4, 0, 4, 'i');
      return g;
    }
    // step 4: a cracked disc with bubble shards around it
    g.disc(5, 5, 5, 0, 'b').disc(5, 5, 4, 1, 'w').disc(5, 5, 2, 1, 'd');
    g.box(3, 5, 1, 7, 5, 1, 'k').box(5, 3, 1, 5, 7, 1, 'k');
    g.box(0, 0, 0, 1, 0, 0, 'i').box(9, 0, 0, 10, 0, 0, 'i').box(0, 9, 0, 0, 10, 0, 'i').box(9, 10, 0, 10, 10, 0, 'i');
    g.box(4, 10, 0, 6, 10, 0, 'k');
    return g;
  }

  function buildDrone(out) {
    var g0 = droneGrid({});
    var base = makeModel({
      id: 'drone',
      name: 'Drone (chatbot drone)',
      record: 'tenure.gameplay#Record:Enemy[drone]',
      colors: colorsOf('abwidlkr'),
      lift: 6
    }, g0);
    out.models.drone = base;
    var F = function (p, lift) { return frameOf(base, g0, droneGrid(p), lift === undefined ? null : { lift: lift }); };
    out.animations['drone-hover'] = anim('drone-hover', 'drone hover', 'drone', 6, true, [
      F({ lights: 0 }, 6), F({ lights: 1 }, 7), F({ lights: 2 }, 6), F({ lights: 3 }, 5)
    ], 'lift 6, 7, 6, 5; the rim lights run round, the shadow stays.');
    out.animations['drone-move'] = anim('drone-move', 'drone move', 'drone', 6, true, [
      F({ lights: 0, tilt: 1 }, 6), F({ lights: 1, tilt: 1 }, 6), F({ lights: 2, tilt: 1 }, 5), F({ lights: 3, tilt: 1 }, 5)
    ], 'Leans into the move, the bubble trails behind. 2.5 tiles per second.');
    out.animations['drone-aim'] = anim('drone-aim', 'drone aim (tell)', 'drone', 6, false, [
      F({ dots: 1, bubble: 1 }), F({ dots: 2, bubble: 2 }), F({ dots: 3, bubble: 3, eye: 'r' })
    ], 'The tell: typing dots fill red one by one, the bubble grows, the eye turns red; 3 frames = 0.5 s = droneAimSeconds. The last frame holds until the shot.');
    out.animations['drone-shoot'] = anim('drone-shoot', 'drone shoot', 'drone', 12, false, [
      F({ dots: 3, bubble: 3, eye: 'r', back: 1, flash: 1 }), F({ bubble: 1, back: 1 }), F({ bubble: 1 })
    ], 'Recoil 1 voxel back, muzzle flash at the eye on frame 1 only, the bubble empties, settle.');
    out.animations['drone-hit'] = anim('drone-hit', 'drone hit', 'drone', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal.');
    out.animations['drone-destroyed'] = anim('drone-destroyed', 'drone destroyed', 'drone', 10, false, [
      frameOf(base, g0, droneDestroyedGrid(0), { lift: 6 }),
      frameOf(base, g0, droneDestroyedGrid(1), { lift: 5 }),
      frameOf(base, g0, droneDestroyedGrid(2), { lift: 2 }),
      frameOf(base, g0, droneDestroyedGrid(3), { lift: 0 }),
      frameOf(base, g0, droneDestroyedGrid(4), { lift: 0 })
    ], 'Eye out and sparks, the bubble pops into shards, the disc tilts and drops, a cracked disc stays on the floor.');
    out.animations['drone-spawn'] = anim('drone-spawn', 'drone spawn', 'drone', 12, false,
      spawnFrames(base, g0, 6), 'Printed in the air, from the underside up.');

    // The shot: a red bubble fragment of confident nonsense with an ink core.
    var sg = new Grid(4, 4, 4);
    sg.box(0, 1, 1, 2, 2, 3, 'r').box(0, 1, 1, 0, 2, 1, '.').box(2, 1, 3, 2, 2, 3, '.');
    sg.box(1, 2, 2, 1, 2, 2, 'i').box(1, 1, 2, 1, 1, 2, 'i');
    sg.box(0, 2, 0, 0, 2, 0, 'r');
    out.models['drone-shot'] = makeModel({
      id: 'drone-shot',
      name: 'Drone shot (confident nonsense)',
      record: 'tenure.gameplay#Requirements[DRONE-FIRE]',
      colors: colorsOf('ri'),
      lift: 7,
      note: 'A red bubble fragment with an ink core, 3 voxels, flies at droneShotSpeedTilesPerSec (6) up to droneShotRangeTiles (8). Damage 6.'
    }, sg);
  }

  // -------------------------------------------------------------- slide-bot
  // The projector robot: wide and heavy, a projector head with one big lens, a slide
  // carousel on top and slide 47 of 212 (three bullet points) on its chest. 14 x 14 x 18.
  // pose: legL / legR [dy, dz], bob, lean (upper body in y), arms ('rest' | 'up' | 'push'),
  //       lens ('a' | 'r' | 'k'), flash, carousel (0..1 rotation step)
  function slideGrid(p) {
    p = p || {};
    var g = new Grid(14, 14, 18);
    var bob = p.bob || 0;
    function leg(lx, pose) {
      var dy = pose ? pose[0] : 0, dz = pose ? pose[1] : 0;
      g.box(lx, 5 + dy, dz + 1, lx + 2, 8 + dy, 3 + bob, 'd');
      g.box(lx - 1, 4 + dy, dz, lx + 3, 10 + dy, dz, 'l');
    }
    leg(3, p.legL);
    leg(8, p.legR);
    var up = new Grid(14, 14, 18);                                 // upper body, shifted as one
    var u = function () { return up; };
    up.box(3, 4, 4, 10, 9, 4, 'l');                                  // pelvis
    up.box(2, 3, 5, 11, 10, 11, 'b');                                // torso
    up.box(1, 3, 11, 12, 10, 11, 'w');                               // shoulders
    up.box(2, 3, 5, 11, 10, 5, 'd');
    // the slide: a title bar and three bullet points on white
    up.box(3, 10, 5, 10, 10, 11, 'i');
    up.box(4, 10, 11, 9, 10, 11, 'b');
    [10, 8, 6].forEach(function (z, i) {
      up.set(4, 10, z, 'k');
      up.box(6, 10, z, i === 1 ? 8 : 9, 10, z, 'l');
    });
    // neck and the wide projector head, wider than the body
    up.box(5, 5, 12, 8, 8, 12, 'l');
    up.box(1, 3, 13, 12, 10, 16, 'w');
    up.box(1, 3, 13, 12, 10, 13, 'd');                               // dark chin band
    up.box(12, 4, 14, 12, 8, 14, 'd').box(12, 4, 16, 12, 8, 16, 'd'); // vents
    // the big lens: a dark barrel with the lit glass
    up.box(4, 11, 13, 9, 12, 16, 'l');
    up.box(5, 12, 14, 8, 12, 15, p.lens || 'a');
    up.box(5, 11, 14, 8, 11, 15, 'k');
    // slide carousel on top: a ring of slots that turns
    up.disc(6.5, 6.5, 3.6, 17, 'b');
    up.box(6, 6, 17, 7, 7, 17, 'l');
    var slots = [[3, 6], [10, 7], [6, 3], [7, 10], [4, 4], [9, 9], [3, 7], [10, 6], [7, 3], [6, 10], [9, 4], [4, 9]];
    var cs = p.carousel || 0;
    slots.forEach(function (q, i) { if (i % 2 === cs) up.set(q[0], q[1], 17, 'i'); });
    // arms
    var ar = p.arms || 'rest';
    [0, 13].forEach(function (ax) {
      if (ar === 'rest') {
        up.box(ax, 5, 8, ax, 8, 11, 'l');
        up.box(ax, 5, 5, ax, 8, 7, 'w');
      } else if (ar === 'up') {
        up.box(ax, 5, 10, ax, 8, 13, 'l');
        up.box(ax, 5, 14, ax, 8, 15, 'w');
      } else {
        up.box(ax, 5, 9, ax, 10, 10, 'l');
        up.box(ax, 11, 8, ax, 13, 10, 'w');
      }
    });
    if (p.flash) {
      up.box(5, 13, 13, 8, 13, 16, 'r');
      up.box(6, 13, 14, 7, 13, 15, 'i');
      up.box(4, 12, 14, 9, 12, 15, 'r');
    }
    var ln = p.lean || 0;
    for (var z = 0; z < 18; z++) for (var y = 0; y < 14; y++) for (var x = 0; x < 14; x++) {
      var c = up.get(x, y, z);
      if (c !== '.') g.set(x, y + ln, z + bob, c);
    }
    return g;
  }

  function slideDestroyedGrid(step) {
    var g;
    if (step === 0) {
      g = slideGrid({ lens: 'k' });
      g.box(2, 9, 15, 3, 9, 15, 'a').box(12, 4, 12, 12, 4, 13, 'a').box(9, 10, 8, 10, 10, 8, 'a');
      g.shift(function (x, y, z) { return z === 17; }, 0, 0, 0);
      return g;
    }
    if (step === 1) {                                                // carousel pops, slides fly
      g = slideGrid({ lens: 'k', bob: -1 });
      g.box(0, 0, 0, 13, 13, 0, '.');
      g.box(2, 4, 0, 6, 10, 0, 'l').box(7, 4, 0, 11, 10, 0, 'l');
      g.shift(function (x, y, z) { return z === 16; }, -2, -1, 1);
      g.box(0, 2, 17, 1, 2, 17, 'i').box(11, 1, 17, 12, 1, 17, 'i').box(12, 9, 17, 13, 9, 17, 'i').box(1, 11, 16, 2, 11, 16, 'i');
      return g;
    }
    g = new Grid(14, 14, 18);
    if (step === 2) {                                                // the head drops, the torso sags
      g.box(2, 4, 0, 6, 10, 0, 'l').box(7, 4, 0, 11, 10, 0, 'l');
      g.box(3, 5, 1, 10, 8, 2, 'd');
      g.box(1, 3, 3, 12, 10, 8, 'b').box(1, 3, 8, 12, 10, 8, 'w');
      g.box(3, 10, 4, 10, 10, 7, 'i');
      g.box(2, 3, 9, 11, 10, 11, 'w').box(5, 11, 9, 8, 12, 11, 'l').box(6, 12, 10, 7, 12, 10, 'k');
      g.shift(function (x, y, z) { return z >= 9 && x >= 7; }, 0, 0, -1);
      g.box(0, 5, 3, 0, 8, 6, 'l').box(13, 6, 2, 13, 9, 4, 'w');
      g.box(0, 1, 14, 1, 1, 14, 'i').box(12, 0, 15, 13, 0, 15, 'i').box(11, 12, 13, 12, 12, 13, 'i').box(3, 13, 12, 4, 13, 12, 'i');
      return g;
    }
    if (step === 3) {                                                // falls forward, slide down
      g.box(1, 2, 0, 12, 11, 3, 'b').box(1, 2, 3, 12, 11, 3, 'w');
      g.box(3, 12, 0, 10, 13, 2, 'w').box(5, 13, 0, 8, 13, 1, 'l');
      g.box(2, 0, 0, 6, 1, 0, 'l').box(8, 0, 0, 11, 1, 1, 'l');
      g.box(4, 5, 4, 9, 8, 4, 'k');
      g.box(0, 3, 8, 1, 3, 8, 'i').box(12, 1, 9, 13, 1, 9, 'i').box(12, 8, 6, 13, 8, 6, 'i').box(2, 12, 5, 3, 12, 5, 'i');
      return g;
    }
    // step 4: a heavy scrap pile, the lens on top, slides all around
    g.box(1, 2, 0, 12, 11, 2, 'b').box(1, 2, 2, 12, 11, 2, 'w').box(2, 3, 2, 11, 10, 2, 'd');
    g.box(3, 12, 0, 10, 13, 1, 'w').box(5, 13, 0, 8, 13, 0, 'l');
    g.box(5, 5, 3, 8, 8, 3, 'l').box(6, 6, 3, 7, 7, 3, 'k');
    g.box(0, 0, 0, 1, 0, 0, 'i').box(12, 0, 0, 13, 0, 0, 'i').box(0, 12, 0, 1, 12, 0, 'i').box(12, 13, 0, 13, 13, 0, 'i');
    g.box(13, 6, 0, 13, 7, 0, 'i').box(0, 6, 0, 0, 7, 0, 'i');
    return g;
  }

  function buildSlideBot(out) {
    var g0 = slideGrid({});
    var base = makeModel({
      id: 'slide-bot',
      name: 'Slide-bot (projector robot)',
      record: 'tenure.gameplay#Record:Enemy[slide-bot]',
      colors: colorsOf('abwidlkr')
    }, g0);
    out.models['slide-bot'] = base;
    var F = function (p) { return frameOf(base, g0, slideGrid(p)); };
    out.animations['slide-bot-idle'] = anim('slide-bot-idle', 'slide-bot idle', 'slide-bot', 2, true,
      [F({ carousel: 0 }), F({ carousel: 1 })], 'The carousel clicks to the next slide.');
    out.animations['slide-bot-walk'] = anim('slide-bot-walk', 'slide-bot walk (heavy)', 'slide-bot', 5, true, [
      F({ legL: [1, 1], legR: [-1, 0], bob: -1, carousel: 0 }),
      F({ carousel: 0 }),
      F({ legL: [-1, 0], legR: [1, 1], bob: -1, carousel: 1 }),
      F({ carousel: 1 })
    ], 'Stomp, rise, stomp, rise: the body sinks on each contact. 1.5 tiles per second.');
    out.animations['slide-bot-attack'] = anim('slide-bot-attack', 'slide-bot shove', 'slide-bot', 8, false, [
      F({ arms: 'up', lens: 'r', lean: -1 }),
      F({ arms: 'push', lens: 'r', lean: 1, flash: 1, bob: -1 }),
      F({ arms: 'rest' })
    ], 'Wind-up: rears back, arms up, the lens turns red. Shove: leans in, both fists forward, the lens flashes. Settle. Every 1.5 s.');
    out.animations['slide-bot-hit'] = anim('slide-bot-hit', 'slide-bot hit', 'slide-bot', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal. Takes many: 100 health.');
    out.animations['slide-bot-destroyed'] = anim('slide-bot-destroyed', 'slide-bot destroyed', 'slide-bot', 10, false,
      [0, 1, 2, 3, 4].map(function (s) { return frameOf(base, g0, slideDestroyedGrid(s)); }),
      'Lens out, sparks; the carousel pops and the slides fly; the head drops, the body falls forward; a heavy pile with slides around it.');
    out.animations['slide-bot-spawn'] = anim('slide-bot-spawn', 'slide-bot spawn', 'slide-bot', 12, false,
      spawnFrames(base, g0, 8), 'Printed layer by layer, slower than the others.');
  }

  // ----------------------------------------------------------------- server
  // The Server: a rack tower on a hazard-striped plinth, 2 x 2 tiles (30 x 30 x 32).
  // Front: three rack rows with running LEDs and the admin-email screen (the text area
  // the game writes the Server's comments into, see model.screen). Top: vents, two
  // drone hatches, the beacon and eight ring-shot nozzles around the crown.
  // pose: led (0..3 running step), red (rack rows already charged red 0..3), tips ('a'|'r'),
  //       fire, damaged, sparks (0..1), hatches (open), beacon ('a'|'r'|'i'), screen ('on'|'off'|'crack')
  var SERVER_NOZZLES = [
    [14, 27, 0, 1], [14, 1, 0, -1], [1, 14, -1, 0], [27, 14, 1, 0],
    [2, 2, -1, -1], [26, 2, 1, -1], [2, 26, -1, 1], [26, 26, 1, 1]
  ];
  function serverGrid(p) {
    p = p || {};
    var g = new Grid(30, 30, 32);
    // plinth with amber hazard stripes on the front and the sides
    g.box(0, 0, 0, 29, 29, 1, 'l');
    for (var i = 0; i < 30; i++) {
      var c = (Math.floor(i / 2) % 2) ? 's' : 'k';
      g.box(i, 29, 0, i, 29, 1, c);
      g.box(29, i, 0, 29, i, 1, c);
      g.box(0, i, 0, 0, i, 1, c);
    }
    // tower with pale corner pillars
    g.box(3, 3, 2, 26, 26, 27, 'b');
    [[3, 3], [25, 3], [3, 25], [25, 25]].forEach(function (q) { g.box(q[0], q[1], 2, q[0] + 1, q[1] + 1, 28, 'w'); });
    // three rack rows on the front with running LEDs
    var red = p.red || 0;
    [5, 8, 11].forEach(function (z, row) {
      g.box(6, 26, z, 23, 26, z + 1, 'k');
      for (var x = 7; x <= 22; x += 3) {
        var lit = ((x / 3 | 0) + row + (p.led || 0)) % 4 === 0;
        if (row < red) g.box(x, 26, z, x + 1, 26, z, 'r');
        else if (lit) g.box(x, 26, z, x + 1, 26, z, 'a');
        else g.set(x, 26, z, 'd');
      }
    });
    // side rack rows (right side, x = 26)
    [6, 10, 14, 18, 22].forEach(function (z, row) {
      g.box(26, 7, z, 26, 22, z, 'k');
      for (var y = 8; y <= 21; y += 4) if (((y / 4 | 0) + row + (p.led || 0)) % 3 === 0) g.set(26, y, z, row < red ? 'r' : 'a');
    });
    // the admin-email screen: frame, header line, text lines
    g.box(5, 26, 15, 24, 26, 26, 'l');
    var scr = p.screen || 'on';
    g.box(6, 26, 16, 23, 26, 25, 'k');
    if (scr !== 'off') {
      g.box(7, 26, 24, 22, 26, 24, 'i');                              // header: "Dear Colleague,"
      [[22, 21], [20, 18], [18, 22], [16, 14]].forEach(function (q, j) {
        g.box(7, 26, q[0], 7 + q[1] - 7 + (j === 3 ? 0 : 0), 26, q[0], 'a');
      });
      if (p.cursor) g.box(15, 26, 16, 16, 26, 16, 'a');
    }
    if (scr === 'crack') {
      [[10, 25], [11, 24], [11, 23], [12, 22], [13, 21], [13, 20], [14, 19], [15, 18], [15, 17], [16, 16]].forEach(function (q) {
        g.set(q[0], 26, q[1], 'w');
      });
      g.box(17, 26, 18, 22, 26, 22, 'k');
    }
    // crown: top plate with vents, beacon, hatches
    g.box(5, 5, 28, 24, 24, 28, 'w');
    for (var vy = 7; vy <= 22; vy += 3) g.box(8, vy, 28, 12, vy, 28, 'd').box(17, vy, 28, 21, vy, 28, 'd');
    g.box(13, 13, 29, 16, 16, 29, 'b');
    g.box(14, 14, 30, 15, 15, 30, p.beacon || 'a');
    if (p.hatches) {
      g.box(7, 7, 28, 11, 11, 28, '.').box(18, 7, 28, 22, 11, 28, '.');
      g.box(7, 7, 27, 11, 11, 27, 'k').box(18, 7, 27, 22, 11, 27, 'k');
      g.box(8, 8, 27, 10, 10, 27, 'a').box(19, 8, 27, 21, 10, 27, 'a');
      g.box(6, 7, 29, 6, 11, 30, 'w').box(12, 7, 29, 12, 11, 30, 'w');   // doors swung up
      g.box(17, 7, 29, 17, 11, 30, 'w').box(23, 7, 29, 23, 11, 30, 'w');
      g.box(14, 14, 31, 15, 15, 31, 'a');
    }
    // eight ring-shot nozzles around the crown
    var tip = p.tips || 'a';
    SERVER_NOZZLES.forEach(function (n) {
      g.box(n[0], n[1], 26, n[0] + 1, n[1] + 1, 27, 'l');
      var tx = n[0] + (n[2] > 0 ? 1 : 0), ty = n[1] + (n[3] > 0 ? 1 : 0);
      if (n[2] === 0) g.box(n[0], ty, 27, n[0] + 1, ty, 27, tip);
      else if (n[3] === 0) g.box(tx, n[1], 27, tx, n[1] + 1, 27, tip);
      else g.set(tx, ty, 27, tip);
      if (p.fire) {
        var fx = n[0] + (n[2] > 0 ? 2 : n[2] < 0 ? -1 : 0), fy = n[1] + (n[3] > 0 ? 2 : n[3] < 0 ? -1 : 0);
        g.box(fx, fy, 26, fx + (n[2] === 0 ? 1 : 0), fy + (n[3] === 0 ? 1 : 0), 27, 'r');
        g.set(fx, fy, 27, 'i');
      }
    });
    if (p.damaged) {
      // torn casing, an open rack, a dented crown corner
      g.box(3, 17, 6, 4, 21, 10, 'k').box(20, 26, 3, 23, 26, 4, 'k').box(26, 18, 18, 26, 22, 23, 'k');
      g.box(22, 22, 28, 24, 24, 28, '.').box(23, 23, 27, 24, 24, 27, 'k');
      g.box(5, 26, 26, 8, 26, 26, 'k');
      var spk = p.sparks ? [[25, 20, 24], [26, 17, 21], [21, 27, 5], [24, 25, 29]] : [[26, 23, 19], [22, 27, 4], [3, 22, 11], [23, 22, 29]];
      spk.forEach(function (q) { g.set(q[0], q[1], q[2], 's'); g.set(q[0], q[1], q[2] + 1, 'i'); });
    }
    return g;
  }

  // Destroyed: the tower sinks into the plinth in steps and leaves a heap with paper forms.
  function serverDestroyedGrid(step) {
    var g = serverGrid({ damaged: true, screen: step === 0 ? 'crack' : 'off', beacon: 'k', sparks: step % 2, tips: 'k' });
    if (step === 0) return g;
    var keep = [32, 30, 24, 16, 10, 7][step];
    var out = new Grid(30, 30, 32);
    for (var z = 0; z < 32; z++) for (var y = 0; y < 30; y++) for (var x = 0; x < 30; x++) {
      var c = g.get(x, y, z);
      if (c === '.') continue;
      if (z < 2) { out.set(x, y, z, c); continue; }
      var drop = Math.max(0, 32 - keep) * (step >= 4 ? 1 : 0.6) | 0;
      var nz = z - drop;
      if (nz >= 2 || z < 2 + keep / 3) out.set(x, y, Math.max(2, nz), c);
    }
    var R = rng(31 + step);
    var n = step * 5;
    for (var k = 0; k < n; k++) {                                     // debris and paper forms
      var dx = R() * 28 | 0, dy = R() * 28 | 0;
      var dz = step >= 4 ? 2 : 2 + (R() * (34 - keep) | 0);
      var col = k % 3 === 0 ? 'i' : (k % 3 === 1 ? 'b' : 'l');
      out.box(dx, dy, Math.min(31, dz), dx + 1, dy, Math.min(31, dz), col);
    }
    if (step >= 3) {
      out.box(4, 4, Math.min(31, keep - 2), 6, 6, Math.min(31, keep - 1), 'w');
      out.box(20, 8, Math.min(31, keep - 3), 23, 9, Math.min(31, keep - 3), 'l');
    }
    if (step >= 4) {                                                 // the crown caves in
      var top = 0;
      for (var zz = 31; zz >= 0 && !top; zz--) if (out.get(15, 15, zz) !== '.') top = zz;
      [[6, 14, 4], [16, 6, 3], [18, 18, 4], [9, 20, 3]].forEach(function (h) {
        out.box(h[0], h[1], top - 1, h[0] + h[2], h[1] + h[2] - 1, top, '.');
        out.box(h[0], h[1], top - 2, h[0] + h[2], h[1] + h[2] - 1, top - 2, 'k');
      });
    }
    if (step === 5) {                                                // smoke wisps
      out.box(12, 12, 14, 13, 12, 15, 'g').box(17, 15, 17, 17, 16, 18, 'g');
    }
    return out;
  }

  function buildServer(out) {
    var g0 = serverGrid({});
    var cols = colorsOf('abwidlksr');
    cols.g = 'muted';
    var base = makeModel({
      id: 'server',
      name: 'The Server (final room, 2 × 2 tiles)',
      record: 'tenure.gameplay#Requirements[SERVER-LAST]',
      colors: cols,
      screen: {
        face: 'front (+y, y = 26)', x: [6, 23], z: [16, 25],
        flatPx: 'about 36 × 10 px of front face at flat ×1',
        use: 'The game writes the Server comment (SATIRE) into this area; the cyan lines are placeholders.'
      }
    }, g0);
    out.models.server = base;
    var F = function (p) { return frameOf(base, g0, serverGrid(p)); };
    out.models['server-damaged'] = frameOf(base, g0, serverGrid({ damaged: true, screen: 'crack', beacon: 'r' }));
    out.models['server-damaged'].id = 'server-damaged';
    out.models['server-damaged'].name = 'The Server at half health';
    out.models['server-damaged'].note = 'From half health on: torn casing, an open rack, a cracked screen, sparks; the beacon turns to alarm red (THREAT-RED: alarms).';
    out.animations['server-idle'] = anim('server-idle', 'server idle', 'server', 4, true,
      [F({ led: 0, cursor: 1 }), F({ led: 1 }), F({ led: 2, cursor: 1 }), F({ led: 3 })],
      'LEDs run along the rack rows, the cursor blinks on the admin screen.');
    out.animations['server-ring'] = anim('server-ring', 'server ring charge + fire', 'server', 8, false, [
      F({ red: 1, led: 0 }), F({ red: 2, led: 1 }), F({ red: 3, led: 2, tips: 'r' }), F({ red: 3, tips: 'r', fire: 1 })
    ], 'The tell: the rack rows turn red from bottom to top, then the eight nozzles; frame 4 fires the ring (8 shots × 8 damage, every 3 s).');
    out.animations['server-half'] = anim('server-half', 'server half health', 'server', 6, true, [
      F({ damaged: true, screen: 'crack', beacon: 'r', led: 0, sparks: 0 }),
      F({ damaged: true, screen: 'crack', beacon: 'a', led: 1, sparks: 1 }),
      F({ damaged: true, screen: 'off', beacon: 'r', led: 2, sparks: 0 }),
      F({ damaged: true, screen: 'crack', beacon: 'a', led: 3, sparks: 1 })
    ], 'Damaged loop from half health: sparks jump, the screen flickers, the beacon blinks alarm red.');
    out.animations['server-call'] = anim('server-call', 'server calls two drones', 'server', 6, false, [
      F({ damaged: true, screen: 'crack', beacon: 'r' }),
      F({ damaged: true, screen: 'crack', beacon: 'i', hatches: true }),
      F({ damaged: true, screen: 'crack', beacon: 'a', hatches: true, led: 1 }),
      F({ damaged: true, screen: 'crack', beacon: 'i', hatches: true, led: 2 })
    ], 'Once, at half health: the two hatches on top open with cyan light and the beacon pulses; the two drones then spawn on the marked spawns (ROOM-MAPS) with the spawn effect.');
    out.animations['server-hit'] = anim('server-hit', 'server hit', 'server', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal. Only in the final room (SERVER-LAST).');
    out.animations['server-destroyed'] = anim('server-destroyed', 'server destroyed', 'server', 8, false,
      [0, 1, 2, 3, 4, 5].map(function (s) { return frameOf(base, g0, serverDestroyedGrid(s)); }),
      'Screen goes dark, the tower sinks into its plinth in steps, debris and paper forms everywhere, a smoking heap stays.');

    out.models['server-ring-shot'] = makeModel({
      id: 'server-ring-shot',
      name: 'Server ring shot',
      record: 'tenure.gameplay#Record:Tuning[serverRingDamage]',
      colors: colorsOf('ri'),
      lift: 10,
      note: 'One of the 8 shots of a ring: a red pellet with an ink core, 3 voxels, damage 8 (serverRingDamage).'
    }, new Grid(3, 3, 3).box(0, 1, 1, 2, 1, 1, 'r').box(1, 0, 1, 1, 2, 1, 'r').box(1, 1, 0, 1, 1, 2, 'r').box(1, 1, 1, 1, 1, 2, 'i'));

    out.serverComments = [
      { when: 'Entering the final room', text: 'Dear Colleague,\nwelcome to the final room! This session is recorded for quality assurance.' },
      { when: 'Ring of shots', text: 'Friendly reminder: dodging is not an approved form of feedback.' },
      { when: 'Player is hit', text: 'Thank you for your contribution. Your health has been updated accordingly.' },
      { when: 'Half health · two drones', text: 'In line with our efficiency strategy, two drones have been assigned to support your learning journey.' },
      { when: 'An Ally was destroyed', text: 'We noticed a change in your team. HR has been informed. Kind regards.' },
      { when: 'One minute left', text: 'Gentle nudge: the round closes in 60 seconds. Late submissions cannot be graded.' },
      { when: 'Server destroyed (win)', text: 'This mailbox is no longer monitored. Please do not reply.' },
      { when: 'Round lost', text: 'Your round has been archived. Have a productive day!' }
    ];
  }

  // ------------------------------------------------------------------ spawn
  // One spawn effect for every machine, one tile (16 x 16 x 18): a scan pad lights up
  // on the floor, four beams rise at its corners and a scan ring sweeps up, then it all
  // fades. The machine itself is "printed" inside it (see the per-enemy spawn animations).
  function spawnGrid(step) {
    var g = new Grid(16, 16, 18);
    function ring(z, inset, c, dashed) {
      for (var i = inset; i <= 15 - inset; i++) {
        if (dashed && i % 2) continue;
        g.set(i, inset, z, c).set(i, 15 - inset, z, c).set(inset, i, z, c).set(15 - inset, i, z, c);
      }
    }
    var corners = [[1, 1], [13, 1], [1, 13], [13, 13]];
    if (step === 0) {
      ring(0, 1, 'b', true);
      return g;
    }
    ring(0, 1, step >= 5 ? 'b' : 'a', step >= 5);
    if (step >= 1 && step <= 4) ring(0, 3, 'b', true);
    if (step === 5) return g;
    var beamTop = [0, 4, 10, 17, 17][step];
    var beamBot = [0, 0, 0, 0, 9][step];
    corners.forEach(function (q) { g.box(q[0], q[1], Math.max(1, beamBot), q[0] + 1, q[1] + 1, beamTop, step === 4 ? 'w' : 'a'); });
    var rz = [0, 3, 8, 14, 17][step];
    if (rz) ring(rz, 2, step === 4 ? 'w' : 'a', false);
    if (step === 3) { ring(7, 2, 'b', true); }
    return g;
  }

  function buildSpawn(out) {
    var g0 = spawnGrid(0);
    var base = makeModel({
      id: 'spawn-pad',
      name: 'Spawn effect (machines appearing)',
      record: 'tenure.gameplay#Requirements[ROOM-MAPS]',
      colors: colorsOf('abw'),
      note: 'Drawn on the marked enemy spawn, under and around the machine while it is printed. One tile; scale it 2 × for the Server if it ever spawns.'
    }, g0);
    out.models['spawn-pad'] = base;
    out.animations.spawn = anim('spawn', 'spawn effect', 'spawn-pad', 10, false,
      [0, 1, 2, 3, 4, 5].map(function (s) { return frameOf(base, g0, spawnGrid(s)); }),
      'Pad lights up, four beams rise, a scan ring sweeps up, beams fade from below, the pad dims. 0.6 s; the enemy is printed during frames 2–4.');
  }

  // ------------------------------------------------------------------ build

  function build() {
    var out = { models: {}, animations: {} };
    buildGrunt(out);
    buildDrone(out);
    buildSlideBot(out);
    buildServer(out);
    buildSpawn(out);
    root.enemies = out;
    return out;
  }

  build();
})();
