// The start state of the lecture hall demo from design/hoersaal-demo/scene.json
// (tenure.hoersaal_demo.game_design SceneHandoff). Tiles are [x, y]; a figure stands on the centre of its tile.

import { createRound } from './sim.js';

const centre = ([x, y]) => ({ x: x + 0.5, y: y + 0.5 });

/** Builds the round the scene file describes: room, seed, chest, enemies at their tiles, the player on its tile. */
export function sceneRound(roomsData, scene) {
  const state = createRound({
    roomsData,
    seed: scene.seed,
    roomNumber: scene.room,
    variant: scene.variant,
    mirror: scene.mirrored,
    enemies: scene.enemies.map((e) => e.type),
    chestWeapon: scene.chest?.weapon,
    singleRoom: true,
    allies: scene.allies.length, // DEMO-SCOPE: none
  });
  scene.enemies.forEach((e, i) => Object.assign(state.enemies[i], centre(e.tile), { aimX: centre(e.tile).x, aimY: centre(e.tile).y }));
  Object.assign(state.player, centre(scene.player.tile));
  return state;
}
