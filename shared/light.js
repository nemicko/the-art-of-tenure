// Light for the dark facility: how far a lamp reaches before a wall stops it.
// Pure geometry on the level grid so it can be tested without a browser; the
// renderer only paints the result. Positions are in tile units.
//
// Walls stop light. Cover is low and lets light pass.

import { TILE } from './levelGenerator.js';

/** The player's flashlight: a cone in the facing direction, built from soft layers. */
export const FLASHLIGHT = Object.freeze({
  /** How far the brightest layer reaches, in tiles. */
  range: 8,
  /** Wide and faint to narrow and bright; reach is a share of the range. */
  layers: Object.freeze([
    { halfAngle: (42 * Math.PI) / 180, reach: 0.75, strength: 0.3 },
    { halfAngle: (36 * Math.PI) / 180, reach: 0.88, strength: 0.5 },
    { halfAngle: (30 * Math.PI) / 180, reach: 1, strength: 0.9 },
  ]),
});

/** Radius in tiles of the faint glow around the player, so nothing is ever pitch black. */
export const AMBIENT_RADIUS = 2.2;

/** A ray ends a little inside the wall so the lit face of the wall is shown. */
const WALL_MARGIN = 0.12;

/**
 * How far a ray from (x, y) in the given direction (radians) travels before it
 * hits a wall, at most maxDist.
 */
export function castRay(level, x, y, angle, maxDist, step = 0.05) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let d = step; d < maxDist; d += step) {
    const tile = level.tiles[Math.floor(y + dy * d)]?.[Math.floor(x + dx * d)];
    if (tile === undefined || tile === TILE.WALL) return Math.min(maxDist, d + WALL_MARGIN);
  }
  return maxDist;
}

/**
 * The outline of the lit area of a lamp at (x, y) between two angles: rays + 1
 * points, one per ray, each at the end of its ray. Pass 0 and 2 * PI for a full circle.
 */
export function lightPolygon(level, x, y, fromAngle, toAngle, maxDist, rays) {
  const points = [];
  for (let i = 0; i <= rays; i++) {
    const angle = fromAngle + ((toAngle - fromAngle) * i) / rays;
    const distance = castRay(level, x, y, angle, maxDist);
    points.push({ x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance });
  }
  return points;
}
