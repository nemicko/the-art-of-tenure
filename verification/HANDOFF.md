# Quality Control handoff: rotation 2 → rotation 3

Written by **Quality Control** in rotation 2 (2026-12-02). This page is the to-do list for **every role** in rotation 3, so that the next merge can pass the quality gates.

- **What must hold** is in [`aim/tenure/verification/tenure.verification.aim`](../aim/tenure/verification/tenure.verification.aim): the requirements, the gate list (Record `QualityGate`) and the check processes. Gate ids below (`one-game`, `version-visible`, …) are the row keys there.
- **Who does what next, and the status today**, is on this page. Roles are named, not group numbers, because the groups rotate.
- **Agents:** read the section of your role, then the AIM addresses it names. Every item says when it counts as done.
- Quality Control writes no requirements into other roles' intents. Where an item asks a role to add a requirement, it is a proposal: the role decides the wording.

## Status of `main` at review time

Reviewed: `main` at `66afce094275`. The image was built locally from that commit with `APP_VERSION=66afce094275` and run with `--memory 192m --cap-drop ALL`, so the Candidate checks below ran against that image, not against the source. The shared URL `https://tenure.5-222-0-179.sslip.io/version.json` answered `{"version":"bootstrap-1",…}` on 2026-12-02 at 09:00 UTC.

| Gate | Stage | Responsible | Status | Seen |
| --- | --- | --- | --- | --- |
| `one-game` | Definition | Game Design | **Failed** | `tenure.gameplay` = one player with computer-controlled Allies, loss only at zero health; `Anforderungen` = 4–10 online players, 20-minute limit, terminals, votes |
| `stated-values` | Definition | Game Design | **Failed** | No weapon list or damage, no rooms per round, no enemy types beside the grunt; Tuning gives `moveSpeedPxPerSec` with "one tile is 32 pixels" without saying whether that is world or screen pixels (the view draws a tile as a 64 × 32 diamond) |
| `rules-consistent` | Definition | Game Design | **Failed** | FRIENDLY-RISK (≥ 2 sabotages before the final room, must) can collide with SABOTAGE-PACE (first after 20 s, 10 s gap, one at a time, must) when a player reaches the final room early |
| `result-contract` | Definition | Development | **Open** | RESULT-CONTENT and RESULT-RANK were proposed by Game Design in the results intent and not yet accepted by its owner; the order of losses and of equal times is not stated |
| `test-mode` | Definition | Architect | **Failed** | Not in the model |
| `unit-tests` | Build | Deployment | **Failed** (not blocking) | `build.yml` builds the image without running `npm test`; 12 tests exist and pass locally |
| `image-contract` | Build | Deployment | **Passed** | Port 8080, user `node`, `/version.json` = `{"version":"66afce094275","revision":"66afce0942…"}`, data only in `/data`, 23 MiB of 192 MiB |
| `version-visible` | Candidate | Development | **Failed** | The game shows no version; `/api/health` says `0.1.0`; `server/index.js` reads `package.json` and ignores `TENURE_VERSION` |
| `name-entry` | Candidate | Development | **Partial** | In the image: alias `QC Test` accepted (201) and kept; `x`, 25 characters, `<b>hi</b>`, empty and `null` refused with a message (400). No round can be played under it yet |
| `controls`, `room-flow`, `weapons`, `allies`, `win-case`, `loss-case`, `impostor-case`, `jam-case`, `result-case`, `fresh-rounds` | Candidate | Development | **Not run** | No round can be played: the client only shows the generated level |
| `sabotage-case`, `sabotage-pace` | Candidate | Development | **Not run** (not blocking) | Need test mode |
| `same-digest`, `live-version`, `results-kept` | Delivery | Deployment | **Not run** | Nothing has been delivered |

**Verdict for `66afce094275`: Failed.** It must not be delivered as a checked version. This is expected at this point: the game is a scaffold.

## Work on open branches (not yet in `main`)

Seen on 2026-12-02 after the review. These branches likely close several items below. They are **not checked** until they are merged; re-run the affected gates then.

| Branch | Likely closes | Re-check after merge |
| --- | --- | --- |
| `game-design/first-playable` | `one-game` (`Anforderungen` is marked as an idea collection for a later multiplayer version; the gameplay intent is the first playable version), `stated-values` (Records Weapon, Enemy, RoomPlan; speed in tiles per second), `rules-consistent` (FRIENDLY-RISK now keeps the exit to the final room closed until enough sabotages started) | Read the new gameplay intent for new collisions and unstated values; add gates for the new requirements (TARGETS, HIT-RULE, ROOM-ORDER, ROOM-MAPS, FALSE-TELL, ACCUSE-UNLOCK, ROUND-TIME, VERSION-PLACE, EASTER-EGG). Question for Game Design: EASTER-EGG shows a portrait of a real person; does that person agree? |
| `deployment/pipeline` | `unit-tests` (tests and a container smoke test run before the image is pushed; new requirement TESTED-BUILD, so the gate can become blocking), `version-visible` in part (the client shows the version from `/version.json`) | `/api/health` still reports `0.1.0` unless `server/index.js` reads `TENURE_VERSION`; VERSION-PLACE asks for the version on the start and outcome screens |

## Requirement coverage

Every requirement in the model, the gate that checks it, and its state on `66afce094275`.

| Requirement | Gate | State | Note |
| --- | --- | --- | --- |
| `tenure` BROWSER-GAME | `win-case`, `loss-case` | Not met | No round yet |
| `tenure` SHOOTER | `controls` | Not met | |
| `tenure` DESTROY-SERVER | `room-flow`, `win-case` | Not met | No Server in the level |
| `tenure` FRESH-ROUNDS | `fresh-rounds` | Not met | Layouts already differ per seed; no Allies or enemies yet |
| `tenure` IMPOSTOR-KEPT | `allies`, `impostor-case` | Not met | |
| `tenure.gameplay` ROUND-OUTCOME | `win-case`, `loss-case` | Not met | Conflicts with the time limit in `Anforderungen` (`one-game`) |
| `tenure.gameplay` MOVE-AIM-FIRE | `controls` | Not met | |
| `tenure.gameplay` HIT-FEEDBACK | `controls` | Not met; not checkable | Weapon damage not stated (`stated-values`) |
| `tenure.gameplay` ROOM-LOCK | `room-flow` | Not met | Generator has no doors |
| `tenure.gameplay` SERVER-LAST | `room-flow` | Not met | |
| `tenure.gameplay` WEAPON-CHOICE | `weapons` | Not met; not checkable | No weapon list; generator has no chests |
| `tenure.gameplay` ALLIES | `allies` | Not met | |
| `tenure.gameplay` IMPOSTOR-ONE | `allies` | Not met | |
| `tenure.gameplay` IMPOSTOR-SABOTAGE | `sabotage-case` | Not met | Needs test mode |
| `tenure.gameplay` SABOTAGE-PACE | `sabotage-pace` | Not met | Collides with FRIENDLY-RISK (`rules-consistent`) |
| `tenure.gameplay` WEAPON-JAM | `jam-case` | Not met | |
| `tenure.gameplay` JAM-REPAIR | `jam-case` | Not met | |
| `tenure.gameplay` REPAIR-TRADEOFF | `jam-case` | Not met | |
| `tenure.gameplay` IMPOSTOR-EXPOSE | `impostor-case` | Not met | |
| `tenure.gameplay` FRIENDLY-RISK | `sabotage-pace` | Not met | See `rules-consistent` |
| `tenure.results` LEADERBOARD-RESULT | `name-entry`, `result-case` | Partly met | Alias entry works; no result submission or leaderboard |
| `tenure.results` RESULT-CONTENT | `result-case` | Not met | No results table; "how the Impostor ended" has no rule for a round where a genuine Ally was destroyed and the Impostor was exposed too |
| `tenure.results` RESULT-RANK | `result-case` | Not met | Order of losses and ties not stated |
| `tenure.release` RELEASE-URL | `live-version` | Not met | Shared URL serves the placeholder |
| `tenure.release` RELEASE-ID | `image-contract` | Met | 12-character commit identifier in tag, `/version.json` and run summary |
| `tenure.release` CHECKED-ONLY | – (human step of DeliverRelease) | At risk | `deploy.yml` checks only that `qc_evidence` is a link, not that it passed for this version |
| `tenure.release` SAME-BUILD | `same-digest` | At risk | Build image can be started by hand for the same commit and pushes the same tag again; Deploy resolves the digest from the tag, so a rebuild could go live instead of the checked image |
| `tenure.release` CONTAINER | `image-contract` | Met | |
| `tenure.release` VERSION-VISIBLE | `version-visible` | Not met | |
| `tenure.release` RELEASE-RECORD | – | Not run | Deploy writes a GitHub Release with every field; nothing delivered yet |
| `tenure.release` RESULTS-KEPT | `results-kept` | Not run | Data is on the named volume `game-data`, which survives `compose up` |
| `tenure.release` ROLLBACK | – | Not run | Implemented in `deploy.sh` and `deploy.yml`; its health check asks for `/version.json` and `/`, not for a startable round |
| `tenure.release` NO-SECRETS | – | Met | No keys or tokens in the repository; workflows use secrets |

## To-do per role for rotation 3

### Game Design

1. **Decide which game it is** (gate `one-game`). Either the gameplay intent (one player, computer-controlled Allies, one Impostor, loss only at zero health) or the document `Anforderungen` (online, 4–10 players, terminals, votes, 20-minute limit). Change the other one so they agree, or mark `Anforderungen` as replaced.
   - Why: every round case, the architecture (online play needs a real-time server) and the result contract depend on it. It blocks a release through the Candidate gates.
   - Done when: `tenure.gameplay` and `Anforderungen` describe the same game.
2. **State the missing values** (gate `stated-values`): weapons with damage and rate of fire, rooms per round, enemy types with health and damage, and whether pixel values (`moveSpeedPxPerSec`, blackout radius) are world or screen pixels.
   - Done when: every number a case in `tenure.verification` compares against is in a Record of `tenure.gameplay`.
3. **Resolve FRIENDLY-RISK against SABOTAGE-PACE** (gate `rules-consistent`). Example: the player enters the final room 25 s into the round; the pace rules allow at most one sabotage by then, FRIENDLY-RISK demands two. Either write the exception into one of them or make one a `(should)`.
   - Done when: no two "must" requirements of `tenure.gameplay` can collide.
4. **Tolerance:** Quality Control measures stated times with ±0.25 s or ±10 % (`TIME-TOLERANCE`, a should). Accept it by stating a tolerance in `tenure.gameplay`, or state a different one.
   - Done when: `tenure.gameplay` states how exact its times must be.
5. Small: the delay of `ally-jam` is stated twice (Sabotage `effectSeconds: 10` and Tuning `allyJamRepairSeconds: 10`). Keep it in one place.
   - Done when: the value is stated once.

### Architect

1. **Define the test mode** (gate `test-mode`) in the root intent or a child of it: start a round with a fixed seed, choose the Impostor, start any sabotage on demand, log tell, effect and end times; not reachable by normal players.
   - Why: without it the Impostor and sabotage cases are random and cannot be repeated (`tenure.verification` REPEATABLE).
   - Done when: the requirement exists with a stable label that Development can build and Quality Control can cite.
2. **Settle where round state and results are owned** (open since Phase 1), including whether the server checks a submitted result or trusts the browser.
   - Done when: the root intent states it as a requirement.
3. **Decide alias protection:** today anyone who types an existing alias becomes that player and could submit results under it.
   - Done when: the root or results intent states whether an alias is protected and how.
4. Clarify the root summary: it says "top-down", while the level view and `Anforderungen` are isometric. Probably both are meant (a top-down shooter seen from an isometric camera); say so.
   - Done when: the root summary names the camera view.
5. Suggestion: write `owner:` in the `.aim` files as the role (`"Development"`) instead of `"Group 4 — Development"`, since groups rotate. `tenure.verification` already does.

### Development

1. **Show the version** (gate `version-visible`). Read `TENURE_VERSION` in `server/index.js` before `package.json` (the Dockerfile and `compose.yml` set it), and show the version in the client on every screen.
   - Done when: the game, `/version.json` and `/api/health` show the same 12-character identifier in the built image.
2. **Accept or change the result contract** (gate `result-contract`) in `tenure.results`: state the order of losses and of equal times, and how "how the Impostor ended" is decided when both a genuine Ally was destroyed and the Impostor was exposed.
   - Done when: `tenure.results` states every field and the full order, and its owner has confirmed the requirements.
3. **Build result submission and the leaderboard** (gates `result-case`, `name-entry`). The database has no results table yet.
   - Done when: a won and a lost round can be submitted under one alias and appear in the leaderboard in the stated order.
4. **Build the round** once Game Design has decided `one-game` (gates `controls`, `room-flow`, `weapons`, `allies`, `win-case`, `loss-case`). The level generator (`shared/levelGenerator.js`) is a placeholder: it has no final room, no Server, no doors, no chests and no Allies.
   - Done when: Quality Control can play a round to a win and to a loss in the built image.
5. **Build the test mode** once the Architect has defined it (gates `impostor-case`, `jam-case`, `sabotage-case`, `sabotage-pace`).
   - Done when: Quality Control can start these cases with a fixed seed and read the logged times.
6. Keep `npm test` green and add tests for every new rule. Bump `GENERATOR_VERSION` when a change alters the level for an existing seed.
   - Done when: `npm test` passes on every commit to main.
7. Robustness (should): `POST /api/levels` stores every generated level, including random seeds, and `POST /api/players` creates a row for every new alias. Nothing limits either, and the server has 1 GB. Limit the number of stored levels or do not store levels of random seeds.
   - Done when: repeated calls cannot grow the database without limit.

### Deployment

1. **Run the tests before building the image** (gate `unit-tests`). In `.github/workflows/build.yml`, add `actions/setup-node` with Node 24 (`node:sqlite` needs ≥ 22.5), then `npm ci` and `npm test` before the build step. Proposal: add a requirement to `tenure.release` saying no image is built when a test fails; the gate becomes blocking then.
   - Done when: a commit with a failing test produces no image.
2. **Make sure the checked image is the one delivered** (gate `same-digest`, SAME-BUILD). Today a manual rerun of Build image for the same commit pushes the same tag with a new digest, and Deploy resolves the digest from the tag. Either refuse to push a tag that exists, or let Deploy take the digest from the Evidence and refuse a mismatch.
   - Done when: a rebuild of a checked commit cannot be delivered in place of the checked image.
3. **Check the Evidence before delivering** (CHECKED-ONLY). `deploy.yml` only checks that `qc_evidence` is a link. Once Quality Control uses the issue template, check that the link is a `qc-evidence` issue of this repository whose title names the version and whose verdict is Passed.
   - Done when: Deploy release refuses a failed Evidence or one for another version.
4. Keep `image-contract` passing (it passes today).
   - Done when: Quality Control sees it pass on every candidate.
5. For the first delivery: let Quality Control record a result before it, so `results-kept` can be checked after it. Consider letting the health check in `deploy.sh` also start a round once rounds exist (ROLLBACK says "does not serve a playable round").
   - Done when: the first DeliveryCheck has run.

### Quality Control

1. **Create the GitHub labels** `qc-evidence`, `qc-delivery`, `qc-finding`, `game-design`, `architect`, `development`, `deployment`, `quality-control`. The issue templates use them.
   - Done when: the labels exist in the repository.
2. **Evidence:** for every candidate, run all cases first, then open one issue with the template *QC evidence* (`.github/ISSUE_TEMPLATE/qc-evidence.md`) and do not edit its cases or verdict afterwards. A new check is a new issue. Its link is the `qc_evidence` for the Deployer.
   - Done when: the first candidate has an Evidence issue.
3. **Findings:** report each failed gate with the template *QC finding*, labelled with the responsible role. Start with the failed gates in the status table above.
   - Done when: every failed gate above has an open finding issue.
4. **Delivery check:** after every delivery, open an issue with the template *QC delivery check*.
   - Done when: the first delivery has one.
5. **Automate the smoke checks** in `verification/` (for example `verification/smoke.sh`): start the image by digest, check `/version.json`, the version in the game, name entry and level export, so that only the round cases are played by hand.
   - Done when: one command checks a candidate image and prints Passed or Failed per gate.
6. Re-run this review on the first candidate with a playable round, and update the status table and the requirement coverage.
   - Done when: this page names the newer version.

## Open questions

| Question | For |
| --- | --- |
| Which game: one player with computer Allies, or online with 4–10 players? | Game Design |
| Is the tolerance in TIME-TOLERANCE (0.25 s or 10 %) acceptable? | Game Design |
| Does the server check a submitted result, or is the browser trusted? | Architect |
| May anyone use an existing alias? | Architect |
| Should `unit-tests`, `sabotage-case` and `sabotage-pace` become blocking? | Deployment, Quality Control |
