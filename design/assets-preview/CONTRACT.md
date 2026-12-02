# Asset preview: shared contract

Several agents build the asset preview **at the same time**. This contract is fixed so their work fits together. Do not change it; if something here is impossible, say so in your report and work around it locally.

> **2D only (team decision).** The game has one view: top-down 2D on 32 × 32 px tiles with a 2.5D look (short front faces). Isometric renders are not a target; `renderFlat` is the primary renderer. See FEEDBACK.md.

Everything lives in `design/assets-preview/` (git-excluded locally, not pushed). Pages must open by double-click (`file://`): **classic `<script src>` only, no ES modules, no `fetch`, no external requests (no CDN, no web fonts)**. Pixel-crisp: integer scaling, `image-rendering: pixelated`, `imageSmoothingEnabled = false`.

## Work live: the team reviews while you build

- **Create your page within your first few minutes** as a working skeleton (header, sections, "in progress" cards), then **update the file after every finished asset**, so the team can reload it at any time and see progress. Never leave the page broken between saves.
- **After every asset, re-read `design/assets-preview/FEEDBACK.md`** and apply every note addressed to your page or to "all". Note in your report which feedback you applied.

## Sources of truth (read-only), in this order

1. **Binding rules:** `aim/tenure/tenure.aim` → `## Style: ServerRoom`; `aim/tenure/gameplay/tenure.gameplay.aim` → LOOK, ISO-VIEW, FLAT-VIEW, WALL-CUTAWAY, HUD, CONTROLS-LEGEND, THREAT-RED, SATIRE, View GameScreen; Records Weapon, Enemy, RoomPlan, Sabotage, RepairWay, Tuning.
2. **The game as built:** `client/src/isoRenderer.js` (64 × 32 diamonds), `client/src/flatRenderer.js` (32 × 32 squares), `client/src/props.js` on `main`; and Development's open PR #8, the newest look: `git show origin/development/player-and-movement:client/src/renderer.js` (16 art pixels per tile, 2D top-down sprites, dark level with lamps and a flashlight, PICO-8 palette) and `…:client/style.css`. Its palette contradicts Style ServerRoom; the team has not decided yet (see "Palette sets").
3. **Only rough illustration, not the final look:** `design/mockups/*`, `docs/look/server-room-practice-range.jpg`.
- Rooms: `design/rooms/rooms.json` (copy what you need into your data file; `fetch` does not work on `file://`).
- Content rules: SATIRE (university life vs. AI hype, **no real people**), THREAT-RED (red only for threats), faculty warm, machines cyan/teal.

## Palette tokens (fixed, from the mockups)

| Token | Hex | Use |
| --- | --- | --- |
| page | `#1b1d1f` | around the play field |
| panel | `#222628` | panels |
| line | `#3d4a4c` | thin outlines |
| ink | `#ece8df` | title, key caps |
| muted | `#8fa3a3` | secondary text |
| floor | `#2b3b3d`, `#293739` | floor tiles (checker) |
| floorEdge | `#33474a` | tile grid |
| wall | `#5d7173`, `#465759`, `#3b4a4c` | wall top / left / right |
| wallEdge | `#9fc9c9` | pale cyan wall edges |
| cover | `#6f7f7a`, `#56635f`, `#48524f` | cover top / left / right |
| faculty | `#e8913a` | player and Allies (warm) |
| cream | `#f2dcb0` | faculty secondary |
| skin | `#e9c49a` | skin |
| machine | `#4fd1d9` | enemies, Server |
| teal | `#2a9ca4` | machine secondary |
| signal | `#f2b632` | amber: mark, signs, hazard stripes, door lights |
| threat | `#e5484d` | red, threats only |

Shades are derived with `TenureKit.shade(hex, factor)`; add other colours only when needed, close to these.

### Palette sets

Models name **tokens**, never raw hex for themed colours, so that one switch recolours everything. The kit holds two sets with the same token names and a switch in the page header (remembered in `localStorage`, re-renders the page):
- `serverroom` (default) — the table above, Style ServerRoom (binding AIM rule).
- `retro` — the PICO-8 colours of PR #8 mapped onto the same tokens (e.g. page `#0b0a1f`, panel `#1d2b53`, line `#83769c`, ink `#fff1e8`, floor `#1a2347`/`#1d2750`, wall `#3b3560`, faculty `#ffa300`, machine `#29adff`, signal `#ffec27`, threat `#ff004d`; the concept agent completes the mapping).
Pages must re-render on `TenureKit.onPaletteChange(fn)`; build canvases in a function you can call again.

Fonts: pixel labels use `VT323, ui-monospace, monospace` (VT323 will usually fall back to monospace; that is fine). Title: `Impact, "Arial Narrow Bold", "Arial Narrow", sans-serif-condensed, sans-serif`, heavy, tight.

## Voxel model format

All 3D assets are small voxel models, rendered by the kit into the isometric and the flat view.

```js
{
  id: 'grunt',                       // kebab-case, unique
  name: 'Grunt (auto-grader)',
  record: 'tenure.gameplay#Record:Enemy[grunt]', // AIM address or '' for pure looks
  size: [w, d, h],                   // voxels: x (right), y (towards the viewer), z (up)
  colors: { a: 'machine', b: 'teal', k: '#101416' }, // char → palette token or hex
  layers: [                          // bottom (z = 0) to top; each layer: d strings of w chars
    ['..aa..', ...],                 // '.' or ' ' = empty
  ],
  origin: [ox, oy],                  // optional: footprint centre in voxels, default centre
  lift: 0                            // optional: voxels above the floor (e.g. a hovering drone)
}
```

**Scale (fixed):** one tile = **16 × 16 voxels** of footprint.
- Isometric: a voxel steps x → (+2, +1) px, y → (−2, +1) px, z → (0, −2) px at game scale (so 16 voxels = half a 64 × 32 diamond).
- Flat: 2 × 2 px per voxel seen from above at game scale (16 voxels = 32 px).
- Typical sizes: player, Ally, grunt ≤ 10 × 10 × 16; drone ≈ 10 × 10 × 7 with `lift: 6`; slide-bot ≈ 14 × 14 × 18; Server 2 × 2 tiles ≈ 30 × 30 × 40; weapons held in hand ≈ 2–6 voxels long; a cover block fills one tile 16 × 16 × 12; a wall block 16 × 16 × 14.
- Light from top-left: top face ×1.0, left face ×0.8, right face ×0.62. A 1 px dark outline (`#0d1012`) around every sprite silhouette.

**Animations:** a list of frames, each frame a full model. Build frames with `TenureKit.variant(base, edits)` instead of copying.

```js
{ id: 'grunt-walk', model: 'grunt', fps: 8, loop: true, frames: [m0, m1, m2, m3] }
```

Directions: models face the viewer (−y is the back). `TenureKit.rotate(model, quarterTurns)` gives the 4 facings.

## Kit API (`kit.js`, global `TenureKit`; written by the concept agent)

```js
TenureKit.palette                       // token → hex of the active set; floor/wall/cover are arrays
TenureKit.paletteSet                    // 'serverroom' | 'retro'
TenureKit.onPaletteChange(fn)           // fn is called after the set changes; rebuild your canvases there
TenureKit.color(tokenOrHex, i = 0)      // resolve a colour
TenureKit.shade(hex, factor)            // darker < 1 < lighter
TenureKit.variant(model, edits)         // edits: [{x, y, z, c}] (c '.' removes) → new model
TenureKit.rotate(model, quarterTurns)   // → new model
TenureKit.renderIso(model, {scale = 1, outline = true}) → HTMLCanvasElement   // scale = integer zoom of the game-scale sprite
TenureKit.renderFlat(model, {scale = 1, outline = true}) → HTMLCanvasElement
TenureKit.sheet(models, {view: 'iso'|'flat', scale}) → HTMLCanvasElement     // frames side by side
TenureKit.player(canvasOrHost, frames /* canvases */, fps, loop = true)       // plays an animation, returns {stop()}
TenureKit.downloadPNG(canvas, filename)
TenureKit.page({title, subtitle, current})   // builds the page header, nav to all pages, light/dark toggle; returns <main>
TenureKit.section(main, title, intro)  → element
TenureKit.card(section, {title, record, note}) → {el, body}   // a framed asset card; put canvases and buttons in body
TenureKit.button(label, onClick) → element                    // keycap-style button
TenureKit.showAsset(section, model, {title, record, note, anim /* frames */, fps})
      // standard card: iso at game scale + iso ×3 + flat ×2, optional animation, 4-direction strip, "PNG" download
```

`kit.css` gives the page shell in Style ServerRoom (square corners, thin outlines, no glow, pixel labels). Use its classes (`tk-*`) rather than your own page styles; add only what your page needs.

**Until `kit.js` exists** (it is written in parallel), write your data file and page against this API, then check again for `kit.js` before you test. **Never write or edit `kit.js`, `kit.css`, `index.html` or another agent's files.**

## Files and owners

| File | Owner | Content |
| --- | --- | --- |
| `CONTRACT.md` | coordinator | this file |
| `CONCEPT.md`, `kit.js`, `kit.css`, `index.html` | concept agent (Fable) | art direction and asset list, shared renderer, page shell, overview page |
| `data/characters.js`, `characters.html` | characters agent | player, 3 Allies, tells, animations |
| `data/enemies.js`, `enemies.html` | enemies agent | grunt, drone, slide-bot, Server |
| `data/weapons.js`, `weapons.html` | weapons agent | 3 weapons, shots, effects |
| `data/environment.js`, `environment.html` | environment agent | tiles, cover per room, doors, chest, props |
| `data/ui.js`, `ui.html` | UI agent | HUD and controls |
| `screens.html` (+ `data/screens.js`) | screens agent | composed screens |

Each data file registers its content on one global and nothing else:

```js
window.TenureAssets = window.TenureAssets || {};
TenureAssets.enemies = { models: { grunt: {...}, ... }, animations: { 'grunt-walk': {...}, ... } };
```

Pages load, in this order: `kit.css`, `kit.js`, their own `data/*.js`, then an inline script that builds the page. The screens page may also load the other data files and must fall back to simple placeholders where one is missing.

## Quality bar

Professional, coherent pixel art: readable silhouettes at game scale, consistent light and outline, consistent palette, satire visible in the details (e.g. the grunt as an auto-grader with a red-pen tray, the drone with a speech bubble of confident nonsense). Every asset names its AIM Record row where one exists. Check your page by running its scripts (at least `node --check` on every JS file you wrote) and fix errors before you report.
