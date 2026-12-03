<h1 align="center"><img src="design/logo/banner.png" alt="The Art of Tenure" width="100%"></h1>

<p align="center"><b>A satirical top-down browser shooter.</b> A faculty member fights through campus to shut down the AI server that is replacing the faculty – while one of the colleagues at their side secretly works for it.</p>

<p align="center">
  <a href="https://the-art-of-tenure-druw3.ondigitalocean.app/"><b>▶ Play in the browser</b></a> ·
  <a href="#running-the-scaffold">Run locally</a> ·
  <a href="aim/tenure/gameplay/tenure.gameplay.aim">Game rules</a> ·
  <a href="aim/tenure/rotation_4/tenure.rotation_4.aim">Work of rotation 4</a> ·
  <a href="AGENTS.md">How we work</a>
</p>

## Domain

https://the-art-of-tenure-druw3.ondigitalocean.app/

## Current rotation

**Rotation 4.** Who does what, how it is checked and when it is done: [`tenure.rotation_4`](aim/tenure/rotation_4/tenure.rotation_4.aim). The earlier round, the [Hörsaal demo](aim/tenure/hoersaal_demo/tenure.hoersaal_demo.aim), is finished; its [role index](docs/work-packages/hoersaal-demo/README.md) stays for reference. When a new rotation starts, Management changes this section to its intent (`tenure.rotation_4` CloseRotation step 4), and `AGENTS.md` rule 10 follows the link.

**Oversight runs by itself.** The workflow [Rotation check](.github/workflows/rotation-check.yml) checks the records of the rotation on every pull request and writes the issue "Management overview" (label `management`) twice a day: what to request, receive and unblock, and which pull requests are open. Check by hand with `node scripts/rotation-status.js --check`. Name branches `<role>/<package id>-<short name>`.

**New team or new role? Start here.**

1. Fetch and merge `origin/main`, then read `AGENTS.md`.
2. Find your role in the table and read the page in its last column.
3. Read the open GitHub issues of your role: `gh issue list --state open --label <role label>` with `development-assets`, `development-online`, `quality-control`, `deployment`, `management` or `game-design`, and the issue "Management overview", which lists them per role (`tenure.rotation_4` ISSUES-FOR-ROLE).
4. Run [`tenure.rotation_4#Process:TakeOverRole`](aim/tenure/rotation_4/tenure.rotation_4.aim). It ends in `RoleSwitch`, which tells you what to ask for, what to hand over and what to wait for.

| Role | Work packages | Read first |
| --- | --- | --- |
| Development · Assets | A1 to A4, B2, U1, U2 | [`design/HANDOFF.md`](design/HANDOFF.md) (Textures), [`client/assets/README.md`](client/assets/README.md) |
| Development · Online | O1 to O7, L1, S1, B1, V1, R1 | [`development/HANDOFF.md`](development/HANDOFF.md), [`docs/tasks/T20.md`](docs/tasks/T20.md) |
| Quality Control | Q1 to Q9 | [`verification/HANDOFF.md`](verification/HANDOFF.md) (its status table dates from `66afce094275`; Q1 updates it) |
| Deployment | E1 to E4 | [`deploy/README.md`](deploy/README.md), section Deployment of [`development/HANDOFF.md`](development/HANDOFF.md) |
| Game Design (proposed) | G1 to G4 | [`design/README.md`](design/README.md), View StartScreen of [`tenure.gameplay`](aim/tenure/gameplay/tenure.gameplay.aim) |
| Management | M1 to M3, Record Decision | [`tenure.rotation_4`](aim/tenure/rotation_4/tenure.rotation_4.aim) itself |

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
| `client/` | Browser client: name input, seed input, isometric canvas view |
| `scripts/generate-level.js` | Writes a level for a seed as JSON and/or XML |
| `test/` | `node:test` tests for the generator and the API |

API: `POST /api/players {name}`, `GET /api/players/:id`, `POST /api/levels {seed?}`, `GET /api/levels`, `GET /api/levels/:seed?format=json|xml[&download=1]`, `GET /api/health`.

The same seed always gives the same level for a given `generatorVersion`. Bump `GENERATOR_VERSION` in `shared/levelGenerator.js` whenever a change alters the output for existing seeds. Gameplay is not implemented yet: the client only shows the level with human (blue) and AI (red) spawn markers.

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

## Quality gates and open work for rotation 3

Quality Control reviewed `main` at `66afce094275`: the verdict is **Failed** (expected for the scaffold). The gates are in [`tenure.verification`](aim/tenure/verification/tenure.verification.aim) (Record `QualityGate`). The to-do list per role (Game Design, Architect, Development, Deployment, Quality Control) is in [`verification/HANDOFF.md`](verification/HANDOFF.md).

## Game Design handoff

The handoff for the next Game Design team is [`design/HANDOFF.md`](design/HANDOFF.md): what is decided, the work in order and the open questions. The notes below are rotation 2's handoff to the other roles.

The first playable version is single-player and follows `tenure.gameplay`. The document `Anforderungen` is the idea pool for a later multiplayer version. Numbers are starting values for playtests.

Example round: the player clears the kitchen. In the lecture hall their weapon jams while two Allies glitch. In the library only one of the two glitches again before a back-shot. The player holds Shift, destroys that Ally and exposes the Impostor. They destroy the Server at 6:40 and see the win.

Look and screen: `tenure.gameplay` LOOK, ISO-VIEW, FLAT-VIEW, VIEW-SWITCH, WALL-CUTAWAY, ROOM-NAMES, HUD, SOUND-TOGGLE, CONTROLS-LEGEND, THREAT-RED and TELL-SOUND, Style ServerRoom, View GameScreen and Knowledge LookReference with the reference photo `docs/look/server-room-practice-range.jpg` for colours and page layout. The scaffold's isometric 2.5D view is the default, and a switch on the page offers a flat 2D view as well. Mockups of four screens in both views are in `design/mockups/`, and `design/README.md` explains the design folder. `AGENTS.md` sends every agent there before it draws. JAM-NO-SWAP closes a gap: without it, switching to the second weapon would skip every weapon jam.

Open decisions:

- **Architect:** confirm that a round can also be lost by the time limit. "Top-down" in the root covers both views: the scaffold's isometric 2.5D view (ISO-VIEW, default) and a flat 2D view (FLAT-VIEW) on one switch (VIEW-SWITCH). Consider moving Style ServerRoom to the root so the leaderboard wears it too.
- **Development:** Round time includes penalties. Record the loss reason in the result. The level generator currently places up to 10 unordered rooms; the game needs the five of Record RoomPlan with the maps in `design/rooms/rooms.json` (two variants each, same wall, floor and cover tiles as the generator). `node design/rooms/check.js` checks the maps. Markers such as `E`, `g` and `P` stand on floor. Both renderers exist (`client/src/isoRenderer.js`, 64 × 32 diamonds, and `client/src/flatRenderer.js`, 32 × 32 squares) on the Isometrisch / Flach 2D switch; restyle both to Style ServerRoom (warm faculty, cyan machines instead of blue and red) and add WALL-CUTAWAY. The mockups in `design/mockups/` show both targets.
- **Quality Control:** SABOTAGE-CASE should cover only rows with firstPlayable true for now. IMPOSTOR-CASE should say that destroying an Ally has consequences, not every Hit. Add time-limit cases.
- **Deployment:** VERSION-PLACE answers where players see the version.

## Architect handoff (rotation 3)

All roles work at the same time, and pull requests are merged many times a day. Agents of every role: read [`AGENTS.md`](AGENTS.md) "Working across roles and branches" first, fetch and merge `origin/main` often, and treat the requirements of the root intent `tenure` as the baseline. Better solutions are welcome as pull requests against `tenure` (rule 2). Codex and Gemini reviewed this work independently; their findings are either built in or listed below for the owning role.

**Branches contained.** `architect/rotation-3` is based on the newest `main` (PR #3 and PR #4 merged) and merges PR #6 (`game-design/first-playable-to-main`, which contains `game-design/first-playable` and PR #5) and `deployment/pipeline`. Merging it merges all of them; merging PR #6 and `deployment/pipeline` first also works. Conflicts resolved during the merges, to be confirmed by their owners: README and `AGENTS.md` (both sides kept; **Game Design**, **Quality Control**), LOOK and the AGENTS look rule (PR #6 wording plus the note that Style ServerRoom is in the root; **Game Design**) and `.github/workflows/build.yml`, where the version of `deployment/pipeline` replaces the test step of PR #4 because it contains it (**Deployment**).

**Changed AIM addresses.**

- `tenure` (owner now the role `Architect`): summary names both views, ISO-VIEW (default) and FLAT-VIEW; SHARED-RULES says a view only draws the simulation state, which is what VIEW-SWITCH needs; new shared terms Actor, Controller, Seed, Alias, Result, Version identifier, Test mode; FRESH-ROUNDS reworded (fresh draws instead of guaranteed differences); new requirements ROUND-IN-BROWSER, SHARED-RULES, ACTOR-CONTROL, RANDOM-FROM-SEED, RESULT-OWNER, ALIAS-KEY, STORE-LOCAL, LEVEL-FROM-SEED, TEST-MODE. Style ServerRoom moved here unchanged from `tenure.gameplay`, as Game Design suggested, so that it applies to every screen, the leaderboard included (AIM §4.9).
- `tenure.gameplay`: only LOOK now names the moved Style. No other change by the Architect.
- `tenure.results`: RESULT-CONTENT extended, new IMPOSTOR-END, RESULT-PLAUSIBLE, SUBMIT-ONCE, full RESULT-RANK, Record Player, Record Result, Operation RegisterAlias, Operation SubmitResult, View Leaderboard. Proposed for Development, who owns this intent, to confirm or change.
- `tenure.online` (new, draft): REMOTE-CONTROLLER, SERVER-AUTHORITY, SAME-RULES, SINGLE-STAYS, ONLINE-RESULT, VISIBLE-STATE, ONLINE-STORE (PostgreSQL). Stated now so that the first version stays open for it; it is built later.

**Settled.** A single-player round runs in the browser on a deterministic simulation with fixed steps. The game server keeps Aliases and Results in its SQLite database on the data volume, with additive migrations, and checks a submitted Result for plausibility without replaying it. An Alias is protected by a secret key kept by the browser. Levels are not stored. Test mode is a start setting of the game server. Losing by the time limit is confirmed (`tenure.gameplay` ROUND-OUTCOME). "Top-down" covers both views of PR #6: the isometric 2.5D view (ISO-VIEW, default) and the flat 2D view (FLAT-VIEW) on one switch. Security is kept simple on purpose; the game is not mission-critical. PostgreSQL is deferred to the online version (`tenure.online` ONLINE-STORE) by decision of the team, after a reviewer showed its cost for tests, CI and the smoke test; the team's existing PostgreSQL is reached through `DATABASE_URL` then.

**Example.** A player registers the Alias `Prof. Byte`; the browser keeps the returned key. They play seed `k7f2q`, destroy one genuine Ally, expose the Impostor and win in 6:40 (400 s including the 60 s penalty). The browser submits the Result with a fresh result id and the key; the server checks it, stores it and the leaderboard lists it before every loss. With test mode switched on, Quality Control starts seed `k7f2q` with the second Ally as Impostor, starts `back-shot` on demand and reads its tell, effect and end from the log.

**Open work per role.**

- **Development:** Keep `node:sqlite` and add numbered, additive migrations for Aliases with key hash and Results (STORE-LOCAL); keeping the store behind one small interface makes the later move to PostgreSQL (`tenure.online` ONLINE-STORE) cheap. Stop storing levels; `/api/levels` no longer persists. Build RegisterAlias, SubmitResult and the leaderboard with the alias key. Build the round as a headless simulation with fixed steps in `shared/` (a proposal; SHARED-RULES requires only the properties), with every Actor driven by its Controller, and load `design/rooms/rooms.json` in a way the browser and the server can both use (the browser imports `shared/` without a bundler; the `Dockerfile` does not copy `design/` yet). Build test mode, switched on by `TENURE_TEST_MODE=1` at start. Both views map pointer aim back to tile coordinates (SHARED-RULES); `client/src/props.js` draws only in the isometric projection so far and stays cosmetic, outside `shared/`. Bundle the fonts of Style ServerRoom locally or give CSS fallbacks, so that the game runs without external requests. Confirm or change the proposed content of `tenure.results`, including the order of losses (a reviewer asks whether longer survival should rank higher).
- **Deployment:** Keep the `game-data` volume: it holds Aliases and Results now (RESULTS-KEPT). Keep test mode off at the shared URL. Replace the persisted-level check in `deploy/smoke-test.sh` with an Alias and Result retention check, because levels are no longer stored. For the later online version, note where the team's PostgreSQL is reached (`DATABASE_URL`, injected at runtime, never built in). Match the passed Evidence's image digest to the digest delivered (`tenure.release` DeliverRelease step 2, SAME-BUILD). Normalize `owner:` to the role name. Confirm the `build.yml` merge resolution. Security review of `build.yml`: it grants `packages: write` also to pull-request runs and reuses an existing image tag without checking where it came from; grant write only to the push job on `main` and accept an existing tag only with the expected revision label (SAME-BUILD).
- **Quality Control:** Point gate `test-mode` to `tenure` TEST-MODE and drop the second definition of Test mode in the summary of `tenure.verification`. Gate `fresh-rounds` follows the reworded FRESH-ROUNDS. RESULT-CASE: the leaderboard shows every field except the id. Align IMPOSTOR-CASE (only destroying an Ally has consequences), SABOTAGE-CASE (firstPlayable rows), `weapons` (chests, no drops) and `allies` (three Allies) with `tenure.gameplay`; `one-game` no longer compares with the idea pool `Anforderungen`. Add cases for RegisterAlias, SUBMIT-ONCE, RESULT-PLAUSIBLE, the time-limit loss, ROUND-IN-BROWSER (round continues offline) and test mode off by default.
- **Game Design:** FRIENDLY-RISK after the Impostor is destroyed or the round is lost early; FALSE-TELL when no genuine Ally is left; WEAPON-JAM still names `ally-jam`, which is not in the first playable version; KITCHEN-PROPS and the coffee machine react to "Hits" that HIT-RULE excludes; the loss reason when one accusation reaches zero health and the time limit together; View GameScreen covers only the play screen, so start, outcome and leaderboard screens need their own Layout or the Style's; ISO-VIEW needs the scale rule when zoom-to-fit and whole-pixel scaling disagree; SERVER-LAST "always visible" means in the final room. In an online round, does a player see that an enemy or Ally has a human Controller, only at the end, or never (`tenure.online`)? Normalize `owner:` to the role name.

## Development handoff (rotation 3)

The handoff for the next Development team is [`development/HANDOFF.md`](development/HANDOFF.md): the state of `main`, the realized AIM addresses with their checks, an example of the expected outcome and the open decisions per role. The task list with one file per task is [`docs/tasks/README.md`](docs/tasks/README.md).
