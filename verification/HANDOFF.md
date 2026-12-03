# Quality Control handoff: rotation 4

Written by **Quality Control** in rotation 4 (2026-12-03), work package Q1 of [`tenure.rotation_4`](../aim/tenure/rotation_4/tenure.rotation_4.aim). It replaces the rotation 2 page, whose status table was taken on `66afce094275`.

- **What must hold** is in [`aim/tenure/verification/tenure.verification.aim`](../aim/tenure/verification/tenure.verification.aim): the requirements, the gate list (Record `QualityGate`) and the check processes. Gate ids below (`one-game`, `version-visible`, …) are the row keys there.
- **Who answers for a gate in rotation 4** is in `tenure.rotation_4` Record GateOwner (existing gates) and Record NewGate (gates adopted in Q1). `tenure.verification` names only the role, so Development · Assets and Development · Online both appear there as `Development`.
- **The status today and the open work per role** are on this page. Roles are named, not group numbers.
- Quality Control writes no requirements into other roles' intents. Where an item asks a role to change its intent, it is a question or a proposal; that role decides the wording.

## Gates adopted in Q1

Every row of `tenure.rotation_4#Record:NewGate` is adopted into `tenure.verification#Record:QualityGate`. None is rejected. Each adopted row names the NewGate row it came from in its words.

| Gate | Stage | Blocking | Adopted as | Change against NewGate, and why |
| --- | --- | --- | --- | --- |
| `assets-complete` | Build | no | as proposed | `responsible: Development` (the QualityGate schema names roles; Development · Assets stays the owner in NewGate) |
| `assets-scale` | Build | no | as proposed | same; the words say the 24/32, 36/48 and 48/64 px thresholds are Management's proposal until Game Design states them in `tenure.gameplay` |
| `e2e-smoke` | Build | **yes** | as proposed | the words name who builds what: the checks are Quality Control's (Q3), the workflow step is Deployment's (E1) |
| `latest-tag` | Build | no | as proposed | the words say that only "no workflow delivers by `latest`" follows from SAME-BUILD; "`:latest` follows main" is stated in no requirement of `tenure.release` |
| `container-health` | Build | **yes** | as proposed | the words say the 30 s are Management's proposal until Deployment states a time in `tenure.release` |
| `online-round` | Candidate | **yes** | as proposed | `responsible: Development`; names ONLINE-RESULT beside SERVER-AUTHORITY in the words |
| `online-visible-state` | Candidate | **yes** | as proposed | adds "neither by a field nor by the order of fields", the leak PR #24 found and fixes |
| `online-reconnect` | Candidate | no | as proposed | the words say `tenure.online` states no reconnect time yet; the 30 s are the value built in T20d |
| `online-store` | Candidate | no | as proposed | "not ready" written as "`/api/health` answers 503", and "in the order of the leaderboard", both as ONLINE-STORE says |
| `online-load` | Candidate | no | **changed** | `checks` is `tenure.online#Requirements[STATE-BUDGET]`, not SERVER-AUTHORITY: Decision M7 is now that requirement |

Existing rows changed in Q1:

| Gate | Change | Reason |
| --- | --- | --- |
| `unit-tests` | `blocking: true`; `checks: "tenure.release#Requirements[TESTED-BUILD]"` (was the file `build.yml`) | TESTED-BUILD exists in `tenure.release`, which was the stated condition |
| `sabotage-case` | `blocking: true` | Its stated condition "once test mode exists" holds (`tenure` TEST-MODE, `test/testMode.test.js`) |
| `sabotage-pace` | `blocking: true` | Its stated condition "once test mode logs these times" holds (sabotage log in test mode) |

Consistency with open pull requests (seen 2026-12-03, 10:20):

- **PR #24** (`development/O3-online-gates`, Development · Online, O3): its tests are named `online-round: …`, `online-visible-state: …` and `online-reconnect: …`, matching the adopted gate ids (Handoff row H8). It also fixes a VISIBLE-STATE leak (the order of the `glitch` keys named the Impostor); `online-visible-state` now says that order counts. It changes no `aim/` file.
- **PR #25** (`management/handoff-rows`) is merged into `main` (`16557bdc9400`): it adds Record Handoff and Process RoleSwitch to `tenure.rotation_4`. It touches no gate. This branch has not merged it yet.

## Status

Reviewed on 2026-12-03:

- **Source:** `qa/rotation-4` at `205160cc043f` (`main` at `01f18cc4ec84` plus Q2, Q4 and Q5). `npm test` in `node:22-alpine`: **192 tests, 192 pass, 0 todo, 0 fail**. On `main` (`01f18cc4ec84`) in `node:24-alpine`: 188 tests, 187 pass, 1 todo (D4), 0 fail. The host has Node 20, which has no `node:sqlite`, so the tests ran in a container.
- **Image:** `ghcr.io/nemicko/the-art-of-tenure:01f18cc4ec84` = `@sha256:4f363c059d627f6cdc18ab605fb32c0687232690eca6fda54b1472a50ccb9f2c`, run with `verification/smoke.sh` (Q2) and by hand with `--memory 192m --cap-drop ALL`. The coordinator's run of `smoke.sh` on `668e2e12323c` gave the same outcomes. The newest `main`, `16557bdc9400`, has an image too (`sha256:5caf80c7…`); it changes only `aim/tenure/rotation_4`, `AGENTS.md` and an issue template, so the outcomes below hold for it.
- **Shared URL:** `https://tenure.5-222-0-179.sslip.io/version.json` did not answer within 10 s (curl exit 28).

This is a status review, not an Evidence: no Evidence issue was recorded (that is Q6).

**Work in progress on this branch:** Quality Control builds the cases at the same time: Q2 `verification/smoke.sh` (done, `5df58e4`), Q3 browser checks `npm run verify:e2e` (in progress), Q4 D4 fix (done, `205160c`), Q5 CRLF fix (done, `205160c`). A gate that only Q3 will cover is marked "Not run (case in progress: Q3)".

| Gate | Stage | Responsible (rotation 4) | Blocking | Status | Seen |
| --- | --- | --- | --- | --- | --- |
| `one-game` | Definition | Management | yes | **Failed** | Root intent summary still says "drawn either in the isometric …"; README line 65 and `tenure.hoersaal_demo` step 3 name ISO-VIEW/Isometrie; `AGENTS.md` "Look" names ISO-VIEW and VIEW-SWITCH. Management M2 |
| `stated-values` | Definition | Management | yes | **Passed** | The five values of M2/M3 are rows of `tenure.gameplay` Record Tuning and `shared/tuning.js`, marked proposed by Management; Game Design confirms. M4 (repair keys) is open but states keys, not values a case compares |
| `rules-consistent` | Definition | Management | yes | **Not run** | Not re-checked after M1 changed DRONE-DISTANCE; Quality Control to review |
| `result-contract` | Definition | Development · Online | yes | **Pending decision** | RESULT-CONTENT, IMPOSTOR-END and RESULT-RANK state every field and the full order and are realized (`server/db.js` RANK_ORDER), but their sources still say "for the owner of this intent to confirm" |
| `test-mode` | Definition | Quality Control | yes | **Passed** | `tenure` TEST-MODE stated; `TENURE_TEST_MODE=1` realized; 6 tests in `test/testMode.test.js` pass |
| `unit-tests` | Build | Deployment | yes | **Passed** | `build.yml` runs `npm ci` and `npm test` before the build step; Linux green. The Windows CRLF failure is fixed on this branch (Q5), not yet on `main` |
| `image-contract` | Build | Deployment | yes | **Passed** | `smoke.sh`: port 8080, uid 1000 (node), `/version.json` with version and revision, no writes outside `/data`, 22.5 MiB of 192 MiB, capabilities `ALL` dropped |
| `assets-complete` | Build | Development · Assets | no | **Failed** | 26 of 45 manifest keys have `file: null`: `*-walk`, `*-shoot`, `*-logout` of 7 figures (21, slide-bot included) and `cover-1` to `cover-5`. The rotation baseline says 20 |
| `assets-scale` | Build | Development · Assets | no | **Not run (case in progress: Q3)** | |
| `e2e-smoke` | Build | Quality Control | yes | **Failed** | `build.yml` has no browser step yet. Q3 builds the command, Deployment adds it (E1) |
| `latest-tag` | Build | Deployment | no | **Failed** | No `:latest` is pushed. The other half holds: `deploy.yml` uses no `latest` image |
| `container-health` | Build | Deployment | yes | **Failed** | The image has no `HEALTHCHECK` (no health state in `docker inspect`). `/api/health` answers `ok`, but with `"version":"0.1.0"`, not the version identifier (E2) |
| `enemy-ai` | Build | Quality Control | yes | **Passed** on this branch; **Failed** on `main` | `205160c`: D4 is no longer `todo` and passes; the chest blocks sight; the same seed and inputs give the same actions (`test/enemyAI.test.js`). On `main` D4 is still a `todo` |
| `version-visible` | Candidate | Development · Online | yes | **Passed** | `smoke.sh`: `/version.json` = `01f18cc4ec84` = image label = `TENURE_VERSION`; the start page shows it in `#app-version` |
| `name-entry` | Candidate | Development · Online | yes | **Passed** | `smoke.sh`: alias registered with a key (201), other letter case refused (409), 3 invalid aliases refused (400). Playing a round under it: Q3 |
| `controls`, `room-flow`, `weapons`, `allies`, `win-case`, `loss-case`, `jam-case`, `impostor-case` | Candidate | Development · Online | yes | **Not run (case in progress: Q3)** | Covered by unit tests in `test/sim.test.js` and `test/scene.test.js` (pass), but no case in the running game yet |
| `sabotage-case`, `sabotage-pace` | Candidate | Development · Online | yes (since Q1) | **Not run** | Test mode exists; no case yet. GateOwner names Q3, but Q3's `gates` do not list them (open question for Management) |
| `fresh-rounds` | Candidate | Development · Online | yes | **Not run** | No case yet; GateOwner names Q3, Q3's `gates` do not list it |
| `result-case` | Candidate | Development · Online | yes | **Passed** | `smoke.sh`: wrong key refused (403); loss and win under one alias with seeds `qc-smoke-loss`/`qc-smoke-win`, every field present, win before loss. Run without test mode, because test mode stores no results (TEST-MODE) |
| `online-round` | Candidate | Development · Online | yes | **Not run** | Named test in PR #24, not on `main` |
| `online-visible-state` | Candidate | Development · Online | yes | **Failed** | On `main` the order of the `glitch` keys sent to every browser names the Impostor (`server/session.js`, found and fixed in PR #24, not merged) |
| `online-reconnect` | Candidate | Development · Online | no | **Not run** | Named test in PR #24, not on `main` |
| `online-store` | Candidate | Development · Online | no | **Failed** | Not realized: no PostgreSQL adapter, `DATABASE_URL` is not read (O1) |
| `online-load` | Candidate | Development · Online | no | **Not run** | O2 |
| `same-digest` | Delivery | Deployment | yes | **Not run** | Nothing delivered. `build.yml` now keeps an existing `:<version>` tag, so a rerun cannot replace the image |
| `live-version` | Delivery | Deployment | yes | **Failed** | Shared URL does not answer |
| `results-kept` | Delivery | Deployment | yes | **Not run** | Nothing delivered. The image keeps results across a recreated container (`smoke.sh` results-kept: Passed), which is what TESTED-BUILD asks before handover |

**Overall:** `01f18cc4ec84` must not be delivered as a checked version. Blocking gates that fail: `one-game`, `e2e-smoke`, `container-health`, `enemy-ai` (on `main`), `online-visible-state`; most round gates have no case yet.

### Requirements with no gate

Found while adopting the gates. They are not checked before a delivery today:

- `tenure.online` CONTROLLER-HIDDEN (Decision M5), SAME-RULES, SINGLE-STAYS
- `tenure.release` RELEASE-RECORD, NO-SECRETS, CHECKED-ONLY (a human step of DeliverRelease)
- `tenure.results` RESULT-PLAUSIBLE, SUBMIT-ONCE (`smoke.sh` checks a part of both)
- `tenure.gameplay` HUD, WALL-CUTAWAY, ROOM-NAMES, SOUND-TOGGLE, CONTROLS-LEGEND, VERSION-PLACE, ROUND-TIME (a loss by the time limit)

Quality Control proposes gates for CONTROLLER-HIDDEN and SUBMIT-ONCE in a later pull request, after Online's tests for O4 exist.

## Open items per role

### Management (for Game Design and Architect in rotation 4)

1. **M2: remove the isometric leftovers** (gate `one-game`). Done when the grep in M2 finds only history notes.
2. **Assign cases for `sabotage-case`, `sabotage-pace` and `fresh-rounds`.** They are blocking now. Record GateOwner names Q3, but Q3's `gates` lists none of them. Either add them to Q3, or Quality Control runs them by hand in Q6.
   - Done when one work package lists each of the three gates.
3. **Fix the Q2 wording**: "result-case (… via `/api/results` in test mode …)" contradicts TEST-MODE, which stores no results in test mode. `smoke.sh` runs it without test mode.
   - Done when Q2 no longer says "in test mode".
4. **Values to place in the owning intents** (AGENTS.md: values as written): the 30 s of `container-health` (`tenure.release`), the 30 s of `online-reconnect` (`tenure.online` REMOTE-CONTROLLER), and the frame-fill thresholds of `assets-scale` (`tenure.gameplay` FLAT-VIEW).
   - Done when the gates can cite a requirement that states each value.
5. Update the baseline: 26, not 20, manifest keys have `file: null`.

### Development · Online

1. **Merge PR #24** (`online-round`, `online-visible-state`, `online-reconnect`; H8). `online-visible-state` fails on `main` until then.
2. **Confirm or change RESULT-CONTENT, IMPOSTOR-END and RESULT-RANK** in `tenure.results` (gate `result-contract`): change their source from "for the owner of this intent to confirm" to a confirmed one.
3. **`/api/health` reports the version identifier.** `server/index.js` passes the `package.json` version (`0.1.0`) to `createApp`; only the online part reads `TENURE_VERSION`. E2's health check expects the version. Not part of `version-visible`, but it contradicts RELEASE-ID.
   - Done when `/api/health` and `/version.json` name the same identifier in the image.
4. O1 (`online-store`), O2 (`online-load`), O4 (CONTROLLER-HIDDEN), O6 (D4 behaviour now on `qa/rotation-4`, H7).

### Development · Assets

1. A1, A2, A4: the 26 keys without a file (gate `assets-complete`, H9).
2. A3: figures fill their frame (gate `assets-scale`); Q3 adds the check.

### Deployment

1. **E2: `HEALTHCHECK`** in the `Dockerfile` (gate `container-health`, blocking). `smoke.sh` waits up to 30 s for `healthy`.
2. **E1: the e2e step** (gate `e2e-smoke`, blocking) once Q3 hands over `npm run verify:e2e` (H10); and `:latest` (gate `latest-tag`).
3. **State the health time** (30 s) in `tenure.release` ROLLBACK or a new requirement, or tell Management another value.
4. E3, then E4: the first delivery (gates `same-digest`, `live-version`, `results-kept`). The shared URL does not answer today.

### Quality Control

1. **Q3**: browser checks for the round gates, `assets-complete` and `assets-scale`; hand `npm run verify:e2e` to Deployment (H10).
2. **Merge `origin/main` into `qa/rotation-4`** (PR #25 is merged) and open the pull request for Q1, Q2, Q4, Q5 after the human agreed (AGENTS.md rule 9). After it is merged, set H7 to `Ready` (GIVE-ON-DONE).
3. **Re-check `rules-consistent`** against the gameplay intent after M1 to M3.
4. **Q6**: labels, first Evidence issue, then the `qc-delivery` issue after E4.
5. Re-run this review on the candidate Management names in CloseRotation, and update this page.

## Open questions

| Question | For |
| --- | --- |
| Which work package builds the cases of `sabotage-case`, `sabotage-pace` and `fresh-rounds`? | Management |
| Should `:latest` be a requirement of `tenure.release`, or stay a convenience (gate `latest-tag` non-blocking)? | Deployment |
| What time must a started container take to report healthy (proposed 30 s)? | Deployment |
| How long may a browser be away and still get its role back (built: 30 s)? | Management for the Architect, `tenure.online` |
| Are the frame-fill thresholds of `assets-scale` right, and where are they stated? | Management for Game Design |
| Is the tolerance in TIME-TOLERANCE (0.25 s or 10 %) accepted? TIME-EXACT refers to it, so it is used | Management for Game Design |

## Handoff

**Changed AIM addresses** (all in `tenure.verification`, owned by Quality Control):

- `tenure.verification#Record:QualityGate`: Summary (how adopted gates and split roles are named); new rows `assets-complete`, `assets-scale`, `e2e-smoke`, `latest-tag`, `container-health`, `online-round`, `online-visible-state`, `online-reconnect`, `online-store`, `online-load`; changed rows `unit-tests` (blocking, checks TESTED-BUILD), `sabotage-case` and `sabotage-pace` (blocking).
- Impact set: the Evidence constraint ("every blocking gate of Build and Candidate passed") now includes `e2e-smoke`, `container-health`, `online-round`, `online-visible-state`, `unit-tests`, `sabotage-case` and `sabotage-pace`. Process VerifyCandidate is unchanged and still holds: its step 3 runs every gate of the stage Candidate. `tenure.rotation_4` Record GateOwner and Record NewGate stay true as written; NewGate's summary ("until then … no release verdict") no longer applies, which Management may note there.

**Example of the expected outcome:** `verification/smoke.sh ghcr.io/nemicko/the-art-of-tenure@sha256:4f363c05…` prints `Passed` for `image-contract`, `version-visible`, `name-entry`, `result-case` and `results-kept`, and `Failed container-health (blocking)` until E2 adds a `HEALTHCHECK`. Once E2, Q3/E1, PR #24 and M2 are in `main`, the next image should pass every blocking gate of Build, and the round gates are decided by `npm run verify:e2e`.

**Open decisions:** see the table above. Management decides the case assignment and places the proposed values; Deployment decides the health time and the `:latest` policy; Development · Online confirms the result contract.
