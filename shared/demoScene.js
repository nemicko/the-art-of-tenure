// The test scene of the lecture hall demo (docs/work-packages/hoersaal-demo).
// PROVISIONAL until Game Design fixes the scene in tenure.gameplay: room 2, map
// variant a, the fixed seed, the second weapon in the chest and the enemies
// (threat 1 + 1 + 1 + 2 + 2 = 7 of the budget of 7).

export const DEMO_SCENE = Object.freeze({
  seed: 'hoersaal-demo',
  roomNumber: 2,
  variant: 'a',
  mirror: false,
  chestWeapon: 'chalk-shotgun',
  enemies: Object.freeze(['grunt', 'grunt', 'grunt', 'drone', 'drone']),
});
