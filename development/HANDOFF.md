# Development handoff: rotation 3 → rotation 4

Written by **Development** at the end of rotation 3 (2 Dec 2026). It follows the format of `design/HANDOFF.md` and `verification/HANDOFF.md`: the state, what changed in the model, an example of the expected outcome, and the open decisions with the role that can make them (AGENTS.md "Working across roles and branches", rule 8). Roles are named, not groups.

- **Where the work is.** The task list is [`docs/tasks/README.md`](../docs/tasks/README.md): one file per task with its acceptance criterion and its own hand-over block (commit, check, open decisions). Start there.
- **What must hold** is in the intents under `aim/`; this page lists the addresses the realization touches.

## Status of `main`

`main` at `f89e0224c97d` (merge of PR #18). The Build image workflow ran green on this commit: tests, build, container smoke test, push to `ghcr.io/nemicko/the-art-of-tenure:f89e0224c97d`. `npm test` runs 188 tests in Node 24: 187 pass, 0 fail, 1 is an open finding marked `todo` (D4, below).

**Not delivered.** The Deploy release workflow has never run. When this page was written the shared URL did not answer (HTTP connection failed); earlier in the session it served the placeholder `bootstrap-1`. No repository variable or secret that the workflow needs was visible (`gh api …/actions/variables` returned none).

| Task | What | Status |
| --- | --- | --- |
| T01 | Texture pipeline: `client/assets/`, manifest, loader with fallback | done |
| T02 | Rooms 1 to 5 from the seed | done |
| T03 | Round outcome, time limit, outcome screen | done |
| T04 | Three Allies | done |
| T05 | Hidden Impostor, tells, false tells, sabotage pace | done |
| T06 | Weapon jam and its repair (minigame, wait, mash) | done |
| T07 | Exit lock, back shot, closed exit before the Server room | done |
| T08 | Accuse with Shift, wrong accusation, cancel a tell | done |
| T09 | Server room: rings, drones at half health, win | done |
| T10 | Aliases with keys, result submission with checks, leaderboard | done |
| T11 | Test mode (`TENURE_TEST_MODE=1`) | done |
| T12 | Tell sounds | done |
| T13 | Isometric view | done, then superseded by T16 |
| T14 | Quality Control's enemy AI inside the simulation | done |
| T15 | All player-facing text in English | done |
| T16 | 2D only: isometric view and view switch removed | done |
| T17 | BODY, SIGHT, SHOT-FLIGHT, PICKUP, GRUNT-CHASE, DRONE-SIGHT in the simulation; worked examples of `SCENE.md` as tests | done, D4 is an open finding |
| T18 | Textures in the renderer: shots, states, cover per room, log-out | done; strips from Game Design pending |
| T19 | Windows line endings in the tuning test | done |
| T20 | Online rounds: lobby, roles, authoritative server, results, reconnect | done (T20a to T20d) |
| T21 to T23 | Terminals, scanner and airlock vote, director and items | **blocked**: no requirements yet |

## Changed AIM addresses

The realization now binds to these requirements. "Check" names the test that fails if the behaviour breaks.

| AIM address | Realized in | Check |
| --- | --- | --- |
| `tenure#Requirements[SHARED-RULES]`, `[RANDOM-FROM-SEED]` | `shared/sim.js` (fixed steps of 1/60 s, every random choice from the seed), `shared/tuning.js` | `test/sim.test.js`, `test/tuning.test.js` (values equal the rows of the gameplay intent) |
| `tenure#Requirements[ACTOR-CONTROL]` | Controllers `(view, id) => input`: `shared/controllers.js`, `shared/allyControllers.js`, `shared/enemyControllers.js` | `test/sim.test.js`, `test/lobby.test.js` |
| `tenure#Requirements[RESULT-OWNER]`, `[ALIAS-KEY]`, `[STORE-LOCAL]` | `server/app.js`, `server/db.js` (numbered migrations), `shared/resultRules.js`, `server/auth.js` | `test/results.test.js` |
| `tenure#Requirements[TEST-MODE]` | `TENURE_TEST_MODE` in `server/index.js`, `/api/config`, `startSabotage` and `state.sabotageLog` in the simulation, test panel in the client | `test/testMode.test.js` |
| `tenure.gameplay` ROOM-ORDER, ROOM-MAPS, ROOM-LOCK, ARRIVAL | `createRound`, `enterRoom` | `test/sim.test.js` |
| `tenure.gameplay` BODY, SIGHT, SHOT-FLIGHT, PICKUP | `moveBody`, `moveShots`, `pickUp` in `shared/sim.js`; chest as cover in `shared/room.js` and `shared/enemyAI.js` | `test/scene.test.js` (W1, G1, G2) |
| `tenure.gameplay` GRUNT-CHASE, DRONE-DISTANCE, DRONE-SIGHT | Quality Control's `shared/enemyAI.js` behind `shared/enemyControllers.js`; contact, attack interval and the drone's aim in `actEnemy` | `test/scene.test.js` (G1, D1, D2, D3), `test/enemyAI.test.js` |
| `tenure.gameplay` ALLIES, IMPOSTOR-ONE, IMPOSTOR-SABOTAGE, FALSE-TELL, SABOTAGE-PACE, FRIENDLY-RISK | `impostorStep`, `startTell`, `eligibleSabotages`, `exitHeldByImpostor` | `test/sim.test.js` (T05, T07) |
| `tenure.gameplay` WEAPON-JAM, JAM-REPAIR, REPAIR-TRADEOFF, JAM-NO-SWAP | `repairStep`, `EFFECTS['weapon-jam']` | `test/sim.test.js` (T06) |
| `tenure.gameplay` TARGETS, ACCUSE-UNLOCK, IMPOSTOR-EXPOSE | `hitAlly`, `cancelTell`, `exposeImpostor` | `test/sim.test.js` (T08) |
| `tenure.gameplay` SERVER-LAST | `actServer`, `hitServer` | `test/sim.test.js` (T09) |
| `tenure.gameplay` ROUND-OUTCOME, ROUND-TIME | `finish`, `roundTime`, `timeLeft`; outcome screen in `client/src/round.js` | `test/sim.test.js` (T03) |
| `tenure.gameplay` FLAT-VIEW, ALLY-LOOK, LOG-OUT, LOOK, HUD, CONTROLS-LEGEND, SOUND-TOGGLE, TELL-SOUND | `client/src/roundRenderer.js`, `client/src/round.js`, `client/src/sounds.js`, `client/assets/` | `test/clientHtml.test.js`, `test/assets.test.js`, `test/sounds.test.js`, `test/english.test.js`; looked at in Chrome |
| `tenure.results` RegisterAlias, SubmitResult, Leaderboard, RESULT-RANK, SUBMIT-ONCE | `POST /api/aliases`, `POST /api/results`, `GET /api/leaderboard` | `test/results.test.js` |
| `tenure.online` REMOTE-CONTROLLER, SERVER-AUTHORITY, SAME-RULES, SINGLE-STAYS, ONLINE-RESULT, VISIBLE-STATE | `server/session.js`, `server/lobby.js`, `server/net.js`, `shared/protocol.js`, `client/src/net.js`, `client/src/lobby.js` | `test/lobby.test.js`, `test/net.test.js` |
| `tenure.online` ONLINE-STORE | **not realized**: results go to SQLite, not PostgreSQL (`DATABASE_URL`) | none |

Intents edited in this pull request: `tenure.results` (bindings now point at the realization) and `tenure.hoersaal_demo.development` (one view, controller contract, bindings). Nothing else in `aim/` was changed by Development.

## Example of the expected outcome

**One player, whole round.** `docker run -p 8080:8080 ghcr.io/nemicko/the-art-of-tenure:f89e0224c97d`, open `http://localhost:8080/?run=1`, enter an alias. Rooms 1 to 5 follow in order, the Allies follow you, a tell (two Allies glitch) comes after about 20 s from room 2, and a jammed weapon shows the repair bar with keys 1, 2, 3. Destroying the Server wins; the screen then shows the reason, the round time and the rooms cleared, and the result is on the leaderboard (`GET /api/leaderboard`).

**Lecture hall scene.** `http://localhost:8080/?demo=1` starts the scene of `design/hoersaal-demo/scene.json`: player on (1, 7), chest on (18, 2), 3 grunts and 2 drones, no Allies. The worked examples hold as tests: G1 a grunt 10 tiles away touches after 3.07 s and the player has 65 health at 10 s; D1 a drone 5 tiles away fires at 0.5, 2.0, 3.5 s and the player has 64 health at 10 s.

**Online.** Two browsers: the first clicks "Play online" then "Create a new round" and passes on the 4-letter code; the second clicks "Play online", enters the code, takes "Colleague 1" and starts moving it; the first clicks "Start the round". Each sees the same room; only the controller of the Impostor is told who it is, the others learn it when the round ends. Closing a tab for less than 30 s and logging in again returns the role.

**Test mode.** `TENURE_TEST_MODE=1 npm start`: a panel offers seed, Impostor, start room and the three sabotages, and a log with the round time of every tell, effect and end. No result is stored.

## Open decisions

### Quality Control

- **D4 is an open finding.** With Quality Control's drone controller the drone of example D4 (`design/hoersaal-demo/SCENE.md`) reaches the cover edge at (12, 3) nearer than 4 tiles, where "retreat only where sight stays" and "approach without sight" alternate every few steps. Sight never lasts the 0.5 s of the aim, so it never fires. The retreat probe (0.5 tiles in `shared/enemyAI.js`) is tuned by Quality Control's own tests for exactly this edge, so Development did not change it. `test/scene.test.js` runs the example as a `todo`. Agree the behaviour with Game Design, then change the controller or the example.
- **A change in your file.** `shared/enemyAI.js` `blocksSight` now includes the chest `T` (SIGHT, PICKUP), and two tests in `test/enemyAI.test.js` that encoded the old rule were adjusted. Please confirm.
- The slide-bot has no controller of its own; it chases like a grunt (`shared/enemyControllers.js`).

### Game Design

- **Missing values** (AGENTS.md: a missing value is a question, never an invention): speed and range of the Server's ring shots, speed of Ally shots, size of slide-bot and Server. Development used proposals (`SERVER_SHOT_SPEED` 9, `SERVER_SHOT_RANGE` 14, Ally shots like the player's) and named them in `docs/tasks/T09.md` and `T17.md`.
- **Keys of the repair ways** (1, 2, 3, Space), the default way (waiting) and the pause of the minigame after a miss are built but not stated in JAM-REPAIR and CONTROLS-LEGEND.
- **Whether a player sees that a figure has a human Controller** (open in `tenure.online`).
- **Terminals, scanner, airlock vote, director, items** (T21 to T23): the rules exist only in the idea pool `Anforderungen`. The room maps have no terminal tile. Write the requirements, then Development builds.
- **Strips and cover looks** (`*-walk`, `*-shoot`, `*-logout`, `cover-1` to `cover-5`): the manifest lists the keys without files, and the renderer uses each one as soon as `file` is set.

### Architect

- **Controller contract.** `docs/work-packages/hoersaal-demo/controller-contract.md` is Development's proposal. It now also holds `repairWay`, `repairPress` and `accuse`; the drone's aim time runs inside the simulation. Confirm it and move it into `ACTOR-CONTROL`.
- **Root intent and AGENTS.md** still name ISO-VIEW and VIEW-SWITCH (tasks A1 to A3 in `design/HANDOFF.md`).
- **How test mode loads `scene.json`**, and whether coordinates are tile centres. Development loads it in the lecture hall demo through `shared/scene.js`.
- **Database.** `ONLINE-STORE` asks for PostgreSQL. Results are stored in SQLite until the Architect and Deployment settle `DATABASE_URL`.
- **Online state.** The server sends the whole view in every message (about 20 per second). That is fine for a few players; measure before 10.

### Deployment

- **Deploy release has never run.** It needs the variables `TENURE_HOST`, `DEPLOY_SSH_TARGET`, `DEPLOY_KNOWN_HOSTS`, the secret `DEPLOY_SSH_KEY` and a link to Quality Control's passed round check. None of them was visible in the repository settings.
- **Test mode must stay off at the shared URL.** `deploy/server/compose.yml` does not set `TENURE_TEST_MODE`; keep it that way.
- **WebSockets** go through Caddy 2 without a setting; that is expected, not tested on the shared server.
- The image now needs the folder `design/rooms/` (the Dockerfile copies it) and the dependency `ws`.

## Next work for Development

1. Merge the answers above; fetch `origin/main` first (AGENTS.md rule 1).
2. T21 to T23 when Game Design has written their requirements.
3. Replace `/api/players` (the scaffold's name input, still tested) and the level viewer once nobody needs them.
4. Measure the online state size and send changes only if needed.
