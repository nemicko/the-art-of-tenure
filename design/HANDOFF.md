# Game Design handoff: rotation 3 → rotation 4

From the rotation 3 Game Design team. This section comes first; the rotation 2 handoff below it stays for its reasons and arithmetic, but where the two disagree, this section is newer. Proposals P1–P10 and P12 below have been **accepted** into `tenure.gameplay`. P11 is obsolete because PR #8 was closed without merge.

## Tasks for the next sessions

Every task names its role, what to do, where, and when it is done. Start with the task for your role; work in parallel (AGENTS.md).

### Decisions made in rotation 3 (do not reopen without a reason)

| Decision | Where it is stated |
| --- | --- |
| The game is 2D only: one top-down view with a 2.5D look. There is no isometric view and no view switch. | `tenure.gameplay` FLAT-VIEW (decision of all groups, 2 Dec 2026) |
| **All player-facing text is English.** This covers weapon, enemy and room names, the HUD, buttons, the event feed and Server comments. No intent ever chose German. The intents, room names and mockups are English, and only some code labels were German. | this handoff |
| Lecture hall demo scene: room 2a, seed `hoersaal-demo`, chest with chalk-shotgun, 3 grunts and 2 drones at fixed tiles | `design/hoersaal-demo/SCENE.md`, `scene.json` |
| Enemy rules and the missing values | `tenure.gameplay` GRUNT-CHASE, DRONE-DISTANCE, DRONE-SIGHT, BODY, SIGHT, SHOT-FLIGHT, PICKUP, ARRIVAL and Record Tuning |
| Allies share one body and set of animations, with one prop each: Ally 1 lab coat (cream), Ally 2 cardigan with books (tan), Ally 3 laptop (orange) | ALLY-LOOK |
| A defeated person logs out (warm pixels, "<name> left the game" in amber at the bottom left), with no death pose and no blood | LOG-OUT |
| Asset scale: a figure fills its texture frame from `client/assets/manifest.json` (32 × 32 px for player, ally, grunt and drone; 48 for slide-bot; 64 for Server; 8 for shots). The room keeps zoom-to-fit, so FLAT-VIEW is unchanged. Fixed zoom steps with a following camera stay a proposal (option D in `design/assets-preview/scale-study.html`). | this handoff |

### Game Design (next rotation)

1. **Polish the delivered textures.** They come from `design/assets-preview/`; see "Textures: delivered in this pull request" below. Open `export.html` to see every strip at frame size, then re-export with `node design/assets-preview/export-textures.mjs`.
2. **Animation strips per state and cover per room.** Tasks X5 and X7 below.
3. **English text** on the preview pages, where some German remains in `screens.html` and `ui.js`.
4. **Rules still missing:**
   - Server ring, back-shot and Ally shot speeds
   - slide-bot and Server body size
   - how a shortest route treats corners
   - the OutcomeScreen timeline of glitches and sabotages (proposed by the screens page)
   - the repair-way keys 1, 2 and 3, which Development has already built; state them in JAM-REPAIR and CONTROLS-LEGEND.

### Textures: delivered in this pull request

The textures are **in the game** with this pull request. After the merge, `http://localhost:3000/?demo=1` draws floor, walls, cover, chest, doors, player, Allies, grunt and drone from PNGs instead of the placeholders.

- **Files.** `client/assets/textures/*.png` holds 19 strips, one per key of `client/assets/manifest.json`. That is the 16 original keys plus `ally-1`, `ally-2` and `ally-3` (ALLY-LOOK). `file`, `flat.frames`, `flat.fps` and `flat.anchor` are filled. `fileIso` stays null, because the game is 2D only.
- **Source.** They are generated from the voxel models in `design/assets-preview/data/*.js`. To change one: edit the model, check it on its page (for example `characters.html`), then run:
  ```sh
  node design/assets-preview/export-textures.mjs   # needs Chrome or Edge (or CHROME=<path>); rewrites all PNGs and the manifest entries
  npm test                                        # test/assets.test.js checks every PNG against its frame
  ```
- **Renderer changes in this pull request** (Development's files, please confirm):
  - `client/src/assets.js`: `frame()` returns the current frame of a texture as a canvas.
  - `client/src/roundRenderer.js`: `flatActor()` and the new `texturedActor()` keep the hit flash and the glitch tell visible on textured figures. Without this, a texture would hide the tell (FALSE-TELL, HIT-FEEDBACK). They also pick `ally-1`…`ally-3` for Allies `a1`…`a3`, falling back to `ally`.

### Textures: exact integration tasks (can be done by one agent after the merge)

Each task names the file, the place, and the check. Line numbers are at commit time; search for the method name if they moved.

| # | Role | Where | What | Done when |
| --- | --- | --- | --- | --- |
| X1 | Development | `client/src/roundRenderer.js` `shot(s)` (about line 547) | Before the coloured rectangle, call `assets.draw(this.ctx, s.owner === 'player' ? 'shot-player' : 'shot-enemy', 'flat', x, y, this.zoom, performance.now() / 1000)` and return if it drew. | `?demo=1` shows the ink round and the red drone bubble. |
| X2 | Development | Server room (task T09) | Draw the Server with key `server`: 64 × 64, 4 frames, 2 × 2 tiles, anchor from the manifest. | Room 5 shows the Server texture. |
| X3 | Development | `client/index.html`, `client/src/main.js`, `client/src/roundRenderer.js` (`view === 'iso'` branches) | Remove the view switch "Flach 2D / Isometrisch" and the iso drawing (FLAT-VIEW). | Only the 2D view exists. |
| X4 | Development | all client text, `shared/tuning.js` WEAPON_LABELS and ENEMY_LABELS | English text (see Decisions): "Health", "Weapons (Q switches)", "Colleagues", "Red pen", "Chalk shotgun", "Citation gun", "Auto-grader", "Chatbot drone", "Slide-bot", and so on. | No German text on screen. |
| X5 | Game Design | `design/assets-preview/export.html` KEYS, `export-textures.mjs` | Export animation strips per state as new keys: `player-walk`, `player-shoot`, `ally-N-walk`, `grunt-walk`, `drone-shoot`, `*-logout` and the Allies' `*-tell`. | The new keys are in the manifest and the PNGs exist. |
| X6 | Development | `client/src/roundRenderer.js` `texturedActor()` | Choose the state key (`<key>-walk` while moving, `-shoot` after a shot, `-logout` at zero health) and fall back to `<key>`. | Figures walk and shoot animated. |
| X7 | Game Design, Development | `desk` key | Each room has its own cover look (kitchen counter, seats, shelf, desk, rack). Add keys `cover-1` … `cover-5` per room number; the renderer picks `cover-<room>` and falls back to `desk`. | The library shows shelves and the server room racks. |
| X8 | Development | LOG-OUT | Dissolve a figure at zero health and add the event line "<name> left the game" at the bottom left. Strip key `<figure>-logout` from X5. | Matches the rule LOG-OUT. |

### Development

- **D1. Textures.** Work through X1 to X8 above. Done in this pull request: the keys `ally-1` to `ally-3`, and hit flash and glitch on textures. X3 removes the iso view, and X4 makes every label English.
- **D4. New rules in `shared/sim.js`.** Apply BODY (radius 0.4), SHOT-FLIGHT (14 tiles/s, shotgun 6 pellets over 30°), PICKUP (range 1.5, chest counts as cover), ARRIVAL and DRONE-SIGHT (aim 0.5 s, shot 6 tiles/s). The values are already in `shared/tuning.js`. Done when the worked examples G1 to D4 and W1 in `design/hoersaal-demo/SCENE.md` pass as tests.
- **D6. Windows line endings.** `test/tuning.test.js` splits on `\n` only and fails on a Windows checkout (`core.autocrlf=true`). Split on `/\r?\n/`.
- **D7. Proposal, not required.** Fixed zoom steps (×1, ×1.5, ×2) with a following camera when a room does not fit (option D). Agree it with Game Design first, because it changes FLAT-VIEW.

### Quality Control

- **Q1. Harness assumptions.** Align `test/support/enemyHarness.js` and `shared/enemyAI.js` with the intent: body radius 0.4 and contact at 0.8 (not 0.3 and 0.7), the chest blocks sight, and the drone aims 0.5 s before each shot.
- **Q2. Worked examples as tests.** Turn the examples in `design/hoersaal-demo/SCENE.md` (G1, G2, D1 to D4 and W1) into automated cases. The expected times are computed there, within TIME-TOLERANCE.
- **Q3. Re-run the gates.** Re-run `stated-values` and `rules-consistent` against the updated `tenure.gameplay`: P1 to P10 and P12 are accepted, and ISO-VIEW and VIEW-SWITCH are removed.

### Architect

- **A1. Root intent.** Rewrite the summary of `aim/tenure/tenure.aim`; it links to the removed ISO-VIEW, a dangling link. Rewrite SHARED-RULES too, which still says "both views … VIEW-SWITCH".
- **A2. Lecture hall work packages.**
  - Remove the view-switch steps in `tenure.hoersaal_demo` AcceptDemo step 3, `.architect` ControllerContract and `.development` INTEGRATION.
  - Confirm the coordinates (tile centres) and how test mode loads `design/hoersaal-demo/scene.json`.
- **A3. AGENTS.md.** In the "Look" rule, replace the two views with FLAT-VIEW only.

### Deployment

- **E1.** Nothing new from Game Design. `design/assets-preview/` is design material and does not belong in the image.

## What rotation 3 changed in `tenure.gameplay`

| Change | AIM address | Why |
| --- | --- | --- |
| **The game is 2D only** (decision of all groups). ISO-VIEW and VIEW-SWITCH are removed. FLAT-VIEW is the one view (32 × 32 tiles from above, 2.5D look with short front faces), and it carries the scale rule of P7. The view switch is gone from GameScreen and StartScreen. | `tenure.gameplay#Requirements[FLAT-VIEW]` | Decision of all groups, 2 December 2026. |
| Rules for the enemies of the lecture hall demo | `#Requirements[GRUNT-CHASE]`, `[DRONE-DISTANCE]`, `[DRONE-SIGHT]` | Work package `tenure.hoersaal_demo.game_design` ENEMY-RULES |
| Bodies, sight, shot flight, chest pickup, arrival in a room | `#Requirements[BODY]`, `[SIGHT]`, `[SHOT-FLIGHT]`, `[PICKUP]`, `[ARRIVAL]` | QC and Development needed these to test hits and the drone. |
| New Tuning rows: bodyRadiusTiles 0.4, playerShotSpeedTilesPerSec 14, pickupRangeTiles 1.5, drone distance 4–6, droneShotRangeTiles 8, droneShotSpeedTilesPerSec 6, droneAimSeconds 0.5. Tuning `value` is now `decimal`. | `#Record:Tuning` | These values were missing. |
| New Weapon column spreadDegrees (chalk-shotgun 30, others 0) | `#Record:Weapon` | The shotgun spread was missing. |
| How the Allies look and how a person leaves the round: same body and animations with one subject prop each, and a log-out effect with a "left the game" line | `#Requirements[ALLY-LOOK]`, `[LOG-OUT]` | Team decision; the satire works better than a death pose, and nothing but a tell may set the Impostor apart. |
| P1–P10 and P12 accepted. TIME-EXACT added, and View StartScreen and View OutcomeScreen added. The Tuning row allyJamRepairSeconds is removed, because Sabotage ally-jam holds the value. | see the rotation 2 proposals | Clears the open items of the Architect and Quality Control. |

The lecture hall demo scene (room 2a, seed, chest with chalk-shotgun, 3 grunts and 2 drones) and seven worked examples are in [`hoersaal-demo/SCENE.md`](hoersaal-demo/SCENE.md), with the start state in [`hoersaal-demo/scene.json`](hoersaal-demo/scene.json).

## Open items for other roles (the 2D decision)

These intents and files still name the isometric view or the view switch. Game Design does not change them (AGENTS.md rule 5). Each owner should update its own.

| Where | What still says two views | Role |
| --- | --- | --- |
| `aim/tenure/tenure.aim` summary | "drawn either in the isometric 2.5D view of ISO-VIEW …"; its link to ISO-VIEW is now dangling | Architect |
| `aim/tenure/tenure.aim` SHARED-RULES | "both views of `tenure.gameplay` VIEW-SWITCH show the same round" | Architect |
| `tenure.hoersaal_demo.architect` Output ControllerContract | the example maps "both views" through VIEW-SWITCH | Architect |
| `tenure.hoersaal_demo.development` INTEGRATION | "Beide Ansichten laufen auf demselben Zustand gemäß VIEW-SWITCH" | Development |
| `tenure.hoersaal_demo` Process AcceptDemo step 3 | "Wechsle zwischen Isometrie und flacher Ansicht" | owner of the demo intent (the Architect or the course lead) |
| `AGENTS.md` "Look" rule | "two views on one switch: the isometric view, the default (`client/src/isoRenderer.js`)" | owner of AGENTS.md |
| `README.md` | the isometric view as default in the folder table and the handoff sections | each section's role |
| `client/src/isoRenderer.js`, the view switch in `client/` | the realization of the removed requirements | Development |
| `shared/tuning.js` | Done in this pull request: `allyJamRepairSeconds` removed, the eight new Tuning rows and `spreadDegrees` added; `npm test` passes. Development please confirm. | Development |
| Development PR #14: view switch "Isometrisch / Flach 2D", the iso renderer and task T13 "Isometrische Ansicht" | The game is 2D only, so T13 and the iso drawing can go; the manifest field `fileIso` stays unused. | Development |
| Development PR #14: one texture key `ally` | ALLY-LOOK gives the three Allies one prop each. Proposal: optional keys `ally-1`, `ally-2`, `ally-3` that fall back to `ally`. | Development |
| Decor (lamps, posters, graffiti, loudspeakers) | No rule places it; it is cosmetic. Proposal: draw it from the Seed (RANDOM-FROM-SEED) on wall and floor tiles that are free, outside `shared/` rules. Not needed for the demo. | Development, with Game Design |

## Values still missing (Game Design, next rotation)

Not needed for the lecture hall demo, needed before rooms 3 to 5:

- Speed of a Server ring shot, of the back-shot and of an Ally shot. The asset preview assumes 4, 16 and 12 tiles per second.
- Body radius of the slide-bot and the Server, and the reach of a slide-bot contact.
- How the player picks a repair way. JAM-REPAIR lets the player choose and switch, but CONTROLS-LEGEND names only Space. The asset preview proposes keys 1, 2 and 3 for minigame, wait and mash, shown in the repair panel, and assumes that a way not selected keeps its progress without decay. If accepted, add the keys to JAM-REPAIR and CONTROLS-LEGEND.
- How a shortest route treats corners, diagonally past cover or not (asked by Quality Control in PR #13).

## Answers to Quality Control (PR #13, merged into this branch)

Game Design confirms GRUNT-CHASE and DRONE-DISTANCE and keeps the label DRONE-SIGHT. Each now carries the values of Record Tuning. Three points differ from the assumptions in `shared/enemyAI.js` and `test/support/enemyHarness.js`:

| Point | PR #13 assumes | `tenure.gameplay` now states | Role |
| --- | --- | --- | --- |
| Body and contact | body 0.3, contact at 0.7 tiles | bodyRadiusTiles 0.4, contact when bodies touch, so at 0.8 (BODY, GRUNT-CHASE) | Quality Control |
| Chest | blocks movement only | counts as cover, so it blocks movement, sight and shots (PICKUP, SIGHT) | Quality Control |
| Drone shot timing | fires at most once per 1.5 s | aims visibly for droneAimSeconds 0.5 before each shot, then flies at 6 tiles/s (DRONE-SIGHT) | Quality Control, Development |
| Player start | one tile inside the entrance | the same, stated as ARRIVAL: tile (1, 7) in room 2a | none |

The worked examples in [hoersaal-demo/SCENE.md](hoersaal-demo/SCENE.md) give the expected times with these values.

---

# Game Design handoff: rotation 2 → rotation 3

From the rotation 2 Game Design team to the next one. State of `main` at `c695bd5` (2 December 2026, after PR #5, #6 and #7).

This handoff is meant to be worked from, not only read. Most open items come with a **ready-to-paste proposal** and the reason behind it, so your first pull request can be a set of decisions rather than a set of questions. Accept a proposal, change it, or reject it; the choice is yours.

Contents:

- [The game in one page](#the-game-in-one-page)
- [Your first hour](#your-first-hour)
- [Decisions and why](#decisions-and-why)
- [The numbers on paper](#the-numbers-on-paper)
- [Proposals ready to paste](#proposals-ready-to-paste)
- [Who needs what from you](#who-needs-what-from-you)
- [Traps we fell into](#traps-we-fell-into)
- [How to check your work](#how-to-check-your-work)

## The game in one page

A satirical shooter for one player. A faculty member and three colleagues fight through five university rooms to switch off the AI Server that is replacing them. One colleague is secretly working for the Server. The player has to keep shooting machines while working out whom to trust, against a ten-minute "tenure committee" clock.

| Isometric view (default) | Flat 2D view |
| --- | --- |
| ![Lecture hall, isometric](mockups/fight.png) | ![Lecture hall, flat](mockups/fight-flat.png) |
| ![Library during a tell, isometric](mockups/tell.png) | ![Library during a tell, flat](mockups/tell-flat.png) |

A round, step by step, with the rule that decides each step:

| Moment | What the player sees and does | Rules |
| --- | --- | --- |
| Start | Faculty kitchen, three colleagues, the red pen. No sabotage yet. | FIRST-PLAYABLE, ROOM-ORDER, WEAPON-CHOICE |
| Fight | Move with WASD, aim with the mouse, fire with a click. Shots stop at walls and cover; they pass through colleagues. | MOVE-AIM-FIRE, TARGETS, HIT-RULE |
| Room cleared | The exit opens and the player gets 15 health back. | ROOM-LOCK |
| First doubt (room 2, from 20 s) | A colleague glitches and the weapon jams. A second colleague glitches at the same moment, so one tell proves nothing. | IMPOSTOR-SABOTAGE, FALSE-TELL, SABOTAGE-PACE |
| Repair | Q and E stop working until the jam is repaired: timing minigame, mashing, or waiting. | JAM-NO-SWAP, JAM-REPAIR, REPAIR-TRADEOFF |
| Accuse | After the first tell, holding Shift makes colleagues hittable. Destroying the Impostor ends the sabotage; destroying a genuine colleague costs 40 health and 60 seconds. | ACCUSE-UNLOCK, IMPOSTOR-EXPOSE |
| Finale | Server room: the Server fires rings and calls two drones at half health. The exit to it stays shut until the Impostor has sabotaged twice. | SERVER-LAST, FRIENDLY-RISK |
| End | Win when the Server falls; lose at zero health or at the time limit. The outcome screen shows the reason, the time, the rooms and who the Impostor was. | ROUND-OUTCOME, ROUND-TIME |

Rooms and what can happen in each, derived from Records RoomPlan, Enemy and Sabotage:

| Room | Name | Design idea | Threat budget | Enemies allowed | Sabotages possible |
| --- | --- | --- | --- | --- | --- |
| 1 | Faculty kitchen | Learn to move, aim and fire | 4 | grunt | none |
| 2 | Lecture hall | Seat rows as cover; first doubt | 7 | grunt, drone | weapon-jam, exit-lock |
| 3 | Library | Shelves hide colleagues; back-shot arrives | 10 | grunt, drone, slide-bot | weapon-jam, exit-lock, back-shot |
| 4 | Dean's office | Hardest open fight; last chance to accuse | 13 | grunt, drone, slide-bot | weapon-jam, exit-lock, back-shot |
| 5 | Server room | Arena; racks shield against rings | 0 (two drones from the Server) | drone | weapon-jam, back-shot (the room has no exit to lock) |

Weapon chests stand in rooms 2 and 3.

## Your first hour

1. `git fetch --all --prune` and `gh pr list`. Read every open pull request that touches `aim/` or `client/` (`git diff origin/main...<ref> -- aim/`). Right now that is **Development's PR #8** (see [proposal P11](#p11-the-light-model-of-pr-8)).
2. Read [`AGENTS.md`](../AGENTS.md), the root intent [`tenure`](../aim/tenure/tenure.aim) (shared terms, architecture, Style ServerRoom) and your intent [`tenure.gameplay`](../aim/tenure/gameplay/tenure.gameplay.aim).
3. Run the checks in [How to check your work](#how-to-check-your-work) so you know the starting point is green.
4. Go through [the proposals](#proposals-ready-to-paste) as a team and mark each one accepted, changed or rejected. Put the accepted ones into one pull request; that clears most of the Architect's and Quality Control's open items in a single step.
5. Ask the human you work with before you push or open the pull request (AGENTS.md rule 9).

## Decisions and why

What rotation 2 decided, the reason, and what was set aside. Change a decision if you have a better reason; the reasons are here so you can judge.

| Decision | Why | Set aside |
| --- | --- | --- |
| One player with computer-controlled colleagues and enemies (FIRST-PLAYABLE) | The root intent, the scaffold and every other role already assumed it, and online play needs a real-time server the first version does not have. | The 4–10 player online game in `Anforderungen`; it stays the idea pool for `tenure.online`. |
| One Impostor hidden among three colleagues, with false tells (FALSE-TELL) | Without false tells the first glitch names the Impostor and there is nothing to work out. With them, the player has to compare at least two sabotages. | A single-use "peer review" scanner: it would have cancelled the false tells. |
| Colleagues are hittable only while Shift is held, and only after the first tell (TARGETS, ACCUSE-UNLOCK) | In a busy fight, stray shots would otherwise "accuse" people by accident, and an accusation before any clue is a coin flip. | Free friendly fire, as in the first draft. |
| Five rooms in a fixed order with hand-made map variants (ROOM-ORDER, ROOM-MAPS) | Each room teaches one thing (move, doubt, sight lines, open fight, finale). The variants and the random Impostor keep rounds fresh. | An earlier draft with seven generated rooms and waves: more content, but no room had a job. |
| A ten-minute clock, with 60 seconds added per wrong accusation (ROUND-TIME) | It keeps pressure on the deduction and fits the satire. | A score next to the time; the leaderboard ranks by time. |
| No switching or picking up while jammed (JAM-NO-SWAP) | With two weapons, a jam would otherwise cost one key press. | Jamming both weapons at once. |
| Two views on one switch: isometric (default) and flat 2D (ISO-VIEW, FLAT-VIEW, VIEW-SWITCH) | The isometric view already existed; the groups also asked for a flat view. Both draw the same simulation, so the rules do not care. | A flat view only. |
| One look for every screen (Style ServerRoom, now in the root) | Warm people and cold machines tell friend from threat at a glance, and red only means danger. | Blue for players and red for AI (the scaffold's placeholder colours). |

## The numbers on paper

Paper arithmetic from the Records, not a playtest. Use it to see where tuning will bite first.

| Figure | Value | From |
| --- | --- | --- |
| Damage per second: red pen / chalk shotgun (all 6 pellets hit) / citation gun | 40 / 57.6 / 50 | Record Weapon |
| Damage per second of all three colleagues together | 24 | Tuning allyDamage 4 × allyShotsPerSecond 2 × 3 |
| Shots of the red pen to stop a grunt / drone / slide-bot | 2 / 3 / 10 | Record Enemy health |
| Total enemy health in room 4 (budget 13) | about 200 to 320 | depends on the mix the Seed draws |
| Time to destroy the Server with red pen and three colleagues, all hitting | about 23 s | serverMaxHealth 1500 ÷ 64 |
| Earliest moment the second sabotage can start | about 33 s | firstSabotageSecond 20, a 1 s tell, a weapon-jam repaired in about 2.4 s, then the 10 s gap |
| Health lost to two wrong accusations | 80 of 100 | wrongAccusationDamage 40 |

What it suggests:
- **Rooms will be short.** With 64 damage per second, room 4 is about 3 to 5 seconds of firing. Our guess is 3 to 5 minutes per round, in which case the ten-minute limit will rarely decide one. The 60-second penalty and the FRIENDLY-RISK exit hold will matter more. Playtest before changing values.
- **A second wrong accusation is nearly fatal.** That may be intended, but decide it on purpose.

## Proposals ready to paste

Each proposal names the problem, gives text you can paste into `tenure.gameplay`, and says why. Set the source trailer to your team and date when you accept one.

### P1. FRIENDLY-RISK after the Impostor is gone

Architect: what happens once the Impostor is destroyed or the round ends early? Replace the second sentence of FRIENDLY-RISK with:

> While the Impostor is alive and has started fewer, the exit to the final room stays closed and it sabotages as soon as the pace rules allow. Once the Impostor is destroyed, the exit opens as ROOM-LOCK states.

Why: the rule exists to give the player clues. Once the Impostor is gone, there is nothing left to clue.

### P2. FALSE-TELL with no genuine colleague left

Append to FALSE-TELL:

> If no genuine Ally is left, a tell shows on the Impostor alone and no false tells happen.

Why: the last colleague standing is the Impostor, so faking doubt would only be noise.

### P3. WEAPON-JAM names a sabotage the first version does not have

Replace the first sentence of WEAPON-JAM with:

> The Impostor can jam the weapon of the player (Sabotage row weapon-jam) and, in a version whose Sabotage rows allow it, the weapon of an Ally (row ally-jam).

Why: the rule then stays true for the first playable version and for later ones.

### P4. What counts as a Hit on the props

HIT-RULE says a Hit reduces health, while the coffee machine has none. Replace the sentence "The coffee machine counts shots and has no health." with:

> The coffee machine has no health: a shot that touches it is a Hit on it and changes nothing in the round (KITCHEN-PROPS).

Why: TARGETS, HIT-RULE and KITCHEN-PROPS then use one meaning of "Hit".

### P5. Two losses in the same step

Append to ROUND-OUTCOME:

> If the health of the player reaches zero in the same simulation step as the time limit, the reason shown is the health loss.

Why: SHARED-RULES runs the round in fixed steps, so a tie can really happen. The player's own action is the more useful explanation.

### P6. Start and outcome screens

View GameScreen covers only the play screen. Add these two facets (the Leaderboard already has its View in `tenure.results`):

```markdown
## View: StartScreen

### Summary

Where a round begins.

### Display

- The mark, the game title and a one-line premise
- The Alias of the player and the start action
- The view switch and the sound button
- The running version identifier in the footer (VERSION-PLACE)

### Layout

- The title block is centred above the start action; the footer runs along the bottom.

## View: OutcomeScreen

### Summary

What a finished round shows, over the dimmed play field.

### Display

- The outcome and its reason, the round time, the rooms cleared and which Ally was the Impostor (ROUND-OUTCOME)
- The actions to submit the Result and to play again
- The running version identifier (VERSION-PLACE)

### Layout

- One panel in the middle of the play field; the controls legend shows the keys for its actions.
```

Why: Development and Quality Control can then build and check these screens against something. The `outcome.png` mockups already show the second one.

### P7. ISO-VIEW when zoom-to-fit and whole pixels disagree

The larger rooms need a scale below 1 to fit, which whole-pixel scaling cannot give. Replace the last two sentences of ISO-VIEW with:

> The camera keeps the player in view and scales the room down where needed so that it fits in the play field. At a scale of 1 or more, pixel art is drawn at whole-pixel steps; below 1, it is sampled without smoothing.

Why: fitting the room matters more for play than whole pixels at a small scale. Unsmoothed sampling keeps the pixel look. Apply the same sentence to FLAT-VIEW if a room ever outgrows the field there.

### P8. SERVER-LAST "always visible"

Replace "Its health is always visible." with:

> Its health is visible whenever the player is in the final room.

### P9. Time tolerance (Quality Control)

Add to `tenure.gameplay`:

> **TIME-EXACT** — Every time stated in this intent holds within the tolerance of TIME-TOLERANCE in `tenure.verification`.

Why: Quality Control asked Game Design to accept its tolerance or state another. Accepting it keeps one definition.

### P10. The ally-jam delay is stated twice (Quality Control)

Delete the Tuning row `allyJamRepairSeconds`, and in JAM-REPAIR replace "after the ally-jam repair time in Record Tuning" with:

> after the effect time of Sabotage row ally-jam

Why: one value in one place. Sabotage already holds `effectSeconds: 10`.

### P11. The light model of PR #8

Development's PR #8 draws a dark 2D top-down view with a flashlight cone, wall lamps and wandering bots. None of that is in an intent yet. Review it before it merges:

- Is it FLAT-VIEW, and does it keep VIEW-SWITCH and the isometric default?
- If levels are always dark, the `blackout` sabotage (dark except 3 tiles) loses its surprise. Either keep rooms lit and drop the flashlight, or state the light model and change `blackout` to put out the lamps.
- "Wandering bots": ALLIES says colleagues follow the player.

Proposal, if you keep the light model:

> **ROOM-LIGHT** (should) — Rooms are lit by their lamps and the player carries a flashlight cone. The blackout sabotage switches off the lamps of the current room for its effect time.

Write your findings as a review on PR #8 and agree with Development before either side changes its work (AGENTS.md rule 5).

### P12. Two design questions rotation 2 left open

- **Enemy shots and colleagues.** Proposal: append to ALLIES "Enemy shots pass through Allies." Why: ALLIES already says enemies attack only the player, and colleagues then lose health only to the player, which keeps every accusation readable.
- **The back-shot aim line.** The red aim line comes from the Impostor alone, so it gives the Impostor away even during a false tell. Proposal: in the back-shot row, replace "A red aim line from the Impostor to the player is visible during the tell." with "During the tell a red aim line runs to the player from both glitching Allies; only the Impostor fires." Why: the shot stays readable and the deduction survives.

## Who needs what from you

| Role | Needs from Game Design | Status |
| --- | --- | --- |
| Development | Values as Record rows; a decision on the light model of PR #8; final sprites (the mockups use placeholder shapes) | Rows done; light model and sprites open |
| Quality Control | Answers for P1–P10 so its cases can compare against stated rules; a re-run of gates `one-game`, `stated-values` and `rules-consistent` | Ask QC once P1–P10 are merged |
| Architect | P1–P8 answer its list; the online question: does a player see that an Actor has a human Controller (`tenure.online`)? | Online question open |
| Deployment | Where the version is shown (VERSION-PLACE, P6) | Answered by P6 |

## Traps we fell into

- **Two "must" rules that collide.** The AIM spec does not let one win. Write the exception into one of them, or make one a `(should)`. JAM-NO-SWAP against WEAPON-CHOICE was one; P1 and P5 are the same kind.
- **A value in two places.** It drifts. P10 is the open case. Put a number in a Record row once and refer to it everywhere else.
- **A rule only in prose or code.** If it is not a labelled requirement in an intent, AGENTS.md calls it drift and a Reviewer reports it. Write the requirement first.
- **Changing another role's intent to make yours fit.** Do not; record it as a question for that role (AGENTS.md rule 5). The Architect owns the root, Development owns `tenure.results`.
- **Stale references after a change.** When a label, Record or file moves, search the README, both handoffs and `design/README.md` for the old name (AGENTS.md rule 4).
- **Room maps without the check.** One missing wall tile makes a room unwinnable. Run `check.js` after every map change.

## How to check your work

```sh
git fetch --all --prune && gh pr list       # what changed since you last looked
npm test                                    # unit tests: all pass
node design/rooms/check.js                  # room maps: "10 room maps ok"
uv run --with playwright python design/mockups/render.py . design/mockups   # after a look change: re-render the 8 mockups
```

Also check by hand: every Record row matches its schema, every requirement label is unique, and every address in a `from [...]` or `[reads](aim:...)` exists.

## Open questions

| Question | For |
| --- | --- |
| Is the light model of PR #8 (dark levels, flashlight, lamps) part of the game? (P11) | Game Design with Development |
| Should a second wrong accusation be nearly fatal (80 of 100 health)? | Game Design, after a playtest |
| Is ten minutes the right limit if rounds take 3 to 5 minutes on paper? | Game Design, after a playtest |
| In an online round, does a player see that an Actor has a human Controller? | Game Design with Architect |
| Final sprites for faculty, colleagues, enemies and the Server | Game Design with Development |
