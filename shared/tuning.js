// The fixed numbers of a round: one shared definition for the browser, the
// server and the tests (tenure SHARED-RULES). They are the rows of the Records
// Tuning, Sabotage, RepairWay, Weapon, Enemy and RoomPlan in
// aim/tenure/gameplay/tenure.gameplay.aim. test/tuning.test.js compares every
// value with that file, so a change in the model fails the tests until this
// file follows.

export const TUNING = Object.freeze({
  playerMaxHealth: 100,
  allyMaxHealth: 60,
  serverMaxHealth: 1500,
  wrongAccusationDamage: 40,
  moveSpeedTilesPerSec: 5,
  firstSabotageSecond: 20,
  sabotageGapSeconds: 10,
  maxActiveSabotages: 1,
  minSabotagesBeforeFinal: 2,
  timeLimitSeconds: 600,
  wrongAccusationSeconds: 60,
  roomClearHeal: 15,
  healthPackHeal: 20,
  healthPackDropPercent: 20,
  allyDamage: 4,
  allyShotsPerSecond: 2,
  falseTellSeconds: 1,
  falseTellIntervalSeconds: 15,
  serverRingShots: 8,
  serverRingDamage: 8,
  serverRingIntervalSeconds: 3,
  serverVolleyShots: 5,
  serverVolleyDamage: 6,
  serverVolleyGapSeconds: 0.2,
  serverScatterShots: 14,
  serverScatterDamage: 5,
  serverScatterSeconds: 1.4,
  bodyRadiusTiles: 0.4,
  playerShotSpeedTilesPerSec: 14,
  pickupRangeTiles: 1.5,
  droneMinDistanceTiles: 4,
  droneMaxDistanceTiles: 6,
  droneShotRangeTiles: 8,
  droneShotSpeedTilesPerSec: 6,
  droneAimSeconds: 0.5,
  // Proposed by Management, 2026-12-03 (tenure.rotation_4 M2 and M3).
  // serverBodyRadiusTiles is not read yet: the Server stands on solid 2 x 2 tiles, which hold its body.
  serverShotSpeedTilesPerSec: 9,
  serverShotRangeTiles: 14,
  allyShotSpeedTilesPerSec: 14,
  slideBotBodyRadiusTiles: 0.6,
  serverBodyRadiusTiles: 1,
  // Proposed by Game Design (G2), 2026-12-03: boss, loot, variety and feel. Not read by the simulation yet (B1, V1).
  bossStage2HealthPercent: 66,
  bossStage3HealthPercent: 33,
  bossStageAnnounceSeconds: 2,
  serverMoveSpeedTilesPerSec: 1.2,
  bossKeepDistanceTiles: 5,
  bossDetonateHoldSeconds: 2,
  bossDetonateFuseSeconds: 3,
  bossBlastRadiusTiles: 4,
  bossBlastDamage: 40,
  bossFinaleSeconds: 4,
  chestHealthPercent: 50,
  chestHealthAmount: 30,
  boostDamagePercent: 150,
  boostSeconds: 10,
  extraChestsPerRoom: 1,
  extraChestMinDistanceTiles: 6,
  hiddenChestPercent: 50,
  hiddenChestRevealTiles: 2,
  printerFanShots: 3,
  printerFanDegrees: 40,
  printerShotSpeedTilesPerSec: 6,
  printerShotRangeTiles: 10,
  roomEventPercent: 50,
  powerCutSightTiles: 4,
  wetFloorSpeedPercent: 70,
  alarmSpeedPercent: 130,
  hitFlashSeconds: 0.1,
  screenShakeSeconds: 0.25,
  bossIntroSeconds: 3,
  roomBreatherSeconds: 2,
});

const sabotage = (o) => Object.freeze(o);

export const SABOTAGE = Object.freeze({
  'weapon-jam': sabotage({ target: 'player_weapon', endsBy: 'repair', tellSeconds: 1.0, effectSeconds: 0, cooldownSeconds: 25, firstRoom: 2, maxPerRound: 6, finalRoomOnly: false, firstPlayable: true }),
  'ally-jam': sabotage({ target: 'ally_weapon', endsBy: 'time', tellSeconds: 1.0, effectSeconds: 10, cooldownSeconds: 20, firstRoom: 2, maxPerRound: 4, finalRoomOnly: false, firstPlayable: false }),
  'server-repair': sabotage({ target: 'server', endsBy: 'time', tellSeconds: 1.5, effectSeconds: 5, cooldownSeconds: 30, firstRoom: 1, maxPerRound: 3, finalRoomOnly: true, firstPlayable: false }),
  'exit-lock': sabotage({ target: 'exit_door', endsBy: 'time', tellSeconds: 1.5, effectSeconds: 8, cooldownSeconds: 40, firstRoom: 2, maxPerRound: 3, finalRoomOnly: false, firstPlayable: true }),
  'back-shot': sabotage({ target: 'player_health', endsBy: 'instant', tellSeconds: 1.5, effectSeconds: 0, cooldownSeconds: 20, firstRoom: 3, maxPerRound: 4, finalRoomOnly: false, firstPlayable: true }),
  blackout: sabotage({ target: 'screen', endsBy: 'time', tellSeconds: 1.0, effectSeconds: 6, cooldownSeconds: 45, firstRoom: 3, maxPerRound: 2, finalRoomOnly: false, firstPlayable: false }),
  'enemy-call': sabotage({ target: 'enemies', endsBy: 'instant', tellSeconds: 2.0, effectSeconds: 0, cooldownSeconds: 40, firstRoom: 2, maxPerRound: 3, finalRoomOnly: false, firstPlayable: false }),
  'scramble-controls': sabotage({ target: 'player_controls', endsBy: 'time', tellSeconds: 1.0, effectSeconds: 4, cooldownSeconds: 50, firstRoom: 4, maxPerRound: 2, finalRoomOnly: false, firstPlayable: false }),
});

/** Health points a back-shot takes; stated in the row's words, not as a field. */
export const BACK_SHOT_DAMAGE = 15;

export const REPAIR = Object.freeze({
  minigame: Object.freeze({ movementAllowed: false, hitsRequired: 3, greenZonePercent: 25, barCrossSeconds: 0.8, missPenaltySeconds: 1.0 }),
  wait: Object.freeze({ movementAllowed: true, waitSeconds: 12 }),
  mash: Object.freeze({ movementAllowed: false, pressesRequired: 25, decayPressesPerSecond: 2 }),
});

export const WEAPONS = Object.freeze({
  'red-pen': Object.freeze({ damage: 10, pellets: 1, shotsPerSecond: 4, rangeTiles: 12, spreadDegrees: 0 }),
  'chalk-shotgun': Object.freeze({ damage: 8, pellets: 6, shotsPerSecond: 1.2, rangeTiles: 5, spreadDegrees: 30 }),
  'citation-gun': Object.freeze({ damage: 5, pellets: 1, shotsPerSecond: 10, rangeTiles: 9, spreadDegrees: 0 }),
  'beer-bottle': Object.freeze({ damage: 1000000000, pellets: 1, shotsPerSecond: 2, rangeTiles: 10, spreadDegrees: 0 }),
});

/** Rarity of a weapon (proposed WEAPON-RARITY): only the beer-bottle is gold. */
export const WEAPON_RARITY = Object.freeze({ 'red-pen': 'common', 'chalk-shotgun': 'common', 'citation-gun': 'common', 'beer-bottle': 'gold' });

/** Chance that a chest of rooms 2 and 3 holds the gold weapon (proposed CHEST-ROULETTE). */
export const GOLD_CHEST_CHANCE = 0.05;

export const WEAPON_LABELS = Object.freeze({
  'red-pen': 'Red pen',
  'chalk-shotgun': 'Chalk shotgun',
  'citation-gun': 'Citation gun',
  'beer-bottle': 'Golden beer bottle',
});

export const ENEMIES = Object.freeze({
  grunt: Object.freeze({ attack: 'contact', health: 24, damage: 6, attackSeconds: 0.8, speedTilesPerSec: 3, threat: 1, firstRoom: 1 }),
  drone: Object.freeze({ attack: 'shot', health: 36, damage: 7, attackSeconds: 1.2, speedTilesPerSec: 2.5, threat: 2, firstRoom: 2 }),
  'slide-bot': Object.freeze({ attack: 'contact', health: 120, damage: 18, attackSeconds: 1.2, speedTilesPerSec: 1.5, threat: 4, firstRoom: 3 }),
  // Proposed (NEW-ENEMY): firstRoom 6 keeps it out of every round until V1 builds its behaviour.
  printer: Object.freeze({ attack: 'shot', health: 60, damage: 5, attackSeconds: 2, speedTilesPerSec: 0, threat: 3, firstRoom: 6 }),
});

export const ENEMY_LABELS = Object.freeze({
  grunt: 'Auto-grader',
  drone: 'Chatbot drone',
  'slide-bot': 'Slide-bot',
});

export const ROOM_PLAN = Object.freeze([
  Object.freeze({ number: 1, name: 'Faculty kitchen', threatBudget: 4 }),
  Object.freeze({ number: 2, name: 'Lecture hall', threatBudget: 7 }),
  Object.freeze({ number: 3, name: 'Library', threatBudget: 10 }),
  Object.freeze({ number: 4, name: "Dean's office", threatBudget: 13 }),
  Object.freeze({ number: 5, name: 'Server room', threatBudget: 0 }),
]);

export const FINAL_ROOM = ROOM_PLAN.length;
