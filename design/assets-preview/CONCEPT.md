# Art direction: The Art of Tenure

Binding: Style ServerRoom (`aim/tenure/tenure.aim`) and LOOK, FLAT-VIEW, WALL-CUTAWAY, HUD, CONTROLS-LEGEND, THREAT-RED, SATIRE in `tenure.gameplay`. **Team decision: the game is 2D only** — top-down, no isometric view, no view switch (the intents still name ISO-VIEW and VIEW-SWITCH; changing them is Game Design's step). Style ServerRoom is the binding palette; `retro` (PICO-8 colours of the closed PR #8) stays only as a comparison set. Everything in this file that the AIM rules do not state is a **proposal of the art direction**.

One sentence: *a dark, quiet university that machines have tidied up — cold rooms, warm people, amber signs, and red only when something is about to hurt you.*

## 0. The view: 2D top-down with a 2.5D look

- One game view: straight from above on 32 × 32 px tiles, drawn by `TenureKit.renderFlat`. Design and judge every asset there, at ×1.
- 2.5D look (3/4 top-down, like classic top-down shooters): a voxel is 2 × 2 px from above, and every voxel of height lifts the top by 1 px and shows 1 px of front face (accepted by Game Design). A 16-voxel figure is about 20 × 36 px, a wall block shows a 14 px front band, a cover block 12 px.
- Consequence for modelling: **the top and the front (+y) faces are the picture.** Put the identity on top (hat, hair, lid, screen, tray) and on the front (face, chest, display, label). Side (+x) faces are never seen; the back only in the "up" facing.
- Facings: down (front), up (back), left, right on screen = `rotate` 0, 2, 1, 3. Left and right show the profile's front face; check that the weapon and the prop stay visible in all four.
- Things that stand (3 voxels or higher) get the kit's soft contact shadow to the bottom right. Floor tiles and decals do not.
- Tall objects hide what is behind them: WALL-CUTAWAY applies to the front bands of walls and cover.

## 0b. Scale at game size (see `scale-study.html`, export: `export.html`)

Review of the built assets at ×1: figures are only 18–22 px wide (0.6 tile) although the rules give them a body of 0.8 tile and Development's texture contract (PR #14, `client/assets/manifest.json`) gives them a full 32 × 32 px frame; 1-voxel details and the 4 × 1 × 3 voxel hand guns vanish; the HUD text is 5–7 px.

**Recommendation (option D of the study; the zoom part is a proposal to Game Design and Development):**
- **Figures fill their manifest frame.** Player, Ally, grunt, drone: body 13–14 voxels wide, 6–7 deep, about 16 high, so the sprite with outline is at most 30 × 32 px and stands on the anchor. Slide-bot at most 46 × 48 px, Server at most 62 × 64 px, shots within 8 × 8 px.
- **Bold over fine:** features at least 2 voxels wide, at most 6 colours per figure, Ally types told apart by silhouette. Hand guns 8–10 voxels long and 2–3 thick.
- **Tiles stay 32 × 32 px;** what rises above the tile is cut by the manifest frame, so walls and cover must read inside the tile.
- **Zoom in steps of 0.5** (×1, ×1.5, ×2) instead of zoom-to-fit, so voxels land on whole pixels; where the room does not fit, the camera follows. This changes FLAT-VIEW ("the whole room fits").
- **HUD at ×2** of its art pixels, fixed to the screen, independent of the room zoom.
- In-game text is **German**, as in PR #14 (Rotstift, Kreide-Schrotflinte, Zitier-Kanone, Auto-Grader, Chatbot-Drohne, Folien-Roboter).

## 1. Rules for every asset

**Silhouette first.** Judge every asset at game scale (×1) on the floor colour (the card stage). If the outline alone does not say what it is, change the shape, not the colours. Each Actor has one shape nobody else has: player = mortarboard, grunt = boxy tray body, drone = hovering disc with a bubble, slide-bot = wide lens tower.

**Colour roles.**
| Role | Tokens | Rule |
| --- | --- | --- |
| Faculty (player, Allies, their shots) | `faculty`, `cream`, `skin` | at least 60 % warm; no cyan on a genuine person |
| Machines (enemies, Server, their props) | `machine`, `teal`, wall greys | at least 60 % cold; one lit `machine` detail (eye, LED, screen) |
| Signal | `signal` | signs, door lights, hazard stripes, chests, pickups, the mark, HUD accents, "jammed" state |
| Threat | `threat` | **only** enemy shots, the back-shot aim line, alarms, sabotage warnings, and a grunt's stamp **while it attacks** (telegraph; idle and run stay cold) |
| Room | `floor`, `wall`, `cover`, `wallEdge` | low contrast; never brighter than an Actor |

**Detail density.** One voxel is 2 × 2 px on top and 2 × 1 px on the front. No single-voxel noise: a detail is at least 2 voxels, or 1 voxel with strong contrast (eye, LED). At most 5 colours plus one dark (`k`) per model. One joke detail per asset, readable at ×3, not needed at ×1.

**Outline and shading.** The kit draws the 1 px silhouette outline, the face values (top 1.0, front 0.8) and the contact shadow. Do not paint shading into models. Inner lines only where two parts of the same colour touch (arm on torso): use a darker voxel row via `'faculty*0.8'`. Dark details use `k: 'outline'` (themed), not raw black.

**Proportions (figures).** 16 voxels tall, footprint about 14 × 7 (see 0b; earlier: ≤ 10 × 10): legs z 0–3, torso z 4–9, head z 10–15 (head about 10 × 6 × 6: big head, readable from above). Both hands hold the gun at z 6–7, aimed to +y (the viewer); it must show on the front and from above.

**Satire.** University life against AI hype, in props and text, never in faces: no real people, no likenesses, no real names, logos or institutions. Weapons are guns first (grip, barrel, magazine), built from academic parts. Jokes are objects: coffee mug, lanyard, red pen, stack of ungraded papers, slide with a bullet list, "confident nonsense" bubble, cheerful admin email.

## 2. Animation

All frames are full models built with `TenureKit.variant`. Keep the footprint and the head still unless stated; move at most 2 voxels per frame.

| Kind | Frames | fps | Loop | How |
| --- | --- | --- | --- | --- |
| Idle | 2 | 2 | yes | torso and head down 1 voxel ("breathing"); machines blink an LED instead |
| Walk | 4 | 8 | yes | contact, pass, contact, pass; legs alternate, body bobs 1 voxel on the pass frames |
| Hover (drone) | 4 | 6 | yes | `lift` 6, 7, 6, 5; shadow stays |
| Shoot | 3 | 12 | no | recoil 1 voxel back, muzzle flash on frame 1 only, settle |
| Aim (drone, 0.5 s) | 3 | 6 | no | bubble grows; last frame holds |
| Hit flash | 2 | 12 | no | whole sprite in `ink` for one frame, then normal (1 frame = 83 ms) |
| Death | 5 | 10 | no | machines: break into 2–3 parts, then a low scrap pile that stays; people: sit down, drop the prop (no gore) |
| Glitch tell | 6 | 12 | yes, for the tell time | rows of the sprite shift 1–2 voxels sideways, 1 frame shows a few `machine` voxels, 1 frame is normal; **the same animation for the Impostor and for a false tell** (IMPOSTOR-ONE, FALSE-TELL) |
| Jam | 4 | 8 | yes | weapon shakes 1 voxel, an amber spark voxel pops and falls; the warning at the tell is red, the lasting state amber |
| Door / chest open | 3 | 8 | no | closed, half, open; the door light changes with the state |
| Server | idle 4 @ 4, ring charge 4 @ 8, hit 2 @ 12, destroyed 6 @ 8 | | | LEDs run in a row; charge = `threat` ring builds bottom to top |

## 3. VFX and UI

- **Shots:** faculty shots are warm and never red (`cream` core, `faculty` trail; the red-pen fires orange/cream ink rounds); enemy shots are `threat` with an `ink` core. Pellets 2–3 voxels, never larger than a head. Muzzle flash 1 frame, impact 3 frames @ 12 fps.
- **Warnings:** a tell warning is a `threat` outline box with pixel-mono text and no fill; a lasting state (jammed, exit locked) is `signal` with hazard stripes. No glow, no blur, no gradients; a "light" is a flat dithered patch.
- **UI:** square panels, 1 px `line` outlines, `panel` fill, labels in pixel mono upper case, numbers in `ink`, key caps as outlined boxes. Health of faculty is warm, Server health is `machine`, time is `signal`. Red in the HUD only while a threat is active.

## 4. Light

Decided: there is no dark level and no flashlight. Rooms are evenly lit; "dark, quiet" is the colour of Style ServerRoom. Assets must read by shape and value alone and must not depend on glowing details. Lamps and door lights are props with colour states, not light sources. Blackout (Record Sabotage, later) is an overlay, not an asset state.

## 5. Kit notes (additions to CONTRACT.md, all optional)

- Colour values in `colors` may also be `'wall.1'` (array index) or `'machine*0.7'` (shaded token). **Use these instead of `TenureKit.shade(TenureKit.color(...))` in data files**, which would freeze the hex and break the palette switch.
- A char mapped to `wall` or `cover` gets that token's three hand-picked face colours.
- `renderFlat` is the game view. Its canvases carry `canvas.tkAnchor = {x, y}`: the model's origin on the floor in canvas pixels; draw a sprite at (tile centre − anchor). The canvas always spans the whole size box, so frames line up. Options: `shadow` (default: models 3+ voxels high; pass `false` for wall and floor pieces that tile), `zStep` (0, 1, 2; keep 1).
- `showAsset` is flat-first: ×4, ×1, animations at ×4, facings down/up/left/right, PNG. `sheet` defaults to the flat view. `renderIso` still exists for compatibility; do not show it.
- `showAsset` cards re-render themselves on a palette change; `anim` takes a list of frame models, one animation object, or a list of animation objects; `facings: false` hides the 4-direction strip (for symmetric props).
- Also: `TenureKit.figure(parent, canvas, caption)`, `TenureKit.make(id, size, colors, fn)`, `TenureKit.validate(model)`, `TenureKit.setPalette(name)`; CSS: `tk-row`, `tk-stage`, `tk-cap`, `tk-keys`, `tk-tag`, `tk-wide`, `tk-list`, `tk-note`.

## 6. Pages

Each asset: the standard card (2D ×4 and ×1, animations, four facings) and the Record row. **Accepted when:** readable at ×1 on the floor colour in all four facings; correct colour role; works in both palette sets; no console warning from the kit; Record named.

### characters.html
- **Player** (lecturer): mortarboard, `faculty` jacket, `cream` shirt. Idle, walk, shoot, hit flash, death; 4 facings; the pale ring marker under the feet (Style ServerRoom: marker).
- **3 Allies** (proposed archetypes, no names of real people): *the Postdoc* (coffee mug, lanyard), *the Emeritus* (cardigan, white hair, cane or chalk), *the Adjunct* (stack of papers, three ID cards). Same height, different head shape and prop, so they differ without colour. Each: idle, walk, shoot, hit flash, glitch tell, jammed, death (genuine: sits down) and **exposed** (Impostor only: the warm shell opens over a `machine` core).
- Tell extras: back-shot aim line (`threat`), server-repair beam (`machine`), warning icons per Sabotage row (weapon-jam, exit-lock, back-shot first; the others marked "later").
- Accept: the Impostor is pixel-identical to a genuine Ally until exposed; a tell and a false tell are identical (decided); everyone holds a gun in both hands.

### enemies.html
- **Grunt** `Enemy[grunt]` (auto-grader): boxy scanner on short legs, paper tray, stamp arm (its contact attack). Idle, walk, attack (stamp, 3 @ 12; the stamp turns `threat` red only in these frames), hit, death.
- **Drone** `Enemy[drone]` (chatbot): hovering disc, `lift` 6, one eye, speech bubble. Hover, aim (0.5 s, bubble grows, visible to the player per DRONE-FIRE), shoot, hit, death; its shot = a `threat` bubble fragment.
- **Slide-bot** `Enemy[slide-bot]` (projector robot): wide, heavy, lens, a slide with three bullet points. Slow walk (4 @ 5), attack, hit, death.
- **Server** (final room, 2 × 2 tiles, not an Actor): rack tower, LED rows, "admin email" display. Idle, ring charge, hit, half-health call (2 drones), destroyed.
- Accept: threat order readable by size (grunt < drone < slide-bot < Server); all cold; red only in attack frames and on shots.

### weapons.html
- Guns first: **red-pen** = compact pistol with a marker as barrel; **chalk-shotgun** = pump-action from a chalk box, blackboard green and wood; **citation-gun** = SMG/stapler hybrid with an index-card magazine (`Weapon[...]`). Each: hand-held model (2–6 voxels), large pickup/icon model, HUD icon, shot, muzzle flash, impact, jammed state.
- Shots: pen = one warm ink round; shotgun = 6 chalk-dust pellets in a 30° fan; citation gun = fast small "[1]" cards.
- Accept: each reads as a firearm and the three are told apart from above at ×1; player shots contain no red (at most a 1-voxel red tip on the pen gun).

### environment.html
- Tiles: floor checker, wall block 16 × 16 × 14 with `wallEdge` (back wall = face-on band with the room sign; side and front walls = low edges, per FLAT-VIEW), door (closed, open, locked with `signal` light), exit.
- Cover per room (`RoomPlan`): 1 kitchen (counter, coffee machine), 2 lecture hall (seat rows, lectern), 3 library (shelves), 4 dean's office (desk, filing cabinets), 5 server room (racks).
- Chest (closed, open, empty), room signs, lamp (lit/unlit), small props; WALL-CUTAWAY demo (half-transparent block, figure outline behind it).
- Accept: cover reads as "blocks shots" (≥ 10 voxels high) and is darker than Actors; every room is recognisable from two props.

### ui.html
- HUD: player health, two weapon places with jam state, countdown (ROUND-TIME), rooms cleared, Ally health ×3, Server health (final room).
- Controls legend as key caps (CONTROLS-LEGEND), sound button (no view switch), status line, the mark, reticle, repair UI for minigame, wait and mash (`RepairWay`), tell warnings, accuse prompt.
- Accept: every HUD item of Requirement HUD is present in a normal and an alarm state; no glow, square corners.

### screens.html
- Composed from the other pages' data with placeholders where missing: start screen, game screen in 2D (View GameScreen layout without the view switch), a tell moment, jam repair, final room with Server, win and loss outcome.
- Accept: layout follows View GameScreen; tiles 32 × 32 px at ×1; sprites sit on their `tkAnchor` and are drawn row by row from back to front; no isometric picture anywhere.

## 7. Questions for Game Design

Answered (FEEDBACK.md): Style ServerRoom is binding, `retro` is comparison only · red on a grunt only while it attacks · 1 px of front face per voxel of height is accepted · tell and false tell look identical · no dark level, no flashlight · jam warning red, lasting jammed state amber · the game is 2D only.

Still open:
1. **Intents vs. the 2D decision:** ISO-VIEW, VIEW-SWITCH and "isometric, the default" are still stated in `tenure` and `tenure.gameplay`. Who rewrites them, and does FLAT-VIEW become the only view rule?
2. **Red pen vs. THREAT-RED:** the preview keeps player shots warm and allows a 1-voxel red tip on the pen gun. Confirm, or allow red ink.
3. **Allies:** do they have names and fixed looks, and may the three differ by archetype (Postdoc, Emeritus, Adjunct)? Is there an "exposed" look for the Impostor?
4. **Facings:** four (down, up, left, right) or eight? Aiming is free with the mouse; does the gun rotate separately from the body?
5. **Figures in 2D:** is 1 px of front face per voxel enough for people (about 36 px tall), or should figures get a taller front face than walls?
6. **Death of people:** genuine Allies and the player "sit down" instead of dying visibly — acceptable for the satire tone?
7. **Zoom:** may the room zoom snap to ×1, ×1.5, ×2 with a following camera where the room does not fit (FLAT-VIEW says the whole room fits)?
8. **Frames taller than a tile:** may wall, cover and figure frames in the manifest grow (e.g. 32 × 48) so the 2.5D front faces are not cut? (Development)
