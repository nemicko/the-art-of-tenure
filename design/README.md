# Design material (Game Design)

The rules of the game live in [`tenure.gameplay`](../aim/tenure/gameplay/tenure.gameplay.aim). This folder holds the material those rules point to: room maps and screen mockups. If a file here and the intent disagree, the intent wins. Tell Game Design so one of them gets fixed.

| Path | What it is | Rule it serves |
| --- | --- | --- |
| `rooms/rooms.json` | Ten room maps, two variants for each of the five rooms in Record RoomPlan | ROOM-ORDER, ROOM-MAPS, LEVEL-CURVE |
| `rooms/check.js` | Checks every map: size, closed edges, marker counts, spawn distance, reachability | ROOM-MAPS |
| `mockups/` | Four screen mockups in Style ServerRoom, drawn from the room maps; only the `-flat` ones match the 2D game | LOOK, FLAT-VIEW, WALL-CUTAWAY, HUD, ROOM-NAMES, SOUND-TOGGLE, CONTROLS-LEGEND |
| `hoersaal-demo/` | The lecture hall demo: scene, start state and enemy examples for Development and Quality Control | Hörsaal-Demo SceneHandoff, GRUNT-CHASE, DRONE-DISTANCE, DRONE-SIGHT |
| `assets-preview/` | Offline preview of the planned textures (voxel models drawn as 2D sprites), with a PNG export for `client/assets/manifest.json`; see its README | LOOK, FLAT-VIEW, ALLY-LOOK, LOG-OUT, THREAT-RED |
| `logo/banner.png` | The logo as a 1280 × 400 banner (rendered at 2×) with the premise, for the project README | LOGO |
| `logo/screens/` | Screenshots of the loading screen, the start screen with its two choices and the logo as an image, at 1440 × 900 and 390 × 844 (work package G1) | LOGO, LOADING, View StartScreen, `tenure.rotation_4` LANDING |
| `../client/assets/logo/` | The logo (`logo.svg`) and the mark alone (`mark.svg`, also the browser icon), as the game serves them | LOGO, Style ServerRoom Mark |
| `../docs/look/server-room-practice-range.jpg` | Photo of the prototype shown in class; the reference for colours and page layout | Knowledge LookReference |

## Room maps

Each entry in `rooms.json` has `room` (1–5), `variant` (`a`, `b`), `idea` (what the layout is for) and `tiles`, one string per row. One character is one tile:

| Char | Tile | Char | Tile |
| --- | --- | --- | --- |
| `#` | wall | `A` | Ally start |
| `.` | floor | `g` | enemy spawn |
| `c` | cover (seats, shelves, racks) | `T` | weapon chest (rooms 2 and 3) |
| `E` | entrance | `K` | coffee machine (room 1) |
| `X` | exit | `S` | Server (room 5, 2 × 2 tiles) |
| `P` | player start (room 1) | | |

Markers stand on floor. `#`, `.` and `c` match the generator's wall, floor and cover tiles in `shared/levelGenerator.js`. The mockups draw a `#` inside the room, like a library shelf, as a full-height block.

```sh
node design/rooms/check.js     # prints "10 room maps ok" or the first broken rule
```

Change a map, then run the check. Budgets in `check.js` mirror `threatBudget` in Record RoomPlan (room 5 counts the two Server drones instead of 0), so change both together.

## Screen mockups

The mockups show what the game screen should look like. They are not the game. **The game is 2D only** (FLAT-VIEW): 32 × 32 squares seen from above, back wall face-on, rows drawn top to bottom, with a 2.5D look of short front faces. The `-flat` mockups show that view. The isometric ones (64 × 32 diamonds) are from before the decision for 2D and no longer a target. All use the colours and type of Style ServerRoom.

| File (old isometric / 2D) | Room | Shows |
| --- | --- | --- |
| `fight.png` / `fight-flat.png` | Lecture hall (2a) | A normal fight: HUD, three Allies, Chatbots and drones, shots, the chest |
| `tell.png` / `tell-flat.png` | Library (3a) | A tell: two colleagues glitch at once (FALSE-TELL), the held weapon is jammed, the repair minigame, Accuse with Shift; shelves in front of figures turn see-through (WALL-CUTAWAY) |
| `server.png` / `server-flat.png` | Server room (5a) | The finale: Server health, a ring of red shots, the two called drones, racks as cover |
| `outcome.png` / `outcome-flat.png` | Server room (5a) | The outcome screen of ROUND-OUTCOME with reason, round time, rooms cleared, the Impostor and the version (VERSION-PLACE) |

Open a mockup live by serving the repository root, then open `/design/mockups/mockup.html?scene=fight` (or `tell`, `server`, `outcome`); add `&view=flat` for the flat view:

```sh
python3 -m http.server 8000      # then http://localhost:8000/design/mockups/mockup.html?scene=tell&view=flat
uv run --with playwright python design/mockups/render.py . design/mockups   # rewrites all eight PNGs
```

The fonts (Barlow Condensed 800 for the title, VT323 for pixel labels) load from Google Fonts. Figures and props are simple placeholder pixel shapes; final sprites are still to be made.

Numbers in the mockups are made up to fill the screen and are not tuning values: health 82/64/58/41, Ally health, clocks 8:12/6:05/2:31/3:20, Server 640/1500, round time 6:40, "Ally 2, exposed in the library", version `0.1.0+d4e4fd4`. The real values are the rows of the gameplay Records.

## Look in one paragraph

Dark charcoal page, slate-teal rooms, warm orange and cream people (player and Allies), cyan and teal machines (enemies and the Server), amber for the logo, room names, chests, exits and the countdown, and red only for threats: enemy shots, the Server's rings, the back-shot aim line, sabotage warnings and a jammed weapon. The title is a heavy condensed sans; every other label is a pixel monospace; controls appear as key caps. Exact colours are in `mockups/mockup.html` until Development writes them into the client.
