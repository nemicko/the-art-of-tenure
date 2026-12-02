# The Art of Tenure

## Running the scaffold

Technical scaffold by **Group 4 · Development**. Level layout, spawns and cover are placeholders until Game Design defines them; the stack and data storage are a proposal for the Architect group.

Requires Node.js 22.5 or newer (uses the built-in `node:sqlite`, no native build step).

```sh
npm install
npm start          # http://localhost:3000  (PORT and DB_PATH can be set as env vars)
npm run dev        # same, restarts on file changes
npm test
npm run level -- demo both levels   # seed, json|xml|both, output dir
```

| Path | Content |
| --- | --- |
| `shared/` | Code used by browser, server and CLI: seeded RNG, level generator, JSON/XML export, player name rules |
| `server/` | Express API and SQLite database (`players`, `levels`) |
| `client/` | Browser client: name input, seed input, 2D top-down canvas view |
| `scripts/generate-level.js` | Writes a level for a seed as JSON and/or XML |
| `test/` | `node:test` tests for the generator and the API |

API: `POST /api/players {name}`, `GET /api/players/:id`, `POST /api/levels {seed?}`, `GET /api/levels`, `GET /api/levels/:seed?format=json|xml[&download=1]`, `GET /api/health`.

The same seed always gives the same level for a given `generatorVersion`. Bump `GENERATOR_VERSION` in `shared/levelGenerator.js` whenever a change alters the output for existing seeds. The view is a plain 2D top-down view in a retro pixel-art look: the picture is drawn small (1 tile = 16 art pixels, PICO-8 colour palette, 4-direction sprites with a walk animation, dithered shading) and scaled up without smoothing, with CRT scanlines on top. The mouse wheel changes the pixel size (2×, 3×, 4×). For the game rules a tile is still 32 px. Levels are 36×36 tiles with up to 7 rooms (generator version 2). The player is a developer (hoodie, headphones, laptop) with a name tag; it starts on the human spawn, looks where it walks and moves with WASD or the arrow keys at 160 px/s (`shared/movement.js`, `tenure.gameplay` MOVE-AIM-FIRE and Tuning `moveSpeedPxPerSec`). Walls, cover and enemies block movement and the player slides along them (`shared/enemies.js` gives every enemy a collision circle). The level is dark but not pitch black: wall lamps light the rooms (`shared/lamps.js`, 2–3 per room, they flicker), a faint glow surrounds the player and a flashlight cone shines in the facing direction. Walls stop the light (`shared/light.js`). The camera follows the player; the mouse wheel zooms. Aiming, shooting, enemies and rounds are not implemented yet; the AI spawns are small computers and server racks that wander around near their spawn (`shared/bots.js`, 1.4 tiles/s) and stay solid, but they do not attack yet.

## Phase 1 definitions

Start with the [root intent](aim/tenure/tenure.aim). The game premise is a satirical top-down browser shooter, inspired by Soul Knight: a faculty member fights through the university to destroy the AI server that replaces them, while one of their colleagues is a hidden AI impostor. The model starts in draft so the groups can define the rules and how the game will be built, checked and delivered.

| Group | Starting intent | First definition task |
| --- | --- | --- |
| 5 · Game Design | [Gameplay](aim/tenure/gameplay/tenure.gameplay.aim) | Describe a round from the player's point of view. What can the player aim at, what strategic decision do they make, and when does the round end? Agree on what counts as a hit. |
| 1 · Architect | [The Art of Tenure](aim/tenure/tenure.aim) | Agree on the first playable scope with Game Design. Define the shared terms and settle where round state and results are owned. Keep shared requirements in the root. |
| 4 · Development | [Round results](aim/tenure/results/tenure.results.aim) | Propose the result contract with Game Design and Architect. What is captured at the end of a round, what can be stored, and how should a result appear on the leaderboard? |
| 7 · Quality Control | [Release verification](aim/tenure/verification/tenure.verification.aim) | Pick an end-to-end success case and a failure case. State the expected observations and which AIM requirements the cases cover. Agree on the evidence Deployment will receive. |
| 3 · Deployment | [Release delivery](aim/tenure/release/tenure.release.aim) | Define how a checked version is identified and handed over. What must be visible at the shared browser URL, and how would the team confirm which version is running? |

The initial handoff order is **Game Design, Architect, Development, Quality Control, Deployment**. Start in parallel and use that order to share decisions and interfaces as they become clear.

Use AI to draft definitions in your starting intent. Review each proposed commitment as a group and label it so the next group can reference it. Leave open questions in the handoff and point to the group that can resolve them. Finish Phase 1 with a short handoff containing the changed AIM addresses, an example of the expected outcome and any open decision the next group needs.

## Open questions (Game Design to Architect and Development)

- The Impostor is modelled as a hidden Ally who sabotages and can be exposed by shooting. The AIM files did not describe it before, so Game Design should confirm or change this reading (`tenure.gameplay` IMPOSTOR-*).
- Number of rooms per round, weapon list, enemy types and the exact health values are not fixed.
- Does the Impostor change the final fight, or only the way there?
- Should the leaderboard use a score as well as the round time (`tenure.results` RESULT-RANK)?
- Sabotage and repair values are proposed in the gameplay Records Sabotage, RepairWay and Tuning. Game Design should playtest them. They are not yet balanced against weapon damage, which is not defined.
