/* The Art of Tenure - asset preview - characters (player, Allies, tells, Impostor).
 * Registers TenureAssets.characters = { models, animations, portraits, cast, allies, tell, jam, expose }.
 * Voxel models follow CONTRACT.md and CONCEPT.md: size [10, 10, 16], 16 voxels per tile, facing +y,
 * legs z0-3, torso z4-9, head z10-15, gun on the model's right (+x) at z6-7 pointing +y.
 * Every frame is the base model plus TenureKit.variant edits (worked out by diffing a posed figure). */
(function () {
  'use strict';
  var root = window.TenureAssets = window.TenureAssets || {};
  var K = window.TenureKit;
  var W = 10, D = 10, H = 16;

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
  // pose: { stride, bob, recoil, flash, blink, lean, gunDz, arms: 'down', kind: 'crouch' | 'sit', spark: [x, y, z] }
  function figure(spec, pose) {
    pose = pose || {};
    var g = grid();
    if (spec.ring) ring(g);
    var kind = pose.kind || 'stand';
    if (kind === 'sit') {
      box(g, 3, 5, 0, 6, 7, 0, 't');                                 // legs stretched forward
      box(g, 3, 8, 0, 4, 8, 1, 'k'); box(g, 5, 8, 0, 6, 8, 1, 'k');  // shoes, toes up
      blit(g, upper(spec, { arms: 'down', lean: pose.lean, blink: pose.blink }), 0, -1, -3);
      droppedGun(g, spec);
      return g;
    }
    var crouch = kind === 'crouch';
    var oz = crouch ? -2 : -(pose.bob || 0);
    if (crouch) {
      box(g, 3, 4, 0, 6, 6, 0, 'k');
      box(g, 3, 3, 1, 6, 5, 1, 't');
    } else {
      var st = pose.stride || 0;
      [[3, st], [5, -st]].forEach(function (leg) {
        var lx = leg[0], dy = leg[1], hd = Math.round(dy / 2);
        box(g, lx, 4 + dy, 0, lx + 1, 6 + dy, 0, 'k');      // shoe
        box(g, lx, 4 + dy, 1, lx + 1, 5 + dy, 1, 't');
        box(g, lx, 4 + hd, 2, lx + 1, 5 + hd, 2, 't');
        box(g, lx, 4, 3, lx + 1, 5, 3, 't');
      });
    }
    blit(g, upper(spec, crouch ? { arms: 'down', lean: pose.lean } : pose), 0, 0, oz);
    if (crouch) droppedGun(g, spec);
    if (pose.spark) set(g, pose.spark[0], pose.spark[1], pose.spark[2], 'a');
    return g;
  }

  // Torso z4-9, arms, gun and head z10-15 in standing coordinates.
  function upper(spec, pose) {
    var g = grid();
    if (spec.coat) box(g, 2, 3, 2, 7, 6, 3, 'j');          // long coat hem over the legs
    box(g, 2, 3, 4, 7, 6, 9, 'j');
    if (spec.torso) spec.torso(g, pose);
    var r = pose.recoil || 0, gz = 7 + (pose.gunDz || 0);
    if (pose.arms === 'down') {
      armDown(g, 1); armDown(g, 8);
    } else {
      box(g, 8, 4, 8, 8, 5, 9, 'j');                       // right shoulder
      box(g, 8, 5, gz, 8, 6 - r, gz, 'j');                 // right forearm, forward
      set(g, 8, 7 - r, gz, 's');                           // right hand on the grip
      box(g, 1, 4, 8, 1, 5, 9, 'j');                       // left shoulder
      box(g, 1, 5, gz, 1, 6, gz, 'j');                   // left forearm
      box(g, 2, 7 - r, gz, 4, 7 - r, gz, 'j');           // across the front to the grip
      set(g, 5, 7 - r, gz, 's');                         // left hand on the grip
      if (!pose.noGun) gun(g, 7, 7 - r, gz, pose.flash);
    }
    head(g, spec, pose);
    return g;
  }

  function ring(g) {
    for (var y = 0; y < D; y++) for (var x = 0; x < W; x++) {
      var d = Math.sqrt((x - 4.5) * (x - 4.5) + (y - 4.5) * (y - 4.5));
      if (d >= 3.6 && d <= 4.7) set(g, x, y, 0, 'r');
    }
  }
  function armDown(g, ax) {
    box(g, ax, 4, 6, ax, 5, 9, 'j');
    set(g, ax, 5, 5, 's');
  }
  // Compact pistol, 2 voxels wide and 3 long so it reads at x1: grip and hammer 'k', slide 'p',
  // muzzle tip 'n' (one voxel: the only red on the player, FEEDBACK).
  function gun(g, x, y, z, flash) {
    box(g, x - 1, y, z - 1, x, y, z - 1, 'k');
    set(g, x, y, z + 1, 'k');
    box(g, x - 1, y, z, x, y + 2, z, 'p'); set(g, x, y + 2, z, 'n');
    if (flash) { box(g, x - 1, y + 3, z, x, y + 3, z, 'm'); set(g, x, y + 3, z + 1, 'm'); }
  }
  function droppedGun(g) {
    set(g, 8, 7, 0, 'k'); set(g, 9, 7, 0, 'p'); set(g, 9, 8, 0, 'p'); set(g, 9, 9, 0, 'n');
  }

  function head(g, spec, pose) {
    var dy = pose.lean || 0, y0 = 3 + dy, y1 = 7 + dy, f = y1;
    box(g, 2, y0, 10, 7, y1, 14, 's');
    if (!pose.blink) { set(g, 3, f, 12, 'k'); set(g, 6, f, 12, 'k'); }
    spec.head(g, { y0: y0, y1: y1, f: f, blink: pose.blink });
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
      figure(spec, { gunDz: 1, spark: [7, 8, 10] }),
      figure(spec, { spark: [8, 9, 11] }),
      figure(spec, { gunDz: 1, spark: [8, 9, 9] }),
      figure(spec, { spark: [8, 9, 7] })
    ].map(function (fg) { return frameOf(base, fg); });
  }

  // The Impostor core: a teal chassis under the warm shell. Chest display: a loading bar at 50 %.
  function core(oz, dim) {
    var g = grid();
    box(g, 3, 4, 0, 4, 5, 0, 'k'); box(g, 5, 4, 0, 6, 5, 0, 'k');
    box(g, 3, 5, 1, 3, 5, 3 + oz, 'G'); box(g, 6, 5, 1, 6, 5, 3 + oz, 'G');
    box(g, 3, 4, 4 + oz, 6, 5, 4 + oz, 'k');
    box(g, 3, 3, 5 + oz, 6, 6, 9 + oz, 'G');
    box(g, 4, 6, 6 + oz, 5, 6, 8 + oz, 'k');
    set(g, 4, 6, 7 + oz, dim ? 'K' : 'g');
    box(g, 2, 4, 6 + oz, 2, 5, 9 + oz, 'K'); box(g, 7, 4, 6 + oz, 7, 5, 9 + oz, 'K');
    box(g, 4, 4, 10 + oz, 5, 5, 10 + oz, 'k');
    box(g, 3, 3, 11 + oz, 6, 6, 14 + oz, 'k');
    box(g, 3, 6, 12 + oz, 6, 6, 12 + oz, dim ? 'K' : 'g');      // visor
    box(g, 3, 3, 14 + oz, 6, 6, 14 + oz, 'G');
    set(g, 5, 4, 15 + oz, dim ? 'K' : 'g');                     // antenna light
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
      var tilt = z >= 10 ? 1 : 0, side = x <= 4 ? -1 : 1;
      set(out, x + side * (s + (s > 1 ? tilt : 0)), y, z - dz, c);
    });
    return out;
  }
  function fallen(shell) {                  // the halves lie on the floor at both sides
    var out = grid();
    each(shell, function (x, y, z, c) {
      if ((y + z) % 2) return;
      var side = x <= 4 ? -1 : 1, nx = x + side * (1 + Math.floor(z / 6)), nz = Math.floor(z / 6);
      nx = Math.max(0, Math.min(W - 1, nx));
      if (get(out, nx, y, nz) === '.') set(out, nx, y, nz, c);
    });
    return out;
  }
  function over(a, b) { var out = a.slice(); blit(out, b, 0, 0, 0); return out; }

  // Exposed (IMPOSTOR-EXPOSE): flash, glitch, the warm shell opens over a machine core, the core shuts down.
  function exposeFrames(base) {
    var g = gridOf(base), sh = shellOf(g);
    var sparks = function (seed) { var out = grid(); for (var i = 0; i < 3; i++) set(out, 1 + Math.floor(noise(i, seed, 1, 9) * 8), 1 + Math.floor(noise(i, seed, 2, 9) * 8), 9 + Math.floor(noise(i, seed, 3, 9) * 6), i ? 'g' : 'W'); return out; };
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
      size: [W, D, H], colors: colors(spec.colors), layers: layersOf(figure(spec, {})), origin: [5, 5]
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
    id: 'player', name: 'Player - the lecturer', ring: true,
    record: 'tenure#Style:ServerRoom (marker); tenure.gameplay#Record:Weapon[red-pen]',
    colors: {
      r: 'cream*0.8',              // pale marker ring under the feet
      h: '#5b3a28', j: 'faculty', c: 'cream', b: 'ink*0.35',
      p: 'cream', n: 'threat'      // red-pen pistol: cream marker slide, 1-voxel ink-red tip (FEEDBACK)
    },
    torso: function (g) {
      box(g, 4, 6, 5, 5, 6, 9, 'c');                    // shirt
      set(g, 3, 6, 9, 'c'); set(g, 6, 6, 9, 'c');       // collar
    },
    head: function (g, h) {
      box(g, 2, h.y0, 10, 7, h.y0, 14, 'h');            // back of the head
      box(g, 2, h.y0, 11, 2, h.y1 - 1, 14, 'h'); box(g, 7, h.y0, 11, 7, h.y1 - 1, 14, 'h');
      box(g, 2, h.y0, 14, 7, h.y1, 14, 'h');            // under the board
      box(g, 2, h.f, 13, 3, h.f, 13, 'h');              // fringe
      for (var y = h.y0 - 2; y <= h.y1 + 2; y++) for (var x = 0; x < 10; x++) {   // mortarboard, a diamond seen from above
        if (Math.abs(x - 4.5) + Math.abs(y - (h.y0 + h.y1) / 2) <= 4) set(g, x, y, 15, 'b');
      }
      box(g, 4, h.y0 + 2, 15, 5, h.y0 + 2, 15, 'c');    // button
      set(g, 6, h.y0 + 2, 15, 'c'); set(g, 8, h.y0 + 2, 14, 'c'); set(g, 8, h.y0 + 2, 13, 'c'); set(g, 8, h.y0 + 2, 12, 'c'); // tassel over the right edge
    }
  });

  // Allies: same warm family and height, told apart by head shape and prop (CONCEPT: characters).
  var REC_ALLY = 'tenure.gameplay#Requirements[ALLIES]';
  var postdoc = buildCharacter({
    id: 'ally-postdoc', name: 'Ally 1 (the Postdoc)', record: REC_ALLY, ally: true,
    colors: { h: '#3a2a26', j: 'cream', c: 'ink', l: 'faculty', q: 'faculty*0.42', p: 'ink*0.5', n: 'cream' },  // coat: cream (FEEDBACK)
    torso: function (g) {
      box(g, 3, 1, 5, 6, 2, 9, 'q');                    // backpack (everything they own)
      box(g, 6, 0, 8, 7, 1, 10, 'c');                   // the coffee mug in the side pocket
      set(g, 6, 1, 10, 'k'); set(g, 8, 1, 9, 'c');      // coffee, handle
      box(g, 3, 6, 9, 3, 6, 9, 'l'); box(g, 6, 6, 9, 6, 6, 9, 'l'); box(g, 4, 6, 8, 5, 6, 8, 'l'); // lanyard
      box(g, 4, 6, 5, 5, 6, 6, 'l');                    // badge
    },
    head: function (g, h) {
      box(g, 2, h.y0, 10, 7, h.y0, 14, 'h');
      box(g, 2, h.y0, 12, 2, h.y1, 14, 'h'); box(g, 7, h.y0, 12, 7, h.y1, 14, 'h');
      box(g, 2, h.y0, 14, 7, h.y1, 14, 'h');
      box(g, 2, h.f, 13, 4, h.f, 13, 'h'); set(g, 6, h.f, 13, 'h');
      [[2, 0], [4, 1], [6, 0], [3, 3], [5, 4], [7, 2]].forEach(function (t) { // messy tufts
        set(g, t[0], h.y0 + t[1], 15, 'h');
      });
    }
  });
  var emeritus = buildCharacter({
    id: 'ally-emeritus', name: 'Ally 2 (the Emeritus)', record: REC_ALLY, ally: true,
    colors: { h: 'ink', j: '#c9a46a', c: 'cream', q: 'faculty*0.42', p: 'ink*0.5', n: 'cream' },  // coat: tan (FEEDBACK)
    torso: function (g) {
      box(g, 4, 6, 8, 5, 6, 9, 'c');                    // shirt collar in the cardigan
      set(g, 4, 6, 6, 'h'); set(g, 4, 6, 4, 'h');       // buttons
      set(g, 6, 6, 5, 'h'); set(g, 7, 5, 6, 'h');       // chalk dust on the cardigan
    },
    head: function (g, h) {
      // bald crown, a ring of white hair, bushy brows and moustache
      box(g, 2, h.y0, 10, 7, h.y0, 14, 'h');
      box(g, 2, h.y0, 11, 2, h.y1 - 1, 14, 'h'); box(g, 7, h.y0, 11, 7, h.y1 - 1, 14, 'h');   // white ring, seen from above too
      box(g, 3, h.f, 13, 3, h.f, 13, 'h'); box(g, 6, h.f, 13, 6, h.f, 13, 'h');
      box(g, 3, h.f, 11, 6, h.f, 11, 'h');
      box(g, 3, h.y0 + 1, 15, 6, h.y1 - 1, 15, 's');    // the dome
      box(g, 2, h.y0 + 3, 15, 3, h.y0 + 3, 15, 'k'); box(g, 6, h.y0 + 3, 15, 7, h.y0 + 3, 15, 'k'); // reading glasses, forgotten on the dome
      box(g, 4, h.y0 + 3, 15, 5, h.y0 + 3, 15, 'q');
      set(g, 7, h.y0 + 2, 14, 'c'); set(g, 7, h.y0 + 3, 14, 'c'); // chalk behind the ear
    }
  });
  var adjunct = buildCharacter({
    id: 'ally-adjunct', name: 'Ally 3 (the Adjunct)', record: REC_ALLY, ally: true, coat: true,
    colors: { h: '#6a3020', j: '#d98a4e', c: 'cream', q: 'faculty*0.42', p: 'ink*0.5', n: 'cream' },  // coat: orange (FEEDBACK)
    torso: function (g) {
      box(g, 2, 6, 5, 7, 6, 5, 'q');                    // coat belt
      set(g, 3, 6, 7, 'c'); set(g, 4, 6, 8, 'W'); set(g, 5, 6, 7, 'c'); // three ID cards
      box(g, 0, 3, 3, 0, 5, 6, 'q');                    // tote bag at the hip
      box(g, 0, 3, 7, 0, 5, 7, 'c'); set(g, 0, 4, 8, 'c');              // ungraded papers sticking out
    },
    head: function (g, h) {
      box(g, 2, h.y0, 10, 7, h.y0, 14, 'h');
      box(g, 2, h.y0, 11, 2, h.y1, 14, 'h'); box(g, 7, h.y0, 11, 7, h.y1, 14, 'h');
      box(g, 2, h.y0, 14, 7, h.y1, 14, 'h');
      box(g, 3, h.f, 13, 6, h.f, 13, 'h');
      box(g, 3, h.y0 - 1, 13, 6, h.y0 - 1, 15, 'h');    // big bun at the back of the head
      box(g, 4, h.y0 - 2, 14, 5, h.y0 - 2, 15, 'h');
      set(g, 2, h.y0 - 1, 15, 'c'); set(g, 7, h.y0 - 1, 14, 'c'); // pencil through the bun
    }
  });

  // ----------------------------------------------- gun as a separate sprite
  // Pointing +x (right) so a renderer can turn it to any aim angle around the grip (FEEDBACK: facings).
  // The weapons page owns the real gun models; these are the characters' stand-ins.
  function gunModel(id, name, slide, tip) {
    return {
      id: id, name: name, record: 'tenure.gameplay#Record:Weapon[red-pen]', size: [4, 2, 3],
      colors: { k: 'outline', p: slide, n: tip }, layers: [['k...', 'k...'], ['pppp', 'pppn'], ['k...', '....']], origin: [1, 1],
      grip: [0.5, 1, 0]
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
    'ally-postdoc': {
      label: 'Ally 1', colors: { h: '#3a2a26', j: 'cream', J: 'cream*0.8', c: 'ink', l: 'faculty' },
      rows: [
        '....................',
        '.....h.hh.hh.h......',
        '....hhhhhhhhhhhh....',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhhhhhhhh..',
        '...hhhhhhhhhhhhhhh..',
        '...hhh.hhh..hh.hhh..',
        '...hh..h......h.hh..',
        '......hhh..hhh......',
        '....................',
        '....................',
        '......SS....SS......',
        '....................',
        '....................',
        '....................',
        '....................',
        '.......l....l.......',
        '........l..l........',
        '.........ll.........',
        '........llll........'
      ]
    },
    'ally-emeritus': {
      label: 'Ally 2', colors: { h: 'ink', L: 'skin*1.3', j: '#c9a46a', J: '#a8864f', c: 'cream', d: 'ink' },
      rows: [
        '....................',
        '....................',
        '....................',
        '....................',
        '........LL..........',
        '....................',
        '...hh..........hh...',
        '..hhh..........hhh..',
        '..hhhhhhh..hhhhhhh..',
        '..hh............hhc.',
        '..hh............hh..',
        '....................',
        '.....hhhhhhhhhh.....',
        '......hh....hh......',
        '....................',
        '....................',
        '....................',
        '...d................',
        '..............d.....',
        '...........d........'
      ]
    },
    'ally-adjunct': {
      label: 'Ally 3', colors: { h: '#6a3020', j: '#d98a4e', J: '#b56f3c', c: 'cream', w: 'ink' },
      rows: [
        '........hhhh........',
        '......chhhhhhc......',
        '....hhhhhhhhhhhh....',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhhhhhhhhhh...',
        '...hhhhhh..hhhhhhh..',
        '...hhhh......hhhhh..',
        '...hh..........hhh..',
        '...h..hhh..hhh..hh..',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '....................',
        '............cc......',
        '............ccwwcc..',
        '............ccwwcc..'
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
  var cast = [player, postdoc, emeritus, adjunct];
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
    size: [W, D, H], colors: colors({}), layers: layersOf(core(0)), origin: [5, 5]
  };

  root.characters = {
    models: models,
    animations: animations,
    cast: cast.map(function (c) { return c.base.id; }),
    allies: cast.filter(function (c) { return c.spec.ally; }).map(function (c) { return c.base.id; }),
    labels: { player: 'Player', 'ally-postdoc': 'Ally 1', 'ally-emeritus': 'Ally 2', 'ally-adjunct': 'Ally 3' },
    // Generic builders: the same tell and exposure work on any Ally model of this format.
    tell: tellFrames,
    logout: logoutFrames,
    expose: exposeFrames,
    // 2D helpers (need a DOM): 20 x 20 portraits and pixel-font tags, both with a 1 px outline.
    portraits: PORTRAITS,
    portraitRows: portraitRows,
    drawPortrait: drawPortrait,
    drawTag: tagCanvas,
    textMask: textMask,
    // Hand point of each body facing, in voxels (centre of the two hands), for placing the gun sprite.
    hand: { x: 7, y: 7.5, z: 7 }
  };
})();
