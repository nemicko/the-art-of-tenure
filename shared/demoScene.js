// The test scene of the lecture hall demo (docs/work-packages/hoersaal-demo): the content of
// design/hoersaal-demo/scene.json by Game Design, which test/scene.test.js compares with this object.
// shared/scene.js builds the round from it.

export const DEMO_SCENE = Object.freeze({
  seed: 'hoersaal-demo',
  room: 2,
  variant: 'a',
  mirrored: false,
  player: Object.freeze({ tile: Object.freeze([1, 7]) }),
  allies: Object.freeze([]),
  chest: Object.freeze({ tile: Object.freeze([18, 2]), weapon: 'chalk-shotgun' }),
  enemies: Object.freeze([
    Object.freeze({ type: 'drone', tile: Object.freeze([18, 4]) }),
    Object.freeze({ type: 'drone', tile: Object.freeze([18, 11]) }),
    Object.freeze({ type: 'grunt', tile: Object.freeze([15, 5]) }),
    Object.freeze({ type: 'grunt', tile: Object.freeze([16, 8]) }),
    Object.freeze({ type: 'grunt', tile: Object.freeze([15, 12]) }),
  ]),
});
