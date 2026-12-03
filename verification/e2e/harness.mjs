// The in-page part of the browser checks. It is sent into the page with
// page.evaluate and only observes the game: it wraps the round's event
// consumer and three drawing methods of the view to record what happened and
// what was drawn. Inputs reach the game in two ways only:
//   - real keyboard and mouse events from Playwright (gate controls, jam-case), or
//   - a computer Controller for the player Actor (tenure ACTOR-CONTROL: the rules
//     treat both kinds of Controller alike), for the long cases that would need a
//     human to play several minutes. Such a Controller reads only observe(state).
// Nothing here changes the state of a round; a round is started with the test
// mode panel of the page (TEST-MODE) or with ?seed= in normal mode.

/* global window, document, performance, requestAnimationFrame */

export async function installHarness() {
  if (window.__e2e) return true;
  const sim = await import('/shared/sim.js');
  const { allyControllers } = await import('/shared/allyControllers.js');
  const { enemyControllers } = await import('/shared/enemyControllers.js');
  const { hasLineOfSight, nextStepToward } = await import('/shared/enemyAI.js');
  const { isSolidAt, circleBlocked } = await import('/shared/room.js');
  const { WEAPONS, TUNING } = await import('/shared/tuning.js');
  const { assets } = await import('/src/assets.js');

  const r = window.tenureRound;
  if (!r) throw new Error('window.tenureRound missing: the page was not opened with ?debug');
  const human = r.humanController;

  const rec = {
    events: [], // every event of every step: { ...event, tick, time, room }
    shots: {}, // shot id -> { owner, damage, weapon, firstTick, lastTick, start, last, path: [] , end: { reason, x, y } }
    drawnShots: {}, // shot id -> times drawn
    flashDrawn: [], // { id, tick } a figure drawn while its hit flash is on
    bars: [], // { max, hp, tick } health bars drawn
    serverDrawn: [], // { tick, hp }
    violations: [], // invariant violations seen in any step
    maxWeapons: 0,
    weaponTrace: [], // { tick, weapons, held }
    roomTrace: [], // { tick, room, exitOpen, enemies, server }
  };
  let prevShots = new Map();

  const origConsume = r.consume.bind(r);
  r.consume = function consume() {
    const s = r.state;
    if (s && s.room) {
      const cur = new Map(s.shots.map((x) => [x.id, x]));
      for (const sh of s.shots) {
        if (!rec.shots[sh.id]) {
          const travelled = sh.speed * sim.DT;
          rec.shots[sh.id] = {
            id: sh.id,
            owner: sh.owner,
            damage: sh.damage,
            accuse: sh.accuse,
            weapon: sh.owner === 'player' ? s.player.weapons[s.player.held] : null,
            range: Math.round((sh.left + travelled) * 1000) / 1000,
            angle: Math.atan2(sh.dy, sh.dx),
            firstTick: s.tick,
            start: { x: sh.x - sh.dx * travelled, y: sh.y - sh.dy * travelled },
            room: s.roomNumber,
          };
        }
        const entry = rec.shots[sh.id];
        entry.lastTick = s.tick;
        entry.last = { x: sh.x, y: sh.y };
      }
      const gone = [...prevShots.values()].filter((p) => !cur.has(p.id));
      for (const ev of s.events) {
        const copy = { ...ev, tick: s.tick, time: Math.round(s.time * 1000) / 1000, inRoom: s.roomNumber };
        if (['hit', 'ally-hit', 'server-hit', 'wall', 'player-hit'].includes(ev.type) && ev.x !== undefined) {
          let best = null;
          let bestD = 0.75;
          for (const p of gone) {
            const d = Math.hypot(p.x - ev.x, p.y - ev.y);
            if (ev.damage !== undefined && ev.type !== 'player-hit' && p.damage !== ev.damage) continue; // a Hit deals the damage of its shot
            if (d < bestD && !p.claimed) [best, bestD] = [p, d];
          }
          if (best) {
            best.claimed = true;
            copy.shot = best.id;
            copy.owner = best.owner;
            const entry = rec.shots[best.id];
            if (entry) entry.end = { reason: ev.type, x: ev.x, y: ev.y, target: ev.target, tick: s.tick };
          }
        }
        rec.events.push(copy);
      }
      for (const p of gone) {
        const entry = rec.shots[p.id];
        if (entry && !entry.end) entry.end = { reason: 'range-or-other', x: p.x, y: p.y, tick: s.tick };
      }
      prevShots = new Map(s.shots.map((x) => [x.id, { id: x.id, owner: x.owner, damage: x.damage, x: x.x, y: x.y }]));
      // Invariants of ROOM-LOCK and SERVER-LAST, checked after every step.
      const finalRoom = 5;
      if (s.exitOpen && s.enemies.length > 0 && s.roomNumber < finalRoom) rec.violations.push({ tick: s.tick, rule: 'ROOM-LOCK', seen: `exit open with ${s.enemies.length} enemies in room ${s.roomNumber}` });
      if (Boolean(s.server) !== (s.roomNumber === finalRoom)) rec.violations.push({ tick: s.tick, rule: 'SERVER-LAST', seen: `server ${s.server ? 'present' : 'absent'} in room ${s.roomNumber}` });
      const carried = s.player.weapons.filter(Boolean).length;
      rec.maxWeapons = Math.max(rec.maxWeapons, carried, s.player.weapons.length);
      const last = rec.weaponTrace.at(-1);
      const key = `${s.player.weapons.join(',')}|${s.player.held}`;
      if (!last || last.key !== key) rec.weaponTrace.push({ tick: s.tick, room: s.roomNumber, key, weapons: [...s.player.weapons], held: s.player.held });
      const lr = rec.roomTrace.at(-1);
      if (!lr || lr.room !== s.roomNumber || lr.exitOpen !== s.exitOpen || lr.enemies !== s.enemies.length) rec.roomTrace.push({ tick: s.tick, room: s.roomNumber, exitOpen: s.exitOpen, enemies: s.enemies.length, cleared: s.cleared, started: s.sabotage.started });
    }
    return origConsume();
  };

  const view = r.renderer;
  const origShot = view.shot.bind(view);
  view.shot = (s) => {
    rec.drawnShots[s.id] = (rec.drawnShots[s.id] ?? 0) + 1;
    return origShot(s);
  };
  const origActor = view.flatActor.bind(view);
  view.flatActor = (a, fx) => {
    if ((fx?.flash?.[a.id] ?? 0) > 0) rec.flashDrawn.push({ id: a.id, tick: r.state?.tick });
    return origActor(a, fx);
  };
  const origBar = view.healthBar.bind(view);
  view.healthBar = (x, y, max, hp, color, width) => {
    rec.bars.push({ max, hp, tick: r.state?.tick });
    if (rec.bars.length > 5000) rec.bars.splice(0, 2500);
    return origBar(x, y, max, hp, color, width);
  };
  const origServer = view.flatServer.bind(view);
  view.flatServer = (srv, fx) => {
    rec.serverDrawn.push({ tick: r.state?.tick, hp: srv.hp });
    if (rec.serverDrawn.length > 2000) rec.serverDrawn.splice(0, 1000);
    return origServer(srv, fx);
  };

  // --- Computer Controllers for the player Actor ----------------------------------

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const centre = (cell) => ({ x: cell.x + 0.5, y: cell.y + 0.5 });
  const cellsOf = (tiles, ch) => {
    const out = [];
    tiles.forEach((row, y) => [...row].forEach((c, x) => c === ch && out.push({ x, y })));
    return out;
  };
  const nearest = (from, list) => [...list].sort((a, b) => dist(from, a) - dist(from, b))[0];

  /**
   * kind:
   *   'run'     — clears each room, takes the chest weapon, goes through the open exit, destroys the Server;
   *               presses Q once on entering each room of opts.switchInRooms
   *   'clear'   — clears the room and then stands still (no exit, no chest)
   *   'toExit'  — walks to the exit and nothing else
   *   'toPoint' — walks to the point opts { x, y } and stands there
   *   'walkIn'  — walks to the nearest enemy and never fires
   *   'accuse'  — holds Shift and fires at the Ally `target`
   *   'idle'    — does nothing
   */
  function bot(kind, opts = {}) {
    const switched = {};
    // A body in the way (an Ally standing still) stops the player: after 12 steps without
    // progress it steps sideways for 24 steps, the side alternating. Deterministic, because
    // the Controller is called once per step.
    const stuck = { last: null, still: 0, detour: 0, side: 1, tries: 0, retreat: 0, anchor: null };
    const inner = decide(kind, opts, switched);
    return (v) => {
      const input = inner(v);
      const p = v.player;
      const wants = Math.hypot(input.moveX ?? 0, input.moveY ?? 0) > 0;
      if (stuck.retreat > 0) {
        stuck.retreat -= 1;
        stuck.last = { x: p.x, y: p.y };
        return { ...input, moveX: -(input.moveX ?? 0), moveY: -(input.moveY ?? 0) };
      }
      if (stuck.last && wants && Math.hypot(p.x - stuck.last.x, p.y - stuck.last.y) < 0.01) stuck.still += 1;
      else if (!wants || stuck.detour === 0) stuck.still = 0;
      stuck.last = { x: p.x, y: p.y };
      if (stuck.anchor && Math.hypot(p.x - stuck.anchor.x, p.y - stuck.anchor.y) > 2) stuck.tries = 0;
      if (stuck.still >= 12 && stuck.detour === 0) {
        if (stuck.tries === 0) stuck.anchor = { x: p.x, y: p.y };
        stuck.tries += 1;
        stuck.still = 0;
        stuck.detour = 24;
        stuck.side = -stuck.side;
      }
      if (stuck.detour > 0 && wants) {
        stuck.detour -= 1;
        return { ...input, moveX: input.moveX - stuck.side * input.moveY * 1.5, moveY: input.moveY + stuck.side * input.moveX * 1.5 };
      }
      return input;
    };
  }

  function decide(kind, opts, switched) {
    return (v) => {
      const p = v.player;
      const tiles = v.room.tiles;
      if (kind === 'idle') return {};
      if (p.jam && kind !== 'accuse') return { repairWay: 'mash', repairPress: true };
      const goTo = (t) => freeDirection(v, routeAround(tiles, p, t, v.allies) ?? nextStepToward(tiles, p, t));
      if (kind === 'accuse') {
        const t = v.allies.find((a) => a.id === opts.target);
        if (!t) return {};
        const sees = hasLineOfSight(tiles, p, t);
        const blocker = v.allies.some((a) => a.id !== t.id && segmentNear(p, t, a, 0.5));
        const mv = !sees || dist(p, t) > 3 || blocker ? goTo(blocker ? { x: t.x + (t.y - p.y) * 0.3, y: t.y - (t.x - p.x) * 0.3 } : t) : { x: 0, y: 0 };
        return { moveX: mv.x, moveY: mv.y, aimX: t.x, aimY: t.y, fire: sees && !blocker, accuse: true };
      }
      if (kind === 'toPoint') {
        if (dist(p, opts) < 0.25) return {};
        const mv = goTo(opts);
        return { moveX: mv.x, moveY: mv.y };
      }
      const exits = cellsOf(tiles, 'X').map(centre);
      if (kind === 'toExit') {
        const e = nearest(p, exits);
        const mv = e ? goTo(e) : { x: 0, y: 0 };
        return { moveX: mv.x, moveY: mv.y };
      }
      const targets = [...v.enemies];
      if (v.server && v.server.hp > 0) targets.push({ ...v.server, isServer: true });
      const target = nearest(p, targets.filter((t) => !t.isServer)) ?? targets.find((t) => t.isServer);
      if (kind === 'walkIn') {
        if (!target) return {};
        const mv = goTo(target);
        return { moveX: mv.x, moveY: mv.y };
      }
      const weapon = WEAPONS[p.weapons[p.held]];
      const keep = Math.min(5, weapon.rangeTiles - 1);
      if (kind === 'run' && (opts.switchInRooms ?? []).includes(v.roomNumber) && !switched[v.roomNumber] && p.weapons[1 - p.held]) {
        switched[v.roomNumber] = true;
        return { switchWeapon: true };
      }
      // Like a player: below half health it walks to a health pack of the room first (HEALTH-PACK).
      const pack = kind === 'run' && p.hp < TUNING.playerMaxHealth / 2 ? nearest(p, v.packs ?? []) : null;
      if (pack) {
        const mv = goTo(pack);
        return { moveX: mv.x, moveY: mv.y, aimX: target?.x ?? pack.x, aimY: target?.y ?? pack.y, fire: Boolean(target) && hasLineOfSight(tiles, p, target) };
      }
      if (target) {
        const sees = hasLineOfSight(tiles, p, target);
        const d = dist(p, target);
        // At the Server it strafes sideways while it fires, turning every 40 steps, so its attacks
        // (ring, salvo, scatter: SERVER-ATTACKS) are dodged as a player would.
        const strafe = () => {
          const side = Math.floor(v.tick / 40) % 2 ? 1 : -1;
          return freeDirection(v, { x: (-(target.y - p.y) / (d || 1)) * side, y: ((target.x - p.x) / (d || 1)) * side }) ?? { x: 0, y: 0 };
        };
        const mv = sees && d <= keep ? (target.isServer ? strafe() : { x: 0, y: 0 }) : goTo(target);
        return { moveX: mv.x, moveY: mv.y, aimX: target.x, aimY: target.y, fire: sees && d <= weapon.rangeTiles + (target.isServer ? 1 : 0) };
      }
      if (kind !== 'run') return {};
      const chest = v.chests.find((c) => !c.taken);
      if (chest) {
        if (dist(p, chest) <= 1.2) return { pickup: true };
        const mv = goTo(chest);
        return { moveX: mv.x, moveY: mv.y };
      }
      if (v.exitOpen && exits.length) {
        const mv = goTo(nearest(p, exits));
        return { moveX: mv.x, moveY: mv.y };
      }
      return {};
    };
  }

  /**
   * The first step of a shortest route over floor tiles that also avoids the tiles the Allies
   * stand on, so that the player walks around a colleague standing in its way. Null without a route.
   */
  function routeAround(tiles, from, to, bodies) {
    const fc = Math.floor(from.x);
    const fr = Math.floor(from.y);
    const tc = Math.floor(to.x);
    const tr = Math.floor(to.y);
    if (fc === tc && fr === tr) return null;
    const busy = new Set(bodies.map((b) => `${Math.floor(b.x)},${Math.floor(b.y)}`));
    busy.delete(`${fc},${fr}`);
    busy.delete(`${tc},${tr}`);
    // An exit tile is no wall for the route: with an Ally on the tile in front of one exit tile the
    // route goes in through the other one beside it.
    const solid = (c, r) => '#cEKST'.includes(tiles[r]?.[c] ?? '#') || busy.has(`${c},${r}`);
    const seen = new Set([`${tc},${tr}`]);
    const queue = [[tc, tr]];
    for (let i = 0; i < queue.length; i++) {
      const [c, r] = queue[i];
      for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc === fc && nr === fr) {
          const dx = c + 0.5 - from.x;
          const dy = r + 0.5 - from.y;
          const len = Math.hypot(dx, dy) || 1;
          return { x: dx / len, y: dy / len };
        }
        const k = `${nc},${nr}`;
        if (seen.has(k) || solid(nc, nr)) continue;
        seen.add(k);
        queue.push([nc, nr]);
      }
    }
    return null;
  }

  /** Of 16 directions, the one nearest to `want` in which the player is not blocked by a wall, cover or body. */
  function freeDirection(v, want) {
    if (!want || (want.x === 0 && want.y === 0)) return want;
    const p = v.player;
    const room = { tiles: v.room.tiles, width: v.room.width, height: v.room.height };
    const bodies = [...v.allies, ...v.enemies];
    let best = null;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const score = dx * want.x + dy * want.y;
      if (score < 0.1 || (best && score <= best.score)) continue;
      const nx = p.x + dx * 0.15;
      const ny = p.y + dy * 0.15;
      if (circleBlocked(room, nx, ny, 0.4, v.exitOpen)) continue;
      if (bodies.some((b) => Math.hypot(b.x - nx, b.y - ny) < 0.8 && Math.hypot(b.x - nx, b.y - ny) < Math.hypot(b.x - p.x, b.y - p.y))) continue;
      best = { x: dx, y: dy, score };
    }
    return best ? { x: best.x, y: best.y } : want;
  }

  function segmentNear(a, b, c, radius) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
    return Math.hypot(a.x + t * dx - c.x, a.y + t * dy - c.y) < radius;
  }

  const api = {
    rec,
    sim,
    assets,
    isSolidAt,
    circleBlocked,
    /** True when the straight line from the player to the actor `id` is free (SIGHT). */
    los(id) {
      const s = r.state;
      const t = [...s.enemies, ...s.allies].find((a) => a.id === id);
      return Boolean(t) && hasLineOfSight(s.room.tiles, s.player, t);
    },
    /** Every player shot that ended: whether its straight path crossed a wall or cover before its end. */
    shotPaths() {
      const s = r.state;
      return Object.values(rec.shots)
        .filter((x) => x.owner === 'player' && x.end && x.room === s.roomNumber)
        .map((x) => {
          const len = Math.hypot(x.end.x - x.start.x, x.end.y - x.start.y);
          let crossed = null;
          for (let d = 0.05; d < len - 0.15; d += 0.05) {
            const px = x.start.x + Math.cos(x.angle) * d;
            const py = x.start.y + Math.sin(x.angle) * d;
            if (isSolidAt(s.room, px, py, s.exitOpen)) {
              crossed = { x: px, y: py };
              break;
            }
          }
          return { id: x.id, end: x.end.reason, length: Math.round(len * 100) / 100, crossed, lived: x.lastTick - x.firstTick + 1, drawn: rec.drawnShots[x.id] ?? 0 };
        });
    },
    setController(kind, opts) {
      r.humanController = kind ? bot(kind, opts) : human;
    },
    pause() {
      r.running = false;
    },
    resume() {
      if (r.running) return;
      r.running = true;
      r.last = performance.now();
      requestAnimationFrame((t) => r.frame(t));
    },
    /** Runs up to `maxTicks` steps at once, stopping early when `until(state)` is true. */
    ff(maxTicks, untilSrc = 'false', everySrc = null, everyTicks = 60) {
      const until = new Function('s', 'rec', `return (${untilSrc});`);
      const every = everySrc ? new Function('s', 'rec', 'r', everySrc) : null;
      let n = 0;
      while (n < maxTicks && !r.state.outcome && !until(r.state, rec)) {
        sim.step(r.state, { [sim.PLAYER_ID]: r.humanController, ...allyControllers(r.state), ...enemyControllers(r.state) });
        r.consume();
        n += 1;
        if (every && r.state.tick % everyTicks === 0) every(r.state, rec, r);
      }
      r.renderHud();
      r.renderer.draw(r.state, r.fx);
      return n;
    },
    /** Draws the current state once with a fixed clock, so two runs give the same pixels. */
    drawFixed() {
      const now = performance.now;
      performance.now = () => 1000;
      try {
        r.renderer.draw(r.state, { flash: {}, hurt: 0, aimLine: true, glitch: r.state.glitch, logout: [] });
      } finally {
        performance.now = now;
      }
      return r.canvas.toDataURL('image/png');
    },
    summary() {
      const s = r.state;
      return {
        tick: s.tick,
        time: s.time,
        room: s.roomNumber,
        seed: s.seed,
        impostorId: s.impostorId,
        testMode: s.testMode,
        phase: s.phase,
        outcome: s.outcome,
        hp: s.player.hp,
        player: { x: s.player.x, y: s.player.y, aimX: s.player.aimX, aimY: s.player.aimY },
        weapons: [...s.player.weapons],
        held: s.player.held,
        jam: s.player.jam ? JSON.parse(JSON.stringify(s.player.jam)) : null,
        exitOpen: s.exitOpen,
        enemies: s.enemies.map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp })),
        allies: s.allies.map((a) => ({ id: a.id, x: a.x, y: a.y, hp: a.hp })),
        server: s.server ? { hp: s.server.hp } : null,
        roomsCleared: s.roomsCleared,
        penaltySeconds: s.penaltySeconds,
        sabotage: { started: s.sabotage.started, active: s.sabotage.active ? { id: s.sabotage.active.id, phase: s.sabotage.active.phase } : null },
        sabotageLog: JSON.parse(JSON.stringify(s.sabotageLog)),
        shots: s.shots.map((x) => ({ id: x.id, owner: x.owner })),
        glitch: { ...s.glitch },
        impostorExposed: s.impostorExposed,
      };
    },
    /** The centre of the floor tile nearest to the room centre with no wall or cover within 2 tiles. */
    openSpot() {
      const s = r.state;
      const t = s.room.tiles;
      const free = (c, q) => !'#cEXKST'.includes(t[q]?.[c] ?? '#');
      let best = null;
      for (let y = 0; y < t.length; y++) {
        for (let x = 0; x < t[0].length; x++) {
          let ok = true;
          for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2 && ok; dx++) ok = free(x + dx, y + dy);
          const d = Math.hypot(x - t[0].length / 2, y - t.length / 2);
          if (ok && (!best || d < best.d)) best = { x: x + 0.5, y: y + 0.5, d };
        }
      }
      return best;
    },
    /** Screen position (page CSS pixels) of a point of the room. */
    toPage(x, y) {
      const [cx, cy] = r.renderer.pt(x, y);
      const rect = r.canvas.getBoundingClientRect();
      return { x: rect.left + cx, y: rect.top + cy };
    },
    pointerToTile(px, py) {
      const rect = r.canvas.getBoundingClientRect();
      return r.renderer.pointerToTile(px - rect.left, py - rect.top);
    },
    resetRec() {
      rec.events.length = 0;
      rec.shots = {};
      rec.drawnShots = {};
      rec.flashDrawn.length = 0;
      rec.bars.length = 0;
      rec.serverDrawn.length = 0;
      rec.violations.length = 0;
      rec.weaponTrace.length = 0;
      rec.roomTrace.length = 0;
      rec.maxWeapons = 0;
      prevShots = new Map();
    },
  };
  window.__e2e = api;
  return true;
}
