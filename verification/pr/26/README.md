# QC tests for PR #26: Deployment E3, smoke test checks retention through aliases and results

PR #26 (`deployment/E3-retention-check`, head `504e97c`) delivers work package **E3** and Handoff row **H6** of `tenure.rotation_4`. It replaces the `/api/levels` retention check in `deploy/smoke-test.sh` with checks in the new `deploy/checks.sh`, which use `/api/aliases`, `/api/results` and `/api/leaderboard`. This unblocks **O5**, which removes `/api/levels` and `/api/players` (`tenure` LEVEL-FROM-SEED, STORE-LOCAL). The PR was merged into `main` as `40eafa7` while these tests were written.

## How to run

```sh
verification/pr/run.sh 26            # QC tests against the PR head (node:22-alpine on a Node 20 host)
verification/pr/run.sh 26 --base     # the same tests against origin/main
verification/pr/26/docker-check.sh   # on the host: HTTP tests with bash/curl/jq, and the real smoke test in docker
```

`node:22-alpine` has no bash, curl or jq. In `run.sh`, the HTTP tests in Part B are skipped and give the reason. `docker-check.sh` runs them on the host.

## `deploy-checks.test.js`

Part A reads the scripts and runs anywhere. Part B runs `deploy/checks.sh static|create|kept` against a fake game server (`node:http`) started inside the test. The fake server checks each submitted Result with the real `shared/resultRules.js` `checkResult`. It answers 404 for `/api/levels` and `/api/players`, as the server will after O5. The leaderboard has the same rank order and the same 200-row limit as `server/db.js`. To simulate a container recreated on the same volume, the test calls `recreate()`, which can apply a defect.

| Test (label) | What it checks | PR head | main before E3 (`551bb63`) |
| --- | --- | --- | --- |
| [E3] checks.sh exists and smoke-test.sh sources it | new file, `source "$(dirname "$0")/checks.sh"` | pass | fail |
| [H6] no `/api/levels` in smoke-test.sh, checks.sh | ready_when of H6 | pass | fail |
| [O5] nothing under `deploy/` names `/api/levels` or `/api/players` | the `deploy` part of O5's done grep | pass | fail |
| [E3] only `/api/health`, `/aliases`, `/results`, `/leaderboard` | the done of E3 (health is the image contract) | pass | fail |
| [RESULTS-KEPT] create, stop, rm, start, kept on one volume | order and the shared `$volume:/data`, with no volume rm in between | pass | fail |
| [image-contract] limits, non-root, exact version.json | `--memory 192m`, `--cap-drop ALL`, `id -u`, exact `{"version","revision"}` | pass | fail |
| [E3] bash -n | both scripts parse | pass (skipped in alpine) | fail |
| [RESULTS-KEPT] create and kept pass on a server that keeps data | PASS lines `alias-registered`, `result-submitted`, `result-in-leaderboard`, `results-kept`, `alias-kept`, `key-kept`; the retry stores nothing; no request to levels or players | pass | fail |
| [RESULT-PLAUSIBLE] the smoke Result passes `checkResult` | the Result the script sends is valid | pass | fail |
| [RESULTS-KEPT] wiped data, Results lost | `kept` exits non-zero and names RESULTS-KEPT | pass | fail |
| [ALIAS-KEY] alias registrable again, key rejected | `kept` fails at `alias-kept` or `key-kept` | pass | fail |
| [SUBMIT-ONCE] the retry stores the Result again | `kept` fails ("2 times") | pass | fail |
| [E3] Result not in leaderboard, `/api/aliases`, `/results`, `/leaderboard` or `/health` missing, leaderboard not a list, health without generatorVersion, no server ("no answer"), unknown command (exit 2) | the script exits non-zero on each defect | pass | fail |
| [TEST-MODE] server in test mode | `create` fails with 403, because a test-mode server stores no Results | pass | fail |
| [image-contract] static, good and bad | passes on the exact version.json, start page and shared code; fails on an extra field, another version, no start page or no shared code | pass | fail |
| [RESULTS-KEPT] smoke Result found with 200 better Results | **todo**, a known limit (finding F1) | todo (fails) | todo |

## `docker-check.sh`

It runs the tests above on the host against the PR head (expected: pass) and against `main` before E3 (expected: fail). It then runs the PR's `deploy/smoke-test.sh` against `ghcr.io/nemicko/the-art-of-tenure:668e2e12323c` and against variants built `FROM` it:

| Run | Expected | Label |
| --- | --- | --- |
| real image | pass | RESULTS-KEPT, ALIAS-KEY, image-contract |
| `post-o5`: `/api/levels` and `/api/players` answer 404 | pass | H6, O5 |
| `db-outside-data`: `DB_PATH=/tmp/...` | fail (RESULTS-KEPT) | RESULTS-KEPT, STORE-LOCAL |
| `wipe-on-start`: deletes `/data/tenure.sqlite*` at start | fail (RESULTS-KEPT) | RESULTS-KEPT |
| `test-mode`: `TENURE_TEST_MODE=1` | fail (403 test-mode) | TEST-MODE |
| `as-root`: `USER root` with writable `/data` | fail (runs as root) | image-contract |
| real image with the wrong version | fail (version.json) | image-contract, SAME-BUILD |
| smoke-test.sh before E3 on the real image, then on `post-o5` | pass, then fail ("cannot create a level") | H6: why E3 was needed |
| PR `checks.sh create` on a real server with 200 Results of 1 cleared room | fail (finding F1) | RESULTS-KEPT |

## Findings

- **F1 (Deployment, low):** `board_count` reads only `GET /api/leaderboard?limit=200`, the maximum. The smoke Result is a loss with 0 rooms cleared, so it ranks below every win and every loss with at least 1 room cleared. On a database with 200 or more such Results, `create` and `kept` report "0 times in the leaderboard" even though the Result is stored. The smoke test itself is not affected, because it uses a fresh volume. The README says `checks.sh` also runs against `npm start` on an existing `DB_PATH`, and there it would fail wrongly. This was confirmed against the real image. A possible fix is a Result that ranks first, such as a fast win, or a lookup that does not depend on rank.
- **F2 (Deployment, cosmetic):** When `/api/health` fails inside `result_body`, `fail` runs in a command substitution. The script still POSTs an empty body, prints a second, misleading `FAIL: submit result: HTTP 403`, and exits non-zero. The exit code is correct; only the message is confusing.
- **F3 (Quality Control, runner):** `verification/pr/run.sh` fails on this host when `/tmp` is a tmpfs: `git clone --local` cannot hard-link across devices. Also, `node_modules` that docker creates is owned by root, so the `rm -rf` in its EXIT trap fails and the script exits 1 although "QC tests: Passed; npm test: Passed". Workaround: `TMPDIR=/var/tmp`, then delete the leftovers with docker.
- **Note:** `run.sh 26 --base` now runs against an `origin/main` that already contains PR #26, so all QC tests also pass there. `docker-check.sh` runs the tests against the state before E3 (the first parent of the merge, `551bb63`): 30 fail and 1 is todo.
- **Note:** The smoke test recreates the container with the same image. It does not show RESULTS-KEPT across two different versions, that is, migrations (STORE-LOCAL, ROLLBACK). That stays with the delivery gate `results-kept` (E4, Q6).
