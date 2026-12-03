# Verification

Scripts of the Quality Control role. What they check is stated in [`tenure.verification`](../aim/tenure/verification/tenure.verification.aim) Record QualityGate; the status per gate is in [`HANDOFF.md`](HANDOFF.md).

## Container smoke check: `smoke.sh`

```sh
verification/smoke.sh ghcr.io/nemicko/the-art-of-tenure@sha256:<digest> [expected-version]
```

Work package Q2 of `tenure.rotation_4`. The script resolves a tag to its digest and starts the image by digest with `--memory 192m --cap-drop ALL` on a random local port and its own named volume for `/data`. It removes the container and the volume on exit. The expected version is the image label `org.opencontainers.image.version` unless given. It needs bash, docker, curl and jq.

It prints `Passed <gate>` or `Failed <gate>` for each gate, with what it saw indented below. It exits 1 when a blocking gate failed and 2 on a usage or setup error.

| Gate | What the script does |
| --- | --- |
| `container-health` | Waits up to 30 s for Docker's health state `healthy`. This needs a `HEALTHCHECK` in the image (E2). It also waits for `/api/health` to answer `ok`. |
| `image-contract` | Checks port 8080 serves the start page, a non-root user, `/version.json` with version and revision, `/data` as the only volume and `DB_PATH` under it, and that `docker diff` shows no writes outside `/data`. It also confirms the 192 MiB limit, that all capabilities are dropped and that the container was not killed for memory. |
| `version-visible` | Checks the `/version.json` version equals the expected one and is the 12-character commit id, and that the revision matches the image label. Checks the game server's `TENURE_VERSION` equals it and that the client shows `/version.json` in `#app-version`. |
| `name-entry` | Registers an alias and gets a key (201). The same alias in other letter case is refused (409). Invalid aliases are refused (400). |
| `result-case` | A result with a wrong key is refused (403). Then it submits one loss and one win under the alias, the loss first, with fixed seeds `qc-smoke-loss` and `qc-smoke-win`. It finds both in `/api/leaderboard` with every field and the win before the loss. |
| `results-kept` | Recreates the container on the same volume and finds both results, the alias (409) and its key (resubmitting the win answers 200). |

The results go to the throwaway volume of the smoke container, never to the shared leaderboard. The container runs without `TENURE_TEST_MODE`, because in test mode the server stores no results (`tenure` TEST-MODE).

## Browser checks: `npm run verify:e2e`

```sh
docker run -d -p 18080:8080 -e TENURE_TEST_MODE=1 --memory 192m --cap-drop ALL <image>   # test mode
docker run -d -p 18081:8080 --memory 192m --cap-drop ALL <image>                         # normal mode, for win-case
npm ci
npm run verify:e2e -- http://localhost:18080 http://localhost:18081 [--out report.json] [--digest sha256:…] [--only gate,gate]
```

Work package Q3 of `tenure.rotation_4`. The script `verification/e2e/run.mjs` drives the game in headless Chrome through `playwright-core` (a devDependency without a bundled browser; it uses the installed Chrome at `/usr/bin/google-chrome` or `CHROME_PATH`). The production image is built with `npm ci --omit=dev`, so Playwright never enters it, and `npm test` does not start a browser.

The first URL must be a game server started with `TENURE_TEST_MODE=1`; the second, optional one the same image without it. They are told apart by `/api/config`. Only win-case needs the normal one, because test-mode Results never reach the leaderboard (`tenure` TEST-MODE); without it win-case is `Not run`. Never pass the shared browser URL as the normal one: win-case stores a Result there.

How the game is driven, so that every case repeats (`tenure.verification` REPEATABLE):

- Rounds are started with the test panel of the page (seed, Impostor, first room) in test mode, or with `?seed=` in normal mode. Sabotages are started with the panel's buttons. The page is opened with `?debug`, which exposes the round as `window.tenureRound`.
- **controls** and **jam-case** use real keyboard and mouse events (WASD, arrow keys, pointer, left click, Shift, 1, 2, 3, Space).
- The long cases (a whole round, a loss, accusations) give the player Actor a computer Controller (`verification/e2e/harness.mjs`), which the rules treat like a human one (`tenure` ACTOR-CONTROL). It reads only `observe(state)` and runs in fixed simulation steps, so the same seed and image always give the same round. It changes no game state.
- The harness wraps the round's event consumer and the view's `shot`, `flatActor`, `healthBar` and `flatServer` to record what happened and what was drawn.
- Every value a case compares with is read from the intents at run time: Records Weapon, Tuning, Sabotage and RepairWay of `tenure.gameplay`, the gates and their `blocking` from `tenure.verification` Record QualityGate and `tenure.rotation_4` Record NewGate, and the frame heights from `tenure.rotation_4` Record ProposedValue. Times use TIME-TOLERANCE and the test-mode log times.

| Gate | Seed, settings | What the case checks |
| --- | --- | --- |
| `controls` | `qa-e2e-controls`, test mode, Impostor a1, room 1, real input | Aim follows the pointer; a click fires; a held click at an enemy gives a Hit, drawn with a flash and a changed health bar; every player shot is drawn and ends at the first wall, cover or target on its path; after the room is cleared, on an open spot, each of WASD and the arrow keys moves the player |
| `room-flow` | `qa-e2e-run-1`, test mode, Impostor from the seed, room 1, Controller "toExit" 6 s, then "run" | The closed exit holds the player; after every step no exit is open while enemies remain; each room is left only after it was cleared; the Server is only in room 5, is hit only there, and the HUD and the play field show its health every 0.5 s there; the round is won by destroying the Server |
| `weapons` | same run | Start with the red-pen alone; the chests of rooms 2 and 3 hold the other two weapons; never more than two; with both places full E replaces the held weapon; Q switches; each weapon's damage, pellets, rate (steps between shots), range and spread equal Record Weapon |
| `allies` | same run, and `qa-e2e-allies` with Impostor a1, a2, a3 | Three Allies, one Impostor; every Ally fires and Ally shots hit enemies; at the same step the play field (pixels), HUD and texts are identical whichever Ally is the Impostor |
| `win-case` | drawn by the game in normal mode (FRESH-ROUNDS) from a fixed `Math.random` (start 2, override with `E2E_NORMAL_RANDOM`), today `3gp4uexm9b` | All rooms cleared, the Server destroyed, the win outcome with reason, time, rooms and Impostor shown, and the Result found in `/api/leaderboard` |
| `loss-case` | `qa-e2e-loss`, test mode, room 4, Controller "walkIn" (never fires) | Health reaches 0 before the final room, no Server hit, the loss outcome with reason, time, rooms and Impostor, and "not stored" |
| `jam-case` | `qa-e2e-jam`, test mode, Impostor a1, room 1 cleared first, real input | Three times weapon-jam from the panel: warning and glitch during the tell, the jam after the stated tell time, the jam shown, no shot while jammed, movement as Record RepairWay allows; minigame (one miss with its penalty, then three hits), wait (12 s, progress kept while switching to mash for 1 s), mash (Space at 8 per second); the weapon fires again after each |
| `impostor-case` | `qa-e2e-impostor`, test mode, Impostor a2, room 1 cleared first, Controller "accuse" (Shift + fire) | A Hit on the Impostor during the back-shot tell cancels it; a non-destroying Hit on a genuine Ally costs nothing, destroying it costs `wrongAccusationDamage` and `wrongAccusationSeconds`; destroying the Impostor ends its sabotages |
| `assets-complete` | texture files of the running image | Every manifest key has a file, it loads, its size is frame width × frames by frame height, and the game loaded it (no fallback) |
| `assets-scale` | texture files of the running image | Opaque height in every frame: player, ally-1 to ally-3, grunt, drone ≥ 24 of 32 px, slide-bot ≥ 36 of 48, Server ≥ 48 of 64 (also their `-walk` and `-shoot` strips once they have files) |
| `e2e-smoke` | all of the above | Every selected case ran to its end and the page raised no error |

The report (default `verification/e2e/report.json`, ignored by git) holds one CaseResult per gate with `outcome`, `seed`, `settings`, `expected`, `seen` and every single check. A gate that waits for an open row of `tenure.rotation_4` Record Decision is reported as `Pending decision` with the row id and the `observed` outcome, and blocks nothing; today that is `jam-case` (M4, the repair keys). `Pending decision` is not a value of Record CaseResult `outcome` (`tenure.verification`), so every CaseResult also carries `observed` (`Passed`, `Failed` or `Not run`), and a pending one its `decision`. The run exits 1 when a blocking gate is `Failed` or `Not run`; `assets-complete` and `assets-scale` are not blocking yet.

Each case runs on its own: an error in one case marks that gate `Failed` with `seen` starting `error:` and the next case still runs. When the shared test-mode session cannot start (for example the page never shows `#start-run` because the client script does not load), every case of that session is `Failed` with the step that failed. Page errors and console errors raised during a case are added to its `seen` and `pageErrors`. A broken image therefore still gives one line and one CaseResult per gate, the summary and the report, and exit code 1. Exit code 2 means the runner itself could not run: wrong arguments, no URL answering `/api/config` in test mode, or Chrome not starting; then no report is written. An error of the script itself after Chrome started still writes the report, with the gates it did not reach as `Not run`, and exits 2.

A fixed seed is chosen so that its case reaches the state it checks. When an intended change of the rules or of `rooms.json` makes a case stop short (for example the Controller no longer wins), the case fails and names what it saw; Quality Control then picks a new seed in `SEEDS` of `run.mjs` and records it.

### Step for `.github/workflows/build.yml` (Deployment, WP E1)

Between "Smoke test the container" and "Push", so that a failed blocking gate pushes nothing (`e2e-smoke`):

```yaml
      - name: Browser checks (Quality Control, WP Q3)
        if: steps.existing.outputs.digest == '' && steps.meta.outputs.file == 'Dockerfile'
        env:
          REF: ${{ steps.meta.outputs.image }}:${{ steps.meta.outputs.version }}
        run: |
          docker run -d --name e2e-test -p 18080:8080 -e TENURE_TEST_MODE=1 --memory 192m --cap-drop ALL "$REF"
          docker run -d --name e2e-normal -p 18081:8080 --memory 192m --cap-drop ALL "$REF"
          for port in 18080 18081; do
            timeout 30 sh -c "until curl -fs http://localhost:$port/api/config >/dev/null; do sleep 1; done"
          done
          npm run verify:e2e -- http://localhost:18080 http://localhost:18081 \
            --out e2e-report.json --digest "$(docker image inspect -f '{{.Id}}' "$REF")"

      - name: Keep the browser check report
        if: always() && hashFiles('e2e-report.json') != ''
        uses: actions/upload-artifact@v4
        with:
          name: e2e-report
          path: e2e-report.json
```

It relies on `npm ci` of the step "Tests" and on Google Chrome of the `ubuntu-latest` runner. Before the push the manifest digest does not exist yet, so the report names the local image id; the Evidence (Q6) names the pushed digest.
