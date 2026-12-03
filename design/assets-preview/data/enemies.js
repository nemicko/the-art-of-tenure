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

  // ------------------------------------------------------------ death (all)
  // Shared death for the machines: eye out and sparks, then the body sinks into a low
  // scrap pile in steps while debris (paper, shards, slides, forms) scatters around it.
  // opts: eye (chars that go dark), debris (char), seed, steps
  function deathGrids(g0, opts) {
    var frames = [], R = rng(opts.seed || 1), steps = opts.steps || 5;
    var top = 0;
    for (var z = 0; z < g0.h; z++) for (var i = 0; i < g0.w * g0.d; i++) if (g0.v[z * g0.w * g0.d + i] !== '.') top = z;
    var g = g0.clone();
    (opts.eye || []).forEach(function (c) { g.recolor(c, 'k'); });
    var sparks = g.clone();
    for (var k = 0; k < 3; k++) {
      var sx = 1 + (R() * (g.w - 3) | 0), sy = R() * g.d | 0;
      sparks.box(sx, sy, top, sx + 1, sy, top, 'a');
    }
    frames.push(sparks);
    for (var s = 1; s < steps; s++) {
      var f = s / (steps - 1);                          // 0..1: how far it has collapsed
      var keep = Math.max(2, Math.round((top + 1) * (1 - 0.8 * f)));
      var out = new Grid(g.w, g.d, g.h);
      for (var zz = 0; zz <= top; zz++) for (var y = 0; y < g.d; y++) for (var x = 0; x < g.w; x++) {
        var c = g.get(x, y, zz);
        if (c === '.') continue;
        var nz = Math.floor(zz * keep / (top + 1));
        var nx = x;
        if (s >= 3 && zz > top / 2) nx += x < g.w / 2 ? -1 : 1;   // the upper half splits apart
        nx = Math.max(0, Math.min(g.w - 1, nx));
        out.set(nx, y, nz, c);
      }
      var n = 4 + s * 2;
      for (var d = 0; d < n; d++) {                     // debris, 2 voxels each, falling to the floor
        var dx = R() * (g.w - 1) | 0, dy = R() * g.d | 0;
        var dz = s === steps - 1 ? 0 : Math.max(0, Math.round(R() * (top + 1) * (1 - f)));
        out.box(dx, dy, dz, dx + 1, dy, dz, d % 3 === 2 ? 'l' : (opts.debris || 'i'));
      }
      frames.push(out);
    }
    return frames;
  }

  // ------------------------------------------------------------------ grunt
  // The auto-grader: a boxy exam scanner on short legs. 14 x 6 x 16 -> 32 x 32 px flat.
  // Top: the paper tray with a stack of exams. Front: the output slot with a sheet and
  // the scanner window with a 2-voxel scan bar as its eye. Right hand: the stamp, inked
  // red only in the attack frames (FEEDBACK [enemies] 3).
  // pose: legL / legR [dy, dz], bob, scan (0 | 1 = bar position, -1 off), eye, stamp, pad, flutter
  function gruntGrid(p) {
    p = p || {};
    var g = new Grid(14, 6, 16);
    var bob = p.bob || 0;
    function leg(lx, pose) {
      var dy = pose ? pose[0] : 0, dz = pose ? pose[1] : 0;
      g.box(lx, 2 + dy, dz + 1, lx + 1, 3 + dy, 3 + bob, 'l');
      g.box(lx - 1, 1 + dy, dz, lx + 2, 4 + dy, dz, 'b');
    }
    leg(3, p.legL);
    leg(9, p.legR);
    var z0 = 4 + bob;
    g.box(3, 1, z0, 10, 4, z0, 'l');                                   // hip
    g.box(1, 0, z0 + 1, 12, 5, z0 + 8, 'b');                           // body
    g.box(1, 0, z0 + 1, 12, 5, z0 + 1, 'd');                           // dark base band
    g.box(1, 0, z0 + 8, 12, 5, z0 + 8, 'a');                           // lit rim
    g.box(2, 1, z0 + 8, 11, 4, z0 + 8, 'w');                           // lid
    // front: output slot with a graded sheet, scanner window with the scan bar
    g.box(3, 5, z0 + 2, 10, 5, z0 + 3, 'k');
    g.box(4, 5, z0 + 2, 9, 5, z0 + 2, 'i');
    g.box(2, 5, z0 + 4, 11, 5, z0 + 7, 'k');
    if (p.scan !== -1) {
      var sz = z0 + 5 + (p.scan || 0);
      g.box(3, 5, sz, 10, 5, sz + 1, p.eye || 'a');
    }
    // top: paper tray with ungraded exams
    g.box(2, 0, z0 + 9, 11, 3, z0 + 9, 'l');
    var fl = p.flutter ? 1 : 0;
    g.box(3, 0, z0 + 10, 10, 2, z0 + 10, 'i');
    g.box(4 + fl, 0, z0 + 11, 9 + fl, 1, z0 + 11, 'i');
    // left arm
    g.box(0, 2, z0 + 3, 0, 3, z0 + 7, 'l');
    g.box(0, 2, z0 + 1, 0, 3, z0 + 2, 'w');
    // right arm and the stamp
    var st = p.stamp || 'rest';
    var pad = p.pad || 'k';
    if (st === 'rest') {
      g.box(13, 2, z0 + 4, 13, 3, z0 + 7, 'l');
      g.box(13, 4, z0 + 1, 13, 5, z0 + 3, 'l');
      g.box(12, 4, z0 - 2, 13, 5, z0, 'w');
      g.box(12, 4, z0 - 3, 13, 5, z0 - 3, pad);
    } else if (st === 'up') {
      g.box(13, 2, z0 + 5, 13, 3, z0 + 9, 'l');
      g.box(12, 4, z0 + 10, 13, 5, z0 + 11, 'w');
      g.box(12, 4, z0 + 9, 13, 5, z0 + 9, pad);
    } else {
      g.box(13, 2, z0 + 4, 13, 3, z0 + 7, 'l');
      g.box(13, 4, 2, 13, 5, z0 + 3, 'l');
      g.box(12, 4, 1, 13, 5, 1, 'w');
      g.box(12, 4, 0, 13, 5, 0, pad);
      g.box(10, 5, 0, 11, 5, 0, 'r');                                   // red ink splash
    }
    return g;
  }

  function buildGrunt(out) {
    var g0 = gruntGrid({});
    var base = makeModel({
      id: 'grunt',
      name: 'Grunt (auto-grader)',
      record: 'tenure.gameplay#Record:Enemy[grunt]',
      colors: colorsOf('abwidlkr')
    }, g0);
    out.models.grunt = base;
    var F = function (p) { return frameOf(base, g0, gruntGrid(p)); };
    out.animations['grunt-idle'] = anim('grunt-idle', 'grunt idle', 'grunt', 2, true,
      [F({ scan: 0 }), F({ scan: 1 })],
      'The scan bar steps through its window, looking for something to grade.');
    out.animations['grunt-walk'] = anim('grunt-walk', 'grunt run', 'grunt', 8, true, [
      F({ legL: [1, 1], legR: [-1, 0] }),
      F({ bob: 1, flutter: 1 }),
      F({ legL: [-1, 0], legR: [1, 1] }),
      F({ bob: 1, flutter: 1 })
    ], 'Contact, pass, contact, pass: short quick steps, the body bobs, the top exam flutters. 3 tiles per second.');
    out.animations['grunt-attack'] = anim('grunt-attack', 'grunt stamp', 'grunt', 12, false, [
      F({ stamp: 'up', eye: 'r', pad: 'r', scan: 1 }),
      F({ stamp: 'slam', eye: 'r', pad: 'r', bob: -1 }),
      F({ stamp: 'rest', pad: 'r' })
    ], 'Wind-up: scan bar red, stamp up and inked. Slam: GRADED, in red ink. Settle. One stamp per attackSeconds (1.0 s).');
    out.animations['grunt-hit'] = anim('grunt-hit', 'grunt hit', 'grunt', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal.');
    out.animations['grunt-destroyed'] = anim('grunt-destroyed', 'grunt destroyed', 'grunt', 10, false,
      deathGrids(g0, { eye: ['a'], debris: 'i', seed: 7 }).map(function (g) { return frameOf(base, g0, g); }),
      'Scan bar out and sparks, the scanner sinks and splits, graded exams scatter, a low scrap pile stays.');
    out.animations['grunt-spawn'] = anim('grunt-spawn', 'grunt spawn', 'grunt', 12, false,
      spawnFrames(base, g0, 7), 'Printed layer by layer from the floor up; the bright line is the print head.');
  }

  // ------------------------------------------------------------------ drone
  // The chatbot drone: an oval hover saucer (14 x 8) with one 2-voxel eye on its front
  // and a speech bubble with three typing dots lying on its top, where the 2D view sees
  // it. 14 x 8 x 8, lift 4 -> 32 x 32 px flat (the lift is inside the frame).
  // Before each shot the dots fill red one by one and the bubble grows (DRONE-FIRE aim).
  // pose: hz (bob -1..1), lights, eye, bubble (0..3), dots (red dots 0..3), flash
  function droneGrid(p) {
    p = p || {};
    var g = new Grid(14, 10, 8);
    var o = 1 + (p.hz || 0);
    function oval(z, rx, ry, c) {
      for (var y = 0; y < 10; y++) for (var x = 0; x < 14; x++) {
        var dx = (x - 6.5) / rx, dy = (y - 4.5) / ry;
        if (dx * dx + dy * dy <= 1.0) g.set(x, y, z, c);
      }
    }
    oval(o, 4.6, 3.4, 'd');
    g.box(6, 4, o, 7, 5, o, 'a');                                       // thruster
    oval(o + 1, 7.2, 5.2, 'b');                                         // rim
    oval(o + 2, 7.2, 5.2, 'b');
    oval(o + 3, 6.4, 4.6, 'w');                                         // top plate
    // rim lights blink in turn (2 voxels each)
    [[1, 3], [11, 3], [1, 6], [11, 6]].forEach(function (q, i) {
      if ((i + (p.lights || 0)) % 2 === 0) g.box(q[0], q[1], o + 1, q[0] + 1, q[1], o + 1, 'a');
    });
    // the eye on the front, 2 x 2 in a dark socket
    g.box(5, 9, o + 1, 8, 9, o + 2, 'k');
    g.box(6, 9, o + 1, 7, 9, o + 2, p.eye || 'a');
    if (p.flash) { g.box(5, 9, o + 1, 8, 9, o + 2, 'r'); g.box(6, 9, o + 1, 7, 9, o + 2, 'i'); }
    // the speech bubble on top, with a tail and three 2-voxel typing dots
    var b = p.bubble === undefined ? 1 : p.bubble;
    if (b > 0) {
      var x0 = 3 - b, x1 = 10 + b, y0 = b >= 3 ? 1 : 2, y1 = b >= 2 ? 6 : 5;
      g.box(x0, y0, o + 4, x1, y1, o + 4, 'i');
      [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(function (q) { g.set(q[0], q[1], o + 4, '.'); });
      g.box(x0 + 1, y1 + 1, o + 4, x0 + 2, y1 + 1, o + 4, 'i');        // tail
      var red = p.dots || 0, dy = Math.round((y0 + y1) / 2);
      [3, 6, 9].forEach(function (x, i) {
        g.box(x, dy, o + 4, x + 1, dy, o + 4, i < red ? 'r' : 'b');
      });
    }
    return g;
  }

  function buildDrone(out) {
    var g0 = droneGrid({});
    var base = makeModel({
      id: 'drone',
      name: 'Drone (chatbot drone)',
      record: 'tenure.gameplay#Record:Enemy[drone]',
      colors: colorsOf('abwidlkr'),
      lift: 4
    }, g0);
    out.models.drone = base;
    var F = function (p) { return frameOf(base, g0, droneGrid(p)); };
    out.animations['drone-hover'] = anim('drone-hover', 'drone hover', 'drone', 6, true, [
      F({ lights: 0, hz: 0 }), F({ lights: 1, hz: 1 }), F({ lights: 0, hz: 0 }), F({ lights: 1, hz: -1 })
    ], 'Bobs 1 voxel up and down inside its frame (lift stays 4); the rim lights blink in turn.');
    out.animations['drone-move'] = anim('drone-move', 'drone move', 'drone', 6, true, [
      F({ lights: 0, hz: 1 }), F({ lights: 1, hz: 1 }), F({ lights: 0, hz: 0 }), F({ lights: 1, hz: 0 })
    ], 'Rises a little while it moves. 2.5 tiles per second.');
    out.animations['drone-aim'] = anim('drone-aim', 'drone aim (tell)', 'drone', 6, false, [
      F({ dots: 1, bubble: 1 }), F({ dots: 2, bubble: 2 }), F({ dots: 3, bubble: 3, eye: 'r' })
    ], 'The tell: the typing dots fill red one by one, the bubble grows, the eye turns red; 3 frames = 0.5 s = droneAimSeconds. The last frame holds until the shot.');
    out.animations['drone-shoot'] = anim('drone-shoot', 'drone shoot', 'drone', 12, false, [
      F({ dots: 3, bubble: 3, flash: 1, hz: 1 }), F({ bubble: 0, hz: 1 }), F({ bubble: 1 })
    ], 'Muzzle flash at the eye on frame 1 only, the bubble is sent and empties, settle.');
    out.animations['drone-hit'] = anim('drone-hit', 'drone hit', 'drone', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal.');
    out.animations['drone-destroyed'] = anim('drone-destroyed', 'drone destroyed', 'drone', 10, false,
      deathGrids(g0, { eye: ['a'], debris: 'i', seed: 11 }).map(function (g, i) {
        return frameOf(base, g0, g, { lift: [4, 3, 2, 0, 0][i] });
      }), 'Eye out and sparks, the bubble breaks into shards, the saucer drops to the floor and cracks.');
    out.animations['drone-spawn'] = anim('drone-spawn', 'drone spawn', 'drone', 12, false,
      spawnFrames(base, g0, 5), 'Printed in the air, from the underside up.');

    // The shot: a red bubble fragment with an ink core, within 8 x 8 px.
    var sg = new Grid(3, 2, 2);
    sg.box(0, 0, 0, 2, 1, 1, 'r').box(1, 0, 1, 1, 1, 1, 'i');
    out.models['drone-shot'] = makeModel({
      id: 'drone-shot',
      name: 'Drone shot (confident nonsense)',
      record: 'tenure.gameplay#Requirements[DRONE-FIRE]',
      colors: colorsOf('ri'),
      note: 'A red bubble fragment with an ink core, 8 x 8 px. Flies at droneShotSpeedTilesPerSec (6) up to droneShotRangeTiles (8). Damage 6.'
    }, sg);
  }

  // -------------------------------------------------------------- slide-bot
  // The projector robot: wide and heavy, 21 x 10 x 24 -> 46 x 48 px flat. Top: the slide
  // carousel on a wide pale projector head. Front: the big lens and, on the chest, slide
  // 47 of 212 with a title bar and three bullet points.
  // pose: legL / legR [dy, dz], bob, arms ('rest' | 'up' | 'push'), lens, flash, carousel (0 | 1)
  function slideGrid(p) {
    p = p || {};
    var g = new Grid(21, 10, 24);
    var bob = p.bob || 0;
    function leg(lx, pose) {
      var dy = pose ? pose[0] : 0, dz = pose ? pose[1] : 0;
      g.box(lx, 2 + dy, dz + 1, lx + 3, 6 + dy, 4 + bob, 'd');
      g.box(lx - 1, 1 + dy, dz, lx + 4, 7 + dy, dz, 'l');
    }
    leg(4, p.legL);
    leg(13, p.legR);
    var z = 5 + bob;
    g.box(4, 2, z, 16, 7, z, 'l');                                       // pelvis
    g.box(3, 1, z + 1, 17, 8, z + 9, 'b');                               // torso
    g.box(3, 1, z + 1, 17, 8, z + 1, 'd');
    g.box(2, 1, z + 9, 18, 8, z + 9, 'w');                               // shoulders
    // the slide on the chest (front panel, y = 9)
    g.box(5, 9, z + 1, 15, 9, z + 8, 'i');
    g.box(6, 9, z + 8, 14, 9, z + 8, 'b');                               // title bar
    [z + 6, z + 4, z + 2].forEach(function (zz, i) {
      g.box(6, 9, zz, 7, 9, zz, 'k');
      g.box(9, 9, zz, [14, 12, 13][i], 9, zz, 'l');
    });
    // neck and the wide projector head
    g.box(8, 3, z + 10, 12, 6, z + 10, 'l');
    g.box(1, 1, z + 11, 19, 8, z + 16, 'w');
    g.box(1, 1, z + 11, 19, 8, z + 11, 'd');
    // the big lens on the front
    g.box(6, 9, z + 11, 14, 9, z + 16, 'l');
    g.box(8, 9, z + 12, 12, 9, z + 15, p.lens || 'a');
    if (p.flash) { g.box(7, 9, z + 12, 13, 9, z + 15, 'r'); g.box(9, 9, z + 13, 11, 9, z + 14, 'i'); }
    // slide carousel on top: a ring of slide slots that turns
    var cz = z + 17;
    if (cz < 24) {
      g.disc(10, 4.5, 4, cz, 'b');
      g.box(9, 4, cz, 11, 5, cz, 'l');
      var slots = [[6, 3], [13, 5], [9, 1], [10, 7], [7, 6], [12, 2], [7, 1], [12, 7]];
      slots.forEach(function (q, i) { if (i % 2 === (p.carousel || 0)) g.box(q[0], q[1], cz, q[0] + 1, q[1], cz, 'i'); });
      if (cz + 1 < 24) g.box(9, 4, cz + 1, 11, 5, cz + 1, 'w');
    }
    // arms, 2 voxels wide
    var ar = p.arms || 'rest';
    [0, 19].forEach(function (ax) {
      if (ar === 'rest') {
        g.box(ax, 3, z + 3, ax + 1, 6, z + 9, 'l');
        g.box(ax, 3, z, ax + 1, 6, z + 2, 'w');
      } else if (ar === 'up') {
        g.box(ax, 3, z + 7, ax + 1, 6, z + 13, 'l');
        g.box(ax, 3, z + 14, ax + 1, 6, z + 16, 'w');
      } else {
        g.box(ax, 3, z + 6, ax + 1, 7, z + 8, 'l');
        g.box(ax, 7, z + 5, ax + 1, 9, z + 8, 'w');
      }
    });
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
      F({ arms: 'up', lens: 'r' }),
      F({ arms: 'push', lens: 'r', flash: 1, bob: -1 }),
      F({ arms: 'rest' })
    ], 'Wind-up: arms up, the lens turns red. Shove: both fists forward, the lens flashes. Settle. Every 1.5 s.');
    out.animations['slide-bot-hit'] = anim('slide-bot-hit', 'slide-bot hit', 'slide-bot', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal. Takes many: 100 health.');
    out.animations['slide-bot-destroyed'] = anim('slide-bot-destroyed', 'slide-bot destroyed', 'slide-bot', 10, false,
      deathGrids(g0, { eye: ['a'], debris: 'i', seed: 13 }).map(function (g) { return frameOf(base, g0, g); }),
      'Lens out and sparks; the robot sinks and splits, slides fly; a heavy scrap pile with slides around it.');
    out.animations['slide-bot-spawn'] = anim('slide-bot-spawn', 'slide-bot spawn', 'slide-bot', 12, false,
      spawnFrames(base, g0, 8), 'Printed layer by layer, slower than the others.');
  }

  // ----------------------------------------------------------------- server
  // The Server: a rack tower on a hazard-striped plinth, 29 x 18 x 24 -> 62 x 64 px flat.
  // Top: vents, two drone hatches, the beacon and eight ring-shot nozzles around the
  // crown. Front: two rack rows with running LEDs and the admin-email screen, the text
  // area the game writes the Server's comments into (model.screen).
  // pose: led, red (rack rows charged red 0..2), tips, fire, damaged, sparks, hatches, beacon, screen, cursor
  var SERVER_NOZZLES = [
    [13, 16], [13, 0], [0, 8], [27, 8], [0, 0], [27, 0], [0, 16], [27, 16]
  ];
  function serverGrid(p) {
    p = p || {};
    var g = new Grid(29, 18, 24);
    g.box(0, 0, 0, 28, 17, 1, 'l');                                      // plinth
    for (var i = 0; i < 29; i++) {
      var c = (Math.floor(i / 2) % 2) ? 's' : 'k';
      g.box(i, 17, 0, i, 17, 1, c);
      if (i < 18) { g.box(0, i, 0, 0, i, 1, c); g.box(28, i, 0, 28, i, 1, c); }
    }
    g.box(2, 2, 2, 26, 15, 19, 'b');                                     // tower
    [[2, 2], [25, 2], [2, 14], [25, 14]].forEach(function (q) { g.box(q[0], q[1], 2, q[0] + 1, q[1] + 1, 20, 'w'); });
    // two rack rows with running LEDs (2 voxels each)
    var red = p.red || 0;
    [3, 6].forEach(function (z, row) {
      g.box(5, 15, z, 23, 15, z + 1, 'k');
      for (var x = 6; x <= 21; x += 3) {
        var lit = ((x / 3 | 0) + row + (p.led || 0)) % 3 === 0;
        if (row < red) g.box(x, 15, z, x + 1, 15, z + 1, 'r');
        else if (lit) g.box(x, 15, z, x + 1, 15, z + 1, 'a');
        else g.box(x, 15, z, x + 1, 15, z, 'd');
      }
    });
    // the admin-email screen
    g.box(4, 15, 9, 24, 15, 18, 'l');
    g.box(5, 15, 10, 23, 15, 17, 'k');
    var scr = p.screen || 'on';
    if (scr !== 'off') {
      g.box(6, 15, 16, 20, 15, 16, 'i');                                 // "Dear Colleague,"
      g.box(6, 15, 14, 21, 15, 14, 'a');
      g.box(6, 15, 12, 17, 15, 12, 'a');
      if (p.cursor) g.box(19, 15, 12, 20, 15, 12, 'a');
    }
    if (scr === 'crack') {
      [[9, 17], [10, 16], [11, 15], [11, 14], [12, 13], [13, 12], [14, 11], [15, 10]].forEach(function (q) {
        g.box(q[0], 15, q[1], q[0] + 1, 15, q[1], 'w');
      });
    }
    // crown: top plate with vents, hatches and the beacon
    g.box(4, 3, 20, 24, 14, 20, 'w');
    for (var vy = 4; vy <= 12; vy += 2) g.box(6, vy, 20, 9, vy, 20, 'd').box(19, vy, 20, 22, vy, 20, 'd');
    g.box(12, 7, 21, 16, 10, 21, 'b');
    g.box(13, 8, 22, 15, 9, 22, p.beacon || 'a');
    if (p.hatches) {
      g.box(5, 4, 20, 10, 12, 20, 'k').box(18, 4, 20, 23, 12, 20, 'k');
      g.box(6, 6, 20, 9, 10, 20, 'a').box(19, 6, 20, 22, 10, 20, 'a');
      g.box(5, 3, 21, 10, 3, 22, 'w').box(18, 3, 21, 23, 3, 22, 'w');    // doors swung up
      g.box(13, 8, 23, 15, 9, 23, 'a');
    }
    // eight ring-shot nozzles, 2 x 2 voxels
    var tip = p.tips || 'a';
    SERVER_NOZZLES.forEach(function (n) {
      g.box(n[0], n[1], 19, n[0] + 1, n[1] + 1, 19, 'l');
      g.box(n[0], n[1], 20, n[0] + 1, n[1] + 1, 20, tip);
      if (p.fire) { g.box(n[0], n[1], 21, n[0] + 1, n[1] + 1, 21, 'r'); g.set(n[0], n[1], 21, 'i'); }
    });
    if (p.damaged) {
      g.box(4, 15, 2, 7, 15, 4, 'k').box(20, 15, 6, 23, 15, 7, 'k');      // torn rack fronts
      g.box(21, 11, 20, 24, 14, 21, '.').box(21, 11, 19, 24, 14, 19, 'k');// dented crown corner
      var spk = p.sparks ? [[22, 12, 20], [6, 15, 5], [24, 15, 8]] : [[23, 13, 20], [5, 15, 3], [21, 15, 8]];
      spk.forEach(function (q) { g.box(q[0], q[1], q[2], q[0] + 1, q[1], q[2], 's'); });
    }
    return g;
  }

  function buildServer(out) {
    var g0 = serverGrid({});
    var base = makeModel({
      id: 'server',
      name: 'The Server (final room, 2 × 2 tiles)',
      record: 'tenure.gameplay#Requirements[SERVER-LAST]',
      colors: colorsOf('abwidlksr'),
      screen: {
        face: 'front (+y, y = 15)', x: [5, 23], z: [10, 17],
        flatPx: 'about 38 × 8 px of front face at ×1',
        use: 'The game writes the Server comment (SATIRE) into this area; the cyan lines are placeholders.'
      }
    }, g0);
    out.models.server = base;
    var F = function (p) { return frameOf(base, g0, serverGrid(p)); };
    var dmg = frameOf(base, g0, serverGrid({ damaged: true, screen: 'crack', beacon: 'r' }));
    dmg.id = 'server-damaged';
    dmg.name = 'The Server at half health';
    dmg.note = 'From half health on: torn rack fronts, a dented crown, a cracked screen, sparks; the beacon turns alarm red (THREAT-RED: alarms).';
    out.models['server-damaged'] = dmg;
    out.animations['server-idle'] = anim('server-idle', 'server idle', 'server', 4, true,
      [F({ led: 0, cursor: 1 }), F({ led: 1 }), F({ led: 2, cursor: 1 }), F({ led: 1 })],
      'LEDs run along the rack rows, the cursor blinks on the admin screen.');
    out.animations['server-ring'] = anim('server-ring', 'server ring charge + fire', 'server', 8, false, [
      F({ red: 1, led: 0 }), F({ red: 2, led: 1 }), F({ red: 2, tips: 'r' }), F({ red: 2, tips: 'r', fire: 1 })
    ], 'The tell: the rack rows turn red from bottom to top, then the eight nozzles; frame 4 fires the ring (8 shots × 8 damage, every 3 s).');
    out.animations['server-half'] = anim('server-half', 'server half health', 'server', 6, true, [
      F({ damaged: true, screen: 'crack', beacon: 'r', led: 0, sparks: 0 }),
      F({ damaged: true, screen: 'crack', beacon: 'a', led: 1, sparks: 1 }),
      F({ damaged: true, screen: 'off', beacon: 'r', led: 2, sparks: 0 }),
      F({ damaged: true, screen: 'crack', beacon: 'a', led: 1, sparks: 1 })
    ], 'Damaged loop from half health: sparks jump, the screen flickers, the beacon blinks alarm red.');
    out.animations['server-call'] = anim('server-call', 'server calls two drones', 'server', 6, false, [
      F({ damaged: true, screen: 'crack', beacon: 'r' }),
      F({ damaged: true, screen: 'crack', beacon: 'i', hatches: true }),
      F({ damaged: true, screen: 'crack', beacon: 'a', hatches: true, led: 1 }),
      F({ damaged: true, screen: 'crack', beacon: 'i', hatches: true, led: 2 })
    ], 'Once, at half health: the two hatches on top open with cyan light and the beacon pulses; the two drones then appear on the marked spawns (ROOM-MAPS) with the spawn effect.');
    out.animations['server-hit'] = anim('server-hit', 'server hit', 'server', 12, false,
      [flashOf(base), variant(base, [])], 'One frame in ink, then normal. Only in the final room (SERVER-LAST).');
    var dg = serverGrid({ damaged: true, screen: 'off', beacon: 'k', tips: 'k' });
    out.animations['server-destroyed'] = anim('server-destroyed', 'server destroyed', 'server', 8, false,
      deathGrids(dg, { eye: [], debris: 'i', seed: 31, steps: 6 }).map(function (g) { return frameOf(base, g0, g); }),
      'Screen dark, sparks, the tower sinks into its plinth in steps, paper forms everywhere, a scrap heap stays.');

    out.models['server-ring-shot'] = makeModel({
      id: 'server-ring-shot',
      name: 'Server ring shot',
      record: 'tenure.gameplay#Record:Tuning[serverRingDamage]',
      colors: colorsOf('ri'),
      note: 'One of the 8 shots of a ring: a red pellet with an ink core, 8 x 8 px, damage 8 (serverRingDamage).'
    }, new Grid(3, 2, 2).box(0, 0, 0, 2, 1, 1, 'r').box(1, 0, 1, 1, 1, 1, 'i'));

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
  // One spawn effect for every machine, sized like a figure frame (14 x 7 x 14 -> 32 x 32 px):
  // a scan pad lights up, four beams rise at its corners and a scan ring sweeps up, then
  // it fades. The machine is "printed" inside it (the per-enemy spawn animations).
  function spawnGrid(step) {
    var g = new Grid(14, 7, 14);
    function ring(z, c, dashed) {
      for (var x = 0; x < 14; x++) { if (dashed && x % 2) continue; g.set(x, 0, z, c).set(x, 6, z, c); }
      for (var y = 0; y < 7; y++) { if (dashed && y % 2) continue; g.set(0, y, z, c).set(13, y, z, c); }
    }
    if (step === 0) { ring(0, 'b', true); return g; }
    ring(0, step >= 5 ? 'b' : 'a', step >= 5);
    if (step === 5) return g;
    var beamTop = [0, 3, 8, 13, 13][step], beamBot = step === 4 ? 7 : 1;
    [[0, 0], [12, 0], [0, 5], [12, 5]].forEach(function (q) {
      g.box(q[0], q[1], beamBot, q[0] + 1, q[1] + 1, beamTop, step === 4 ? 'w' : 'a');
    });
    var rz = [0, 2, 6, 11, 13][step];
    if (rz) ring(rz, step === 4 ? 'w' : 'a', false);
    return g;
  }

  function buildSpawn(out) {
    var g0 = spawnGrid(0);
    var base = makeModel({
      id: 'spawn-pad',
      name: 'Spawn effect (machines appearing)',
      record: 'tenure.gameplay#Requirements[ROOM-MAPS]',
      colors: colorsOf('abw'),
      note: 'Drawn on the marked enemy spawn around the machine while it is printed. 32 x 32 px like a figure frame; drawn 1.5 x for the slide-bot.'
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
