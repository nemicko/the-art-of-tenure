/* The Art of Tenure - asset preview - characters (player, Allies, tells, Impostor).
 * Registers TenureAssets.characters = { models, animations, portraits, cast, allies, tell, jam, expose }.
 * Voxel models follow CONTRACT.md and CONCEPT.md: size [10, 10, 16], 16 voxels per tile, facing +y,
 * legs z0-3, torso z4-9, head z10-15, gun on the model's right (+x) at z6-7 pointing +y.
 * Every frame is the base model plus TenureKit.variant edits (worked out by diffing a posed figure). */
(function () {
  'use strict';
  var root = window.TenureAssets = window.TenureAssets || {};
  var K = window.TenureKit;
  var W = 14, D = 7, H = 16;

  // ------------------------------------------------------------------ grid
  function grid() { var v = []; for (var i = 0; i < W * D * H; i++) v.push('.'); return v; }
  function idx(x, y, z) { return x + W * (y + D * z); }
  function inb(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < W && y < D && z < H; }
  function get(g, x, y, z) { return inb(x, y, z) ? g[idx(x, y, z)] : '.'; }
  function set(g, x, y, z, c) { if (inb(x, y, z)) g[idx(x, y, z)] = c; }
  function box(g, x0, y0, z0, x1, y1, z1, c) {
    for (var z = z0; z <= z1; z++) for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) set(g, x, y, z, c);
  }
  function each(g, fn) {
    for (var z = 0; z < H; z++) for (var y = 0; y < D; y++) for (var x = 0; x < W; x++) {
      var c = g[idx(x, y, z)];
      if (c !== '.') fn(x, y, z, c);
    }
  }
  function blit(dst, src, dx, dy, dz) { each(src, function (x, y, z, c) { set(dst, x + dx, y + dy, z + dz, c); }); }
  function layersOf(g) {
    var layers = [];
    for (var z = 0; z < H; z++) {
      var layer = [];
      for (var y = 0; y < D; y++) { var row = ''; for (var x = 0; x < W; x++) row += g[idx(x, y, z)]; layer.push(row); }
      layers.push(layer);
    }
    return layers;
  }
  function gridOf(model) {
    var g = grid();
    for (var z = 0; z < H; z++) for (var y = 0; y < D; y++) {
      var row = (model.layers[z] || [])[y] || '';
      for (var x = 0; x < W; x++) { var c = row.charAt(x); g[idx(x, y, z)] = (c && c !== ' ') ? c : '.'; }
    }
    return g;
  }
  function surface(g, x, y, z) {
    return get(g, x + 1, y, z) === '.' || get(g, x - 1, y, z) === '.' || get(g, x, y + 1, z) === '.' ||
      get(g, x, y - 1, z) === '.' || get(g, x, y, z + 1) === '.' || get(g, x, y, z - 1) === '.';
  }
  // Deterministic noise in [0, 1) for glitches and debris.
  function noise(x, y, z, seed) {
    var n = (x * 374761393 + y * 668265263 + z * 1274126177 + seed * 974634433) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  // A frame is the base model with the voxels that differ, applied by TenureKit.variant.
  function localVariant(model, edits) {
    var g = gridOf(model), m = {}, k;
    edits.forEach(function (e) { set(g, e.x, e.y, e.z, e.c); });
    for (k in model) if (Object.prototype.hasOwnProperty.call(model, k)) m[k] = model[k];
    m.layers = layersOf(g);
    return m;
  }
  function frameOf(base, g) {
    var b = gridOf(base), edits = [];
    for (var i = 0; i < b.length; i++) {
      if (b[i] !== g[i]) edits.push({ x: i % W, y: Math.floor(i / W) % D, z: Math.floor(i / (W * D)), c: g[i] });
    }
    return (K && typeof K.variant === 'function') ? K.variant(base, edits) : localVariant(base, edits);
  }

  // ---------------------------------------------------------------- colours
  // Keys shared by every figure, so flash, tell, jam and expose frames work on any of them.
  var COMMON = {
    s: 'skin', k: 'outline', t: 'faculty*0.32',
    W: 'ink',                                  // hit flash (CONCEPT: whole sprite in ink for one frame)
    m: 'cream', F: 'faculty',                  // muzzle flash and log-out pixels: warm
    a: 'signal',                               // jam spark (lasting jammed state is amber)
    g: 'machine', G: 'teal', K: 'teal*0.55'    // machine pixels: tell and Impostor core
  };
  function colors(own) { var c = {}, k; for (k in COMMON) c[k] = COMMON[k]; for (k in own) c[k] = own[k]; return c; }

  // ------------------------------------------------------------- the figure
  // Game-frame scale (CONCEPT 0b): body 14 x 7 x 16 voxels = 30 x 32 px flat with outline.
  // x 0-13 (prop at x0-1, gun at x12-13), y 0-6 (front y6), legs z0-3, torso z4-9, head z10-15.
  // pose: { stride, bob, recoil, flash, blink, gunDz, noGun, spark: [x, y, z] }
  function figure(spec, pose) {
    pose = pose || {};
    var g = grid();
    if (spec.ring) ring(g);
    var st = pose.stride || 0, oz = -(pose.bob || 0);
    [[4, st], [8, -st]].forEach(function (leg) {              // legs 2 x 2, shoes 2 x 3
      var lx = leg[0], dy = leg[1];
      box(g, lx, 2 + dy, 0, lx + 1, 4 + dy, 0, 'k');
      box(g, lx, 2 + dy, 1, lx + 1, 3 + dy, 1, 't');
      box(g, lx, 2 + Math.round(dy / 2), 2, lx + 1, 3 + Math.round(dy / 2), 2, 't');
      box(g, lx, 2, 3, lx + 1, 3, 3, 't');
    });
    blit(g, upper(spec, pose), 0, 0, oz);
    if (pose.spark) set(g, pose.spark[0], pose.spark[1], pose.spark[2], 'a');
    return g;
  }
  function upper(spec, pose) {
    var g = grid(), r = pose.recoil || 0, gz = 7 + (pose.gunDz || 0);
    if (spec.coat) box(g, 2, 1, 2, 11, 4, 3, 'j');             // long coat hem over the legs
    box(g, 2, 1, 4, 11, 4, 9, 'j');                            // torso 10 x 4 x 6
    if (spec.torso) spec.torso(g);
    box(g, 0, 1, 7, 1, 3, 9, 'j');                             // left shoulder and upper arm
    box(g, 1, 4, 6, 1, 4, 7, 'j');                             // left forearm forward
    box(g, 2, 5, 6, 10, 5, 6, 'j');                            // ... and across the front to the gun
    box(g, 11, 5, 6, 11, 5, 7, 's');                           // left hand under the barrel
    box(g, 12, 1, 8, 13, 3, 9, 'j');                           // right shoulder
    box(g, 12, 3 - r, gz - 2, 13, 3 - r, gz - 1, 's');         // right hand at the grip
    if (!pose.noGun) gun(g, 12, -r, gz, pose.flash);
    if (spec.prop) spec.prop(g);
    head(g, spec, pose);
    return g;
  }
  // Gun aimed to +y at the right side, 2 wide, 7 long (the footprint depth), 3 high at the grip.
  function gun(g, x, dy, z, flash) {
    box(g, x, 0 + dy, z, x + 1, 6 + dy, z, 'p');               // slide / marker body
    box(g, x, 4 + dy, z - 1, x + 1, 6 + dy, z - 1, 'p');       // barrel underside
    box(g, x, 1 + dy, z - 2, x + 1, 2 + dy, z - 1, 'k');       // grip
    box(g, x, 0 + dy, z + 1, x + 1, 0 + dy, z + 1, 'k');       // rear sight
    set(g, x + 1, 6 + dy, z, 'n');                             // muzzle tip: one voxel
    if (flash) box(g, x, 6, z - 1, x + 1, 6, z, 'm');
  }
  function ring(g) {
    for (var y = 0; y < D; y++) for (var x = 0; x < W; x++) {
      var dx = (x + 0.5 - 7) / 7, dy = (y + 0.5 - 3.5) / 3.5, d = Math.sqrt(dx * dx + dy * dy);
      if (d >= 0.8 && d <= 1.02) set(g, x, y, 0, 'r');
    }
  }
  function head(g, spec, pose) {
    var top = spec.board ? 14 : 15;
    box(g, 3, 0, 10, 10, 4, top, 's');                         // head 8 x 5 x 6, front flush with the torso
    box(g, 3, 0, 10, 10, 0, top, 'h');                         // back
    box(g, 3, 0, 12, 3, 4, top, 'h'); box(g, 10, 0, 12, 10, 4, top, 'h');   // sides
    box(g, 3, 0, top, 10, 4, top, 'h');                        // crown
    box(g, 3, 4, 14, 10, 4, top, 'h');                         // fringe
    if (!pose.blink) { box(g, 4, 4, 12, 5, 4, 12, 'k'); box(g, 8, 4, 12, 9, 4, 12, 'k'); }   // eyes, 2 wide
    if (spec.board) {                                          // mortarboard, a flat diamond seen from above
      for (var y = 0; y < D; y++) for (var x = 0; x < W; x++) {
        if (Math.abs(x + 0.5 - 7) / 7 + Math.abs(y + 0.5 - 3) / 3.6 <= 1) set(g, x, y, 15, 'b');
      }
      box(g, 6, 2, 15, 7, 3, 15, 'c');                         // button
      box(g, 13, 3, 12, 13, 3, 14, 'c');                       // tassel over the right edge
    }
  }

  // ------------------------------------------------------ frame builders
  function flashOf(g) { return g.map(function (c) { return c === '.' || c === 'r' ? c : 'W'; }); }

  function shifted(g, bands) {             // bands: [[z0, z1, dx]] rows slide sideways
    var out = g.slice();
    bands.forEach(function (b) {
      for (var z = b[0]; z <= b[1]; z++) for (var y = 0; y < D; y++) {
        var row = [];
        for (var x = 0; x < W; x++) row.push(get(g, x - b[2], y, z));
        for (x = 0; x < W; x++) if (g[idx(x, y, z)] !== 'r') set(out, x, y, z, row[x] === 'r' ? '.' : row[x]);
      }
    });
    return out;
  }
  function machined(g, rate, seed) {       // some surface voxels turn into machine pixels
    var out = g.slice();
    each(g, function (x, y, z, c) {
      if (c === 'r' || !surface(g, x, y, z)) return;
      var n = noise(x, y, z, seed);
      if (n < rate) set(out, x, y, z, n < rate / 2 ? 'g' : 'G');
    });
    return out;
  }

  // Glitch tell (CONCEPT 2): 6 frames @ 12 fps, rows shift 1-2 voxels sideways, one frame shows a few
  // machine voxels, one frame is normal. Identical for the Impostor and a false tell (IMPOSTOR-ONE, FALSE-TELL).
  function tellFrames(base) {
    var g = gridOf(base);
    var eyes = machined(g, 0.09, 3);
    eyes = eyes.map(function (c, i) { return c === 'k' && i >= idx(0, 0, 12) && i < idx(0, 0, 13) ? 'g' : c; });
    return [
      shifted(g, [[10, 12, 1]]),
      shifted(g, [[4, 6, -2], [13, 15, 1]]),
      eyes,
      shifted(g, [[7, 9, 2], [0, 2, -1]]),
      g,
      shifted(g, [[11, 11, -1], [1, 3, 1]])
    ].map(function (fg) { return frameOf(base, fg); });
  }

  // Log-out (team decision in FEEDBACK): a defeated person dissolves into warm pixels like a closed
  // connection, top first, the pixels drifting up; no death pose. 7 frames @ 10 fps, the last one empty.
  function logoutFrames(base) {
    var g = gridOf(base), N = 7, out = [frameOf(base, flashOf(g))];
    for (var i = 1; i < N; i++) {
      var p = i / (N - 1) * 1.08, fg = grid();
      each(g, function (x, y, z, c) {
        var t = 0.5 * noise(x, y, z, 11) + 0.5 * (1 - z / H);
        if (t >= p) { set(fg, x, y, z, c); return; }
        var age = p - t;
        if (age < 0.3 && noise(x, y, z, 12) < 0.22 && surface(g, x, y, z)) {
          set(fg, x, y, z + Math.round(age * 14), noise(x, y, z, 13) < 0.5 ? 'm' : 'F');
        }
      });
      out.push(frameOf(base, i === N - 1 ? grid() : fg));
    }
    return out;
  }

  // Jammed (CONCEPT 2): 4 frames @ 8 fps, the gun shakes 1 voxel, an amber spark pops and falls.
  function jamFrames(spec, base) {
    return [
      figure(spec, { gunDz: 1, spark: [13, 5, 10] }),
      figure(spec, { spark: [13, 6, 11] }),
      figure(spec, { gunDz: 1, spark: [13, 6, 9] }),
      figure(spec, { spark: [13, 6, 6] })
    ].map(function (fg) { return frameOf(base, fg); });
  }

  // The Impostor core: a teal chassis under the warm shell. Chest display: a loading bar at 50 %.
  function core(oz, dim) {
    var g = grid();
    box(g, 4, 2, 0, 5, 3, 0, 'k'); box(g, 8, 2, 0, 9, 3, 0, 'k');
    box(g, 4, 2, 1, 5, 3, 3 + oz, 'G'); box(g, 8, 2, 1, 9, 3, 3 + oz, 'G');
    box(g, 4, 2, 4 + oz, 9, 3, 4 + oz, 'k');
    box(g, 4, 1, 5 + oz, 9, 4, 9 + oz, 'G');
    box(g, 5, 4, 6 + oz, 8, 4, 8 + oz, 'k');
    box(g, 5, 4, 7 + oz, 6, 4, 7 + oz, dim ? 'K' : 'g');
    box(g, 2, 2, 6 + oz, 3, 3, 9 + oz, 'K'); box(g, 10, 2, 6 + oz, 11, 3, 9 + oz, 'K');
    box(g, 6, 2, 10 + oz, 7, 3, 10 + oz, 'k');
    box(g, 3, 1, 11 + oz, 10, 4, 14 + oz, 'k');
    box(g, 3, 4, 12 + oz, 10, 4, 12 + oz, dim ? 'K' : 'g');     // visor
    box(g, 3, 1, 14 + oz, 10, 4, 14 + oz, 'G');
    box(g, 6, 2, 15 + oz, 7, 2, 15 + oz, dim ? 'K' : 'g');      // antenna light
    return g;
  }
  function shellOf(g) {                     // the warm outside of a figure (surface voxels only)
    var out = grid();
    each(g, function (x, y, z, c) { if (c !== 'r' && surface(g, x, y, z)) set(out, x, y, z, c); });
    return out;
  }
  function split(shell, s, dz) {            // the shell opens like a clam: halves move apart
    var out = grid();
    each(shell, function (x, y, z, c) {
      var tilt = z >= 10 ? 1 : 0, side = x <= 6 ? -1 : 1;
      set(out, x + side * (s + (s > 1 ? tilt : 0)), y, z - dz, c);
    });
    return out;
  }
  function fallen(shell) {                  // the halves lie on the floor at both sides
    var out = grid();
    each(shell, function (x, y, z, c) {
      if ((y + z) % 2) return;
      var side = x <= 6 ? -1 : 1, nx = x + side * (1 + Math.floor(z / 6)), nz = Math.floor(z / 6);
      nx = Math.max(0, Math.min(W - 1, nx));
      if (get(out, nx, y, nz) === '.') set(out, nx, y, nz, c);
    });
    return out;
  }
  function over(a, b) { var out = a.slice(); blit(out, b, 0, 0, 0); return out; }

  // Exposed (IMPOSTOR-EXPOSE): flash, glitch, the warm shell opens over a machine core, the core shuts down.
  function exposeFrames(base) {
    var g = gridOf(base), sh = shellOf(g);
    var sparks = function (seed) { var out = grid(); for (var i = 0; i < 3; i++) set(out, 1 + Math.floor(noise(i, seed, 1, 9) * (W - 2)), Math.floor(noise(i, seed, 2, 9) * D), 9 + Math.floor(noise(i, seed, 3, 9) * 6), i ? 'g' : 'W'); return out; };
    var down = fallen(sh);
    return [
      flashOf(g),
      machined(shifted(g, [[10, 13, 1], [4, 6, -1]]), 0.45, 5),
      over(core(0), split(sh, 1, 0)),
      over(over(core(0), split(sh, 2, 1)), sparks(1)),
      over(over(down, core(0)), sparks(2)),
      over(over(down, core(-2, true)), sparks(3))
    ].map(function (fg) { return frameOf(base, fg); });
  }

  function buildCharacter(spec) {
    var base = {
      id: spec.id, name: spec.name, record: spec.record,
      size: [W, D, H], colors: colors(spec.colors), layers: layersOf(figure(spec, {})), origin: [W / 2, D / 2]
    };
    function f(pose) { return frameOf(base, figure(spec, pose)); }
    var id = spec.id, anims = {};
    function add(name, fps, loop, frames) { anims[id + '-' + name] = { id: id + '-' + name, model: id, fps: fps, loop: loop, frames: frames }; }
    add('idle', 2, true, [base, f({ bob: 1 })]);
    add('walk', 8, true, [f({ stride: 1 }), f({ bob: 1 }), f({ stride: -1 }), f({ bob: 1 })]);
    add('shoot', 12, false, [f({ recoil: 1, flash: true }), f({ recoil: 1 }), base]);
    add('hit', 12, false, [frameOf(base, flashOf(figure(spec, {}))), base]);
    add('logout', 10, false, logoutFrames(base));
    anims[id + '-death'] = anims[id + '-logout'];      // alias for pages that look for 'death'
    if (spec.ally) {
      add('tell', 12, true, tellFrames(base));
      add('jam', 8, true, jamFrames(spec, base));
      add('expose', 8, false, exposeFrames(base));
    }
    // Body without the gun: the game draws the gun as a separate sprite that turns to the aim point.
    var body = frameOf(base, figure(spec, { noGun: true }));
    body.id = id + '-body'; body.name = spec.name + ', body without gun';
    return { base: base, body: body, anims: anims, spec: spec };
  }

  // -------------------------------------------------------------- the cast
  // Player: a lecturer in a mortarboard (the one shape nobody else has), faculty jacket, cream shirt.
  var player = buildCharacter({
    id: 'player', name: 'Player - the lecturer', ring: true, board: true,
    record: 'tenure#Style:ServerRoom (marker); tenure.gameplay#Record:Weapon[red-pen]',
    colors: {
      r: 'cream*0.8',                     // pale marker ring under the feet
      h: '#5b3a28', j: 'faculty', c: 'cream', b: 'ink*0.35', t: 'ink*0.35',
      p: 'cream', n: 'threat'             // red-pen pistol: cream marker body, 1-voxel red tip (FEEDBACK)
    },
    torso: function (g) {
      box(g, 6, 4, 5, 7, 4, 9, 'c');                         // shirt
      box(g, 5, 4, 9, 8, 4, 9, 'c');                         // collar
    }
  });

  // Allies (ALLY-LOOK): the same body and animations; coat colour plus one prop each.
  var REC_ALLY = 'tenure.gameplay#Requirements[ALLIES]';
  var ALLY_COLORS = { h: '#4a3226', t: 'ink*0.5', p: 'ink*0.5', n: 'ink*0.5' };
  function ally(n, name, coat, extra) {
    var c = { j: coat }, k;
    for (k in ALLY_COLORS) c[k] = ALLY_COLORS[k];
    for (k in (extra.colors || {})) c[k] = extra.colors[k];
    return buildCharacter({ id: 'ally-' + n, name: name, record: REC_ALLY, ally: true, coat: extra.coat,
      colors: c, torso: extra.torso, prop: extra.prop });
  }
  var ally1 = ally(1, 'Ally 1 (lab coat)', 'cream', {   // #f2dcb0
    coat: true, colors: { F: 'faculty' },
    torso: function (g) {
      box(g, 1, 1, 2, 12, 5, 2, 'j');                        // the coat flares at the hem
      box(g, 6, 4, 2, 7, 4, 9, 't');                         // open front
      box(g, 8, 4, 7, 9, 4, 8, 'F');                         // two pens in the breast pocket
    }
  });
  var ally2 = ally(2, 'Ally 2 (cardigan, stack of books)', '#c9a46a', {
    colors: { q: '#7a4a2c', c: 'cream' },
    torso: function (g) {
      box(g, 6, 4, 5, 7, 4, 8, 'q');                         // button band of the cardigan
    },
    prop: function (g) {                                     // stack of books under the left arm
      box(g, 0, 2, 3, 1, 6, 3, 'q'); box(g, 0, 2, 4, 1, 6, 4, 'c'); box(g, 0, 3, 5, 1, 6, 6, 'q');
    }
  });
  var ally3 = ally(3, 'Ally 3 (lecturer with laptop)', '#d98a4e', {
    colors: { c: 'cream' },
    torso: function (g) {
      box(g, 5, 4, 9, 8, 4, 9, 't');                         // dark shirt collar
    },
    prop: function (g) {                                     // closed laptop under the left arm
      box(g, 0, 1, 3, 1, 6, 6, 'p'); box(g, 0, 5, 6, 1, 5, 6, 'c');   // with a sticker
    }
  });

  // ----------------------------------------------- gun as a separate sprite
  // Pointing +x (right), 9 long, 2 wide, 3 high, turned around the grip to the aim point (FEEDBACK).
  // The weapons page owns the real gun models; these are the characters' stand-ins.
  function gunModel(id, name, slide, tip) {
    return {
      id: id, name: name, record: 'tenure.gameplay#Record:Weapon[red-pen]', size: [9, 2, 3],
      colors: { k: 'outline', p: slide, n: tip },
      layers: [['.kk......', '.kk......'], ['ppppppppp', 'ppppppppn'], ['k........', 'k........']],
      origin: [1.5, 1], grip: [1.5, 1, 0]
    };
  }

  // -------------------------------------------------------- pixel font, tags
  // 3 x 5 capitals and digits for name tags and the exposure banner (English, FEEDBACK).
  var FONT = {
    '1': '.#.##..#..#.###',
    '2': '##...#.#.#..###',
    '3': '##...#.#...###.',
    'A': '.#.#.#####.##.#',
    'B': '##.#.###.#.###.',
    'C': '.###..#..#...##',
    'D': '##.#.##.##.###.',
    'E': '####..##.#..###',
    'F': '####..##.#..#..',
    'G': '.###..#.##.#.##',
    'H': '#.##.#####.##.#',
    'I': '###.#..#..#.###',
    'J': '..#..#..##.#.#.',
    'K': '#.##.###.#.##.#',
    'L': '#..#..#..#..###',
    'M': '#.########.##.#',
    'N': '##.#.##.##.##.#',
    'O': '.#.#.##.##.#.#.',
    'P': '##.#.###.#..#..',
    'R': '##.#.###.#.##.#',
    'S': '.###...#...###.',
    'T': '###.#..#..#..#.',
    'U': '#.##.##.##.####',
    'V': '#.##.##.##.#.#.',
    'W': '#.##.########.#',
    'Y': '#.##.#.#..#..#.',
    ' ': '...............',
    '-': '......###......',
    '!': '.#..#..#.....#.'
  };
  function textMask(text) {
    var chars = String(text).toUpperCase().split(''), w = Math.max(1, chars.length * 4 - 1), rows = [];
    for (var y = 0; y < 5; y++) {
      var row = '';
      chars.forEach(function (ch, i) { var g = FONT[ch] || FONT[' ']; row += g.substr(y * 3, 3) + (i < chars.length - 1 ? '.' : ''); });
      rows.push(row);
    }
    return { w: w, h: 5, rows: rows };
  }
  // Paint a mask of chars onto a new canvas, 1 px outline in the outline colour, integer scale.
  function paint(rows, colorOf, scale, outline) {
    var Kt = window.TenureKit, s = Math.max(1, scale | 0), h = rows.length, w = rows[0].length, m = outline ? 1 : 0;
    var c = document.createElement('canvas');
    c.width = (w + 2 * m) * s; c.height = (h + 2 * m) * s; c.className = 'tk-px';
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    function solid(x, y) { return y >= 0 && y < h && x >= 0 && x < w && rows[y].charAt(x) !== '.'; }
    var dark = Kt ? Kt.color('outline') : '#0d1012';
    for (var y = -m; y < h + m; y++) for (var x = -m; x < w + m; x++) {
      var col = null;
      if (solid(x, y)) col = colorOf(rows[y].charAt(x));
      else if (outline && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) col = dark;
      if (col) { ctx.fillStyle = col; ctx.fillRect((x + m) * s, (y + m) * s, s, s); }
    }
    return c;
  }
  function tagCanvas(text, scale, token) {
    var Kt = window.TenureKit, col = Kt ? Kt.color(token || 'cream') : '#f2dcb0';
    return paint(textMask(text).rows, function () { return col; }, scale, true);
  }

  // -------------------------------------------------------------- portraits
  // 20 x 20 front views for the HUD and the outcome screen. A shared face, then a per-person overlay
  // ('.' keeps the face). Keys: s skin, S skin shade, e eye, m mouth, j coat, J coat shade, c collar.
  var FACE = [
    '....................',
    '....................',
    '....................',
    '......ssssssss......',
    '.....ssssssssss.....',
    '....ssssssssssss....',
    '....ssssssssssss....',
    '....ssssssssssss....',
    '....ssssssssssss....',
    '...ssssessssesssS...',
    '...ssssessssesssS...',
    '....ssssssSsssss....',
    '....ssssssssssss....',
    '.....ssssmmssss.....',
    '......SssssssS......',
    '........SSSS........',
    '..jjjjjjccccjjjjjj..',
    '.jjjjjjjccccjjjjjjj.',
    '.jjjjjjJccccJjjjjjj.',
    '.jjjjjjJccccJjjjjjj.'
  ];
  var PORTRAITS = {
    player: {
      label: 'Player', colors: { h: '#5b3a28', b: 'ink*0.35', B: 'ink*0.25', t: 'cream', j: 'faculty', J: 'faculty*0.8', c: 'cream' },
      rows: [
        '....................',
        '.......bbttbb.......',
        '...bbbbbbbbbbbbbb...',
        '.bbbbbbbbbbbbbbbbbb.',
        '...BBBBBBBBBBBBBBt..',
        '....hhhhhhhhhhhh.t..',
        '....hh........hh.t..',
        '....h..........h.tt.',
        '......hhh..hhh......'
      ]
    },
    'ally-1': {
      label: 'Ally 1', colors: { h: '#4a3226', j: 'cream', J: 'cream*0.8', c: 'ink*0.5', F: 'faculty' },
      rows: [
        '....................',
        '.......hhhhhh.......',
        '....hhhhhhhhhhhh....',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhh.hhhh...',
        '...hhh.......hhhh...',
        '...hh..........hh...',
        '......hhh..hhh......',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '..............FF....'
      ]
    },
    'ally-2': {
      label: 'Ally 2', colors: { h: '#4a3226', j: '#c9a46a', J: '#a8864f', c: 'cream', q: '#7a4a2c' },
      rows: [
        '....................',
        '.......hhhhhh.......',
        '....hhhhhhhhhhhh....',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhh.hhhh...',
        '...hhh.......hhhh...',
        '...hh..........hh...',
        '......hhh..hhh......',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '.........qq.........',
        '.........qq.........',
        '.........qq.........'
      ]
    },
    'ally-3': {
      label: 'Ally 3', colors: { h: '#4a3226', j: '#d98a4e', J: '#b56f3c', c: 'ink*0.5' },
      rows: [
        '....................',
        '.......hhhhhh.......',
        '....hhhhhhhhhhhh....',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhh.hhhh...',
        '...hhh.......hhhh...',
        '...hh..........hh...',
        '......hhh..hhh......'
      ]
    }
  };
  var FACE_COLORS = { s: 'skin', S: 'skin*0.82', e: 'outline', m: 'skin*0.62' };
  function portraitRows(id) {
    var p = PORTRAITS[id], over = p.rows;
    return FACE.map(function (row, y) {
      var o = over[y] || '', out = '';
      for (var x = 0; x < 20; x++) { var ch = o.charAt(x); out += (ch && ch !== '.') ? ch : row.charAt(x); }
      return out;
    });
  }
  function drawPortrait(id, scale) {
    var Kt = window.TenureKit, p = PORTRAITS[id], cols = {}, k;
    for (k in FACE_COLORS) cols[k] = FACE_COLORS[k];
    for (k in p.colors) cols[k] = p.colors[k];
    return paint(portraitRows(id), function (ch) { return Kt ? Kt.color(cols[ch]) : '#ff00ff'; }, scale, true);
  }

  // ------------------------------------------------------------ register
  var cast = [player, ally1, ally2, ally3];
  var models = {}, animations = {};
  cast.forEach(function (c) {
    models[c.base.id] = c.base;
    models[c.body.id] = c.body;
    Object.keys(c.anims).forEach(function (k) { animations[k] = c.anims[k]; });
  });
  models['gun-red-pen'] = gunModel('gun-red-pen', 'Red pen pistol (player), separate sprite', 'cream', 'threat');
  models['gun-ally'] = gunModel('gun-ally', 'Ally pistol, separate sprite', 'ink*0.5', 'cream');
  // The machine inside, alone (what every Impostor reveals).
  models['impostor-core'] = {
    id: 'impostor-core', name: 'Impostor core', record: 'tenure.gameplay#Requirements[IMPOSTOR-EXPOSE]',
    size: [W, D, H], colors: colors({}), layers: layersOf(core(0)), origin: [W / 2, D / 2]
  };

  root.characters = {
    models: models,
    animations: animations,
    cast: cast.map(function (c) { return c.base.id; }),
    allies: ['ally-1', 'ally-2', 'ally-3'],
    labels: { player: 'Player', 'ally-1': 'Ally 1', 'ally-2': 'Ally 2', 'ally-3': 'Ally 3' },
    // Generic builders: the same tell, log-out and exposure work on any figure model of this format.
    tell: tellFrames,
    logout: logoutFrames,
    expose: exposeFrames,
    // 2D helpers (need a DOM): 20 x 20 portraits and pixel-font tags, both with a 1 px outline.
    portraits: PORTRAITS,
    portraitRows: portraitRows,
    drawPortrait: drawPortrait,
    drawTag: tagCanvas,
    textMask: textMask,
    // Where the gun sprite's grip sits on the body (facing down), in voxels.
    hand: { x: 13, y: 4, z: 6 },
    size: [W, D, H]
  };
})();
