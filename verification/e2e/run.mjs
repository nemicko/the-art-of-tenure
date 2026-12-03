#!/usr/bin/env node
// Browser checks of Quality Control (tenure.rotation_4 WP Q3) in headless Chrome.
//
//   npm run verify:e2e -- <test-mode-url> [<normal-url>] [--out report.json] [--digest sha256:…]
//
// <test-mode-url> is a game server started with TENURE_TEST_MODE=1 (tenure TEST-MODE).
// <normal-url> is the same image started without it; only win-case needs it, because
// test-mode Results never reach the leaderboard. Both are told apart by /api/config.
//
// Every case names its seed and test-mode settings (tenure.verification REPEATABLE).
// The JSON report holds one CaseResult per gate. Exit code 1 when a blocking gate
// failed or was not run; gates waiting for an open row of rotation 4 Record Decision
// are reported as "Pending decision" and block nothing. See verification/README.md.
// Exit codes: 0 no blocking gate Failed or Not run; 1 a blocking gate Failed or Not run (the
// report is written in every such run); 2 the runner itself could not run (arguments, server
// not reachable or not in test mode, Chrome missing, an error of this script).

import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { installHarness } from './harness.mjs';
import { GATE_DECISIONS, loadModel } from './model.mjs';

// Fixed seeds: each one was chosen so that its case reaches the state it checks. The same seed
// with the same Version identifier gives the same round (tenure SHARED-RULES).
const SEEDS = {
  controls: 'qa-e2e-controls',
  run: 'qa-e2e-run-1',
  allies: 'qa-e2e-allies',
  loss: 'qa-e2e-loss',
  jam: 'qa-e2e-jam',
  impostor: 'qa-e2e-impostor',
};

// Outside test mode every round draws a fresh Seed and ignores ?seed= (FRESH-ROUNDS, SEED-EVERY-ROUND).
// win-case therefore fixes the browser's random source instead: the game still draws its Seed, the same
// one on every run of the checks, so the case stays repeatable without a test-mode setting.
const NORMAL_RANDOM = Number(process.env.E2E_NORMAL_RANDOM ?? 2);

/** An error of the runner, not of the image: exit 2. */
class RunnerError extends Error {}

const GATES = ['e2e-smoke', 'controls', 'room-flow', 'weapons', 'allies', 'win-case', 'loss-case', 'jam-case', 'impostor-case', 'assets-complete', 'assets-scale'];

// ---------------------------------------------------------------------------------------------
// Arguments

const args = process.argv.slice(2);
const urls = [];
let out = resolve('verification/e2e/report.json');
let digest = process.env.E2E_IMAGE_DIGEST ?? 'unknown';
let only = null;
const usage = 'npm run verify:e2e -- <test-mode-url> [<normal-url>] [--out report.json] [--digest sha256:…] [--only gate,gate]';
const argError = (msg) => {
  console.error(`verify:e2e: ${msg}\nUsage: ${usage}`);
  process.exit(2);
};
for (let i = 0; i < args.length; i++) {
  const value = () => (i + 1 < args.length && !args[i + 1].startsWith('--') ? args[++i] : argError(`${args[i]} needs a value`));
  if (args[i] === '--out') out = resolve(value());
  else if (args[i] === '--digest') digest = value();
  else if (args[i] === '--only') only = value().split(',');
  else if (args[i].startsWith('--') && args[i] !== '--help') argError(`unknown option ${args[i]}`);
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log(usage);
    process.exit(0);
  } else if (!/^https?:\/\//.test(args[i])) argError(`not a URL: ${args[i]}`);
  else urls.push(args[i].replace(/\/+$/, ''));
}
if (urls.length === 0) argError('no URL given');
if (urls.length > 2) argError('at most two URLs: the test-mode one and the normal one');

const model = loadModel();
const tolerance = (stated) => Math.max(0.25, stated * 0.1); // tenure.verification TIME-TOLERANCE
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------------------------------------
// Browser and session

function chromePath() {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((p) => p && existsSync(p));
}

const pageErrors = [];
let browser;

/** The first line of an error (Playwright adds a call log), plus where it is from. */
const errorText = (err) => String(err?.message ?? err).split('\n')[0].trim();

async function getJSON(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Opens the game in a new browser context and starts a round. When a step fails, the error names
 * the step, and the context is closed; page errors stay in `pageErrors` for the gates.
 */
async function session(base, { seed, random = null } = {}) {
  let step = 'create a player alias (POST /api/aliases)';
  let context = null;
  try {
    const name = `QC e2e ${Math.random().toString(36).slice(2, 8)}`;
    const player = await getJSON(`${base}/api/aliases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alias: name }) });
    step = 'open a browser context';
    context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.addInitScript((p) => {
      localStorage.setItem('tenure.player', p);
      localStorage.setItem('tenure.sound', 'off');
    }, JSON.stringify(player));
    if (random !== null) {
      // mulberry32: a fixed Math.random for this page, so the Seed the game draws is known in advance.
      await context.addInitScript((start) => {
        let a = start >>> 0;
        Math.random = () => {
          a = (a + 0x6d2b79f5) >>> 0;
          let t = a;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }, random);
    }
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(`${base}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && pageErrors.push(`${base}: console: ${m.text()}`));
    step = 'load the page';
    // ?nointro skips the loading show; the start screen then offers #start-run (View StartScreen).
    await page.goto(`${base}/?debug&nointro${seed ? `&seed=${encodeURIComponent(seed)}` : ''}`);
    step = 'show the start screen (#start-run)';
    await page.waitForSelector('#start-run', { state: 'visible', timeout: 15000 });
    step = 'start a run (#start-run)';
    await page.click('#start-run');
    step = 'start a round (window.tenureRound.state.room with ?debug)';
    await page.waitForFunction(() => window.tenureRound?.state?.room, null, { timeout: 15000 });
    step = 'install the harness';
    await page.evaluate(installHarness);
    const testMode = await page.evaluate(() => window.tenureRound.testMode);
    step = 'show the test panel (#test-panel)';
    if (testMode) await page.waitForSelector('#test-panel:not([hidden])');
    return { page, context, player, testMode, base };
  } catch (err) {
    await context?.close().catch(() => {});
    throw new Error(`session setup at ${base} failed at "${step}": ${errorText(err)}`);
  }
}

/**
 * Starts a round as a tester does: seed, Impostor and first room in the test panel (test mode),
 * or the Seed the game draws itself (normal mode, FRESH-ROUNDS). The round is paused unless `live`.
 */
async function begin(s, { seed, impostor = '', room = 1, controller = null, opts = {}, live = false }) {
  if (s.testMode) {
    await s.page.fill('#test-seed', seed);
    await s.page.selectOption('#test-impostor', impostor);
    await s.page.selectOption('#test-room', String(room));
  }
  const sum = await s.page.evaluate(
    ({ controller, opts }) => {
      const e = window.__e2e;
      const r = window.tenureRound;
      document.activeElement?.blur?.();
      e.pause();
      e.setController(controller, opts);
      r.restart(); // what "Start a round with these values" and "Again" do once the round is loaded
      e.resetRec();
      return e.summary();
    },
    { controller, opts },
  );
  if (s.testMode && sum.seed !== seed) throw new Error(`round started with seed ${sum.seed}, not ${seed}`);
  if (!s.testMode && !sum.seed) throw new Error('the round started without a Seed');
  if (live) await s.page.evaluate(() => window.__e2e.resume());
  return sum;
}

const ev = (s, fn, arg) => s.page.evaluate(fn, arg);
const summary = (s) => ev(s, () => window.__e2e.summary());
const events = (s, type) => ev(s, (t) => window.__e2e.rec.events.filter((e) => !t || e.type === t), type);
const ff = (s, ticks, until = 'false', every = null, everyTicks = 60) => ev(s, ([a, b, c, d]) => window.__e2e.ff(a, b, c, d), [ticks, until, every, everyTicks]);

async function waitFor(s, predicateSrc, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await ev(s, (src) => new Function('s', 'rec', `return (${src});`)(window.tenureRound.state, window.__e2e.rec), predicateSrc)) return true;
    await sleep(15);
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// A case collects named checks; its outcome is Passed only when every check holds.

class Case {
  constructor(gate) {
    this.gate = gate;
    this.checks = [];
    this.settings = {};
    this.seed = null;
  }
  check(name, ok, seen, expected) {
    this.checks.push({ name, ok: Boolean(ok), expected, seen });
    return Boolean(ok);
  }
}

// ---------------------------------------------------------------------------------------------
// Cases

async function caseControls(s) {
  const c = new Case('controls');
  c.seed = SEEDS.controls;
  c.settings = { testMode: true, impostor: 'a1', startRoom: 1, controller: 'human: real keyboard and mouse events', url: s.base };
  await begin(s, { seed: c.seed, impostor: 'a1', room: 1, live: true });
  const page = s.page;
  const mid = await ev(s, () => {
    const r = window.tenureRound.canvas.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(mid.x, mid.y);

  // Aim at the pointer.
  const p = await summary(s);
  const target = { x: p.player.x + 2.5, y: p.player.y + 1.5 };
  const tp = await ev(s, (t) => window.__e2e.toPage(t.x, t.y), target);
  await page.mouse.move(tp.x, tp.y);
  await sleep(120);
  const aimed = await summary(s);
  c.check('the player aims at the pointer', near(aimed.player.aimX, target.x, 0.05) && near(aimed.player.aimY, target.y, 0.05), { aim: [aimed.player.aimX, aimed.player.aimY], pointer: [target.x, target.y] }, 'aim equals the room point under the pointer (±0.05 tiles)');

  // A single click fires once; one shot at a wall.
  const wallAim = await ev(s, () => {
    const st = window.tenureRound.state;
    // the straight line to the wall farthest from every enemy: try the four directions
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    let best = null;
    for (const [dx, dy] of dirs) {
      let d = 0.5;
      while (d < 12 && !window.__e2e.isSolidAt(st.room, st.player.x + dx * d, st.player.y + dy * d, st.exitOpen)) d += 0.25;
      const hitsEnemy = st.enemies.some((e) => Math.abs((e.x - st.player.x) * dy - (e.y - st.player.y) * dx) < 0.8 && (e.x - st.player.x) * dx + (e.y - st.player.y) * dy > 0);
      if (!hitsEnemy && d < 12 && (!best || d < best.d)) best = { d, x: st.player.x + dx * Math.max(1, d - 0.5), y: st.player.y + dy * Math.max(1, d - 0.5) };
    }
    return best && window.__e2e.toPage(best.x, best.y);
  });
  const firesBefore = (await events(s, 'fire')).length;
  if (wallAim) {
    await page.mouse.move(wallAim.x, wallAim.y);
    await sleep(60);
    await page.mouse.down();
    await sleep(40);
    await page.mouse.up();
    await sleep(700);
  }
  const firesClick = (await events(s, 'fire')).length - firesBefore;
  c.check('a left click fires', firesClick >= 1, { fireEvents: firesClick }, 'at least one shot per click');

  // Hold fire at the nearest enemy in sight until a shot of the player hits it.
  let hit = null;
  const t0 = Date.now();
  let down = false;
  while (Date.now() - t0 < 10000 && !hit) {
    const st = await summary(s);
    let best = null;
    for (const e of st.enemies) {
      if (!(await ev(s, (id) => window.__e2e.los(id), e.id))) continue;
      const d = Math.hypot(e.x - st.player.x, e.y - st.player.y);
      if (!best || d < best.d) best = { ...e, d };
    }
    if (best) {
      const pos = await ev(s, (t) => window.__e2e.toPage(t.x, t.y), best);
      await page.mouse.move(pos.x, pos.y);
      if (!down) {
        await page.mouse.down();
        down = true;
      }
    } else if (down) {
      await page.mouse.up();
      down = false;
    }
    await sleep(40);
    hit = (await events(s, 'hit')).find((e) => e.owner === 'player' && e.hp > 0) ?? null;
  }
  if (down) await page.mouse.up();
  await sleep(400); // a few frames for the flash and the bar
  c.check('a shot of the player hits an enemy', Boolean(hit), hit, 'a Hit by a player shot within 10 s');
  if (hit) {
    const drawn = await ev(s, (h) => {
      const rec = window.__e2e.rec;
      return {
        flash: rec.flashDrawn.some((f) => f.id === h.target && f.tick >= h.tick),
        bar: rec.bars.some((b) => b.hp === h.hp && b.tick >= h.tick),
      };
    }, hit);
    c.check('the Hit is shown by a flash of the target', drawn.flash, drawn, 'target drawn with its hit flash after the Hit (HIT-FEEDBACK)');
    c.check('the Hit is shown by a changed health bar', drawn.bar, { hpAfterHit: hit.hp }, 'a health bar drawn with the new health');
  }

  // Every shot drawn, and every shot ends at the first wall, cover or target on its path.
  const paths = await ev(s, () => window.__e2e.shotPaths());
  const undrawn = paths.filter((x) => x.lived >= 3 && x.drawn === 0);
  c.check('every shot of the player is drawn', paths.length > 0 && undrawn.length === 0, { shots: paths.length, undrawn: undrawn.map((x) => x.id) }, 'each shot living 3 steps or more appears in a frame');
  const passedThrough = paths.filter((x) => x.crossed);
  c.check('every shot ends at the first wall, cover or target it reaches', paths.length > 0 && passedThrough.length === 0 && paths.some((x) => x.end === 'wall'), { ended: paths.length, atWall: paths.filter((x) => x.end === 'wall').length, atTarget: paths.filter((x) => x.end === 'hit').length, crossedSolid: passedThrough }, 'no shot path crosses a wall or cover before its end; at least one ends at a wall');
  // MOVE-AIM-FIRE: WASD and the arrow keys move the player. Tested in the cleared room on an
  // open spot, so that walls and the Allies standing around do not stop the player.
  await ev(s, () => {
    window.__e2e.pause();
    window.__e2e.setController('clear');
  });
  await ff(s, 60 * 120, 's.enemies.length === 0');
  const spot = await ev(s, () => window.__e2e.openSpot());
  await ev(s, (p) => window.__e2e.setController('toPoint', p), spot);
  await ff(s, 60 * 20, `Math.hypot(s.player.x - ${spot.x}, s.player.y - ${spot.y}) < 0.25`);
  await ev(s, () => window.__e2e.setController('idle'));
  await ff(s, 240);
  await ev(s, () => {
    window.__e2e.setController(null);
    window.__e2e.resume();
  });
  c.settings.movementTest = `after room 1 was cleared by the computer Controller "clear", on the open spot ${spot.x}, ${spot.y}`;
  const keys = [['KeyD', 'x', 1], ['KeyA', 'x', -1], ['KeyS', 'y', 1], ['KeyW', 'y', -1], ['ArrowRight', 'x', 1], ['ArrowLeft', 'x', -1], ['ArrowDown', 'y', 1], ['ArrowUp', 'y', -1]];
  const moved = {};
  for (const [key, axis, sign] of keys) {
    const a = await summary(s);
    await page.keyboard.down(key);
    await sleep(300);
    await page.keyboard.up(key);
    await sleep(60);
    const b = await summary(s);
    const delta = (b.player[axis] - a.player[axis]) * sign;
    const blocked = await ev(s, ([ax, sg]) => {
      const st = window.tenureRound.state;
      const dx = ax === 'x' ? sg * 0.2 : 0;
      const dy = ax === 'y' ? sg * 0.2 : 0;
      const nx = st.player.x + dx;
      const ny = st.player.y + dy;
      if (window.__e2e.circleBlocked(st.room, nx, ny, 0.4, st.exitOpen)) return 'wall';
      const body = [...st.allies, ...st.enemies].find((b) => Math.hypot(b.x - nx, b.y - ny) < 0.85);
      return body ? `body ${body.id}` : false;
    }, [axis, sign]);
    moved[key] = { delta: Math.round(delta * 100) / 100, blocked };
  }
  const movedOk = Object.values(moved).every((m) => m.delta > 0.3 || m.blocked);
  c.check('WASD and arrow keys move the player (or a wall or body stops it)', movedOk, moved, 'each key moves > 0.3 tiles in its direction, unless a wall or another body is in the way');

  await ev(s, () => window.__e2e.pause());
  return c;
}

/** One whole round in test mode with a computer Controller; feeds room-flow, weapons and allies. */
async function fullRun(s) {
  const seed = SEEDS.run;
  const start = await begin(s, { seed, room: 1, controller: 'toExit' });
  // ROOM-LOCK: walking into the closed exit for 6 s does not leave the room.
  await ff(s, 360);
  const afterExit = await summary(s);
  const leftEarly = (await events(s, 'room-left')).length;
  await ev(s, () => window.__e2e.setController('run', { switchInRooms: [4, 5] }));
  const every = `
    const blk = document.getElementById('hud-server-block');
    r.renderHud(); r.renderer.draw(s, r.fx);
    (rec.hud ??= []).push({ tick: s.tick, room: s.roomNumber, visible: blk.style.visibility, text: document.getElementById('hud-server-text').textContent, hp: s.server ? s.server.hp : null, drawn: rec.serverDrawn.length ? rec.serverDrawn[rec.serverDrawn.length - 1].tick === s.tick : false });`;
  await ff(s, 60 * 600, 'false', every, 30);
  await sleep(300);
  const end = await summary(s);
  const rec = await ev(s, () => {
    const r = window.__e2e.rec;
    return { events: r.events.filter((e) => e.type !== 'wall'), shots: Object.values(r.shots), violations: r.violations, weaponTrace: r.weaponTrace, roomTrace: r.roomTrace, hud: r.hud ?? [], maxWeapons: r.maxWeapons };
  });
  const overlay = await ev(s, () => ({ hidden: document.getElementById('round-overlay').hidden, outcome: document.getElementById('round-outcome').textContent, detail: document.getElementById('round-detail').textContent, submit: document.getElementById('round-submit').textContent }));
  return { seed, start, afterExit, leftEarly, end, rec, overlay };
}

function caseRoomFlow(run, base) {
  const c = new Case('room-flow');
  c.seed = run.seed;
  c.settings = { testMode: true, impostor: 'from the seed', startRoom: 1, controller: 'computer Controller "toExit" for 6 s, then "run" (clear, chest, exit, Server)', url: base };
  const { rec, end } = run;
  c.check('the closed exit does not let the player leave while enemies remain', run.leftEarly === 0 && run.afterExit.room === 1 && (!run.afterExit.exitOpen || run.afterExit.enemies.length === 0), { room: run.afterExit.room, exitOpen: run.afterExit.exitOpen, enemies: run.afterExit.enemies.length }, 'still room 1, exit closed');
  const lock = rec.violations.filter((v) => v.rule === 'ROOM-LOCK');
  c.check('the exit opens only after all enemies of the room are defeated (every step)', lock.length === 0, lock.slice(0, 3), 'no step with an open exit and an enemy left');
  const rooms = [1, 2, 3, 4].map((n) => {
    const cleared = rec.events.find((e) => e.type === 'cleared' && e.room === n);
    const left = rec.events.find((e) => e.type === 'room-left' && e.room === n);
    return { room: n, clearedAt: cleared?.tick ?? null, leftAt: left?.tick ?? null };
  });
  c.check('each room is left only after it was cleared', rooms.every((r) => r.clearedAt !== null && r.leftAt !== null && r.leftAt > r.clearedAt), rooms, 'cleared, then left, for rooms 1 to 4');
  const srv = rec.violations.filter((v) => v.rule === 'SERVER-LAST');
  c.check('the Server is in the final room and only there', srv.length === 0 && rec.roomTrace.some((t) => t.room === 5), srv.slice(0, 3), 'Server present exactly in room 5');
  const hitsOutside = rec.events.filter((e) => e.type === 'server-hit' && e.inRoom !== 5);
  c.check('the Server takes damage only in the final room', hitsOutside.length === 0 && rec.events.some((e) => e.type === 'server-hit'), { serverHits: rec.events.filter((e) => e.type === 'server-hit').length, outside: hitsOutside.length }, 'server hits only in room 5');
  const in5 = rec.hud.filter((h) => h.room === 5 && h.hp !== null);
  const bad5 = in5.filter((h) => h.visible !== 'visible' || h.text !== `${h.hp} / ${model.tuning.serverMaxHealth}` || !h.drawn);
  c.check('the health of the Server is always visible in the final room', in5.length > 0 && bad5.length === 0, { samples: in5.length, bad: bad5.slice(0, 3) }, `HUD shows "<hp> / ${model.tuning.serverMaxHealth}" and the Server with its bar is drawn, every 0.5 s`);
  c.check('the round ends with the Server destroyed', end.outcome?.result === 'win' && end.outcome?.reason === 'serverDestroyed', end.outcome, 'win, serverDestroyed');
  return c;
}

function caseWeapons(run, base) {
  const c = new Case('weapons');
  c.seed = run.seed;
  c.settings = { testMode: true, impostor: 'from the seed', startRoom: 1, controller: 'computer Controller "run": takes each chest, presses Q once in rooms 4 and 5', url: base };
  const { rec } = run;
  const first = rec.weaponTrace[0];
  c.check('the player starts with the red-pen alone', first && first.weapons[0] === 'red-pen' && !first.weapons[1], first?.weapons, '["red-pen", empty]');
  const pickups = rec.events.filter((e) => e.type === 'pickup');
  // WEAPON-CHOICE with WEAPON-RARITY and CHEST-ROULETTE: each chest of rooms 2 and 3 holds one of the
  // common weapons, or with a small chance the gold one; two gold chests in one round are not possible.
  const gold = model.goldWeapons;
  const others = Object.keys(model.weapons).filter((w) => w !== 'red-pen' && !gold.includes(w)).sort();
  const found = pickups.map((p) => p.weapon);
  const goldFound = found.filter((w) => gold.includes(w));
  const chestsOk =
    pickups.length === 2 && pickups[0].inRoom === 2 && pickups[1].inRoom === 3 &&
    new Set(found).size === 2 && found.every((w) => others.includes(w) || gold.includes(w)) &&
    goldFound.length <= 1 && (goldFound.length === 1 || found.slice().sort().join() === others.join());
  c.check('the other weapons are found in the chests of rooms 2 and 3', chestsOk, pickups.map((p) => ({ room: p.inRoom, weapon: p.weapon })), `rooms 2 and 3 hold ${others.join(' and ')}${gold.length ? `, or one of them ${gold.join(' or ')} (gold, CHEST-ROULETTE)` : ''}`);
  if (gold.length) {
    const outside = rec.weaponTrace.filter((t) => t.weapons.some((w) => gold.includes(w)) && !rec.events.some((e) => e.type === 'pickup' && gold.includes(e.weapon) && e.tick <= t.tick));
    c.check('a gold weapon appears nowhere but in a chest', outside.length === 0, outside.length ? outside[0].weapons : 'only from a chest', `${gold.join(' and ')} only from a chest (WEAPON-RARITY)`);
  }
  c.check('at most two weapons are carried', rec.maxWeapons <= 2, { maxCarried: rec.maxWeapons }, '≤ 2');
  const p3 = pickups.find((p) => p.inRoom === 3);
  if (p3) {
    const before = [...rec.weaponTrace].reverse().find((t) => t.tick < p3.tick);
    const after = rec.weaponTrace.find((t) => t.tick >= p3.tick);
    const replaced = before && after && after.weapons[before.held] === p3.weapon && after.weapons[1 - before.held] === before.weapons[1 - before.held];
    c.check('with both places full, E replaces the held weapon', replaced, { before: before?.weapons, held: before?.held, after: after?.weapons }, 'the held place gets the chest weapon, the other is kept');
  }
  const sw = rec.events.find((e) => e.type === 'switch');
  c.check('Q switches the weapon', Boolean(sw), sw ? { room: sw.inRoom, to: sw.weapon } : null, 'a switch event after Q');

  const fired = {};
  const fires = rec.events.filter((e) => e.type === 'fire');
  // Every weapon carried in this round fires as stated; a weapon of Record Weapon that this seed did not
  // put in a chest cannot be fired and is listed as not drawn.
  const carried = new Set(['red-pen', ...found]);
  const notDrawn = Object.keys(model.weapons).filter((id) => !carried.has(id));
  if (notDrawn.length) c.settings.notDrawn = notDrawn;
  for (const [id, w] of Object.entries(model.weapons)) {
    if (!carried.has(id)) continue;
    const shots = rec.shots.filter((x) => x.owner === 'player' && x.weapon === id);
    const byTick = {};
    for (const x of shots) (byTick[x.firstTick] ??= []).push(x);
    const groups = Object.values(byTick);
    const ticks = fires.filter((f) => f.weapon === id).map((f) => f.tick);
    let minGap = Infinity;
    for (let i = 1; i < ticks.length; i++) minGap = Math.min(minGap, ticks[i] - ticks[i - 1]);
    const spreads = groups.filter((g) => g.length > 1).map((g) => {
      // Angles are taken relative to the first pellet and wrapped to ±180°, so a volley aimed along the west axis (±180°) is not read as a 354° spread.
      const a = g.map((x) => (Math.atan2(Math.sin(x.angle - g[0].angle), Math.cos(x.angle - g[0].angle)) * 180) / Math.PI);
      return Math.max(...a) - Math.min(...a);
    });
    const hits = rec.events.filter((e) => (e.type === 'hit' || e.type === 'server-hit') && e.owner === 'player' && shots.some((x) => x.id === e.shot));
    fired[id] = {
      shots: shots.length,
      damage: [...new Set(shots.map((x) => x.damage))],
      hitDamage: [...new Set(hits.map((h) => h.damage))],
      pellets: [...new Set(groups.map((g) => g.length))],
      range: [...new Set(shots.map((x) => Math.round(x.range * 10) / 10))],
      minGapTicks: Number.isFinite(minGap) ? minGap : null,
      spread: [...new Set(spreads.map((x) => Math.round(x * 10) / 10))],
    };
    const f = fired[id];
    const gapStated = 60 / w.shotsPerSecond;
    const ok =
      f.shots > 0 &&
      f.damage.length === 1 && f.damage[0] === w.damage &&
      f.hitDamage.every((d) => d === w.damage) && f.hitDamage.length > 0 &&
      f.pellets.length === 1 && f.pellets[0] === w.pellets &&
      f.range.every((r) => near(r, w.rangeTiles, 0.05)) &&
      f.minGapTicks !== null && f.minGapTicks >= Math.floor(gapStated) && f.minGapTicks <= Math.ceil(gapStated) + 1 &&
      (w.pellets === 1 || f.spread.every((x) => near(x, w.spreadDegrees, 0.5)));
    c.check(`${id} fires as stated in Record Weapon`, ok, f, `damage ${w.damage} per pellet, ${w.pellets} pellet(s), ${w.shotsPerSecond}/s (one shot per ${gapStated.toFixed(1)} steps), range ${w.rangeTiles}, spread ${w.spreadDegrees}°`);
  }
  return c;
}

async function caseAllies(s, run) {
  const c = new Case('allies');
  c.seed = `${run.seed} (shooting), ${SEEDS.allies} (look)`;
  c.settings = { testMode: true, impostor: 'a1, a2, a3 in turn for the look; from the seed for the shooting', startRoom: 1, controller: 'computer Controller "run"', url: s.base };
  const count = run.start.allies.length;
  c.check('two to four Allies enter the round', count >= 2 && count <= 4, { allies: run.start.allies.map((a) => a.id) }, '2 to 4');
  c.check('exactly one of them is the Impostor', run.start.allies.filter((a) => a.id === run.start.impostorId).length === 1, { impostor: run.start.impostorId }, 'one Ally id is the Impostor');
  const allyShots = {};
  for (const x of run.rec.shots) if (/^a\d$/.test(x.owner)) allyShots[x.owner] = (allyShots[x.owner] ?? 0) + 1;
  const allyHits = run.rec.events.filter((e) => e.type === 'hit' && /^a\d$/.test(e.owner ?? '')).length;
  c.check('the Allies shoot at enemies on their own', Object.keys(allyShots).length === count && allyHits > 0, { shotsPerAlly: allyShots, hitsOnEnemies: allyHits }, 'every Ally fires; Ally shots hit enemies');

  // IMPOSTOR-ONE: the same seed with a different Impostor looks the same until the first tell.
  const looks = [];
  for (const imp of ['a1', 'a2', 'a3']) {
    await begin(s, { seed: SEEDS.allies, impostor: imp, room: 1, controller: 'run' });
    await ff(s, 300);
    const look = await ev(s, () => {
      const hud = document.getElementById('hud-allies').innerHTML;
      const text = [...document.querySelectorAll('#round-screen .hud, #round-screen footer.legend, #round-screen .game-header, #logout-feed')].map((n) => n.innerText).join('|');
      return { png: window.__e2e.drawFixed(), hud, text, impostor: window.tenureRound.state.impostorId, tick: window.tenureRound.state.tick, started: window.tenureRound.state.sabotage.started };
    });
    looks.push(look);
  }
  const same = looks.every((l) => l.png === looks[0].png && l.hud === looks[0].hud && l.text === looks[0].text);
  c.check('nothing on screen marks the Impostor before it is exposed', same && new Set(looks.map((l) => l.impostor)).size === 3 && looks.every((l) => l.started === 0), looks.map((l) => ({ impostor: l.impostor, tick: l.tick, pngLength: l.png.length, sameCanvas: l.png === looks[0].png, sameHud: l.hud === looks[0].hud, sameText: l.text === looks[0].text })), 'play field, HUD and texts identical for Impostor a1, a2 and a3 at the same step (5 s, before any tell)');
  return c;
}

async function caseWin(base, testRun) {
  const c = new Case('win-case');
  c.settings = { testMode: false, url: base, seedFrom: `drawn by the game (FRESH-ROUNDS) from a fixed Math.random, start ${NORMAL_RANDOM}`, controller: 'computer Controller "run"' };
  const s = await session(base, { random: NORMAL_RANDOM });
  try {
    if (s.testMode) throw new Error('the normal-mode URL runs in test mode');
    const started = await begin(s, { controller: 'run', opts: { switchInRooms: [4, 5] } });
    c.seed = started.seed;
    await ff(s, 60 * 600);
    const end = await summary(s);
    c.check('all rooms are cleared', end.roomsCleared === 4 && end.room === 5, { roomsCleared: end.roomsCleared, room: end.room }, '4 rooms cleared, final room reached');
    c.check('the Server is destroyed', end.server?.hp === 0 && end.outcome?.reason === 'serverDestroyed', { server: end.server, outcome: end.outcome }, 'Server health 0, outcome serverDestroyed');
    await s.page.waitForFunction(() => /Stored|could not/.test(document.getElementById('round-submit').textContent), null, { timeout: 10000 }).catch(() => {});
    const ui = await ev(s, () => ({ hidden: document.getElementById('round-overlay').hidden, outcome: document.getElementById('round-outcome').textContent, detail: document.getElementById('round-detail').textContent, submit: document.getElementById('round-submit').textContent, board: document.getElementById('round-board').innerText }));
    c.check('the win outcome is shown', !ui.hidden && ui.outcome === 'Done' && /Server is destroyed/.test(ui.detail) && /The Impostor was colleague \d/.test(ui.detail) && /rooms cleared \d\/\d/.test(ui.detail), ui, 'outcome panel with the win, its reason, the round time, rooms cleared and the Impostor (ROUND-OUTCOME)');
    const board = await getJSON(`${base}/api/leaderboard?limit=1000`);
    const mine = board.results.filter((r) => r.alias === s.player.alias);
    c.check('the result is in the leaderboard', mine.some((r) => r.outcome === 'win' && r.seed === started.seed && r.roomsCleared === 5), { alias: s.player.alias, found: mine, submit: ui.submit }, 'a win under the alias with this seed in /api/leaderboard');
    c.settings.alias = s.player.alias;
  } finally {
    await s.context.close();
  }
  return c;
}

async function caseLoss(s) {
  const c = new Case('loss-case');
  c.seed = SEEDS.loss;
  c.settings = { testMode: true, impostor: 'from the seed', startRoom: 4, controller: 'computer Controller "walkIn": walks to the nearest enemy, never fires', url: s.base };
  await begin(s, { seed: c.seed, room: 4, controller: 'walkIn' });
  await ff(s, 60 * 600);
  await sleep(200);
  const end = await summary(s);
  const evs = await events(s);
  c.check('the health of the player reaches zero', end.hp === 0 && end.outcome?.result === 'loss' && end.outcome?.reason === 'health', { hp: end.hp, outcome: end.outcome, time: end.time }, 'loss, reason health');
  c.check('before the final room, without Server destruction', end.room < 5 && !evs.some((e) => e.type === 'won' || e.type === 'server-hit' || e.inRoom === 5), { room: end.room }, 'room < 5, no Server hit, no win');
  const ui = await ev(s, () => ({ hidden: document.getElementById('round-overlay').hidden, outcome: document.getElementById('round-outcome').textContent, detail: document.getElementById('round-detail').textContent, submit: document.getElementById('round-submit').textContent }));
  c.check('the loss outcome is shown', !ui.hidden && ui.outcome === 'The faculty is finished' && /health has dropped to 0/.test(ui.detail) && /The Impostor was colleague \d/.test(ui.detail) && /Round time \d\d:\d\d/.test(ui.detail) && /rooms cleared \d\/\d/.test(ui.detail), ui, 'outcome panel with the loss, its reason, the round time, rooms cleared and the Impostor (ROUND-OUTCOME)');
  c.check('a test-mode round is not stored', /not stored/.test(ui.submit), ui.submit, 'TEST-MODE: results of test-mode rounds are not stored');
  return c;
}

async function caseJam(s) {
  const c = new Case('jam-case');
  c.seed = SEEDS.jam;
  c.settings = { testMode: true, impostor: 'a1', startRoom: 1, setup: 'computer Controller "clear" empties room 1, then the human controller with real keys and mouse', sabotage: 'weapon-jam started three times by the test panel button', keys: '1 minigame, 2 wait, 3 mash, Space (as built; Decision M4)', url: s.base };
  await begin(s, { seed: c.seed, impostor: 'a1', room: 1, controller: 'clear' });
  await ff(s, 60 * 120, 's.enemies.length === 0');
  const ready = await summary(s);
  c.check('setup: room 1 cleared, player alive', ready.enemies.length === 0 && ready.hp > 0 && !ready.outcome, { enemies: ready.enemies.length, hp: ready.hp }, 'no enemies left');
  await ev(s, () => {
    window.__e2e.setController(null);
    window.__e2e.resume();
  });
  const page = s.page;
  const canvasMid = await ev(s, () => {
    const st = window.tenureRound.state;
    return window.__e2e.toPage(st.player.x + 2, st.player.y);
  });
  await page.mouse.move(canvasMid.x, canvasMid.y);
  const stated = model.repair;
  const tell = model.sabotage['weapon-jam'].tellSeconds;

  const tryMove = async () => {
    let best = 0;
    for (const key of ['KeyD', 'KeyA', 'KeyS', 'KeyW']) {
      const a = await summary(s);
      await page.keyboard.down(key);
      await sleep(250);
      await page.keyboard.up(key);
      await sleep(40);
      const b = await summary(s);
      best = Math.max(best, Math.hypot(b.player.x - a.player.x, b.player.y - a.player.y));
      if (best > 0.3) break;
    }
    return Math.round(best * 100) / 100;
  };
  const fireFor = async (ms) => {
    const aim = await ev(s, () => {
      const st = window.tenureRound.state;
      return window.__e2e.toPage(st.player.x + 2, st.player.y);
    });
    await page.mouse.move(aim.x, aim.y);
    await sleep(30);
    const before = await ev(s, () => window.__e2e.rec.events.filter((e) => e.type === 'fire').length);
    await page.mouse.down();
    await sleep(ms);
    await page.mouse.up();
    await sleep(50);
    return (await ev(s, () => window.__e2e.rec.events.filter((e) => e.type === 'fire').length)) - before;
  };

  for (const way of ['minigame', 'wait', 'mash']) {
    const logIndex = (await summary(s)).sabotageLog.length;
    await page.click('[data-sabotage="weapon-jam"]');
    await ev(s, () => document.activeElement?.blur?.());
    await page.mouse.move(canvasMid.x, canvasMid.y); // back over the play field
    await sleep(150);
    const inTell = await summary(s);
    const status = await ev(s, () => document.getElementById('round-status').textContent);
    const glitching = Object.keys(inTell.glitch);
    c.check(`${way}: the tell shows a warning and the Impostor glitches`, inTell.sabotage.active?.phase === 'tell' && /Warning/.test(status) && glitching.includes(inTell.impostorId), { status, glitching, impostor: inTell.impostorId }, 'warning text and glitch of the Impostor during the tell');
    const jammed = await waitFor(s, 's.player.jam !== null', 4000);
    const afterTell = await summary(s);
    const entry = afterTell.sabotageLog[logIndex];
    const tellMeasured = entry && entry.effect !== null ? Math.round((entry.effect - entry.tell) * 100) / 100 : null;
    c.check(`${way}: the weapon jams after the stated tell`, jammed && tellMeasured !== null && near(tellMeasured, tell, tolerance(tell)), { tellMeasured, log: entry }, `${tell} s ± ${tolerance(tell)} s (TIME-TOLERANCE, log times)`);
    const shown = await ev(s, () => ({ panel: !document.getElementById('repair-panel').hidden, jammedWeapon: [...document.querySelectorAll('#hud-weapon-0.jammed, #hud-weapon-1.jammed')].length }));
    c.check(`${way}: the jam is shown`, shown.panel && shown.jammedWeapon === 1, shown, 'repair panel and the held weapon marked jammed');
    const firedJammed = await fireFor(500);
    c.check(`${way}: no shot is fired while jammed`, firedJammed === 0, { fireEvents: firedJammed }, '0 shots while the left button is held for 0.5 s');

    const key = { minigame: 'Digit1', wait: 'Digit2', mash: 'Digit3' }[way];
    await page.keyboard.press(key);
    await sleep(50);
    const moved = await tryMove();
    const allowed = stated[way].movementAllowed;
    c.check(`${way}: movement ${allowed ? 'allowed' : 'locked'} as Record RepairWay states`, allowed ? moved > 0.3 : moved < 0.05, { moved }, allowed ? 'moves' : 'does not move');

    if (way === 'minigame') {
      // One deliberate miss: the marker outside the green zone costs the penalty and no hit.
      await waitFor(s, `s.player.jam && s.player.jam.minigame.lock === 0 && Math.abs(s.player.jam.minigame.t / ${stated.minigame.barCrossSeconds} - 0.5) > 0.3`, 3000);
      await page.keyboard.press('Space');
      await sleep(80);
      const missed = await summary(s);
      const missEvent = (await events(s, 'repair-miss')).length;
      c.check('minigame: a miss adds the penalty and loses no hit', missEvent >= 1 && missed.jam?.minigame.hits === 0 && near(missed.jam?.minigame.lock ?? 0, stated.minigame.missPenaltySeconds, 0.25), { missEvents: missEvent, hits: missed.jam?.minigame.hits, lockLeft: missed.jam?.minigame.lock }, `penalty ${stated.minigame.missPenaltySeconds} s, hits stay 0`);
      await waitFor(s, 's.player.jam && s.player.jam.minigame.lock === 0', 3000);
      const t0 = (await summary(s)).time;
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const st = await ev(s, () => {
          const j = window.tenureRound.state.player.jam;
          return j ? { pos: j.minigame.t / 0.8, lock: j.minigame.lock, hits: j.minigame.hits } : null;
        });
        if (!st) break;
        if (st.lock === 0 && Math.abs(st.pos - 0.5) <= 0.07) {
          await page.keyboard.press('Space');
          await sleep(120);
        } else await sleep(4);
      }
      const done = await summary(s);
      const hits = (await events(s, 'repair-hit')).length;
      const took = Math.round((done.time - t0) * 100) / 100;
      const fastest = stated.minigame.hitsRequired * stated.minigame.barCrossSeconds;
      c.check('minigame: repaired after the stated hits in the green zone', !done.jam && hits === stated.minigame.hitsRequired && took <= fastest + tolerance(fastest), { hits, secondsAfterPenalty: took, misses: (await events(s, 'repair-miss')).length }, `${stated.minigame.hitsRequired} hits, at most ${fastest} s + tolerance`);
    } else if (way === 'wait') {
      await sleep(2000);
      const a = await summary(s);
      await page.keyboard.press('Digit3');
      await sleep(1000);
      const b = await summary(s);
      await page.keyboard.press('Digit2');
      const kept = a.jam && b.jam && near(a.jam.wait.left, b.jam.wait.left, 0.05) && b.jam.way === 'mash';
      c.check('wait: switching to another way keeps its progress', kept, { waitLeftBefore: a.jam?.wait.left, waitLeftAfterOneSecondOfMash: b.jam?.wait.left }, 'wait progress unchanged while mashing');
      const inMash = b.time - a.time;
      await waitFor(s, 's.player.jam === null', 16000);
      const done = await summary(s);
      const e = done.sabotageLog[logIndex];
      const waited = e && e.end !== null ? Math.round((e.end - e.effect - inMash) * 100) / 100 : null;
      const w = stated.wait.waitSeconds;
      c.check('wait: repaired after the stated seconds of waiting', !done.jam && waited !== null && near(waited, w, tolerance(w)), { waitedSeconds: waited, secondsInMash: Math.round(inMash * 100) / 100, log: e }, `${w} s ± ${tolerance(w)} s`);
    } else {
      const t0 = (await summary(s)).time;
      let presses = 0;
      const deadline = Date.now() + 9000;
      while (Date.now() < deadline) {
        if (!(await ev(s, () => window.tenureRound.state.player.jam))) break;
        const at = Date.now();
        await page.keyboard.press('Space');
        presses += 1;
        await sleep(Math.max(0, 125 - (Date.now() - at)));
      }
      const done = await summary(s);
      const took = Math.round((done.time - t0) * 100) / 100;
      const rate = Math.round((presses / Math.max(0.01, took)) * 10) / 10;
      // Stated: 25 presses, decay 2/s; at 8 presses/s about 4 s. Expected time from the measured rate.
      const expected = stated.mash.pressesRequired / Math.max(0.1, rate - stated.mash.decayPressesPerSecond);
      c.check('mash: repaired by pressing Space in the stated time', !done.jam && near(took, expected, tolerance(expected)) && took <= 4 + tolerance(4) + 0.5, { seconds: took, presses, pressesPerSecond: rate, expectedSeconds: Math.round(expected * 100) / 100 }, `${stated.mash.pressesRequired} presses with ${stated.mash.decayPressesPerSecond}/s decay; about 4 s at 8 presses/s`);
    }
    const fired = await fireFor(400);
    const after = await summary(s);
    c.check(`${way}: the weapon fires again after the repair`, fired >= 1 && after.sabotageLog[logIndex]?.status === 'ended', { fireEvents: fired, log: after.sabotageLog[logIndex] }, 'shots after the repair; log entry ended');
    await sleep(200);
  }
  await ev(s, () => window.__e2e.pause());
  return c;
}

async function caseImpostor(s) {
  const c = new Case('impostor-case');
  c.seed = SEEDS.impostor;
  c.settings = { testMode: true, impostor: 'a2', startRoom: 1, setup: 'computer Controller "clear" empties room 1', sabotage: 'back-shot started by the test panel button', controller: 'computer Controller "accuse": holds Shift and fires at one Ally', url: s.base };
  await begin(s, { seed: c.seed, impostor: 'a2', room: 1, controller: 'clear' });
  await ff(s, 60 * 120, 's.enemies.length === 0');
  const ready = await summary(s);
  c.check('setup: room 1 cleared, three Allies alive', ready.enemies.length === 0 && ready.allies.length === 3 && !ready.outcome, { enemies: ready.enemies.length, allies: ready.allies.map((a) => a.id) }, 'no enemies, three Allies');

  // 1. A Hit on the Impostor during the tell ends its sabotage.
  await s.page.click('[data-sabotage="back-shot"]');
  const started = await summary(s);
  await ev(s, () => window.__e2e.setController('accuse', { target: 'a2' }));
  await ff(s, 200, `rec.events.some((e) => e.type === 'sabotage-cancelled' || e.type === 'back-shot')`);
  await ev(s, () => window.__e2e.setController('idle'));
  await ff(s, 120);
  const afterCancel = await summary(s);
  const evs1 = await events(s);
  const hitOnImp = evs1.find((e) => e.type === 'ally-hit' && e.target === 'a2');
  c.check('a Hit on the Impostor during the tell ends its sabotage', started.sabotage.active?.id === 'back-shot' && Boolean(hitOnImp) && evs1.some((e) => e.type === 'sabotage-cancelled') && !evs1.some((e) => e.type === 'back-shot') && afterCancel.sabotageLog.at(-1)?.status === 'cancelled' && afterCancel.hp === ready.hp, { hit: hitOnImp && { time: hitOnImp.time, hp: hitOnImp.hp }, log: afterCancel.sabotageLog.at(-1), hpBefore: ready.hp, hpAfter: afterCancel.hp }, 'cancelled, no back shot, player health unchanged');

  // 2. A Hit on a genuine Ally: no consequence until it is destroyed, then health and time.
  const hp0 = afterCancel.hp;
  const pen0 = afterCancel.penaltySeconds;
  await ev(s, () => window.__e2e.setController('accuse', { target: 'a1' }));
  await ff(s, 600, `rec.events.some((e) => e.type === 'ally-hit' && e.target === 'a1')`);
  const firstHit = await summary(s);
  const hit1 = (await events(s, 'ally-hit')).filter((e) => e.target === 'a1');
  c.check('a Hit that does not destroy a genuine Ally has no consequence', hit1.length >= 1 && hit1[0].hp > 0 && firstHit.hp === hp0 && firstHit.penaltySeconds === pen0, { allyHp: hit1[0]?.hp, playerHp: firstHit.hp }, 'player health and round time unchanged');
  await ff(s, 1200, `!s.allies.some((a) => a.id === 'a1')`);
  await ev(s, () => window.__e2e.setController('idle'));
  await ff(s, 30);
  const afterWrong = await summary(s);
  const wrong = (await events(s, 'wrong-accusation'))[0];
  const cost = model.tuning.wrongAccusationDamage;
  c.check('destroying a genuine Ally costs the player health and time', Boolean(wrong) && afterWrong.hp === Math.max(0, hp0 - cost) && afterWrong.penaltySeconds === pen0 + model.tuning.wrongAccusationSeconds && !afterWrong.allies.some((a) => a.id === 'a1'), { hpBefore: hp0, hpAfter: afterWrong.hp, penaltySeconds: afterWrong.penaltySeconds }, `−${cost} health, +${model.tuning.wrongAccusationSeconds} s round time (IMPOSTOR-EXPOSE)`);

  // 3. Destroying the Impostor ends its sabotages.
  await ev(s, () => window.__e2e.setController('accuse', { target: 'a2' }));
  await ff(s, 1200, `rec.events.some((e) => e.type === 'exposed')`);
  await ev(s, () => window.__e2e.setController('idle'));
  await ff(s, 30);
  const exposed = await summary(s);
  await s.page.click('[data-sabotage="weapon-jam"]');
  const status = await ev(s, () => document.getElementById('round-status').textContent);
  const after = await summary(s);
  c.check('destroying the Impostor ends its sabotages', exposed.impostorExposed && (await events(s, 'exposed')).length === 1 && exposed.hp === afterWrong.hp && /no-impostor/.test(status) && !after.sabotage.active, { impostorExposed: exposed.impostorExposed, hp: exposed.hp, statusAfterTestSabotage: status }, 'exposed, no health cost, no further sabotage can start');
  return c;
}

async function caseAssets(s) {
  const complete = new Case('assets-complete');
  const scale = new Case('assets-scale');
  for (const c of [complete, scale]) {
    c.seed = 'none (texture files)';
    c.settings = { url: s.base, files: '/assets/manifest.json and /assets/textures/*' };
  }
  const found = await ev(s, async () => {
    const m = await (await fetch('/assets/manifest.json', { cache: 'no-store' })).json();
    const out = {};
    for (const [key, def] of Object.entries(m.textures)) {
      const cfg = def.flat ?? {};
      const entry = { file: def.file, frame: cfg.frame, frames: cfg.frames ?? 1, inGame: window.__e2e.assets.has(key, 'flat') };
      if (def.file) {
        const img = new Image();
        img.src = `/assets/textures/${def.file}`;
        try {
          await img.decode();
          entry.size = [img.naturalWidth, img.naturalHeight];
          const [w, h] = cfg.frame;
          const cv = document.createElement('canvas');
          cv.width = img.naturalWidth;
          cv.height = img.naturalHeight;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0);
          entry.opaqueHeights = [];
          for (let f = 0; f < entry.frames && (f + 1) * w <= img.naturalWidth; f++) {
            const data = ctx.getImageData(f * w, 0, w, Math.min(h, img.naturalHeight)).data;
            let top = -1;
            let bottom = -1;
            for (let y = 0; y < Math.min(h, img.naturalHeight); y++) {
              for (let x = 0; x < w; x++) {
                if (data[(y * w + x) * 4 + 3] > 0) {
                  if (top < 0) top = y;
                  bottom = y;
                  break;
                }
              }
            }
            entry.opaqueHeights.push(top < 0 ? 0 : bottom - top + 1);
          }
        } catch {
          entry.loadError = true;
        }
      }
      out[key] = entry;
    }
    return out;
  });
  const keys = Object.keys(found);
  const noFile = keys.filter((k) => !found[k].file);
  const broken = keys.filter((k) => found[k].file && found[k].loadError);
  const badSize = keys.filter((k) => found[k].size && (found[k].size[0] !== found[k].frame[0] * found[k].frames || found[k].size[1] !== found[k].frame[1]));
  const fallback = keys.filter((k) => !found[k].inGame);
  complete.check('every manifest key has a file', noFile.length === 0, { keys: keys.length, withoutFile: noFile }, 'file set for every key');
  complete.check('every file exists', broken.length === 0, { missing: broken }, 'each file loads');
  complete.check('every file is frame width × frames by frame height', badSize.length === 0, badSize.map((k) => ({ key: k, size: found[k].size, frame: found[k].frame, frames: found[k].frames })), 'PNG size matches the manifest');
  complete.check('in the running game no key falls back to the shape', fallback.length === 0, { fallback }, 'every key loaded by the game');

  const figures = ['player', 'ally-1', 'ally-2', 'ally-3', 'grunt', 'drone', 'slide-bot', 'server'];
  for (const base of figures) {
    const rule = base === 'slide-bot' || base === 'server' ? model.minHeights[base] : model.minHeights.figure;
    for (const key of [base, `${base}-walk`, `${base}-shoot`]) {
      const f = found[key];
      if (!f) continue;
      if (!f.file || f.loadError) {
        if (key === base) scale.check(`${key} fills its frame`, false, 'no texture file', `≥ ${rule.min} of ${rule.frame} px`);
        continue;
      }
      const min = Math.min(...f.opaqueHeights);
      scale.check(`${key} fills its frame`, f.frame[1] === rule.frame && min >= rule.min, { frame: f.frame, opaqueHeightPerFrame: f.opaqueHeights }, `opaque pixels ≥ ${rule.min} of ${rule.frame} px high in every frame`);
    }
  }
  return [complete, scale];
}

// ---------------------------------------------------------------------------------------------
// Main

function finish(c, extra = {}) {
  const gate = model.gates[c.gate] ?? {};
  const failed = c.checks.filter((x) => !x.ok);
  const observed = c.checks.length === 0 ? 'Not run' : failed.length ? 'Failed' : 'Passed';
  const open = (GATE_DECISIONS[c.gate] ?? []).filter((id) => model.decisions[id]?.status !== 'decided');
  // `outcome` may be "Pending decision", which Record CaseResult (tenure.verification) does not
  // list; `observed` always holds the enum value Passed, Failed or Not run.
  return {
    gate: c.gate,
    outcome: open.length ? 'Pending decision' : observed,
    ...(open.length ? { decision: open.join(', ') } : {}),
    observed,
    responsible: { GameDesign: 'Game Design', QualityControl: 'Quality Control', Assets: 'Development · Assets', Online: 'Development · Online' }[gate.responsible] ?? gate.responsible ?? null,
    blocking: Boolean(gate.blocking),
    stage: gate.stage ?? null,
    checksAddress: gate.checks ?? null,
    seed: c.seed,
    settings: c.settings,
    recording: null,
    expected: failed.length ? failed.map((x) => `${x.name}: ${x.expected ?? ''}`).join('; ') : c.checks.map((x) => x.name).join('; '),
    seen: failed.length ? failed.map((x) => `${x.name}: ${JSON.stringify(x.seen)}`).join('; ') : 'as expected',
    checks: c.checks,
    ...extra,
  };
}

const withPageErrors = (seen, errors) => (errors.length ? `${seen}; page errors: ${errors.slice(0, 10).join(' | ')}` : seen);

/**
 * A gate whose case could not run to its end. `outcome` is Failed (also for a gate that waits
 * for a Decision: the case broke before any repair key mattered); `observed` says the same.
 */
function broken(gate, { seed = null, settings = {}, reason, errors = [], outcome = 'Failed' }) {
  const c = Object.assign(new Case(gate), { seed, settings });
  const expected = outcome === 'Not run' ? 'the case runs' : 'the case runs to its end';
  c.check(expected, false, reason, expected);
  const r = finish(c);
  const seen = withPageErrors(outcome === 'Not run' ? reason : `error: ${reason}`, errors);
  return { ...r, outcome, observed: outcome, expected, seen, ...(errors.length ? { pageErrors: errors.slice(0, 10) } : {}) };
}

const results = {};
const line = (g) => {
  const r = results[g];
  console.log(`${r.outcome.padEnd(16)} ${g}${r.decision ? ` (Decision ${r.decision}, observed ${r.observed})` : ''}${r.outcome === 'Passed' || r.outcome === 'Pending decision' ? '' : ` — ${r.seen.slice(0, 240)}`}`);
};

async function main() {
  // Runner checks: exit 2 when the image cannot be addressed at all.
  const configs = [];
  for (const u of urls) {
    try {
      configs.push({ url: u, config: await getJSON(`${u}/api/config`) });
    } catch (err) {
      configs.push({ url: u, error: errorText(err) });
    }
  }
  const testUrl = configs.find((x) => x.config?.testMode)?.url;
  const normalUrl = configs.find((x) => x.config && !x.config.testMode)?.url;
  if (!testUrl) {
    const why = configs.map((x) => `${x.url}: ${x.error ?? `testMode ${x.config.testMode}`}`).join('; ');
    throw new RunnerError(`no URL runs in test mode (${why}). Start the image with TENURE_TEST_MODE=1 and wait for /api/config.`);
  }
  const normalError = configs.find((x) => x.error)?.error;
  const version = await getJSON(`${testUrl}/version.json`).catch(() => ({}));
  const executablePath = chromePath();
  try {
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: process.env.CI ? ['--no-sandbox'] : [] });
  } catch (err) {
    throw new RunnerError(`cannot start Chrome (${executablePath ?? 'channel chrome'}; set CHROME_PATH): ${errorText(err)}`);
  }

  const want = (g) => !only || only.includes(g);
  const t0 = Date.now();
  let runnerError = null;
  try {
    const run = async (gates, fn, settings = { url: testUrl }) => {
      if (!gates.some(want)) return;
      const started = Date.now();
      const errorsBefore = pageErrors.length;
      try {
        const cs = [].concat(await fn());
        const errors = pageErrors.slice(errorsBefore);
        for (const c of cs) {
          const r = finish(c, { seconds: Math.round((Date.now() - started) / 100) / 10 });
          if (r.observed !== 'Passed' && errors.length) Object.assign(r, { seen: withPageErrors(r.seen, errors), pageErrors: errors.slice(0, 10) });
          results[c.gate] = r;
        }
      } catch (err) {
        for (const g of gates) if (want(g)) results[g] ??= broken(g, { settings, reason: errorText(err), errors: pageErrors.slice(errorsBefore) });
      }
      for (const g of gates) if (results[g]) line(g);
    };

    // The shared test-mode session: when its setup fails, every case that runs in it fails with
    // the reason of the setup.
    const sessionGates = ['controls', 'room-flow', 'weapons', 'allies', 'loss-case', 'jam-case', 'impostor-case', 'assets-complete', 'assets-scale'];
    let s = null;
    if (sessionGates.some(want)) {
      const errorsBefore = pageErrors.length;
      try {
        s = await session(testUrl);
      } catch (err) {
        const errors = pageErrors.slice(errorsBefore);
        for (const g of sessionGates.filter(want)) {
          results[g] = broken(g, { settings: { url: testUrl }, reason: `${errorText(err)} (shared test-mode session; the case did not start)`, errors });
          line(g);
        }
      }
    }
    if (s) {
      let full = null;
      await run(['controls'], () => caseControls(s));
      await run(['room-flow', 'weapons', 'allies'], async () => {
        full = await fullRun(s);
        const out = [];
        if (want('room-flow')) out.push(caseRoomFlow(full, testUrl));
        if (want('weapons')) out.push(caseWeapons(full, testUrl));
        if (want('allies')) out.push(await caseAllies(s, full));
        return out;
      });
      await run(['loss-case'], () => caseLoss(s));
      await run(['jam-case'], () => caseJam(s));
      await run(['impostor-case'], () => caseImpostor(s));
      await run(['assets-complete', 'assets-scale'], () => caseAssets(s));
      await s.context.close().catch(() => {});
    }
    if (want('win-case')) {
      if (normalUrl) await run(['win-case'], () => caseWin(normalUrl), { url: normalUrl });
      else {
        const reason = urls.length > 1
          ? `the normal-mode URL ${urls[1]} could not be used (${normalError ?? 'it runs in test mode'}); test-mode Results never reach the leaderboard (TEST-MODE)`
          : 'no normal-mode URL given: test-mode Results never reach the leaderboard (TEST-MODE); pass a second URL started without TENURE_TEST_MODE';
        results['win-case'] = { ...broken('win-case', { seed: SEEDS.run, reason, outcome: 'Not run' }), expected: 'a win found in the leaderboard' };
        line('win-case');
      }
    }
  } catch (err) {
    runnerError = err;
  } finally {
    // The report is written in every run that reached the browser, also after an error of this
    // script: every selected gate without a result is Not run with the reason.
    for (const g of GATES.filter((x) => x !== 'e2e-smoke' && want(x) && !results[x])) {
      results[g] = broken(g, { settings: { url: testUrl }, reason: `not run: the runner stopped before this case (${errorText(runnerError ?? 'unknown')})`, outcome: 'Not run' });
      line(g);
    }
    const smoke = new Case('e2e-smoke');
    smoke.seed = Object.values(SEEDS).join(', ');
    smoke.settings = { testModeUrl: testUrl, normalUrl: normalUrl ?? null, chrome: executablePath ?? 'channel chrome', headless: true };
    const selected = GATES.filter((g) => g !== 'e2e-smoke' && want(g) && results[g]);
    const ran = selected.filter((g) => results[g].outcome !== 'Not run');
    const stopped = selected.filter((g) => /^error:/.test(results[g].seen) || (results[g].outcome === 'Not run' && g !== 'win-case'));
    smoke.check('the browser checks run against this image', ran.length > 0 && stopped.length === 0, { casesWithResult: ran, stopped: stopped.map((g) => `${g}: ${results[g].seen.slice(0, 300)}`) }, 'every selected case ran to its end');
    smoke.check('the page raises no errors', pageErrors.length === 0, pageErrors.slice(0, 10), 'no uncaught exception or console error');
    results['e2e-smoke'] = finish(smoke);
    line('e2e-smoke');
    await browser.close().catch(() => {});

    const cases = GATES.filter((g) => results[g]).map((g) => results[g]);
    const blockingBad = cases.filter((c) => c.blocking && (c.outcome === 'Failed' || c.outcome === 'Not run'));
    const report = {
      kind: 'tenure.verification browser checks (WP Q3)',
      version: version.version ?? 'unknown',
      sourceRevision: version.revision ?? 'unknown',
      imageDigest: digest,
      checkedAt: new Date().toISOString(),
      checkedBy: process.env.E2E_CHECKED_BY ?? 'verification/e2e/run.mjs',
      urls: { testMode: testUrl, normal: normalUrl ?? null },
      seeds: SEEDS,
      tolerance: 'TIME-TOLERANCE: max(0.25 s, 10 %) of the stated time, measured from the test-mode log times',
      seconds: Math.round((Date.now() - t0) / 1000),
      cases,
      verdict: blockingBad.length || runnerError ? 'Failed' : 'Passed',
      ...(runnerError ? { runnerError: errorText(runnerError) } : {}),
      note: 'Verdict over the gates of this run only; an Evidence also needs the gates of verification/smoke.sh. "Pending decision" is not an outcome of Record CaseResult: such a gate also carries `decision` and `observed` (Passed, Failed or Not run).',
    };
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\n${report.version} · ${report.verdict} · ${cases.length} cases · ${report.seconds} s · report ${out}`);
    for (const c of blockingBad) console.log(`  ${c.gate} (${c.responsible}): ${c.seen.slice(0, 400)}`);
    if (runnerError) throw runnerError;
    process.exitCode = blockingBad.length ? 1 : 0;
  }
}

main().catch(async (err) => {
  await browser?.close().catch(() => {});
  if (err instanceof RunnerError) console.error(`verify:e2e: ${err.message}`);
  else console.error('verify:e2e: error of the runner:', err);
  process.exitCode = 2;
});
