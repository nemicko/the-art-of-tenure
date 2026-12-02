// How screen and room coordinates map to each other in the one view
// (tenure.gameplay FLAT-VIEW, tenure SHARED-RULES). The view never changes the round.
//
// A room position is (x, y) in tiles. toScreen gives pixels relative to the
// room origin at zoom 1; fromScreen is its inverse and maps the pointer back
// to the floor (aiming).

export const FLAT_TILE = 32; // flat view: square tiles of 32 x 32 pixels

export const PROJECTIONS = Object.freeze({
  flat: Object.freeze({
    toScreen: (x, y) => ({ sx: x * FLAT_TILE, sy: y * FLAT_TILE }),
    fromScreen: (sx, sy) => ({ x: sx / FLAT_TILE, y: sy / FLAT_TILE }),
    bounds: (w, h) => ({ minX: 0, minY: 0, maxX: w * FLAT_TILE, maxY: h * FLAT_TILE }),
  }),
});
