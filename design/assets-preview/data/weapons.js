/* Weapons, shots and effects for the asset preview. Owner: weapons agent.
   Registers TenureAssets.weapons = { models, animations, sprites, icons, records, assumptions }.

   Weapons are GUNS first (FEEDBACK): grip, trigger guard, barrel, magazine or stock read at
   game scale; the academic joke lives in the parts and the ammunition.

   Voxel models follow CONTRACT.md (size [w, d, h], layers bottom to top, d strings of w chars,
   colours as palette tokens or 'token*factor', see CONCEPT.md section 5). They are built from
   side profiles with the helpers below and stored in the contract format; this file needs no
   kit.js at load time.
   - "<id>" (held): 9-10 voxels long, 2 thick (CONCEPT 0b), points to +y (towards the viewer) like the hands in
     CONCEPT.md; `grip` and `muzzle` give voxel positions for the characters and the renderer.
   - "<id>-world": the pickup, 14 voxels long, in the open chest ("<id>-in-chest"); the red pen
     has no chest version, the player starts with it (WEAPON-CHOICE).
   The game is 2D top-down: every gun lies flat, so the flat view shows its side profile from
   above in all four facings (HUD icons use the same profiles).
   - "<id>-jammed" / "<id>-world-jammed": animation (4 f @ 8 fps): amber hazard X over the gun,
     the gun shakes 1 voxel, an amber spark pops and falls, grey smoke rises.

   2D pixel sprites (shots, flashes, impacts) and HUD icons use this format:
     { id, name, record, colors: { char: token | 'token*factor' | hex | fn },
       frames: [ [row strings] ], fps, loop, outline, note }
   '.' is transparent. Sprites are drawn at game scale: 1 sprite px = 1 screen px (the flat
   view draws 16 voxels = 32 px per tile). outline: true adds the 1 px outline at render time. */
(function () {
  'use strict';

  // ---------- voxel helpers ----------
  function grid(w, d, h) {
    var g = [];
    for (var z = 0; z < h; z++) {
      var layer = [];
      for (var y = 0; y < d; y++) {
        var row = [];
        for (var x = 0; x < w; x++) row.push('.');
        layer.push(row);
      }
      g.push(layer);
    }
    return { w: w, d: d, h: h, g: g };
  }
  function set(G, x, y, z, c) {
    if (x < 0 || y < 0 || z < 0 || x >= G.w || y >= G.d || z >= G.h) return;
    G.g[z][y][x] = c;
  }
  function box(G, x0, x1, y0, y1, z0, z1, c) {
    for (var z = z0; z <= z1; z++)
      for (var y = y0; y <= y1; y++)
        for (var x = x0; x <= x1; x++) set(G, x, y, z, c);
  }
  function metaOf(m) {
    var o = {};
    for (var k in m) if (k !== 'layers' && k !== 'size') o[k] = m[k];
    return o;
  }
  function model(meta, G) {
    var m = metaOf(meta);
    m.size = [G.w, G.d, G.h];
    m.layers = G.g.map(function (layer) {
      return layer.map(function (row) { return row.join(''); });
    });
    return m;
  }
  function toGrid(m) {
    var G = grid(m.size[0], m.size[1], m.size[2]);
    m.layers.forEach(function (layer, z) {
      layer.forEach(function (row, y) {
        for (var x = 0; x < row.length; x++) {
          var c = row[x];
          if (c !== '.' && c !== ' ') G.g[z][y][x] = c;
        }
      });
    });
    return G;
  }
  /* The game is 2D top-down (FEEDBACK, CONCEPT section 0): a gun lies flat, so its side
     profile is what the flat view shows from above, in every facing.
     rows: the side profile, top row first, muzzle to the right; row i becomes y = i.
     span(ch, x, row) -> [z0, z1] gives the thickness; thicker parts stand 1 px higher. */
  function extrude(rows, height, span) {
    var d = rows.length, w = rows[0].length, G = grid(w, d, height);
    rows.forEach(function (row, y) {
      for (var x = 0; x < w; x++) {
        var ch = row[x];
        if (ch === '.') continue;
        var s = span(ch, x, y);
        for (var z = s[0]; z <= s[1]; z++) set(G, x, y, z, ch);
      }
    });
    return G;
  }
  /* Turn a gun that points to +x so that it points to +y (towards the viewer), the same
     turn as TenureKit.rotate(model, 1). Voxel positions in meta turn with it. */
  function pointToViewer(m) {
    var S = toGrid(m), G = grid(S.d, S.w, S.h);
    for (var z = 0; z < S.h; z++)
      for (var y = 0; y < S.d; y++)
        for (var x = 0; x < S.w; x++) G.g[z][x][S.d - 1 - y] = S.g[z][y][x];
    var meta = metaOf(m);
    ['grip', 'muzzle'].forEach(function (k) {
      if (meta[k]) meta[k] = [S.d - 1 - meta[k][1], meta[k][0], meta[k][2]];
    });
    return model(meta, G);
  }
  // Copies `add` into `base` at offset [dx, dy, dz]; grows the size where needed.
  function merge(base, add, off, meta) {
    var a = toGrid(base), b = toGrid(add);
    var w = Math.max(a.w, b.w + off[0]), d = Math.max(a.d, b.d + off[1]), h = Math.max(a.h, b.h + off[2]);
    var G = grid(w, d, h);
    [[a, [0, 0, 0]], [b, off]].forEach(function (pair) {
      var S = pair[0], o = pair[1];
      for (var z = 0; z < S.h; z++)
        for (var y = 0; y < S.d; y++)
          for (var x = 0; x < S.w; x++)
            if (S.g[z][y][x] !== '.') set(G, x + o[0], y + o[1], z + o[2], S.g[z][y][x]);
    });
    var m2 = metaOf(base), k;
    m2.colors = {};
    for (k in base.colors) m2.colors[k] = base.colors[k];
    for (k in add.colors) m2.colors[k] = add.colors[k];
    for (k in meta || {}) m2[k] = meta[k];
    return model(m2, G);
  }
  function recolorModel(m, map, meta) {
    var out = metaOf(m);
    out.size = m.size.slice();
    out.layers = m.layers.map(function (layer) {
      return layer.map(function (row) {
        return row.replace(/./g, function (c) { return map[c] || c; });
      });
    });
    for (var k in meta || {}) out[k] = meta[k];
    return out;
  }

  // Blackboard green is not a palette token; it follows the palette set (PICO-8 dark green in retro).
  function blackboard() {
    var K = window.TenureKit;
    return K && K.paletteSet === 'retro' ? '#008751' : '#3e5a49';
  }
  var COLORS = {
    f: 'faculty', F: 'faculty*0.6', c: 'cream', w: 'ink', l: 'line', r: 'threat', b: blackboard,
    k: 'outline', a: 'signal', m: 'muted', g: 'cover', y: 'machine', t: 'teal', s: 'skin'
  };

  // ---------- red-pen: compact precise pistol, the slide is a giant marker ----------
  // THREAT-RED: only the 1-voxel ink tip at the muzzle is red (allowed by FEEDBACK and CONCEPT
  // until Game Design decides); red-pen-world-strict has no red at all. Its rounds are warm ink.
  function redPenWorld() {
    var G = extrude([
      '.fffcccccccf..',   // marker slide: faculty cap, cream barrel
      '.fffcllllccfcr',   // print line, grip ring, cone, ink tip = muzzle
      '.fffcccccccfc.',
      '..llllllllll..',   // frame
      '..FFF.l.l.....',   // grip, trigger, front of the guard
      '..FFFllll.....',   // trigger guard
      '.FFF..........',   // grip slants back
      '.FFF..........'
    ], 3, function (ch, x, y) {
      if (ch === 'r' || x === 12 || y === 0) return [0, 1];
      if (y <= 2) return [0, 2];
      if (ch === 'l' && y >= 4) return [0, 0];
      return [0, 1];
    });
    return model({
      id: 'red-pen-world', name: 'Red pen pistol, pickup',
      record: 'tenure.gameplay#Record:Weapon[red-pen]', colors: COLORS, muzzle: [13, 1, 1]
    }, G);
  }
  function redPenHeld() {
    var G = extrude([          // 9 long, 2 thick (CONCEPT 0b: hand guns 8-10 voxels, bold)
      'ffcccccf.',
      'ffcccccfr',
      '.llllll..',
      '.FF.ll...',
      '.FF......'
    ], 2, function (ch, x, y) { return ch === 'l' && y === 3 ? [0, 0] : [0, 1]; });
    return pointToViewer(model({
      id: 'red-pen', name: 'Red pen pistol, held',
      record: 'tenure.gameplay#Record:Weapon[red-pen]', colors: COLORS,
      grip: [1, 4, 0], muzzle: [8, 1, 0]
    }, G));
  }

  // ---------- chalk-shotgun: pump action from a chalk box, blackboard-green barrel, wood ----------
  function chalkWorld() {
    var G = extrude([
      '....wcwc......',   // chalk-stick shells in the open top of the box
      'FFFFcbccbbbbbw',   // stock, chalk-box receiver with green label, barrel, chalk at the muzzle
      'FFFFcbcclFFFl.',   // magazine tube with the pump
      'FF..cbcc.FFF..',
      'F...cbcc......',
      '.....ll.......'    // trigger guard
    ], 3, function (ch, x, y) {
      if (x >= 4 && x <= 7 && y <= 4) return [0, 2];
      if (ch === 'l') return [0, 0];
      return [0, 1];
    });
    return model({
      id: 'chalk-shotgun-world', name: 'Chalk shotgun, pickup',
      record: 'tenure.gameplay#Record:Weapon[chalk-shotgun]', colors: COLORS, muzzle: [13, 1, 1]
    }, G);
  }
  function chalkHeld() {
    var G = extrude([          // 10 long, 2 thick
      '...ww.....',
      'FFFccbbbbw',
      'FF.ccFFF..',
      'F...ll....'
    ], 2, function (ch) { return ch === 'l' ? [0, 0] : [0, 1]; });
    return pointToViewer(model({
      id: 'chalk-shotgun', name: 'Chalk shotgun, held',
      record: 'tenure.gameplay#Record:Weapon[chalk-shotgun]', colors: COLORS,
      grip: [2, 2, 0], muzzle: [9, 1, 0]
    }, G));
  }

  // ---------- citation-gun: SMG / stapler hybrid with a magazine of index cards ----------
  function citationWorld() {
    var G = extrude([
      '......ww......',   // a card popping out of the ejection port
      '.lllllllllff..',   // housing, warm nose plate
      'Flllllllllffll',   // stock stub, housing, nose, barrel
      '.lllllllllff..',
      '...FFl.ccc....',   // grip, guard, index-card magazine
      '..FF...cwc....',
      '..FF...ccc....'
    ], 3, function (ch, x, y) {
      if (y === 0 || (ch === 'l' && y === 4)) return [0, 0];
      if (y >= 1 && y <= 3 && x >= 1 && x <= 11) return [0, 2];
      return [0, 1];
    });
    return model({
      id: 'citation-gun-world', name: 'Citation gun, pickup',
      record: 'tenure.gameplay#Record:Weapon[citation-gun]', colors: COLORS, muzzle: [13, 2, 1]
    }, G);
  }
  function citationHeld() {
    var G = extrude([          // 9 long, 2 thick
      '....ww...',
      '.lllllff.',
      'Flllllffl',
      '.FF.cc...',
      '.FF.cc...'
    ], 2, function (ch, x, y) { return y === 0 ? [0, 0] : [0, 1]; });
    return pointToViewer(model({
      id: 'citation-gun', name: 'Citation gun, held',
      record: 'tenure.gameplay#Record:Weapon[citation-gun]', colors: COLORS,
      grip: [1, 4, 0], muzzle: [8, 2, 0]
    }, G));
  }

  // ---------- jam animation (flat-first) ----------
  // The amber hazard X lies just above the gun on screen; the gun shakes 1 voxel sideways,
  // an amber spark pops up at the muzzle and falls, grey smoke rises from the back.
  function jamAnim(base) {
    var w = base.size[0], d = base.size[1], h = base.size[2];
    var n = w >= 10 ? 5 : 3, off = n + 1, src = toGrid(base);
    var c0 = Math.max(0, Math.floor(w / 2) - Math.floor(n / 2)), sx = Math.max(0, c0 - 2);
    var mz = base.muzzle || [w - 1, d - 1, 0], mx = mz[0], my = mz[1] + off;
    var shake = [0, 1, 0, 1];
    var spark = [null, [mx + 1, my, h], [mx + 1, my - 1, h + 1], [mx + 1, my + 1, 0]];
    var smoke = [
      [[sx, off - 1, h - 1], [sx + 1, off - 1, h - 1]],
      [[sx, off - 2, h], [sx + 1, off - 1, h - 1]],
      [[sx + 1, off - 3, h + 1], [sx, off - 2, h]],
      [[sx + 1, off - 4, h + 2], [sx, off - 4, h + 2]]
    ];
    var frames = shake.map(function (s, f) {
      var G = grid(w + 2, d + off + 1, h + 3);
      for (var z = 0; z < src.h; z++)
        for (var y = 0; y < src.d; y++)
          for (var x = 0; x < src.w; x++)
            if (src.g[z][y][x] !== '.') set(G, x + s, y + off, z, src.g[z][y][x]);
      for (var i = 0; i < n; i++) {
        set(G, c0 + i, i, h - 1, 'a');
        set(G, c0 + n - 1 - i, i, h - 1, 'a');
      }
      if (spark[f]) set(G, spark[f][0], spark[f][1], spark[f][2], 'a');
      smoke[f].forEach(function (p) { set(G, p[0], Math.max(0, p[1]), p[2], 'm'); });
      var meta = metaOf(base);
      meta.id = base.id + '-jammed' + (f ? '-' + f : '');
      meta.name = base.name.replace(/,.*$/, '') + ', jammed';
      delete meta.grip; delete meta.muzzle;
      return model(meta, G);
    });
    return { id: base.id + '-jammed', model: base.id, fps: 8, loop: true, frames: frames };
  }

  // ---------- chest stand-in (environment owns the real chest) ----------
  function chestStandin() {
    var G = grid(16, 10, 3);
    box(G, 0, 15, 0, 9, 0, 0, 'g');
    box(G, 0, 15, 0, 0, 0, 2, 'g'); box(G, 0, 15, 9, 9, 0, 2, 'g');
    box(G, 0, 0, 0, 9, 0, 2, 'g'); box(G, 15, 15, 0, 9, 0, 2, 'g');
    // Pickup colour code (FEEDBACK): a weapon in the chest sits in an amber signal frame.
    box(G, 0, 15, 0, 0, 2, 2, 'a'); box(G, 0, 15, 9, 9, 2, 2, 'a');
    box(G, 0, 0, 0, 9, 2, 2, 'a'); box(G, 15, 15, 0, 9, 2, 2, 'a');
    return model({ id: 'chest-standin', name: 'Open chest with amber pickup frame (stand-in)', record: '', colors: COLORS }, G);
  }
  function inChest(world) {
    var dy = 1 + Math.floor((8 - world.size[1]) / 2);
    return merge(chestStandin(), world, [1, dy, 1], {
      id: world.id.replace('-world', '-in-chest'),
      name: world.name.replace('pickup', 'in the open chest'),
      record: world.record
    });
  }

  // ---------- figure stand-ins for the demos (characters and enemies own the real ones) ----------
  function figureStandin(id, name, main, second) {
    var G = grid(8, 8, 14);
    box(G, 2, 5, 2, 5, 0, 1, second);                   // feet
    box(G, 1, 6, 1, 6, 2, 8, main);                     // body
    box(G, 2, 5, 2, 5, 9, 12, second);                  // head
    set(G, 3, 5, 11, 'k'); set(G, 4, 5, 11, 'k');        // eyes on the front of the head
    return model({ id: id, name: name, record: '', colors: COLORS }, G);
  }
  function serverStandin() {
    var G = grid(28, 28, 20);
    box(G, 0, 27, 0, 27, 0, 15, 't');
    box(G, 2, 25, 2, 25, 16, 19, 'y');
    for (var i = 4; i < 24; i += 4) box(G, i, i + 1, 27, 27, 3, 13, 'y'); // LED racks
    return model({ id: 'server-standin', name: 'Server (stand-in)', record: '', colors: COLORS }, G);
  }
  // A held gun placed in the right hand of a stand-in figure, at z 6-7 (CONCEPT.md proportions).
  function inHand(fig, gun) {
    var g = gun.grip || [0, 0, 0];
    return merge(fig, gun, [Math.max(0, 7 - g[0]), Math.max(0, 4 - g[1]), Math.max(0, 6 - g[2])], {
      id: gun.id + '-in-hand', name: gun.name.replace('held', 'in the hand of a stand-in'), record: gun.record
    });
  }

  var models = {}, animations = {};
  function add(m) { models[m.id] = m; return m; }

  var guns = [
    [redPenHeld(), redPenWorld()],
    [chalkHeld(), chalkWorld()],
    [citationHeld(), citationWorld()]
  ];
  var faculty = add(figureStandin('standin-faculty', 'Faculty figure (stand-in)', 'f', 'c'));
  add(figureStandin('standin-machine', 'Machine figure (stand-in)', 'y', 't'));
  add(serverStandin());
  add(chestStandin());
  guns.forEach(function (pair) {
    pair.forEach(function (m) {
      add(m);
      var a = jamAnim(m);
      animations[a.id] = a;
      a.frames.forEach(add);
    });
    if (pair[1].id !== 'red-pen-world') add(inChest(pair[1]));   // the red pen is never in a chest (WEAPON-CHOICE)
    add(inHand(faculty, pair[0]));
  });
  add(recolorModel(models['red-pen-world'], { r: 'f' }, {
    id: 'red-pen-world-strict', name: 'Red pen pistol, strict THREAT-RED option (no red at all)'
  }));

  // ---------- 2D sprites ----------
  var PX = {
    k: 'outline', w: 'ink', W: 'ink*0.78', c: 'cream', C: 'cream*0.72', f: 'faculty', F: 'faculty*0.68',
    l: 'line', L: 'line*0.7', m: 'muted', M: 'muted*0.7', r: 'threat', R: 'threat*0.68',
    p: 'threat*1.35', a: 'signal', A: 'signal*0.7', y: 'machine', t: 'teal', g: 'cover', G: 'cover.2',
    b: blackboard
  };
  function recolorFrames(frames, map) {
    return frames.map(function (rows) {
      return rows.map(function (r) { return r.replace(/./g, function (c) { return map[c] || c; }); });
    });
  }
  var sprites = {};
  function sprite(s) { s.colors = s.colors || PX; sprites[s.id] = s; return s; }

  // Player projectiles: warm (cream core, faculty trail), chalk white, cream cards. Never red.
  sprite({ id: 'shot-red-pen', name: 'Red pen round: a drop of warm ink', record: 'tenure.gameplay#Record:Weapon[red-pen]',
    fps: 12, loop: true, outline: false, frames: [
      ['..ffc.', 'Fffcww', '..ffc.'],
      ['...fc.', '.Ffcww', '...fc.']
    ] });
  sprite({ id: 'shot-chalk', name: 'Chalk-dust pellet (6 per shot)', record: 'tenure.gameplay#Record:Weapon[chalk-shotgun]',
    fps: 10, loop: true, outline: false, frames: [
      ['.ww.', 'wwwW', 'wwWW', '.WW.'],
      ['.ww.', 'wWww', 'wwwW', '.Ww.']
    ] });
  function cite(d) {
    var D = { 1: ['.w', 'ww', '.w', '.w', '.w'], 2: ['ww', '.w', 'ww', 'w.', 'ww'], 3: ['ww', '.w', 'ww', '.w', 'ww'] }[d];
    var Lb = ['ff', 'f.', 'f.', 'f.', 'ff'], Rb = ['ff', '.f', '.f', '.f', 'ff'];
    return D.map(function (row, i) { return Lb[i] + row + Rb[i]; });
  }
  sprite({ id: 'shot-citation', name: 'Citation round: a footnote "[1]" (the number counts up per shot)',
    record: 'tenure.gameplay#Record:Weapon[citation-gun]', fps: 4, loop: true, outline: true,
    frames: [cite(1), cite(2), cite(3)] });

  // Muzzle flashes: 2 frames @ 24 fps = 83 ms, one frame of the 12 fps shoot animation.
  sprite({ id: 'flash-red-pen', name: 'Red pen muzzle flash: ink spark', record: 'tenure.gameplay#Record:Weapon[red-pen]',
    fps: 24, loop: false, outline: false, frames: [
      ['f..c..f', '.f.w.f.', '..cwc..', 'cwwwwwc', '..cwc..', '.f.w.f.', 'f..c..f'],
      ['F.....F', '.......', '...f...', '..fcf..', '...f...', '.......', 'F.....F']
    ] });
  sprite({ id: 'flash-chalk', name: 'Chalk shotgun muzzle flash: dust burst', record: 'tenure.gameplay#Record:Weapon[chalk-shotgun]',
    fps: 24, loop: false, outline: false, frames: [
      ['.W..W..W.', '..WcwcW..', '.Wcwwwwc.', 'Wcwwwwwwc', '.Wcwwwwc.', '..WcwcW..', '.W..W..W.'],
      ['W...W...W', '...W.W...', '.W.c.c.W.', '..c...c.W', '.W.c.c.W.', '...W.W...', 'W...W...W']
    ] });
  sprite({ id: 'flash-citation', name: 'Citation gun muzzle flash: paper burst', record: 'tenure.gameplay#Record:Weapon[citation-gun]',
    fps: 24, loop: false, outline: false, frames: [
      ['.......', '...c...', '..cwc..', '.cwwwc.', '..cwc..', '...c...', '.......'],
      ['cc...cc', 'c.....c', '...w...', '..www..', '...w...', 'c.....c', 'cc...cc']
    ] });

  // Impacts on wall or cover: no Hit (HIT-RULE), only dust in the colour of the material. 3 f @ 12.
  var dust = [
    ['.......', '...g...', '..gwg..', '.gwwwg.', '..gwg..', '...g...', '.......'],
    ['..g.g..', '.gGgGg.', 'gGgggGg', '.gGgGg.', '..ggg..', '.......', '.......'],
    ['.G...G.', 'G.g.g.G', '.g.G.g.', 'G.g.g.G', '.G...G.', '.......', '.......']
  ];
  sprite({ id: 'impact-wall', name: 'Impact on wall or cover: concrete dust', record: 'tenure.gameplay#HIT-RULE',
    fps: 12, loop: false, outline: false, frames: dust });
  sprite({ id: 'impact-wall-chalk', name: 'Chalk pellet on wall: chalk puff', record: 'tenure.gameplay#Record:Weapon[chalk-shotgun]',
    fps: 12, loop: false, outline: false, frames: recolorFrames(dust, { g: 'w', G: 'W' }) });
  sprite({ id: 'impact-wall-ink', name: 'Ink round on wall: warm ink splash', record: 'tenure.gameplay#Record:Weapon[red-pen]',
    fps: 12, loop: false, outline: false, frames: recolorFrames(dust, { g: 'f', G: 'F', w: 'c' }) });
  sprite({ id: 'impact-wall-card', name: 'Citation on wall: card shreds', record: 'tenure.gameplay#Record:Weapon[citation-gun]',
    fps: 12, loop: false, outline: false, frames: recolorFrames(dust, { g: 'c', G: 'C' }) });

  // Hit on an enemy or the Server: white spark with cyan machine shards (HIT-FEEDBACK). 3 f @ 12.
  sprite({ id: 'impact-enemy', name: 'Hit spark on an enemy or the Server', record: 'tenure.gameplay#HIT-FEEDBACK',
    fps: 12, loop: false, outline: false, frames: [
      ['.......', '...w...', '..www..', '.wwwww.', '..www..', '...w...', '.......'],
      ['y..w..y', '.y.w.y.', '..www..', 'wwwwwww', '..www..', '.y.w.y.', 'y..w..y'],
      ['t.....t', '.......', '..y.y..', '...w...', '..y.y..', '.......', 't.....t']
    ] });
  // Hit on a person (player, Ally): warm spark, no machine shards.
  sprite({ id: 'impact-person', name: 'Hit spark on the player or an Ally', record: 'tenure.gameplay#HIT-FEEDBACK',
    fps: 12, loop: false, outline: false, frames: [
      ['.......', '...w...', '..www..', '.wwwww.', '..www..', '...w...', '.......'],
      ['c..w..c', '.c.w.c.', '..www..', 'wwwwwww', '..www..', '.c.w.c.', 'c..w..c'],
      ['C.....C', '.......', '..c.c..', '...w...', '..c.c..', '.......', 'C.....C']
    ] });

  // Threat shots (THREAT-RED): threat red with an ink core and a dark outline.
  function bubble(i) {   // 6 x 6 + outline = 8 x 8 (manifest shot frame)
    var d = i === 2 ? ['w', 'w'] : i ? ['p', 'w'] : ['w', 'p'];
    return ['.rrrr.', 'rrrrrr', 'r' + d[0] + 'rr' + d[1] + 'r', 'rrrrrr', '.RRRR.', '.R....'];
  }
  sprite({ id: 'shot-drone', name: 'Drone shot: a speech bubble of confident nonsense (typing dots)',
    record: 'tenure.gameplay#Record:Enemy[drone]', fps: 6, loop: true, outline: true,
    frames: [bubble(0), bubble(1), bubble(2)] });
  sprite({ id: 'shot-server', name: 'Server ring shot: a cheerful admin email, in red', record: 'tenure.gameplay#SERVER-LAST',
    fps: 6, loop: true, outline: true, frames: [
      ['rrrrrr', 'rwrrwr', 'rrwwrr', 'RRRRRR'],
      ['pppppp', 'pwrrwp', 'rrwwrr', 'RRRRRR']
    ] });
  sprite({ id: 'shot-back', name: 'Back-shot round of the Impostor', record: 'tenure.gameplay#Record:Sabotage[back-shot]',
    fps: 12, loop: true, outline: true, frames: [
      ['..Rrp.', 'RRrpww', '..Rrp.'],
      ['...Rp.', '.Rrpww', '...Rp.']
    ] });
  // Ally shots: warm, small and soft, so they look harmless (they cannot hurt the player).
  sprite({ id: 'shot-ally', name: 'Ally shot: small warm dot', record: 'tenure.gameplay#ALLIES',
    fps: 8, loop: true, outline: false, frames: [
      ['.f.', 'fcf', '.f.'],
      ['.F.', 'FfF', '.F.']
    ] });

  // ---------- HUD icons (hand-drawn side views, outline included) ----------
  var icons = {
    'red-pen': {
      16: [
        '.kkkkkkkkkkkk...',
        'kfffcccccccfkk..',
        'kfffcllllccfcrk.',
        'kfffcccccccfckk.',
        '.kkkllllllllk...',
        '..kFFFklklk.....',
        '..kFFFkllkk.....',
        '.kFFFkkkk.......',
        '.kFFFk..........',
        '.kkkkk..........'
      ],
      24: [
        '..kkkkkkkkkkkkkkkkk.....',
        '.kffffccccccccccfkkk....',
        'kfffffcccccccccccfcckk..',
        'kfffffccllllllccfcccrrk.',
        'kfffffccccccccccfcccrrk.',
        'kFFFFFCCCCCCCCCCFCCkkk..',
        '.kkkkllllllllllllllk....',
        '...kFFFFklllllllllk.....',
        '...kFFFFk.kl..k.lk......',
        '...kFFFFk.kllllllk......',
        '..kFFFFk..kkkkkkkk......',
        '..kFFFFk................',
        '..kFFFFk................',
        '..kkkkkk................'
      ]
    },
    'chalk-shotgun': {
      16: [
        '....kkkkk.......',
        '....kwwwk.......',
        'kkkkkkkkkkkkkkkk',
        'kFFFkcbckbbbbbwk',
        'kFFFkcbcklFFFlk.',
        'kFFkkcbckkFFFk..',
        'kFk.kcbck.kkk...',
        'kkk.kkllk.......',
        '.....kkkk.......'
      ],
      24: [
        '......kkkkkkk...........',
        '......kwcwcwk...........',
        '......kwcwcwk...........',
        'kkkkkkkkkkkkkkkkkkkkkkkk',
        'kFFFFFkccbbcckbbbbbbbbwk',
        'kFFFFFkccbbcckbbbbbbbbwk',
        'kFFFFFkccbbccklllFFFFlk.',
        'kFFFkkkccbbccklllFFFFlk.',
        'kFFk..kccbbcckkkkFFFFkk.',
        'kFk...kccbbcck..kkkkkk..',
        'kk....kkkllkkk..........',
        '........kk..............'
      ]
    },
    'citation-gun': {
      16: [
        '........kk......',
        '.......kwwk.....',
        '.kkkkkkkkkkkkk..',
        'kFlllllllllffkk.',
        'kFlllllllllfflk.',
        '.klllllllllffk..',
        '..kFFkl.kcccck..',
        '.kFFk..kcwck....',
        '.kFFk..kccck....',
        '.kkkk..kkkkk....'
      ],
      24: [
        '...........kkk..........',
        '..........kwwwk.........',
        '..kkkkkkkkkkkkkkkkkk....',
        '.kllllllllllllllllfffk..',
        'kFllllllllllllllllfffkkk',
        'kFllllllllllllllllffflll',
        'kFllllllllllllllllfffkkk',
        '.kLLLLLLLLLLLLLLLLFFFk..',
        '..kkkFFFkllkkcccckkkk...',
        '....kFFFk.lkkcwwck......',
        '...kFFFk..kkkcccck......',
        '...kFFFk....kcwwck......',
        '..kFFFk.....kcccck......',
        '..kkkkk.....kkkkkk......'
      ]
    },
    // Golden rarity (proposed CHEST-ROULETTE / WEAPON-RARITY): a bottle of beer, lying, gold.
    'beer-bottle': {
      24: [
        '........................',
        'kkkkkkkkkkkkkkk.........',
        'kwwwwwwwwwwwwwkkkk..kkkk',
        'kaaaaaaaaaaaaawwwkkkkAAk',
        'kaaccccccccaaaaaawwwwaAk',
        'kaacAAAAAAcaaaaaaaaaaaAk',
        'kaacAAAAcccaaaaaaaaaaaAk',
        'kaaccccccccaaaaaaAAAAaAk',
        'kAAAAAAAAAAAAAAAAkkkkAAk',
        'kAAAAAAAAAAAAAkkkk..kkkk',
        'kkkkkkkkkkkkkkk.........',
        '........................',
      ]
    }
  };
  // Jam overlay: crossed amber hazard top right, grey smoke rising; the page dims the gun.
  function jamOverlay(size, frame) {
    var n = size === 16 ? 5 : 7;
    var rows = [], y, i;
    for (y = 0; y < size; y++) rows.push(new Array(size + 1).join('.').split(''));
    var x0 = size - n - 1, y0 = 1;
    function mark(px, py) {
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
        var xx = px + o[0], yy = py + o[1];
        if (xx >= 0 && yy >= 0 && xx < size && yy < size) rows[yy][xx] = 'k';
      });
    }
    for (i = 0; i < n; i++) { mark(x0 + i, y0 + i); mark(x0 + n - 1 - i, y0 + i); }
    for (i = 0; i < n; i++) { rows[y0 + i][x0 + i] = 'a'; rows[y0 + i][x0 + n - 1 - i] = 'a'; }
    var puffs = size === 16
      ? [[[6, 3], [5, 2]], [[6, 1], [7, 0], [5, 1]]]
      : [[[10, 5], [11, 4], [10, 4]], [[10, 2], [11, 1], [9, 2], [12, 0]]];
    puffs[frame % 2].forEach(function (p) { if (rows[p[1]][p[0]] === '.') rows[p[1]][p[0]] = 'm'; });
    return rows.map(function (r) { return r.join(''); });
  }
  icons.jamOverlay = { 16: [jamOverlay(16, 0), jamOverlay(16, 1)], 24: [jamOverlay(24, 0), jamOverlay(24, 1)] };
  icons.colors = PX;

  var records = {
    'red-pen': { damage: 10, pellets: 1, shotsPerSecond: 4, rangeTiles: 12, text: 'Starting weapon, precise and reliable.' },
    'chalk-shotgun': { damage: 8, pellets: 6, shotsPerSecond: 1.2, rangeTiles: 5, text: 'Strong up close.' },
    'citation-gun': { damage: 5, pellets: 1, shotsPerSecond: 10, rangeTiles: 9, text: 'Fast, with light single shots.' }
  };
  // Shot values for the demos. Stated in tenure.gameplay: player shots 14 tiles/s (Tuning
  // playerShotSpeedTilesPerSec), drone 6 tiles/s (droneShotSpeedTilesPerSec) after a 0.5 s aim
  // (droneAimSeconds), shotgun spreadDegrees 30 (Record Weapon), evenly, no jitter (deterministic).
  // Not yet in the rules (assumed): server, back and ally speeds -> listed in `unstated`.
  var assumptions = {
    projectileTilesPerSec: { 'red-pen': 14, 'chalk-shotgun': 14, 'citation-gun': 14, drone: 6, server: 4, back: 16, ally: 12 },
    unstated: ['server', 'back', 'ally'],
    droneAimSeconds: 0.5,
    shotgunSpreadDegrees: 30,        // 6 pellets at -15, -9, -3, +3, +9, +15 degrees
    shotgunJitterDegrees: 0,
    hitFlashMs: 83,                  // one frame at 12 fps (CONCEPT.md, Hit flash)
    muzzleFlashMs: 83,
    backShotDemoCooldownSeconds: 2   // the rule says 20 s; shortened for the loop
  };

  window.TenureAssets = window.TenureAssets || {};
  window.TenureAssets.weapons = {
    models: models, animations: animations, sprites: sprites, icons: icons,
    records: records, assumptions: assumptions
  };
})();
