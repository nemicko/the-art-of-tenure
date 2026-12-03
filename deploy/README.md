# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://the-art-of-tenure-druw3.ondigitalocean.app** (version: `/version.json`). It runs on DigitalOcean App Platform. The team's own server (`tenure.5-222-0-179.sslip.io`, section Server) is the second delivery target and does not answer at the moment.

Primary target: DigitalOcean App Platform at https://the-art-of-tenure-druw3.ondigitalocean.app/. Its runbook is part of work package E4 of [`tenure.rotation_4`](../aim/tenure/rotation_4/tenure.rotation_4.aim). The SSH server under [Server](#server) is the secondary target.

## Flow

![Release pipeline: a merge to main is tested, built and published; Quality Control checks that image; Deploy release starts exactly that image on the server, checks the shared URL and records the release or rolls back](pipeline.png)

Source: [`pipeline.html`](pipeline.html). After a change to the flow, edit it and export `pipeline.png` again at scale 2.

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision, image digest, the state of `latest` and the exact `docker run` command by digest. That summary is what Quality Control receives. It ends in machine-readable lines (`image=`, `version=`, `revision=`, `digest=`, `latest -> <version> <digest>`); the same values are outputs of the job `publish` and a "Release candidate" annotation of the run.
   Before the push, Build image runs the tests, checks the running game container with `smoke-test.sh` and runs Quality Control's checks (below). A failure in any of them pushes nothing. A rerun keeps an already published image, but only if its revision label is this commit; otherwise it fails. Pull requests, also from forks, run all checks in the job `build` with read-only rights and push nothing; only the job `publish` on `main` may write packages. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`

   **What the smoke test checks.** It starts the image with the server's limits (192 MB, no capabilities, read-only root with a tmpfs `/tmp`) on a fresh volume and prints one `PASS <check>` line per check: `health`, `version-json` (exactly `{"version":…,"revision":…}`), `start-page`, `shared-code`, `non-root`. Then it registers an alias `smoke-<random>` (`POST /api/aliases`), submits one valid Result under it (`POST /api/results`) and finds it in `GET /api/leaderboard` (`alias-registered`, `result-submitted`, `result-in-leaderboard`). It replaces the container on the same volume and checks that the Result is still listed (`results-kept`, RESULTS-KEPT), that the alias cannot be registered again (`alias-kept`) and that its key still works (`key-kept`, ALIAS-KEY). It uses only these three endpoints. It ends with `OK: …`. The HTTP checks are in `checks.sh`, which also runs against `npm start` (needs curl and jq): `./deploy/checks.sh create http://localhost:3000 dev` prints the alias and key; after a server restart on the same `DB_PATH`, `./deploy/checks.sh kept http://localhost:3000 dev <alias> <key>` checks them. These checks write an alias and a Result, so never run them against the shared URL.
2. **Deploy latest** (`.github/workflows/deploy-latest.yml`) is the continuous stage. It starts by itself after every green Build image run on `main` and delivers that build, if `:latest` still names it. Quality Control has not checked this build. It writes no GitHub Release; the summary of the run is the record. Until the target is set up it only prints a notice.
3. **Deploy release** (`.github/workflows/deploy.yml`) is the stable stage. A Deployer starts it by hand with the version and the link of QC's passed *QC evidence* issue. It refuses anything else (see "What Deploy release checks"), delivers the checked image, moves the tag `:stable` to it and writes a GitHub Release as the release record.

Both stages deliver through `deploy/deliver.sh`: the image is named by its digest, the shared URL must then show the version in `/version.json`, and if it does not, what ran before is put back. The picture above still shows the stable stage only.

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

The exact commands are in "First delivery, step by step". No credentials belong in this repository.

| Kind | Name | Target | Content |
|---|---|---|---|
| Variable | `DEPLOY_TARGET` | both | `digitalocean` (default when unset) or `ssh` |
| Variable | `TENURE_HOST` | both | host name of the shared URL, without `https://` |
| Variable | `DO_APP_ID` | digitalocean | id of the app, from `doctl apps list` |
| Secret | `DIGITALOCEAN_ACCESS_TOKEN` | digitalocean | DigitalOcean token that may read and update the app |
| Variable | `DEPLOY_SSH_TARGET` | ssh | `root@<server>` |
| Variable | `DEPLOY_KNOWN_HOSTS` | ssh | output of `ssh-keyscan -t ed25519 <server>` |
| Secret | `DEPLOY_SSH_KEY` | ssh | private CI deploy key |
| Environment | `production` | both | holds the secrets; deployments from `main` only; no required reviewers |

## First delivery, step by step

State on 2026-12-03: neither workflow has delivered anything, no variable or secret is set, and no `qc-evidence` issue or label exists. The shared URL serves `668e2e12323c`, put there by hand by whoever has the DigitalOcean account. **Who that is, is not known to the Deployment role: ask the team first.** Steps 1 and 2 need that person and a repository admin. `<…>` marks a value to fill in. Never write a real token or key into a file of this repository, an issue or a chat.

### 1. Prepare the target

**DigitalOcean App Platform (default).** Done by the person with DigitalOcean access, with [`doctl`](https://docs.digitalocean.com/reference/doctl/) logged in:

```sh
doctl apps list --format ID,Spec.Name,DefaultIngress     # the ID is DO_APP_ID
doctl apps spec get <app-id>                             # compare with .do/app.yaml
doctl apps update <app-id> --spec .do/app.yaml --wait    # only after comparing, see below
```

- [`.do/app.yaml`](../.do/app.yaml) is a proposal: GHCR image `nemicko/the-art-of-tenure`, port 8080, health check `/version.json`, smallest instance. Keep the name, the region and an existing `DATABASE_URL` of the running app. The workflows need exactly one component with that GHCR image and change nothing else in the spec.
- App Platform ignores the `HEALTHCHECK` of the image and uses the health check of the spec. A new deployment takes over only when it passes.
- **Results are lost on every deployment and restart until `DATABASE_URL` is set.** App Platform keeps no files, so the SQLite file under `/data` starts empty each time. See "Where `DATABASE_URL` goes".
- Create a token for the workflows under *API → Tokens*: custom scopes, App Platform read and update only, with an expiry date. It is used in step 2 and nowhere else.

**The team's own server (`DEPLOY_TARGET=ssh`).** Done by the server admin, as root:

```sh
mkdir -p /root/tenure && cd /root/tenure
# copy deploy/server/compose.yml, Caddyfile and deploy.sh from main into this directory
cp <checkout>/deploy/server/env.example .env             # then set TENURE_HOST in .env
chmod 700 deploy.sh && chmod 600 .env

# a key pair for the workflows only; the private half goes into step 2 and is then deleted
ssh-keygen -t ed25519 -N "" -C tenure-ci -f /root/tenure-ci
echo "restrict,command=\"/root/tenure/deploy.sh\" $(cat /root/tenure-ci.pub)" >> /root/.ssh/authorized_keys
```

- `/root/tenure` then holds `compose.yml`, `Caddyfile`, `deploy.sh` and `.env`; `deploy.sh` adds `state/` and `releases.log`. Docker with the compose plugin must be installed, ports 80 and 443 open, and the host name of `TENURE_HOST` must point at the server.
- The `authorized_keys` line lets that key run `deploy.sh` only (`deploy <version> <image>`, `rollback`, `status`): no shell, no forwarding.
- Record the host key on any machine with `ssh-keyscan -t ed25519 <server> > known_hosts.txt`, and compare its fingerprint (`ssh-keygen -lf known_hosts.txt`) with the server's own (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`, run on the server).

### 2. Set variables and secrets

Done by a repository admin. `gh secret set` without `--body` asks for the value, so it stays out of the shell history.

```sh
R=nemicko/the-art-of-tenure

# the environment that holds the secrets: only main may deliver, nobody has to approve
gh api -X PUT repos/$R/environments/production \
  -F "deployment_branch_policy[protected_branches]=false" \
  -F "deployment_branch_policy[custom_branch_policies]=true"
gh api -X POST repos/$R/environments/production/deployment-branch-policies -f name=main

# DigitalOcean
gh variable set DEPLOY_TARGET -R $R --body digitalocean
gh variable set TENURE_HOST   -R $R --body the-art-of-tenure-druw3.ondigitalocean.app
gh variable set DO_APP_ID     -R $R --body <app-id>
gh secret   set DIGITALOCEAN_ACCESS_TOKEN -R $R --env production

# only for the team's own server, in place of the DigitalOcean block
gh variable set DEPLOY_TARGET      -R $R --body ssh
gh variable set TENURE_HOST        -R $R --body <host name of the server>
gh variable set DEPLOY_SSH_TARGET  -R $R --body root@<server>
gh variable set DEPLOY_KNOWN_HOSTS -R $R < known_hosts.txt
gh secret   set DEPLOY_SSH_KEY     -R $R --env production < <private key file>   # then delete the file

gh variable list -R $R; gh secret list -R $R --env production                    # names only
```

Do not add required reviewers to `production`: Deploy latest would wait for an approval after every merge. From the next green Build image run on, Deploy latest delivers by itself. Until everything is set it prints "Not delivered … missing: …" with the names that are still missing and stays green, and Deploy release fails in its step *Check the configuration* with one error per missing name.

### 3. Quality Control records the Evidence

1. Create the labels once: `gh label create qc-evidence -R $R`, likewise `qc-delivery` and `qc-finding`.
2. Take version, source revision and image digest from the summary of the Build image run of the candidate.
3. Run every gate against `ghcr.io/nemicko/the-art-of-tenure@<digest>`. Record a result (alias and score) at the shared URL, so that `results-kept` can be checked after the delivery.
4. Only then open an issue with the template *QC evidence*. Fill in the three lines at the top exactly, for example:

   ```text
   Version: 668e2e12323c
   Digest: sha256:<64 hex characters from the build summary>
   Verdict: Passed
   ```

   Keep the title `QC evidence: 668e2e12323c` and give every row of *Cases* its outcome.
5. Do not edit the text afterwards; comments are fine. An edited Evidence is refused. A correction or a new check is a new issue.

### What Deploy release checks

Before anything is delivered (`deploy/check-evidence.js`, tests in `deploy/check-evidence.test.js`):

| Check | Refused when |
|---|---|
| Link | `qc_evidence` is not `https://github.com/nemicko/the-art-of-tenure/issues/<number>`, or the number is a pull request or an issue moved elsewhere |
| Label | the issue does not carry `qc-evidence` |
| Author | the issue was opened by someone without access to the repository. The template sets the label for anyone, so the label alone proves nothing |
| Version | the title does not contain the version, or the line `Version:` names another one |
| Verdict | the line `Verdict:` is not exactly `Verdict: Passed`, or there is a second such line |
| Digest | the line `Digest:` differs from the digest that `:<version>` resolves to now (SAME-BUILD) |
| Cases | a row with Blocking = yes has an outcome other than Passed, or there is no such row |
| Unedited | GitHub records an edit of the issue text (`lastEditedAt`, edit history). Comments, labels and closing do not count. Text inside `<!-- -->` is ignored |

### 4. Deliver the stable release

Done by a Deployer with write access, from `main`:

```sh
gh workflow run deploy.yml -R $R --ref main \
  -f version=<12-char version> \
  -f qc_evidence=https://github.com/nemicko/the-art-of-tenure/issues/<number>
gh run list -R $R --workflow deploy.yml --limit 1      # then: gh run watch -R $R <run id>
```

Both stages share one queue. A Deploy release that waits behind a running delivery can be replaced by a newer waiting run; start it again then.

### 5. Check the delivery

```sh
curl -s https://<TENURE_HOST>/version.json       # "version" is the delivered one
gh release list -R $R --limit 1                  # "Delivered <version>"
gh release view -R $R <tag>                      # version, image digest, Evidence, time, deliverer, replaced version
docker buildx imagetools inspect ghcr.io/nemicko/the-art-of-tenure:stable --format '{{.Manifest.Digest}}'   # the digest of the Evidence
```

Then hand the link of the Release to Quality Control. They open an issue with the template *QC delivery check* (`same-digest`, `live-version`, `results-kept`). The delivery is done when that issue says Passed. Those three gates refer to the stable stage: a later Deploy latest replaces the stable release at the shared URL with the next build of `main`.

### Rollback

- **By itself.** Both workflows put back what ran before when the shared URL does not show the new version: on DigitalOcean the former app spec, on the server `deploy.sh rollback`. The run fails, `:stable` is not moved and no Release is written.
- **Back to the stable release by hand.** Start Deploy release again with the version and the Evidence link of the last good Release (`gh release list -R $R`). It is checked like any stable release.
- **A bad build of `main` keeps coming back.** Deploy latest delivers the next green build again. Revert the bad commit on `main`, or as an emergency stop disable the stage with `gh workflow disable deploy-latest.yml -R $R` and enable it again afterwards.
- **When the workflows cannot do it.** DigitalOcean: roll back to an earlier deployment in the control panel, or `doctl apps update <app-id> --spec <former spec>`. Server: `ssh root@<server> /root/tenure/deploy.sh status` and `… rollback` with an admin key.

### Where `DATABASE_URL` goes

Decision M6 (`tenure.rotation_4`): SQLite is the default, PostgreSQL is used when `DATABASE_URL` is set; Development · Online builds that in O1. The value is a credential (NO-SECRETS):

- DigitalOcean: an encrypted environment variable of the app (`type: SECRET` in the spec, value entered in the control panel). Until it is set and O1 is in the delivered image, **every deployment empties the leaderboard**; `deliver.sh` warns about a missing `DATABASE_URL` in each run.
- Server: only in `/root/tenure/.env`. `compose.yml` must pass it on to the game; that line comes together with O1.
- Never in the image, the repository, a workflow file, a repository variable, an issue or `.do/app.yaml`.
