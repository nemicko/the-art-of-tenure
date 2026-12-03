// The rules of a round as one deterministic simulation (tenure SHARED-RULES).
// It runs the same in the browser, on the server and in tests: fixed steps of
// simulation time, every random choice drawn from the seed, no clock, no screen.
//
// Every actor acts only through the input of its controller (ACTOR-CONTROL):
//   input = { moveX, moveY, aimX, aimY, fire, pickup, switchWeapon }
// moveX/moveY are -1..1, aimX/aimY a point in tile coordinates, fire a held
// button, pickup and switchWeapon are presses of this step only.
// A controller is a function (view, actorId) => input, where `view` is
// observe(state). See docs/work-packages/hoersaal-demo/controller-contract.md.

import { createRng, hashSeed, normalizeSeed } from './rng.js';
import { TILE_CHARS, circleBlocked, isSolidAt, loadRoom, moveCircle, tileAt, tileCenter } from './room.js';
import { BACK_SHOT_DAMAGE, ENEMIES, FINAL_ROOM, GOLD_CHEST_CHANCE, REPAIR, ROOM_PLAN, SABOTAGE, TUNING, WEAPONS, WEAPON_RARITY } from './tuning.js';

/** One simulation step is 1/60 second. */
export const DT = 1 / 60;
// BODY: the player, every Ally, grunt and drone has a round body of the same radius.
export const PLAYER_RADIUS = TUNING.bodyRadiusTiles;
export const ENEMY_RADIUS = TUNING.bodyRadiusTiles;
export const ALLY_RADIUS = TUNING.bodyRadiusTiles;
export const ALLY_RANGE = 9; // tiles an ally shot flies
export const ALLY_IDS = Object.freeze(['a1', 'a2', 'a3']);
export const SHOT_SPEED = TUNING.playerShotSpeedTilesPerSec; // player shots (SHOT-FLIGHT)
// The Server ring has no speed or range in the model yet (Game Design, task list of PR #15): proposals.
export const SERVER_SHOT_SPEED = TUNING.serverShotSpeedTilesPerSec;
export const SERVER_SHOT_RANGE = TUNING.serverShotRangeTiles;
export const SERVER_ID = 'server';
export const PICKUP_DISTANCE = TUNING.pickupRangeTiles;
export const ENTER_GRACE_TICKS = 60; // one second at the start of a room in a whole round (LEVEL-CURVE)
// Contact (GRUNT-CHASE): the bodies touch, the distance of the centres is twice the body radius.
/** The radius of a body (BODY): the slide-bot is larger than everyone else. The Server stands on its 2 x 2 solid tiles, which hold its body. */
export const bodyRadius = (body) => (body.type === 'slide-bot' ? TUNING.slideBotBodyRadiusTiles : TUNING.bodyRadiusTiles);
/** Bodies touch at the sum of their radii. */
const touchDistance = (a, b) => bodyRadius(a) + bodyRadius(b);

export const PLAYER_ID = 'player';

/**
 * What a sabotage does once its tell is over. A handler is { begin(state), tick(state), end(state) }.
 * Without a handler the sabotage is only a tell (docs/tasks T06 and T07 add the effects).
 */
export const EFFECTS = {};


/** The weapons of the chests of rooms 2 and 3; two gold chests in one round are not possible (CHEST-ROULETTE). */
function goldChests(fixed, others, chestDraw) {
  if (fixed) return { 2: fixed, 3: fixed };
  const two = chestDraw(others[0]);
  const three = two === others[0] ? chestDraw(others[1]) : others[1];
  return { 2: two, 3: three };
}

/**
 * Starts a round.
 *   roomsData  : the parsed design/rooms/rooms.json
 *   seed       : string, every random choice comes from it
 *   roomNumber : the room to start in (1 for a whole round)
 *   variant, mirror : fix the map of the first room; otherwise both are drawn from the seed
 *   enemies    : optional list of enemy types for the first room; otherwise the threat budget is filled
 *   chestWeapon: the weapon in every chest; otherwise the chests of rooms 2 and 3 hold the other two weapons
 *   singleRoom : the round ends when this room is cleared (the lecture hall demo)
 *   allies     : how many of the three Allies play (the lecture hall scene has none, DEMO-SCOPE)
 */
export function createRound({ roomsData, seed, roomNumber = 1, variant, mirror, enemies, chestWeapon, singleRoom = false, endless = false, impostorId, testMode = false, allies = ALLY_IDS.length }) {
  const normalized = normalizeSeed(seed);
  const rng = createRng(hashSeed(normalized));
  const others = shuffle(rng, Object.keys(WEAPONS).filter((w) => w !== 'red-pen' && WEAPON_RARITY[w] === 'common'));
  // CHEST-ROULETTE: each chest of rooms 2 and 3 is gold with a small chance. A stream of its own keeps every other draw of the round as it was.
  const goldRng = createRng(hashSeed(`${normalized}:chest-roulette`));
  const gold = Object.keys(WEAPONS).find((w) => WEAPON_RARITY[w] === 'gold');
  const chestDraw = (common) => (gold && goldRng.chance(GOLD_CHEST_CHANCE) ? gold : common);
  const state = {
    seed: normalized,
    rng,
    roomsData,
    singleRoom,
    endless, // ENDLESS-MODE: rooms come from the catalogue without end, every fifth is a boss room
    lastType: 0,
    testMode, // a round started by a tester (TEST-MODE); its Result is never stored
    sabotageLog: [], // for every sabotage: id, room and the round time of its tell, effect and end or cancellation
    tick: 0,
    time: 0,
    roomTick: 0,
    roomNumber,
    room: null,
    exitOpen: false,
    exitLocked: false, // closed again by the exit-lock sabotage
    cleared: false,
    roomsCleared: 0,
    phase: 'playing', // playing | cleared (single room) | won | lost
    outcome: null, // { result: 'win' | 'loss', reason } once the round has ended
    penaltySeconds: 0, // added to the round time by wrong accusations (T08)
    player: {
      id: PLAYER_ID,
      x: 0,
      y: 0,
      aimX: 0,
      aimY: 0,
      hp: TUNING.playerMaxHealth,
      weapons: ['red-pen', null],
      held: 0,
      cooldown: 0,
      jam: null, // a jammed weapon (WEAPON-JAM): the progress of each repair way
    },
    chestWeapons: goldChests(chestWeapon, others, chestDraw),
    impostorExposed: false, // the player destroyed the Impostor
    genuineAlliesDestroyed: 0, // wrong accusations
    impostorId: null, // set below: exactly one Ally works for the Server (IMPOSTOR-ONE)
    glitch: {}, // Ally id -> seconds left of a glitch; a tell and a false tell look the same
    sabotage: { active: null, started: 0, perAction: {}, lastEndTime: -Infinity, nextFalseTell: TUNING.falseTellIntervalSeconds, manual: false }, // manual: a human Controller picks the moment (REMOTE-CONTROLLER)
    allies: ALLY_IDS.slice(0, allies).map((id) => ({ id, x: 0, y: 0, hp: TUNING.allyMaxHealth, cooldown: 0, aimX: 0, aimY: 0 })),
    server: null, // the Server of the final room (SERVER-LAST)
    enemies: [],
    chests: [],
    shots: [],
    nextShotId: 1,
    nextEnemyId: 1,
    events: [],
  };
  state.impostorId = rng.pick(ALLY_IDS); // always drawn, so a chosen Impostor does not change the other random choices
  if (impostorId) {
    if (!ALLY_IDS.includes(impostorId)) throw new RangeError(`Unknown Ally ${impostorId}`);
    state.impostorId = impostorId;
  }
  if (!state.allies.some((a) => a.id === state.impostorId)) state.impostorId = state.allies[0]?.id ?? null; // fewer Allies than three
  enterRoom(state, roomNumber, { variant, mirror, enemies });
  return state;
}

/** Enters a room: draws its map (unless given), places the player, the enemies and the chest. */
export function enterRoom(state, number, { variant, mirror, enemies } = {}) {
  const { rng, roomsData } = state;
  const type = state.endless ? endlessType(state, number) : number; // the catalogue room; in an endless run `number` only counts
  state.lastType = type;
  const variants = [...new Set(roomsData.rooms.filter((r) => r.room === type).map((r) => r.variant))];
  const chosen = variant ?? rng.pick(variants);
  const flip = mirror ?? rng.chance(0.5);
  let room = loadRoom(state.endless ? withExit(roomsData, type, chosen) : roomsData, type, chosen);
  if (flip) room = mirrorRoom(room);

  const entrance = room.entrances[0];
  const startCell = room.playerStarts[0] ?? { x: entrance.x + 1, y: entrance.y };
  const start = tileCenter(startCell);

  const types = enemies ?? fillBudget(rng, number, type, state.endless);
  const free = room.spawns.filter((c) => distanceToCells(c, room.entrances.length ? room.entrances : [startCell]) >= 6);
  const spawns = shuffle(rng, free.length >= types.length ? free : room.spawns);
  const list = types.slice(0, spawns.length).map((type, i) => {
    const { x, y } = fittingPoint(room, tileCenter(spawns[i]), bodyRadius({ type }));
    const id = `e${state.nextEnemyId++}`;
    return { id, type, x, y, hp: ENEMIES[type].health, cooldown: 0, aim: null, aimX: x, aimY: y };
  });

  state.room = room;
  state.roomNumber = number;
  state.roomTick = 0;
  state.exitOpen = false;
  state.cleared = false;
  state.enemies = list;
  state.shots = [];
  state.packs = []; // health packs of the room (HEALTH-PACK)
  state.chests = room.chests.map((cell, i) => ({
    id: `c${number}-${i + 1}`,
    ...tileCenter(cell),
    weapon: state.chestWeapons[type] ?? 'chalk-shotgun',
    taken: false,
  }));
  Object.assign(state.player, { x: start.x, y: start.y, aimX: start.x + 1, aimY: start.y });
  // The group arrives together: every Ally still alive stands at an ally start of the room.
  state.allies.forEach((a, i) => {
    const cell = room.allyStarts[i % Math.max(1, room.allyStarts.length)] ?? startCell;
    Object.assign(a, { ...tileCenter(cell), aimX: start.x, aimY: start.y });
  });
  state.server = null;
  if (type === FINAL_ROOM) {
    const cells = [];
    room.tiles.forEach((row, y) => [...row].forEach((c, x) => c === TILE_CHARS.SERVER && cells.push({ x, y })));
    const minX = Math.min(...cells.map((c) => c.x));
    const minY = Math.min(...cells.map((c) => c.y));
    const maxX = Math.max(...cells.map((c) => c.x)) + 1;
    const maxY = Math.max(...cells.map((c) => c.y)) + 1;
    state.server = {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      box: { minX, minY, maxX, maxY },
      hp: Math.round(TUNING.serverMaxHealth * (state.endless ? 1 + 0.5 * (number / FINAL_ROOM - 1) : 1)), // each later boss has half of the first one's health more
      ringCooldown: TUNING.serverRingIntervalSeconds,
      rings: 0,
      dronesCalled: false,
    };
  }
  state.events.push({ type: 'room-entered', room: number, roomType: type, variant: chosen, mirror: flip });
}

/** BODY: the point itself, or the nearest point on the half-tile grid where a body of this radius enters no wall or cover. */
function fittingPoint(room, point, radius) {
  if (!circleBlocked(room, point.x, point.y, radius)) return point;
  let best = null;
  for (let y = 1; y < room.height * 2; y++) {
    for (let x = 1; x < room.width * 2; x++) {
      const d = Math.hypot(x / 2 - point.x, y / 2 - point.y);
      if ((!best || d < best.d - 1e-9) && !circleBlocked(room, x / 2, y / 2, radius)) best = { x: x / 2, y: y / 2, d };
    }
  }
  return best ? { x: best.x, y: best.y } : point;
}

function mirrorRoom(room) {
  const tiles = [...room.tiles].reverse();
  return loadRoom({ rooms: [{ room: room.number, variant: room.variant, idea: room.idea, tiles }] }, room.number, room.variant);
}

/** ENDLESS-MODE: every fifth room is the boss room, the others are drawn from the four other rooms, never the same twice in a row. */
export function endlessType(state, number) {
  if (number % FINAL_ROOM === 0) return FINAL_ROOM;
  const options = ROOM_PLAN.filter((r) => r.number !== FINAL_ROOM && r.number !== state.lastType).map((r) => r.number);
  return state.rng.pick(options);
}

/** ENDLESS-MODE: the boss room of the catalogue has no exit, so an endless run gets one opposite its entrance. */
function withExit(roomsData, type, variant) {
  if (type !== FINAL_ROOM) return roomsData;
  return {
    ...roomsData,
    rooms: roomsData.rooms.map((r) => {
      if (r.room !== type || r.variant !== variant) return r;
      const tiles = r.tiles.map((row) => (row[0] === TILE_CHARS.ENTRANCE ? `${row.slice(0, -1)}${TILE_CHARS.EXIT}` : row));
      return { ...r, tiles };
    }),
  };
}

/** The threat budget of a room: the plan for a round of five rooms, a rising one for an endless run. */
function budgetOf(roomNumber, type, endless) {
  if (!endless) return ROOM_PLAN.find((r) => r.number === roomNumber)?.threatBudget ?? 0;
  return type === FINAL_ROOM ? 0 : Math.min(4 + 3 * (roomNumber - 1), 20);
}

function fillBudget(rng, roomNumber, type = roomNumber, endless = false) {
  let budget = budgetOf(roomNumber, type, endless);
  const allowed = Object.entries(ENEMIES).filter(([, e]) => e.firstRoom <= roomNumber);
  const out = [];
  for (;;) {
    const affordable = allowed.filter(([, e]) => e.threat <= budget);
    if (affordable.length === 0) return out;
    const [type, e] = rng.pick(affordable);
    out.push(type);
    budget -= e.threat;
  }
}

function distanceToCells(cell, cells) {
  return Math.min(...cells.map((c) => Math.hypot(c.x - cell.x, c.y - cell.y)));
}

function shuffle(rng, items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** What a controller may read: plain data, no functions, no random generator. */
export function observe(state) {
  return {
    tick: state.tick,
    time: state.time,
    phase: state.phase,
    roomNumber: state.roomNumber,
    exitOpen: state.exitOpen,
    room: { number: state.room.number, width: state.room.width, height: state.room.height, tiles: state.room.tiles },
    player: { ...state.player, weapons: [...state.player.weapons], jam: state.player.jam ? JSON.parse(JSON.stringify(state.player.jam)) : null },
    server: state.server ? { x: state.server.x, y: state.server.y, hp: state.server.hp } : null,
    allies: state.allies.map((a) => ({ ...a })),
    enemies: state.enemies.map((e) => ({ ...e })),
    chests: state.chests.map((c) => ({ ...c })),
    packs: (state.packs ?? []).map((h) => ({ ...h })),
    shots: state.shots.map((s) => ({ ...s })),
  };
}

/** The state without the random generator and the event queue, to compare two runs. */
export function snapshot(state) {
  const { rng, events, room, roomsData, ...rest } = state; // eslint-disable-line no-unused-vars
  return JSON.parse(JSON.stringify({ ...rest, room: { number: room.number, variant: room.variant, tiles: room.tiles } }));
}

export function heldWeapon(state) {
  return state.player.weapons[state.player.held];
}

export const REPAIR_WAYS = Object.freeze(['minigame', 'wait', 'mash']);

const clean = (input = {}) => ({
  moveX: clamp(Number(input.moveX) || 0, -1, 1),
  moveY: clamp(Number(input.moveY) || 0, -1, 1),
  aimX: Number.isFinite(input.aimX) ? input.aimX : null,
  aimY: Number.isFinite(input.aimY) ? input.aimY : null,
  fire: Boolean(input.fire),
  pickup: Boolean(input.pickup),
  switchWeapon: Boolean(input.switchWeapon),
  repairWay: REPAIR_WAYS.includes(input.repairWay) ? input.repairWay : null,
  repairPress: Boolean(input.repairPress),
  accuse: Boolean(input.accuse),
});

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Advances the round by one fixed step. `controllers` maps an actor id
 * ('player', 'e1', ...) to its controller; an actor without one stands still.
 */
export function step(state, controllers = {}) {
  if (state.phase === 'lost' || state.phase === 'won') return state;
  const view = observe(state);
  const inputs = {};
  for (const id of [PLAYER_ID, ...state.allies.map((a) => a.id), ...state.enemies.map((e) => e.id)]) {
    inputs[id] = clean(controllers[id]?.(view, id));
  }

  actPlayer(state, inputs[PLAYER_ID]);
  for (const ally of state.allies) actAlly(state, ally, inputs[ally.id]);
  // Nobody fights until the player is in and the entrance has closed (LEVEL-CURVE).
  if (state.singleRoom || state.roomTick >= ENTER_GRACE_TICKS) {
    for (const enemy of state.enemies) actEnemy(state, enemy, inputs[enemy.id]);
    if (state.server) actServer(state);
  }
  moveShots(state);
  collectPacks(state);
  settle(state);
  passExit(state);
  impostorStep(state);

  state.roomTick += 1;
  state.tick += 1;
  state.time = state.tick * DT;
  if (!state.outcome && !state.endless && roundTime(state) >= TUNING.timeLimitSeconds) finish(state, 'loss', 'timeLimit');
  return state;
}

/** BODY: bodies do not enter each other. Moving apart is always allowed, so overlapping figures can separate. */
function bodiesBlock(state, self, x, y) {
  for (const o of [state.player, ...state.allies, ...state.enemies]) {
    if (o === self) continue;
    const touch = touchDistance(self, o);
    const d = Math.hypot(o.x - x, o.y - y);
    if (d < touch - 1e-9 && d < Math.hypot(o.x - self.x, o.y - self.y)) return true;
  }
  return false;
}

/**
 * Moves a body, blocked by walls, cover, the chest and other bodies. A body that comes within one step of
 * another is closed up to exactly touching it (GRUNT-CHASE: contact is the touch of the bodies).
 */
function moveBody(state, body, dx, dy) {
  const wanted = { x: body.x + dx, y: body.y + dy };
  const radius = bodyRadius(body);
  moveCircle(state.room, body, dx, dy, radius, state.exitOpen, (x, y) => bodiesBlock(state, body, x, y));
  const step = Math.hypot(dx, dy);
  for (const o of [state.player, ...state.allies, ...state.enemies]) {
    if (o === body) continue;
    const touch = touchDistance(body, o);
    const d = Math.hypot(o.x - body.x, o.y - body.y);
    if (Math.hypot(o.x - wanted.x, o.y - wanted.y) < touch - 1e-9 && d > touch + 1e-9 && d <= touch + step + 1e-9) {
      const k = touch / d;
      const nx = o.x + (body.x - o.x) * k;
      const ny = o.y + (body.y - o.y) * k;
      if (!circleBlocked(state.room, nx, ny, radius, state.exitOpen) && !bodiesBlock(state, body, nx, ny)) {
        body.x = nx;
        body.y = ny;
      }
    }
  }
}

function actPlayer(state, input) {
  const p = state.player;
  if (input.aimX !== null) {
    p.aimX = input.aimX;
    p.aimY = input.aimY;
  }
  if (p.jam) repairStep(state, input);
  const len = Math.hypot(input.moveX, input.moveY);
  const locked = p.jam && !REPAIR[p.jam.way].movementAllowed;
  if (len > 0 && !locked) {
    const speed = TUNING.moveSpeedTilesPerSec * DT;
    moveBody(state, p, (input.moveX / len) * speed, (input.moveY / len) * speed);
  }
  p.cooldown = Math.max(0, p.cooldown - DT);
  if (p.jam) return; // a jammed weapon cannot fire, Q switches nothing and E picks nothing up (JAM-NO-SWAP)

  if (input.switchWeapon) {
    const other = 1 - p.held;
    if (p.weapons[other]) {
      p.held = other;
      state.events.push({ type: 'switch', weapon: p.weapons[other] });
    }
  }
  if (input.pickup) pickUp(state);

  if (input.fire && p.cooldown <= 0) {
    const weapon = WEAPONS[p.weapons[p.held]];
    p.cooldown = 1 / weapon.shotsPerSecond;
    const base = Math.atan2(p.aimY - p.y, p.aimX - p.x);
    // Shift only works once the first tell has begun (ACCUSE-UNLOCK); then the shots may hit Allies (TARGETS).
    const accuse = input.accuse && state.sabotage.started >= 1;
    for (let i = 0; i < weapon.pellets; i++) {
      // SHOT-FLIGHT: the pellets are spread evenly over spreadDegrees around the aimed direction.
      const offset = weapon.pellets > 1 ? -weapon.spreadDegrees / 2 + (i * weapon.spreadDegrees) / (weapon.pellets - 1) : 0;
      const angle = base + (offset * Math.PI) / 180;
      addShot(state, 'player', p.x, p.y, angle, SHOT_SPEED, weapon.damage, weapon.rangeTiles, accuse, p.weapons[p.held]);
    }
    state.events.push({ type: 'fire', weapon: p.weapons[p.held], x: p.x, y: p.y });
  }
}

// --- Weapon jam and its repair (WEAPON-JAM, JAM-REPAIR, REPAIR-TRADEOFF, JAM-NO-SWAP) ---

const newJam = () => ({
  way: 'wait', // the way in use; each way keeps its own progress when the player switches
  wait: { left: REPAIR.wait.waitSeconds },
  minigame: { t: 0, dir: 1, hits: 0, lock: 0 },
  mash: { progress: 0 },
});

/** Where the marker of the minigame is on the bar, 0 to 1. */
export const markerPosition = (jam) => jam.minigame.t / REPAIR.minigame.barCrossSeconds;
export const inGreenZone = (position) => Math.abs(position - 0.5) <= REPAIR.minigame.greenZonePercent / 200;

/** One step of the repair of a jammed weapon: the chosen way advances, the others keep their progress. */
function repairStep(state, input) {
  const jam = state.player.jam;
  if (input.repairWay) jam.way = input.repairWay;
  let repaired = false;
  if (jam.way === 'wait') {
    jam.wait.left = Math.max(0, jam.wait.left - DT);
    repaired = jam.wait.left <= 0;
  } else if (jam.way === 'mash') {
    jam.mash.progress = Math.max(0, jam.mash.progress - REPAIR.mash.decayPressesPerSecond * DT);
    if (input.repairPress) jam.mash.progress += 1;
    repaired = jam.mash.progress >= REPAIR.mash.pressesRequired;
  } else {
    const m = jam.minigame;
    if (m.lock > 0) m.lock = Math.max(0, m.lock - DT);
    else {
      m.t += m.dir * DT;
      if (m.t >= REPAIR.minigame.barCrossSeconds) [m.t, m.dir] = [REPAIR.minigame.barCrossSeconds, -1];
      else if (m.t <= 0) [m.t, m.dir] = [0, 1];
    }
    if (input.repairPress && m.lock <= 0) {
      if (inGreenZone(markerPosition(jam))) {
        m.hits += 1;
        state.events.push({ type: 'repair-hit', hits: m.hits });
      } else {
        m.lock = REPAIR.minigame.missPenaltySeconds; // a miss costs time and no hit
        state.events.push({ type: 'repair-miss' });
      }
    }
    repaired = m.hits >= REPAIR.minigame.hitsRequired;
  }
  if (repaired) {
    state.player.jam = null;
    state.events.push({ type: 'repaired', way: jam.way });
  }
}

EFFECTS['weapon-jam'] = {
  applicable: (state) => !state.player.jam,
  begin(state) {
    state.player.jam = newJam();
    state.events.push({ type: 'jammed' });
  },
  end(state) {
    state.player.jam = null; // also when the Impostor is destroyed (T08)
  },
};

// --- Exit lock, back shot and the closed exit to the final room (FRIENDLY-RISK) ---

EFFECTS['exit-lock'] = {
  applicable: (state) => state.exitOpen && !state.exitLocked && (state.endless || state.roomNumber < FINAL_ROOM),
  begin(state) {
    state.exitLocked = true;
    state.exitOpen = false; // the open exit closes and cannot be passed for the effect time
    state.events.push({ type: 'exit-locked' });
  },
  end(state) {
    state.exitLocked = false;
    if (state.cleared && !exitHeldByImpostor(state)) state.exitOpen = true;
    state.events.push({ type: 'exit-unlocked' });
  },
};

EFFECTS['back-shot'] = {
  begin(state) {
    const imp = state.allies.find((a) => a.id === state.impostorId);
    damagePlayer(state, BACK_SHOT_DAMAGE, imp?.x ?? state.player.x, imp?.y ?? state.player.y);
    state.events.push({ type: 'back-shot', damage: BACK_SHOT_DAMAGE });
  },
};

/** The exit to the final room stays closed while the Impostor lives and has started too few sabotages. */
export function exitHeldByImpostor(state) {
  const imp = state.allies.find((a) => a.id === state.impostorId);
  return (state.endless ? state.roomNumber % FINAL_ROOM === FINAL_ROOM - 1 : state.roomNumber === FINAL_ROOM - 1) && Boolean(imp) && state.sabotage.started < TUNING.minSabotagesBeforeFinal;
}

/** An Ally acts through its controller like every actor: it moves, aims and shoots (ALLIES). */
function actAlly(state, ally, input) {
  if (input.aimX !== null) {
    ally.aimX = input.aimX;
    ally.aimY = input.aimY;
  }
  const len = Math.hypot(input.moveX, input.moveY);
  if (len > 0) {
    const speed = TUNING.moveSpeedTilesPerSec * DT;
    moveBody(state, ally, (input.moveX / len) * speed, (input.moveY / len) * speed);
  }
  ally.cooldown = Math.max(0, ally.cooldown - DT);
  if (input.fire && ally.cooldown <= 0) {
    ally.cooldown = 1 / TUNING.allyShotsPerSecond;
    addShot(state, ally.id, ally.x, ally.y, Math.atan2(ally.aimY - ally.y, ally.aimX - ally.x), TUNING.allyShotSpeedTilesPerSec, TUNING.allyDamage, ALLY_RANGE);
  }
}

/** E: takes the weapon of the nearest chest. A free place is filled; with both full the held weapon is replaced. */
function pickUp(state) {
  const p = state.player;
  const chest = state.chests
    .filter((c) => !c.taken && Math.hypot(c.x - p.x, c.y - p.y) <= PICKUP_DISTANCE)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  if (!chest) return;
  const free = p.weapons.indexOf(null);
  const place = free === -1 ? p.held : free;
  p.weapons[place] = chest.weapon;
  p.held = place;
  chest.taken = true;
  state.events.push({ type: 'pickup', weapon: chest.weapon, x: chest.x, y: chest.y });
}

function actEnemy(state, enemy, input) {
  const def = ENEMIES[enemy.type];
  if (input.aimX !== null) {
    enemy.aimX = input.aimX;
    enemy.aimY = input.aimY;
  }
  const len = Math.hypot(input.moveX, input.moveY);
  if (len > 0) {
    const speed = def.speedTilesPerSec * DT;
    moveBody(state, enemy, (input.moveX / len) * speed, (input.moveY / len) * speed);
  }
  enemy.cooldown = Math.max(0, enemy.cooldown - DT);
  const p = state.player;

  if (def.attack === 'contact') {
    // The first hit comes at the first contact, then once per attackSeconds while the contact lasts.
    if (input.fire && enemy.cooldown <= 1e-9 && Math.hypot(p.x - enemy.x, p.y - enemy.y) <= touchDistance(p, enemy) + 1e-6) {
      enemy.cooldown = def.attackSeconds;
      damagePlayer(state, def.damage, enemy.x, enemy.y);
    }
    return;
  }

  // DRONE-SIGHT: it aims for droneAimSeconds, then fires one shot at the centre of the player at that moment.
  // The next shot follows attackSeconds later, again after the same aim. Losing sight cancels the aim.
  if (!input.fire) {
    enemy.aim = null;
    return;
  }
  if (enemy.aim === null) {
    if (enemy.cooldown > TUNING.droneAimSeconds + 1e-9) return;
    enemy.aim = TUNING.droneAimSeconds;
  }
  enemy.aim -= DT;
  if (enemy.aim > 1e-9 || enemy.cooldown > 1e-9) return;
  enemy.cooldown = def.attackSeconds;
  enemy.aim = null;
  const angle = Math.atan2(p.y - enemy.y, p.x - enemy.x);
  addShot(state, enemy.id, enemy.x, enemy.y, angle, TUNING.droneShotSpeedTilesPerSec, def.damage, TUNING.droneShotRangeTiles);
}

function addShot(state, owner, x, y, angle, speed, damage, range, accuse = false, weapon = null) {
  state.shots.push({
    id: state.nextShotId++,
    owner,
    x,
    y,
    dx: Math.cos(angle),
    dy: Math.sin(angle),
    speed,
    damage,
    left: range,
    accuse,
    weapon, // the weapon of a player shot, for the look of its impact; no rule reads it
  });
}

const SUBSTEP = 0.1;

/** A shot flies straight and ends at the first wall, cover or valid target (HIT-RULE). */
function moveShots(state) {
  const alive = [];
  for (const shot of state.shots) {
    let travel = shot.speed * DT;
    let ended = false;
    while (travel > 0 && !ended) {
      const d = Math.min(SUBSTEP, travel, shot.left);
      shot.x += shot.dx * d;
      shot.y += shot.dy * d;
      shot.left -= d;
      travel -= d;
      const srv = state.server;
      const insideServer = Boolean(srv) && inBox(shot, srv.box);
      if (insideServer && (shot.owner === PLAYER_ID || shot.owner.startsWith('a'))) {
        hitServer(state, srv, shot);
        ended = true;
      } else if (isSolidAt(state.room, shot.x, shot.y, state.exitOpen) && !(insideServer && shot.owner === SERVER_ID)) {
        state.events.push({ type: 'wall', x: shot.x, y: shot.y, weapon: shot.weapon });
        ended = true;
      } else if (shot.owner === PLAYER_ID || shot.owner.startsWith('a')) {
        const target = state.enemies.find((e) => Math.hypot(e.x - shot.x, e.y - shot.y) <= bodyRadius(e));
        const ally = shot.accuse ? state.allies.find((a) => Math.hypot(a.x - shot.x, a.y - shot.y) <= ALLY_RADIUS) : null;
        if (target) {
          hitEnemy(state, target, shot);
          ended = true;
        } else if (ally) {
          hitAlly(state, ally, shot);
          ended = true;
        }
      } else if (Math.hypot(state.player.x - shot.x, state.player.y - shot.y) <= PLAYER_RADIUS) {
        damagePlayer(state, shot.damage, shot.x, shot.y);
        ended = true;
      }
      if (!ended && shot.left <= 1e-9) ended = true;
    }
    if (!ended) alive.push(shot);
  }
  state.shots = alive;
}

const inBox = (p, b) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/** A Hit on the Server; at half health it calls two drones, once (SERVER-LAST). */
function hitServer(state, srv, shot) {
  srv.hp = Math.max(0, srv.hp - shot.damage);
  state.events.push({ type: 'server-hit', damage: shot.damage, hp: srv.hp, x: shot.x, y: shot.y });
  if (!srv.dronesCalled && srv.hp <= TUNING.serverMaxHealth / 2 && srv.hp > 0) {
    srv.dronesCalled = true;
    const spawns = state.room.spawns.slice(0, 2);
    for (const cell of spawns) {
      const { x, y } = tileCenter(cell);
      state.enemies.push({ id: `e${state.nextEnemyId++}`, type: 'drone', x, y, hp: ENEMIES.drone.health, cooldown: 0, aim: null, aimX: x, aimY: y });
    }
    state.events.push({ type: 'server-calls-drones', count: spawns.length });
  }
}

/**
 * The Server attacks at the stated interval (SERVER-LAST, SERVER-ATTACKS): the first time with a ring, then with a ring, a
 * salvo at the player or a scatter in random directions, never the same twice in a row. The draw comes from the seed, the room
 * and the number of the attack, so no other random state is touched.
 */
function actServer(state) {
  const srv = state.server;
  if (srv.hp <= 0 || state.outcome) return;
  srv.pending ??= [];
  srv.attacks ??= 0;
  for (const p of srv.pending) p.in -= DT;
  const due = srv.pending.filter((p) => p.in <= 1e-9);
  srv.pending = srv.pending.filter((p) => p.in > 1e-9);
  for (const p of due) {
    const angle = p.angle ?? Math.atan2(state.player.y - srv.y, state.player.x - srv.x); // a salvo shot aims where the player is now
    const damage = p.kind === 'volley' ? TUNING.serverVolleyDamage : TUNING.serverScatterDamage;
    addShot(state, SERVER_ID, srv.x, srv.y, angle, SERVER_SHOT_SPEED, damage, SERVER_SHOT_RANGE);
  }
  srv.ringCooldown -= DT;
  if (srv.ringCooldown > 0) return;
  srv.ringCooldown += TUNING.serverRingIntervalSeconds;
  const draw = createRng(hashSeed(`${state.seed}:server-attack:${state.roomNumber}:${srv.attacks}`));
  const options = srv.attacks === 0 ? ['ring'] : ['ring', 'volley', 'scatter'].filter((k) => k !== srv.lastAttack);
  const kind = draw.pick(options);
  srv.attacks += 1;
  srv.lastAttack = kind;
  if (kind === 'volley') {
    for (let i = 0; i < TUNING.serverVolleyShots; i++) srv.pending.push({ kind, in: i * TUNING.serverVolleyGapSeconds });
    state.events.push({ type: 'server-volley', x: srv.x, y: srv.y });
  } else if (kind === 'scatter') {
    const n = TUNING.serverScatterShots;
    for (let i = 0; i < n; i++) srv.pending.push({ kind, in: (i * TUNING.serverScatterSeconds) / n, angle: draw.next() * 2 * Math.PI });
    state.events.push({ type: 'server-scatter', x: srv.x, y: srv.y });
  } else {
    const n = TUNING.serverRingShots;
    const turn = (srv.rings % 2) * (Math.PI / n); // every second ring is turned, so there is a gap to step through
    for (let i = 0; i < n; i++) {
      const angle = turn + (i * 2 * Math.PI) / n;
      addShot(state, SERVER_ID, srv.x, srv.y, angle, SERVER_SHOT_SPEED, TUNING.serverRingDamage, SERVER_SHOT_RANGE);
    }
    srv.rings += 1;
    state.events.push({ type: 'server-ring', x: srv.x, y: srv.y });
  }
}

function hitEnemy(state, enemy, shot) {
  enemy.hp = Math.max(0, enemy.hp - shot.damage);
  state.events.push({ type: 'hit', target: enemy.id, enemy: enemy.type, damage: shot.damage, hp: enemy.hp, x: shot.x, y: shot.y });
}

/** A shot of an accusing player hits an Ally (STRATEGIC-DECISION, IMPOSTOR-EXPOSE). */
function hitAlly(state, ally, shot) {
  ally.hp = Math.max(0, ally.hp - shot.damage);
  state.events.push({ type: 'ally-hit', target: ally.id, damage: shot.damage, hp: ally.hp, x: shot.x, y: shot.y });
  const isImpostor = ally.id === state.impostorId;
  // A damaging Hit on the Impostor during a tell cancels the sabotage; it still counts as started.
  if (isImpostor && state.sabotage.active?.phase === 'tell') cancelTell(state);
  if (ally.hp > 0) return; // a Hit that does not destroy an Ally has no other consequence
  state.allies = state.allies.filter((a) => a.id !== ally.id);
  delete state.glitch[ally.id];
  if (isImpostor) exposeImpostor(state, ally);
  else {
    state.genuineAlliesDestroyed += 1;
    state.penaltySeconds += TUNING.wrongAccusationSeconds;
    damagePlayer(state, TUNING.wrongAccusationDamage, ally.x, ally.y);
    state.events.push({ type: 'wrong-accusation', ally: ally.id, x: ally.x, y: ally.y, damage: TUNING.wrongAccusationDamage, seconds: TUNING.wrongAccusationSeconds });
  }
}

function cancelTell(state) {
  const sab = state.sabotage;
  const act = sab.active;
  for (const id of act.glitchIds) delete state.glitch[id];
  sab.perAction[act.id].endTime = state.time;
  sab.lastEndTime = state.time;
  sab.active = null;
  const entry = logEntry(state, act.id);
  if (entry) Object.assign(entry, { end: now(state), status: 'cancelled' });
  state.events.push({ type: 'sabotage-cancelled', sabotage: act.id });
}

/** Destroying the Impostor ends its sabotages and is announced (IMPOSTOR-EXPOSE). */
function exposeImpostor(state, ally) {
  const sab = state.sabotage;
  if (sab.active) {
    const entry = logEntry(state, sab.active.id);
    if (entry) Object.assign(entry, { end: now(state), status: 'ended-by-exposure' });
    EFFECTS[sab.active.id]?.end?.(state);
    for (const id of sab.active.glitchIds ?? []) delete state.glitch[id];
    sab.perAction[sab.active.id].endTime = state.time;
    sab.active = null;
  }
  state.player.jam = null;
  state.impostorExposed = true;
  state.events.push({ type: 'exposed', ally: state.impostorId, x: ally.x, y: ally.y });
}

function damagePlayer(state, damage, x, y) {
  const p = state.player;
  if (state.outcome) return;
  p.hp = Math.max(0, p.hp - damage);
  state.events.push({ type: 'player-hit', damage, hp: p.hp, x, y });
}

// --- The Impostor: tells and sabotage pace (IMPOSTOR-SABOTAGE, FALSE-TELL, SABOTAGE-PACE) ---

const genuineAllies = (state) => state.allies.filter((a) => a.id !== state.impostorId);

function glitch(state, ally, seconds) {
  state.glitch[ally.id] = Math.max(state.glitch[ally.id] ?? 0, seconds);
}

/** The sabotages that may start now, by the pace rules. */
export function eligibleSabotages(state) {
  const sab = state.sabotage;
  if (sab.active || state.time < TUNING.firstSabotageSecond) return [];
  if (state.time - sab.lastEndTime < TUNING.sabotageGapSeconds) return [];
  return Object.entries(SABOTAGE)
    .filter(([id, def]) => {
      const used = sab.perAction[id] ?? { count: 0, endTime: -Infinity };
      return (
        def.firstPlayable &&
        def.firstRoom <= state.roomNumber &&
        (!def.finalRoomOnly || Boolean(state.server && state.server.hp > 0)) &&
        used.count < def.maxPerRound &&
        state.time - used.endTime >= def.cooldownSeconds &&
        (EFFECTS[id]?.applicable?.(state) ?? true)
      );
    })
    .map(([id]) => id);
}

const logEntry = (state, id) => state.sabotageLog.findLast((e) => e.sabotage === id && e.end === null);
const now = (state) => Math.round(roundTime(state) * 100) / 100;

/**
 * Starts a sabotage on demand, regardless of the pace rules (TEST-MODE). It still needs the Impostor,
 * no other sabotage in progress and an effect that can happen now. Returns null or the reason it did not start.
 */
export function startSabotage(state, id) {
  if (!SABOTAGE[id]?.firstPlayable) return 'unknown-or-not-in-first-playable';
  if (!state.allies.some((a) => a.id === state.impostorId)) return 'no-impostor';
  if (state.sabotage.active) return 'sabotage-in-progress';
  if (state.outcome) return 'round-over';
  if (!(EFFECTS[id]?.applicable?.(state) ?? true)) return 'not-applicable-now';
  startTell(state, id);
  return null;
}

/**
 * A human Controller of the Impostor starts a sabotage within the pace rules (REMOTE-CONTROLLER).
 * Returns null, or the reason it did not start. Unlike startSabotage this keeps every pace rule.
 */
export function requestSabotage(state, id) {
  if (!state.allies.some((a) => a.id === state.impostorId)) return 'no-impostor';
  if (!eligibleSabotages(state).includes(id)) return 'not-allowed-now';
  startTell(state, id);
  return null;
}

function startTell(state, id) {
  const def = SABOTAGE[id];
  const sab = state.sabotage;
  const imp = state.allies.find((a) => a.id === state.impostorId);
  sab.active = { id, phase: 'tell', left: def.tellSeconds, glitchIds: [imp.id] };
  sab.started += 1;
  sab.perAction[id] = { count: (sab.perAction[id]?.count ?? 0) + 1, endTime: -Infinity };
  glitch(state, imp, def.tellSeconds);
  // One genuine Ally glitches at the same time, for the same time (FALSE-TELL).
  const others = genuineAllies(state);
  if (others.length) {
    const partner = others[state.rng.int(0, others.length - 1)];
    glitch(state, partner, def.tellSeconds);
    sab.active.glitchIds.push(partner.id);
  }
  state.sabotageLog.push({ sabotage: id, room: state.roomNumber, tell: now(state), effect: null, end: null, status: 'tell' });
  state.events.push({ type: 'tell', sabotage: id, seconds: def.tellSeconds });
}

function endSabotage(state) {
  const sab = state.sabotage;
  const id = sab.active.id;
  EFFECTS[id]?.end?.(state);
  sab.perAction[id].endTime = state.time;
  sab.lastEndTime = state.time;
  sab.active = null;
  const entry = logEntry(state, id);
  if (entry) Object.assign(entry, { end: now(state), status: 'ended' });
  state.events.push({ type: 'sabotage-end', sabotage: id });
}

/** Runs the tells, the sabotage in progress and the false tells of this step. */
function impostorStep(state) {
  const sab = state.sabotage;
  for (const id of Object.keys(state.glitch)) {
    state.glitch[id] -= DT;
    if (state.glitch[id] <= 0) delete state.glitch[id];
  }
  const imp = state.allies.find((a) => a.id === state.impostorId);
  if (state.cleared && !state.exitOpen && !state.exitLocked && !exitHeldByImpostor(state) && state.phase === 'playing') {
    state.exitOpen = true;
    state.events.push({ type: 'exit-opened' });
  }
  if (!imp || state.outcome) return;

  const act = sab.active;
  if (act) {
    act.left -= DT;
    if (act.phase === 'tell' && act.left <= 1e-9) {
      const def = SABOTAGE[act.id];
      const handler = EFFECTS[act.id];
      for (const id of act.glitchIds) delete state.glitch[id]; // the tell is over, so is the glitch
      act.phase = 'effect';
      act.left = def.endsBy === 'time' ? def.effectSeconds : 0;
      const logged = logEntry(state, act.id);
      if (logged) Object.assign(logged, { effect: now(state), status: 'effect' });
      handler?.begin?.(state);
      if (!handler || def.endsBy === 'instant') endSabotage(state);
    } else if (act.phase === 'effect') {
      EFFECTS[act.id]?.tick?.(state);
      const def = SABOTAGE[act.id];
      if (def.endsBy === 'time' && act.left <= 1e-9) endSabotage(state);
      else if (def.endsBy === 'repair' && !state.player.jam) endSabotage(state);
    }
    return;
  }

  const options = sab.manual ? [] : eligibleSabotages(state); // a human Impostor starts its sabotages itself
  if (options.length) {
    startTell(state, state.rng.pick(options));
    return;
  }
  // Between the tells a random genuine Ally glitches alone, at the stated interval.
  if (state.time >= sab.nextFalseTell) {
    sab.nextFalseTell = state.time + TUNING.falseTellIntervalSeconds;
    const others = genuineAllies(state);
    if (others.length) glitch(state, others[state.rng.int(0, others.length - 1)], TUNING.falseTellSeconds);
  }
}

/** The red aim line of a back shot during its tell, or null (a part of the tell, so every player may see it). */
export function tellLine(state) {
  const act = state.sabotage?.active;
  if (!act || act.id !== 'back-shot' || act.phase !== 'tell') return null;
  const imp = state.allies.find((a) => a.id === state.impostorId);
  return imp ? { from: { x: imp.x, y: imp.y }, to: { x: state.player.x, y: state.player.y } } : null;
}

/** Round time is the play time plus the penalties (ROUND-TIME). */
export const roundTime = (state) => state.time + state.penaltySeconds;
/** Seconds left until the decision of the tenure committee. */
export const timeLeft = (state) => Math.max(0, TUNING.timeLimitSeconds - roundTime(state));

/** Ends the round once; a win decided earlier in the same step is never turned into a loss (ROUND-OUTCOME). */
function finish(state, result, reason) {
  if (state.outcome) return;
  state.outcome = { result, reason };
  state.phase = result === 'win' ? (state.singleRoom ? 'cleared' : 'won') : 'lost';
  state.events.push({ type: result === 'win' ? 'won' : 'lost', reason });
}

/** HEALTH-PACK: the player touching a pack (within twice the body radius of its centre) takes it and regains health. */
function collectPacks(state) {
  if (!state.packs?.length) return;
  const p = state.player;
  const reach = TUNING.bodyRadiusTiles * 2;
  const rest = [];
  for (const pack of state.packs) {
    if (p.hp > 0 && Math.hypot(pack.x - p.x, pack.y - p.y) <= reach) {
      const heal = Math.min(TUNING.healthPackHeal, TUNING.playerMaxHealth - p.hp);
      p.hp += heal;
      state.events.push({ type: 'pack-taken', heal, hp: p.hp, x: pack.x, y: pack.y });
    } else rest.push(pack);
  }
  state.packs = rest;
}

/** Removes the defeated, opens the exit of a cleared room and ends the round on a loss. */
function settle(state) {
  const p = state.player;
  for (const e of state.enemies.filter((x) => x.hp <= 0)) {
    state.events.push({ type: 'defeated', target: e.id, enemy: e.type, x: e.x, y: e.y });
    // HEALTH-PACK: the drop is drawn from the seed, the room and the enemy, so it needs no random state.
    if (createRng(hashSeed(`${state.seed}:pack:${state.roomNumber}:${e.id}`)).next() * 100 < TUNING.healthPackDropPercent) {
      state.packs.push({ id: `h${state.roomNumber}-${e.id}`, x: e.x, y: e.y });
      state.events.push({ type: 'pack-dropped', x: e.x, y: e.y });
    }
  }
  state.enemies = state.enemies.filter((e) => e.hp > 0);

  if (state.server && state.server.hp <= 0 && !state.endless) finish(state, 'win', 'serverDestroyed'); // a win beats a loss in the same step
  // The final room is cleared by destroying the Server (docs/tasks/T09), not by its enemies.
  const bossAlive = Boolean(state.server) && (!state.endless || state.server.hp > 0);
  if (state.phase === 'playing' && state.enemies.length === 0 && !state.cleared && !bossAlive) {
    state.cleared = true;
    state.exitOpen = !state.exitLocked && !exitHeldByImpostor(state);
    state.roomsCleared += 1;
    if (state.singleRoom) finish(state, 'win', 'roomCleared');
    p.hp = Math.min(TUNING.playerMaxHealth, p.hp + TUNING.roomClearHeal);
    state.events.push({ type: 'cleared', heal: TUNING.roomClearHeal, room: state.roomNumber });
  }
  if (state.outcome) return;
  if (p.hp <= 0) finish(state, 'loss', 'health');
}

/** The group goes through the open exit into the next room (ROOM-MAPS). */
function passExit(state) {
  if (!state.exitOpen || state.singleRoom || state.phase !== 'playing') return;
  const p = state.player;
  if (tileAt(state.room, Math.floor(p.x), Math.floor(p.y)) !== TILE_CHARS.EXIT) return;
  const next = state.roomNumber + 1;
  state.events.push({ type: 'room-left', room: state.roomNumber });
  enterRoom(state, next);
}

/** Runs the round for `ticks` steps with the given controllers; returns the state. */
export function run(state, controllers, ticks) {
  for (let i = 0; i < ticks; i++) step(state, controllers);
  return state;
}

export { circleBlocked };
