// Game state and input for one round on the client. Owns the player position
// and the bots and turns the keyboard into movement (tenure.gameplay
// MOVE-AIM-FIRE); the renderer only draws what it is told.

import { createBots, updateBots } from '/shared/bots.js';
import { inputToDirection, movePlayer, spawnPosition } from '/shared/movement.js';

const KEY_TO_DIRECTION = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
};

export class Game {
  constructor(renderer) {
    this.renderer = renderer;
    this.level = null;
    this.name = '';
    this.position = null;
    this.swarm = null; // the bots; they are solid, the player cannot walk through them
    this.moving = false;
    this.facing = Math.PI / 2; // radians, 0 = right, PI / 2 = down; the figure looks where it walks
    this.pressed = new Set();

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.pressed.clear());
    renderer.onFrame = (dt) => this.update(dt);
  }

  /** Puts the player on the human spawn of the level and lets the bots loose. */
  start(level, name) {
    this.level = level;
    this.name = name;
    this.position = spawnPosition(level);
    this.swarm = createBots(level);
    this.moving = false;
    this.pressed.clear();
    this.renderer.setLevel(level);
    this.renderer.setEnemies(this.swarm.bots);
    this.publish();
  }

  /** Stops reacting to input, for example while the name screen is shown. */
  stop() {
    this.level = null;
    this.pressed.clear();
  }

  onKey(event, down) {
    if (!this.level || event.target instanceof HTMLInputElement) return;
    const direction = KEY_TO_DIRECTION[event.code];
    if (!direction) return;
    event.preventDefault();
    if (down) this.pressed.add(direction);
    else this.pressed.delete(direction);
  }

  update(dt) {
    if (!this.level) return;

    const dir = inputToDirection(this.pressed);
    let moving = false;
    if (dir.x !== 0 || dir.y !== 0) {
      this.facing = Math.atan2(dir.y, dir.x);
      const next = movePlayer(this.level, this.position, dir, dt, { obstacles: this.swarm.bots });
      moving = next.x !== this.position.x || next.y !== this.position.y;
      this.position = next;
    }
    this.moving = moving;

    updateBots(this.level, this.swarm, dt, this.position);
    this.publish();
  }

  publish() {
    this.renderer.setPlayer({ ...this.position, name: this.name, facing: this.facing, moving: this.moving });
  }
}
