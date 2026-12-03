# Asset preview

An overview of the planned textures for The Art of Tenure. Open `index.html` by double-click; no server is needed. Every page works offline.

| Page | Shows |
| --- | --- |
| `index.html` | Concept, palette, scale demo, links |
| `characters.html` | Player, Ally 1–3, glitch tell, exposure, log-out, portraits |
| `enemies.html` | Grunt (auto-grader), drone (chatbot drone), slide-bot, Server, spawn effect |
| `weapons.html` | Red pen, chalk shotgun, citation gun, shots, muzzle flash, hit effects, fire-rate demos |
| `environment.html` | Tiles, walls, doors, cover per room, props, lecture hall 2a composed |
| `ui.html` | HUD, warnings, repair minigame, event feed, controls legend |
| `screens.html` | Start, lecture hall fight, tell, final room, outcome, leaderboard |
| `scale-study.html` | Options A–D for the size at game scale |
| `export.html` | PNG strips per key of `client/assets/manifest.json`, ready to copy into `client/assets/textures/` |

The models are small voxel models (`data/*.js`) drawn by `kit.js` into 2D top-down sprites with a 2.5D look. `CONCEPT.md` is the art direction, `CONTRACT.md` the format, `FEEDBACK.md` the log of team decisions while building.

**Status (2 Dec 2026):** the figures fill their texture frames and the 19 textures are exported into the game (`client/assets/textures/`, `client/assets/manifest.json`). To update them, edit a model in `data/*.js` and run `node design/assets-preview/export-textures.mjs` (Chrome or Edge, or `CHROME=<path>`), then `npm test`. Open tasks (animation strips per state, cover per room, English text on some pages) are in `design/HANDOFF.md`, "Textures: exact integration tasks".

The rules in `aim/tenure/gameplay/tenure.gameplay.aim` win over anything shown here.

**Update (3 Dec 2026, branch `assets/strips`):** X5 and X7 are done. 30 new strips are exported: `*-walk`, `*-shoot`, `*-logout` for player, Allies 1 to 3, grunt, drone and slide-bot (enemy `-shoot` = attack, `-logout` = destroyed, drone `-walk` = move), `ally-N-tell`, `cover-1` to `cover-5` and `coffee-machine`. Known cut: kitchen counter, shelf, dean's desk, rack and coffee machine lose 7 to 12 px at the top, because a cover frame is one tile. Not used by the renderer yet: `ally-N-tell` and `coffee-machine` (Development, T18 and `client/src/props.js`).

Also exported and drawn by the renderer (same branch): `sign-1` to `sign-5` (room signs, 160 × 32), `chest-empty`, `server-damaged` (Server at or below half health), and the `ally-N-tell` strips while an Ally glitches. `coffee-machine` is drawn on the K tile of room 1 as a static prop. Models without a key yet: held weapons, `flash-*`, `impact-*`, `*-spawn`, `*-hit`, `ally-N-jam`, `ally-N-expose`, `chest-open`, `door-*-opening`.

Exported and drawn (same branch): `*-hit` and `*-spawn` strips, `fx-flash-*` (muzzle flashes), `fx-impact-wall|enemy|person`, `chest-open`, `door-exit-opening`, `weapon-*` icons (chalk-shotgun, citation-gun, beer-bottle) for the chest wheel, and `health-pack` (a cup of coffee with a plus, drawn by hand in Python, no voxel model yet). Still without a key: held weapons, `ally-N-jam`, `impact-wall-chalk|ink|card`, `shot-back`, `shot-ally`.

Also drawn now: the held weapon in the player's hand (`weapon-*` icons, turned towards the aim), `shot-ally`, `fx-shot-back` (on a back shot) and impact variants by weapon (`fx-impact-wall-ink|chalk|card`; player shots carry their weapon for this, no rule reads it). Still without a key: `ally-N-jam`, because the sabotage ally-jam is not in the first playable version and the simulation does not have it.

Cat (pet): `make-cat.py` draws `cat-idle` and `cat-walk` into the game (python3, Pillow). The cat runs behind the player in the view only (proposed PET-CAT, no state, no body, no target).
