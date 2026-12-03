# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://tenure.5-222-0-179.sslip.io** (version: `/version.json`)

Primary target: DigitalOcean App Platform at https://the-art-of-tenure-druw3.ondigitalocean.app/. Its runbook is part of work package E4 of [`tenure.rotation_4`](../aim/tenure/rotation_4/tenure.rotation_4.aim). The SSH server under [Server](#server) is the secondary target.

## Flow

![Release pipeline: a merge to main is tested, built and published; Quality Control checks that image; Deploy release starts exactly that image on the server, checks the shared URL and records the release or rolls back](pipeline.png)

Source: [`pipeline.html`](pipeline.html). After a change to the flow, edit it and export `pipeline.png` again at scale 2.

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision, image digest, the state of `latest` and the exact `docker run` command by digest. That summary is what Quality Control receives. It ends in machine-readable lines (`image=`, `version=`, `revision=`, `digest=`, `latest -> <version> <digest>`); the same values are outputs of the job `publish` and a "Release candidate" annotation of the run.
   Before the push, Build image runs the tests, checks the running game container with `smoke-test.sh` and runs Quality Control's checks (below). A failure in any of them pushes nothing. A rerun keeps an already published image, but only if its revision label is this commit; otherwise it fails. Pull requests, also from forks, run all checks in the job `build` with read-only rights and push nothing; only the job `publish` on `main` may write packages. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`

   **What the smoke test checks.** It starts the image with the server's limits (192 MB, no capabilities, read-only root with a tmpfs `/tmp`) on a fresh volume and prints one `PASS <check>` line per check: `health`, `version-json` (exactly `{"version":…,"revision":…}`), `start-page`, `shared-code`, `non-root`. Then it registers an alias `smoke-<random>` (`POST /api/aliases`), submits one valid Result under it (`POST /api/results`) and finds it in `GET /api/leaderboard` (`alias-registered`, `result-submitted`, `result-in-leaderboard`). It replaces the container on the same volume and checks that the Result is still listed (`results-kept`, RESULTS-KEPT), that the alias cannot be registered again (`alias-kept`) and that its key still works (`key-kept`, ALIAS-KEY). It uses only these three endpoints. It ends with `OK: …`. The HTTP checks are in `checks.sh`, which also runs against `npm start` (needs curl and jq): `./deploy/checks.sh create http://localhost:3000 dev` prints the alias and key; after a server restart on the same `DB_PATH`, `./deploy/checks.sh kept http://localhost:3000 dev <alias> <key>` checks them. These checks write an alias and a Result, so never run them against the shared URL.
2. **Deploy release** (`.github/workflows/deploy.yml`) is started by hand under *Actions → Deploy release → Run workflow* with the version and a link to QC's passed round check. It resolves the image digest, so exactly the checked image goes live, and runs `deploy.sh` on the server. Then it checks the public URL and writes a GitHub Release as the release record. If the check fails, it rolls back.

## Image tags

All tags live in `ghcr.io/nemicko/the-art-of-tenure`. The GHCR package is **public**, so anyone (and the hosting platform) can pull without credentials; keep it public.

| Tag | Set by | Meaning |
|---|---|---|
| `:<sha12>` | Build image, job `publish` | One image per commit on `main`, pushed once and never overwritten (RELEASE-ID). A rerun reuses it only if its label `org.opencontainers.image.revision` is the same commit. |
| `:latest` | Build image, step *Move latest* | The newest build of `main` that passed tests, smoke test and Quality Control's checks; delivered automatically (Deployment, E4). It points to the same digest as its `:<sha12>`; nothing is rebuilt. It moves only forward: when the commit is the head of `main` or newer than the commit `latest` names now. A rerun of an old commit leaves it alone. |
| `:stable` | Deploy, promote job (E4), by hand | A build that Quality Control checked and passed. Build image never sets it. |

Every delivery resolves a tag to its digest once and ships that digest (SAME-BUILD). Deploy release accepts only a 12-character SHA as version, so `latest` and `stable` can never be its input.

## Quality Control checks in Build image

Build image runs Quality Control's own checks against the image it has just built, after `smoke-test.sh` and before the push (gate `e2e-smoke`, TESTED-BUILD). Each check turns on by itself when its file exists; until then the step writes a `::notice::` and passes. They run on pull requests too.

| Check | Runs when | Receives | Must return |
|---|---|---|---|
| Container check | `verification/smoke.sh` exists | `bash verification/smoke.sh <image-ref>`; env `EXPECTED_VERSION` (12-char SHA) and `EXPECTED_REVISION` (full SHA) | exit code 0 = pass, anything else = fail |
| Browser checks | `package.json` has the script `verify:e2e` | `npm run verify:e2e -- <url>`, with `url` like `http://127.0.0.1:32768` of a container started from the image with `TENURE_TEST_MODE=1`, `--memory 192m --cap-drop ALL`; same env as above | exit code 0 = pass, anything else = fail |

Notes for Quality Control:

- `<image-ref>` is the local tag `ghcr.io/nemicko/the-art-of-tenure:<sha12>`. Before the push it exists only in the runner's Docker and has no registry digest yet, so the script starts it with `docker run` as given and must not pull. It cleans up its own containers and volumes.
- `smoke.sh` is called through `bash`, so it needs no executable bit. `npm ci` has run, so dev dependencies are installed. The runner (ubuntu-latest) has Google Chrome; a script that needs a Playwright browser installs it itself, e.g. in a `preverify:e2e` script.
- Time limits: 15 minutes for the container check, 20 for the browser checks.
- A failure fails the run, pushes nothing and leaves `latest` where it was. The container's log is printed after a failed browser check.

## Contract for the game image

The placeholder in `deploy/placeholder/` follows these rules, and the real game image must follow them too. `build.yml` builds the `Dockerfile` in the repository root when there is one, and the placeholder otherwise.

- Serves HTTP on port **8080** as a non-root user. All Linux capabilities are dropped.
- Accepts the build args `APP_VERSION` and `SOURCE_REVISION`.
- Serves `GET /version.json` → `{"version":"<APP_VERSION>","revision":"<SOURCE_REVISION>"}`, and shows the version somewhere in the game.
- Keeps data that must survive a deployment (e.g. leaderboard) only under `/data`. That directory is a persistent volume, and its path is also in `TENURE_DATA_DIR`. The game starts cleanly when `/data` is empty, and it creates the database there.
- Writes nothing else at runtime except temporary files in `/tmp`. `compose.yml` runs it with a read-only root file system and a 16 MB tmpfs on `/tmp`. The image itself does not need a read-only root, because App Platform runs it on a writable, ephemeral file system.
- Has a `HEALTHCHECK` that uses only busybox `wget`. The container is healthy when `/version.json` names `$TENURE_VERSION` and `/api/health` answers `"ok":true`. Checks run every 5 s and the start period is 20 s, so a working container is `healthy` within 30 s (gate `container-health`). `compose.yml` repeats the check, so older images are checked too. `smoke-test.sh` waits for this state. `/api/health` still reports the `package.json` version, so the version is read from `/version.json` (open item for Development · Online).
- Stays within **192 MB RAM**. The server is small (1 CPU, 1 GB).
- Never runs with `TENURE_TEST_MODE` at the shared URL (TEST-MODE). `compose.yml` leaves it unset, and `deploy.sh` rejects a version whose `/api/config` does not report `"testMode":false`.

## Server

- Stack in `/root/tenure` on the shared server: `compose.yml`, `Caddyfile`, `deploy.sh`, `.env` (host name only), `state/`, `releases.log`.
- Caddy terminates HTTPS on port 443 (Let's Encrypt) and redirects port 80, including the bare IP, to the shared URL.
- The CI key in `authorized_keys` is restricted to `deploy.sh` (forced command). It can only run `deploy <version> <image@digest> [latest|stable]`, `rollback`, `restart` or `status`.
- Every `deploy`, `rollback` and `restart` follows the same steps:
  1. Pull the image by digest.
  2. Recreate the game container, also when the digest is unchanged.
  3. Wait at most 30 s for Docker's health state `healthy`.
  4. Start or keep Caddy. In `compose.yml`, Caddy depends on `service_healthy`.
  5. From inside the Caddy container, check that the game serves a startable round: `/version.json` names the version, and the start page loads `src/main.js`. `src/main.js`, `src/round.js` and `shared/sim.js` are served, and `/rooms.json` has rooms. `/api/config` reports `"testMode":false`, and `/api/leaderboard` answers.
- If any step fails, the version that ran before is started again with the same checks. That is the previous delivery when the same image ran before. Only a successful run writes a line to `releases.log`: time, version, image, `channel` (default `latest`), `action` (deploy, rollback or restart) and the replaced version.
- `status` prints `RUNNING_VERSION`, `RUNNING_IMAGE`, `RUNNING_CHANNEL`, `GAME_STATE` and `GAME_HEALTH`.
- Manual use with an admin key: `ssh root@<server> /root/tenure/deploy.sh status|rollback|restart`.

## Repository settings (once)

| Kind | Name | Content |
|---|---|---|
| Secret | `DEPLOY_SSH_KEY` | private CI deploy key |
| Variable | `DEPLOY_SSH_TARGET` | `root@5.222.0.179` |
| Variable | `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -t ed25519 5.222.0.179` output |
| Variable | `TENURE_HOST` | `tenure.5-222-0-179.sslip.io` |
| Environment | `production` | optional: required reviewers = deployment group |

No credentials belong in this repository.
