# QC acceptance tests for PR #27

Pull request #27, `management/takeover-process`: "Add TakeOverRole process and current rotation entry point". It adds `scripts/rotation-status.js`, `test/rotationStatus.test.js` and `.github/workflows/rotation-check.yml`, and it changes `AGENTS.md` (rule 10), `README.md` (section "Current rotation") and `aim/tenure/rotation_4/tenure.rotation_4.aim`.

Run:

```sh
verification/pr/run.sh 27          # against the head of the PR
verification/pr/run.sh 27 --base   # against origin/main: fails, because the script does not exist there
```

Each test name starts with the label of the requirement in `tenure.rotation_4` that it checks.

| File | What it checks |
| --- | --- |
| `helpers.js` | A separate reader for Records, schema enums, sections and AIM addresses. It also spawns the script and makes temp fixtures. It is not a test file. |
| `rotation-status.test.js` | The script as a black box (`--file`, `--check`, `--report`, `--branch`, `--files`) on intents built in a temp dir. It covers the five error classes of AUTO-OVERSIGHT (a), the to-do lists (ASK-EARLY, RECEIVE-CHECKED, WAIT-WITHOUT-GUESSING, DECISION-FIRST), BRANCH-NAME, the area, exit codes, CRLF, values outside the enums, missing fields, empty and missing Records, and a Record name that is a prefix of another. |
| `rotation-intent.test.js` | The real `tenure.rotation_4`, read separately and compared with `--report`: the counts, the rows to request, receive or unblock, and each role's rows. It also checks HANDOFF-ROWS and GIVE-ON-DONE, that every `aim:` link and every label resolves, the README role table and its pages, AGENTS.md rule 10, RoleSwitch step 7, CloseRotation step 4 and FILE-AREAS for the files the PR adds. |
| `rotation-workflow.test.js` | Parses `rotation-check.yml` with a small block-YAML reader. It checks the triggers, that the check job runs `--check --branch --files` on every pull request with pipefail, the overview schedule (twice a day, plus `workflow_dispatch`), the `management` issue, the permissions and the Node version. |

Tests marked `todo` show behaviour that no requirement decides yet: values outside an enum and duplicate ids are not reported as errors. They do not fail the run. They are open questions for Management.
