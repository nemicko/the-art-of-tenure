# Online gates: black-box check

Quality Control's check of the online gates of `tenure.rotation_4` Record NewGate. It talks to a running game server only over HTTP and the WebSocket `/ws`, with the messages of `shared/protocol.js` (logged in with `{ t: 'hello', alias, key }` like `client/src/net.js`). It does not read or change server state directly.

## Run

Node 22.5 or newer (the server needs `node:sqlite`). On a host with an older Node, run it in `node:22-alpine`:

```sh
npm run verify:online                                   # starts server/index.js of this repository itself
npm run verify:online -- --json report.json             # also writes the JSON report
npm run verify:online -- --url http://host:8080         # checks a running instance, e.g. a container of an image
npm run verify:online -- --database-url postgres://...  # also runs online-store (or set DATABASE_URL)
npm run verify:online -- --with-postgres                # online-store against a postgres:16-alpine container it starts (needs docker)

# In a container, repository mounted read-only:
docker run --rm -v "$PWD":/app:ro -w /app node:22-alpine node verification/online/check-online.js
```

Without `--url` the script starts the server on a free port with a temporary data directory (`DB_PATH`) and stops it at the end. Test mode is off by default, so that the server stores the Result of the online round (ONLINE-RESULT) in that private database; `--test-mode` starts it with `TENURE_TEST_MODE=1` (tenure TEST-MODE), and the round case then expects no stored Result. With `--url` the script reads test mode from `/api/config`. On an instance that is not in test mode, online-round stores a Result in that leaderboard, so it runs only with `--allow-shared-results`.

Other options: `--reconnect-delay <s>` (time away in online-reconnect, default 20, below 30), `--load-seconds <s>` (measurement window, default 10), `--budget <bytes/s>` (default 20000).

Output: one line per gate, `Passed <gate>`, `Failed <gate>` or `Not run <gate>: <reason>`, with what was seen indented below; at the end every failed gate with the responsible role and the AIM address it checks (`tenure.verification` FINDING-ROUTED). Exit code 1 when any case Failed, 2 on a usage or setup error. A full run takes about one minute.

The JSON report has `version` (from `/version.json`, else `/api/health`), `sourceRevision`, `testMode`, `checkedAt`, `verdict` and `cases`. Each case uses the fields of `tenure.verification` Record CaseResult (`gate`, `outcome`, `seed`, `expected`, `seen`) and adds `settings` (seed and test mode, REPEATABLE), `measured` (stated times and rates), `checks`, `blocking` and `owner`.

## Cases

Every case uses its own fixed Seed (passed in `create`) and fresh Aliases, so another person repeats it on the same version.

| Case | Seed | What it does | Checks |
| --- | --- | --- | --- |
| `online-round` | `qc-online-round` | A host and 3 guests join one lobby by its code; the guests hold Allies a1 to a3 and send no input. Compares every state of the same tick between all browsers (without `you`, `free` and `impostorId`, which are about the browser itself). The host sends forged messages (`outcome`, `state`, an input with `hp`, `x`, `moveX: 1000`): they must be rejected or change nothing, and the player never moves faster than 5 tiles/s. The host fires until a Hit event arrives, which must reach every browser alike. The round then ends by the rules (the player stands still and loses health); every browser gets the same outcome, and `/api/leaderboard` holds exactly one Result for the host (none in test mode) although no browser called `POST /api/results`. | `tenure.online` SERVER-AUTHORITY, ONLINE-RESULT, SAME-RULES; tenure TEST-MODE |
| `controller-hidden` | same round | From the messages of that round, between start and outcome: no `lobby` message names the actor of another player, and `state.view.free` does not leave out Actors held by humans. Not a row of Record NewGate: it is the M5 part of work package O4, whose gate is online-round. | `tenure.online` CONTROLLER-HIDDEN (Decision M5) |
| `online-visible-state` | `qc-vis-1` | A host and 3 guests holding a1 to a3. The guest told it holds the Impostor keeps it and starts sabotages (exit-lock, weapon-jam, back-shot from room 3); the other two release their Ally to the computer. The host walks to each open exit and fires. Every message to the host and the two other guests is recorded until exposure or outcome. Fails when `view.impostorId` is set for them, when the Impostor is always the first key of `view.glitch` during a tell, or when `view.tellLine` starts only at the Impostor (Record Sabotage back-shot: the line runs from both glitching Allies). | `tenure.online` VISIBLE-STATE; `tenure.gameplay` FALSE-TELL, Record Sabotage back-shot |
| `online-reconnect` | `qc-online-reconnect` | A guest holds a2, the round starts, the guest's socket is cut, and after `--reconnect-delay` s (default 20 of 30) it logs in again with the same Alias and key. Passes when the first `state` names `you.actor = a2` and a2 is not offered as free. The measured time away is in the report. | `tenure.online` REMOTE-CONTROLLER; reconnectSeconds 30 |
| `online-load` | `qc-online-load` | 10 clients in one round: host and 3 guests holding a1 to a3 (inputs 30 per second) and 6 spectators. Counts the WebSocket payload bytes each browser receives over the window and compares the highest rate with 20 000 bytes/s. | `tenure.online` STATE-BUDGET (Decision M7, 20 KB/s), onlineLoadClients 10 |
| `online-store` | — | Only with `--database-url`, `DATABASE_URL` or `--with-postgres`, and only without `--url`. Server A with `DATABASE_URL` must report healthy and register an Alias; server B with an empty data directory and the same `DATABASE_URL` must refuse that Alias (409), so it lives in PostgreSQL; server C with an unreachable `DATABASE_URL` must answer `/api/health` with 503. The copy of earlier Aliases and Results is the copy script of O1 and is not checked here. | `tenure.online` ONLINE-STORE, tenure STORE-LOCAL |

The black-box player of online-visible-state finds the exit by a shortest tile path over `view.room.tiles` and treats `#`, `c`, `E`, `K`, `T`, `S` and the Allies' tiles as blocked. If a later room layout stops it, the case reports how far it came and says "Not run" when no tell could be provoked.
