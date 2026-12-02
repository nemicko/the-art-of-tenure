// How screen and room coordinates map to each other in both views
// (tenure.gameplay VIEW-SWITCH, tenure SHARED-RULES). Both views draw the same
// position of the room; they differ only in this mapping. The view never
// changes the round, so a switch keeps position, health and weapons.
//
// A room position is (x, y) in tiles. toScreen gives pixels relative to the
// room origin at zoom 1; fromScreen is its inverse and maps the pointer back
// to the floor (aiming).

export const FLAT_TILE = 32; // flat view: square tiles of 32 x 32 pixels
export const ISO_W = 64; // isometric view: 2:1 diamonds of 64 x 32 pixels
export const ISO_H = 32;

export const PROJECTIONS = Object.freeze({
  flat: Object.freeze({
    toScreen: (x, y) => ({ sx: x * FLAT_TILE, sy: y * FLAT_TILE }),
    fromScreen: (sx, sy) => ({ x: sx / FLAT_TILE, y: sy / FLAT_TILE }),
    bounds: (w, h) => ({ minX: 0, minY: 0, maxX: w * FLAT_TILE, maxY: h * FLAT_TILE }),
  }),
  iso: Object.freeze({
    toScreen: (x, y) => ({ sx: (x - y) * (ISO_W / 2), sy: (x + y) * (ISO_H / 2) }),
    fromScreen: (sx, sy) => ({
      x: (sx / (ISO_W / 2) + sy / (ISO_H / 2)) / 2,
      y: (sy / (ISO_H / 2) - sx / (ISO_W / 2)) / 2,
    }),
    bounds: (w, h) => ({ minX: -h * (ISO_W / 2), minY: 0, maxX: w * (ISO_W / 2), maxY: (w + h) * (ISO_H / 2) }),
  }),
});
