# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://the-art-of-tenure-druw3.ondigitalocean.app** (version: `/version.json`). It runs on DigitalOcean App Platform. The team's own server (`tenure.5-222-0-179.sslip.io`, section Server) is the second delivery target and does not answer at the moment.

Primary target: DigitalOcean App Platform at https://the-art-of-tenure-druw3.ondigitalocean.app/. Its runbook is part of work package E4 of [`tenure.rotation_4`](../aim/tenure/rotation_4/tenure.rotation_4.aim). The SSH server under [Server](#server) is the secondary target.

## Flow

![Release pipeline: a merge to main is tested, built and published; Quality Control checks that image; Deploy release starts exactly that image on the server, checks the shared URL and records the release or rolls back](pipeline.png)

The picture shows only the stable stage (Deploy release). The continuous stage (Deploy latest, step 2 below) is not drawn yet. Source: [`pipeline.html`](pipeline.html). After a change to the flow, edit it and export `pipeline.png` again at scale 2.

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision, image digest, the state of `latest` and the exact `docker run` command by digest. That summary is what Quality Control receives. It ends in machine-readable lines (`image=`, `version=`, `revision=`, `digest=`, `latest -> <version> <digest>`); the same values are outputs of the job `publish` and a "Release candidate" annotation of the run.
   Before the push, Build image runs the tests, checks the running game container with `smoke-test.sh` and runs Quality Control's checks (below). A failure in any of them pushes nothing. A rerun keeps an already published image, but only if its revision label is this commit; otherwise it fails. Pull requests, also from forks, run all checks in the job `build` with read-only rights and push nothing; only the job `publish` on `main` may write packages. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`

   **What the smoke test checks.** It starts the image with the server's limits (192 MB, no capabilities, read-only root with a tmpfs `/tmp`) on a fresh volume and prints one `PASS <check>` line per check: `health`, `version-json` (exactly `{"version":…,"revision":…}`), `start-page`, `shared-code`, `non-root`. Then it registers an alias `smoke-<random>` (`POST /api/aliases`), submits one valid Result under it (`POST /api/results`) and finds it in `GET /api/leaderboard` (`alias-registered`, `result-submitted`, `result-in-leaderboard`). It replaces the container on the same volume and checks that the Result is still listed (`results-kept`, RESULTS-KEPT), that the alias cannot be registered again (`alias-kept`) and that its key still works (`key-kept`, ALIAS-KEY). It uses only these three endpoints. It ends with `OK: …`. The HTTP checks are in `checks.sh`, which also runs against `npm start` (needs curl and jq): `./deploy/checks.sh create http://localhost:3000 dev` prints the alias and key; after a server restart on the same `DB_PATH`, `./deploy/checks.sh kept http://localhost:3000 dev <alias> <key>` checks them. These checks write an alias and a Result, so never run them against the shared URL.
2. **Deploy latest** (`.github/workflows/deploy-latest.yml`) is the continuous stage. It starts by itself after every green Build image run on `main` and delivers that build, if `:latest` still names it. Quality Control has not checked this build. It writes no GitHub Release; the summary of the run is the record. Until the target is set up it only prints a notice. For DigitalOcean the repository variable `DO_CONTINUOUS` switches it: `on` (default when unset, the lecturer's wish) delivers, `off` prints a notice and delivers nothing. Any other value fails the run.
3. **Deploy release** (`.github/workflows/deploy.yml`) is the stable stage. A Deployer starts it by hand with the version and the link of QC's passed *QC evidence* issue. It refuses anything else (see "What Deploy release checks"), delivers the checked image, moves the tag `:stable` to it and writes a GitHub Release as the release record.

Both stages deliver through `deploy/deliver.sh`: the image is named by its digest, and the shared URL must then serve a startable round of that version. `deliver.sh` checks over HTTPS, for both targets, the same things as `deploy.sh` checks inside the server (section Server, step 5): `/version.json` names the version, the start page loads `src/main.js`, `/src/main.js`, `/src/round.js` and `/shared/sim.js` are served, `/rooms.json` has `"rooms"`, `/api/config` reports `"testMode":false` and `/api/leaderboard` answers. If any of these fails, what ran before is put back, named by its digest.

**What is live right now?** `bash deploy/status.sh [host]` is read only and changes nothing, so anyone on the team can run it. It needs curl and node; gh is optional. It prints the newest `main` with the state of its Build image run, the versions and digests of `:latest` and `:stable`, and the version at the shared URL. It ends with one verdict line. Exit code 0 means the live URL serves the newest `main` build. 1 means it is behind, and the line says where it hangs: no image yet, `:latest` not moved, or Deploy latest not run. 2 means something could not be read. Run it after every merge.

## Image tags

All tags live in `ghcr.io/nemicko/the-art-of-tenure`. The GHCR package is **public**, so anyone (and the hosting platform) can pull without credentials; keep it public.

| Tag | Set by | Meaning |
|---|---|---|
| `:<sha12>` | Build image, job `publish` | One image per commit on `main`, pushed once and never overwritten (RELEASE-ID). A rerun reuses it only if its label `org.opencontainers.image.revision` is the same commit. |
| `:latest` | Build image, step *Move latest* | The newest build of `main` that passed tests, smoke test and Quality Control's checks; delivered automatically (Deployment, E4). It points to the same digest as its `:<sha12>`; nothing is rebuilt. It moves only forward: when the commit is the head of `main` or newer than the commit `latest` names now. A rerun of an old commit leaves it alone. |
| `:stable` | Deploy release (`deploy.yml`), job `deploy`, step *Name the image stable*; started by hand | A build that Quality Control checked and passed, after it was confirmed at the shared URL. Build image never sets it. |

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
- Keeps data that must survive a deployment (e.g. leaderboard) only under `/data`. That directory is a persistent volume. The server reads the path of its SQLite file from `DB_PATH`, which the `Dockerfile` and `compose.yml` set to `/data/tenure.sqlite`. The game starts cleanly when `/data` is empty, and it creates the database there.
- Writes nothing else at runtime except temporary files in `/tmp`. `compose.yml` runs it with a read-only root file system and a 16 MB tmpfs on `/tmp`. The image itself does not need a read-only root, because App Platform runs it on a writable, ephemeral file system.
- Has a `HEALTHCHECK` that uses only busybox `wget`. The container is healthy when `/version.json` names `$TENURE_VERSION` and `/api/health` answers `"ok":true`. Checks run every 5 s and the start period is 20 s, so a working container is `healthy` within 30 s (gate `container-health`). `compose.yml` repeats the check, so older images are checked too. `smoke-test.sh` waits for this state. `/api/health` still reports the `package.json` version, so the version is read from `/version.json` (open item for Development · Online).
- Stays within **192 MB RAM**. The server is small (1 CPU, 1 GB).
- Never runs with `TENURE_TEST_MODE` at the shared URL (TEST-MODE). `compose.yml` and `.do/app.yaml` leave it unset. For both targets, `deliver.sh` refuses a version whose `/api/config` at the shared URL does not report `"testMode":false` and puts back what ran before. On the server, `deploy.sh` also checks this from inside before it switches over.

## Server

- Stack in `/root/tenure` on the shared server: `compose.yml`, `Caddyfile`, `deploy.sh`, `.env` (host name only), `state/`, `releases.log`.
- Caddy terminates HTTPS on port 443 (Let's Encrypt) and redirects port 80, including the bare IP, to the shared URL.
- The CI key in `authorized_keys` is restricted to `deploy.sh` (forced command). It can only run `deploy <version> <image@digest> [latest|stable]`, `rollback`, `restart` or `status`. `deliver.sh` passes the channel: `latest` from Deploy latest, `stable` from Deploy release.
- `deploy.sh` starts only images of one repository, named by digest: `$TENURE_IMAGE_REPO@sha256:<64 hex>`. `TENURE_IMAGE_REPO` is read from `.env`; its default is `ghcr.io/nemicko/the-art-of-tenure` (see `env.example`).
- **Once, on a server whose volume `game-data` was created by the old placeholder image:** that image ran as root, so the volume belongs to root, and the game, which runs as uid 1000 (`node`), cannot write its database there. Give it to `node` once, as root on the server: `docker run --rm -v tenure_game-data:/data alpine:3 chown -R 1000:1000 /data`. A volume created by the game image itself needs nothing.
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
| Variable | `DO_CONTINUOUS` | digitalocean | `on` (default when unset): Deploy latest delivers every green build of `main`; `off`: it delivers nothing and prints a notice. Deploy release is not affected |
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
doctl apps update <app-id> --spec .do/app.yaml --wait    # only after comparing and filling in the digest, see below
```

- [`.do/app.yaml`](../.do/app.yaml) is a proposal: GHCR image `nemicko/the-art-of-tenure`, port 8080, health check `/version.json`, smallest instance. Keep the name, the region and an existing `DATABASE_URL` of the running app. The workflows need exactly one component with that GHCR image and change nothing else in the spec.
- The image in `.do/app.yaml` is named by its digest, never by a tag; the file holds a placeholder. Before applying it, put in the digest of the version that runs now: `docker buildx imagetools inspect ghcr.io/nemicko/the-art-of-tenure:<version from /version.json> --format '{{.Manifest.Digest}}'`. After that, every delivery pins the digest itself.
- If the running app still names its image by a tag (e.g. `tag: latest`), `deliver.sh` pins the digest of the version the shared URL reports before it delivers, so that a rollback starts exactly that build. The tag `latest` itself is not used for this: Build image has moved it to the new build already. If the shared URL names no version, or that version has no image, nothing is delivered and the run says so.
- App Platform ignores the `HEALTHCHECK` of the image and uses the health check of the spec. A new deployment takes over only when it passes.
- **Results are lost on every deployment and restart until the image supports `DATABASE_URL` (Development · Online, O1) and the app sets it.** App Platform keeps no files, so the SQLite file under `/data` starts empty each time. Every delivery to App Platform warns about this. To stop the automatic deliveries until then, set `DO_CONTINUOUS=off`. See "Where `DATABASE_URL` goes".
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
- The `authorized_keys` line lets that key run `deploy.sh` only (`deploy <version> <image@digest> [latest|stable]`, `rollback`, `restart`, `status`): no shell, no forwarding.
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
gh variable set DO_CONTINUOUS -R $R --body on        # off: no automatic delivery to App Platform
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
4. Only then open an issue with the label `qc-evidence` in the Evidence format below. Name the version in the title, e.g. `QC evidence: 668e2e12323c`, and give every row of *Cases* its outcome. The Deployer who starts the delivery must not be the one who opens the issue.
5. Do not edit the text afterwards; comments are fine. An edited Evidence is refused. A correction or a new check is a new issue.

### The Evidence format Deploy release reads

**The Evidence format Deploy release reads — proposal to Quality Control to adopt in their template** (`.github/ISSUE_TEMPLATE/qc-evidence.md`, owned by Quality Control). A full example is [`fixtures/qc-evidence-example.md`](fixtures/qc-evidence-example.md); the tests build every case from it. The issue text has these three lines, each exactly once and in exactly this form:

```text
Version: <12 hex characters>
Digest: sha256:<64 hex characters, from the summary of the Build image run>
Verdict: Passed
```

and a table *Cases* with the columns `Gate | Blocking | Outcome | …`, one row per gate. Every row with Blocking = `yes` must have the outcome `Passed`. The check has no gate list of its own: which gates are listed and which are blocking is Quality Control's decision.

QC's template today writes Version, digest and verdict as rows of a table (`| Version | … |`). Until it has the three lines above, **every stable release is refused** with `::error title=QC evidence refused::the Evidence is not in the Evidence format Deploy release reads (deploy/fixtures/qc-evidence-example.md) … proposal to Quality Control …`. An Evidence written by hand in this format is accepted.

### What Deploy release checks

Before anything is delivered (`deploy/check-evidence.js`, tests in `deploy/check-evidence.test.js`):

| Check | Refused when |
|---|---|
| Link | `qc_evidence` is not `https://github.com/nemicko/the-art-of-tenure/issues/<number>`, or the number is a pull request or an issue moved elsewhere |
| Label | the issue does not carry `qc-evidence` |
| Author | the issue was opened by someone without access to the repository. The template sets the label for anyone, so the label alone proves nothing |
| Not the Deployer | the issue was opened by the Deployer who starts the run (`GITHUB_ACTOR`, or for a re-run `github.triggering_actor`). The check is Quality Control's (CHECKED-ONLY) |
| Format | one of the three lines is missing or not in the form above; the error then names the proposed format |
| Version | the title does not contain the version, or the line `Version:` names another one |
| Verdict | the line `Verdict:` is not exactly `Verdict: Passed`, or there is a second such line |
| Digest | the line `Digest:` differs from the digest that `:<version>` resolves to now (SAME-BUILD) |
| Cases | a row with Blocking = yes has an outcome other than Passed, or there is no such row. Any gate the Evidence lists counts; there is no fixed list |
| Unedited | GitHub records an edit of the issue text (`lastEditedAt`, edit history). Comments, labels and closing do not count. Text inside `<!-- -->` is ignored |

### 4. Deliver the stable release

Done by a Deployer with write access, from `main`:

```sh
gh workflow run deploy.yml -R $R --ref main \
  -f version=<12-char version> \
  -f qc_evidence=https://github.com/nemicko/the-art-of-tenure/issues/<number>
gh run list -R $R --workflow deploy.yml --limit 1      # then: gh run watch -R $R <run id>
```

The job `deploy` of both workflows shares one queue (`concurrency: deploy-production`, set on the job). A Deploy latest run whose job is skipped, such as one after a pull request's build, never enters the queue. GitHub keeps only one waiting job per queue: a Deploy release that waits behind a running delivery is cancelled when a newer delivery starts to wait; start it again then.

### 5. Check the delivery

```sh
curl -s https://<TENURE_HOST>/version.json       # "version" is the delivered one
gh release list -R $R --limit 1                  # "Delivered <version>"
gh release view -R $R <tag>                      # version, image digest, Evidence, time, deliverer, replaced version
docker buildx imagetools inspect ghcr.io/nemicko/the-art-of-tenure:stable --format '{{.Manifest.Digest}}'   # the digest of the Evidence
```

Then hand the link of the Release to Quality Control. They open an issue with the template *QC delivery check* (`same-digest`, `live-version`, `results-kept`). The delivery is done when that issue says Passed. Those three gates refer to the stable stage: a later Deploy latest replaces the stable release at the shared URL with the next build of `main`.

### Rollback

- **By itself.** Both workflows put back what ran before when the shared URL does not serve a startable round of the new version: on DigitalOcean the former app spec with the image that ran before pinned by its digest, on the server `deploy.sh rollback`. The run fails, `:stable` is not moved and no Release is written.
- **The same build again.** When the delivered digest is the one that runs already, DigitalOcean deploys it again with `doctl apps create-deployment <app-id> --force-rebuild --wait`, so the game is restarted (CONTINUOUS-DELIVERY). If that fails, or on the server the version before is the delivered version itself, there is nothing else to put back; the run says so and fails.
- **The running app names a tag.** `deliver.sh` refuses to deliver when it cannot name what runs now by its digest. Pin it once by hand: `doctl apps spec get <app-id> > spec.yaml`, replace `tag: …` of the game by `digest: <digest of the running version>` (command under step 1), then `doctl apps update <app-id> --spec spec.yaml --wait`.
- **Back to the stable release by hand.** Start Deploy release again with the version and the Evidence link of the last good Release (`gh release list -R $R`). It is checked like any stable release.
- **A bad build of `main` keeps coming back.** Deploy latest delivers the next green build again. Revert the bad commit on `main`, or as an emergency stop disable the stage with `gh workflow disable deploy-latest.yml -R $R` and enable it again afterwards.
- **When the workflows cannot do it.** DigitalOcean: roll back to an earlier deployment in the control panel, or `doctl apps update <app-id> --spec <former spec>`. Server: `ssh root@<server> /root/tenure/deploy.sh status` and `… rollback` with an admin key.

### Where `DATABASE_URL` goes

Decision M6 (`tenure.rotation_4`): SQLite is the default, PostgreSQL is used when `DATABASE_URL` is set; Development · Online builds that in O1. The value is a credential (NO-SECRETS):

- DigitalOcean: an encrypted environment variable of the app (`type: SECRET` in the spec, value entered in the control panel). Until it is set and O1 is in the delivered image, **every deployment empties the leaderboard**. Each delivery to App Platform warns "Leaderboard not kept" unless the running game reports, as `"store"` or `"database"` in `/api/health` or `/api/config`, a result store other than SQLite. The game reports no such field yet, so the warning comes every time; it stops once O1 reports the store. Whether the app has `DATABASE_URL` in its spec does not change the warning, because the image does not read it before O1. `DO_CONTINUOUS=off` stops the automatic deliveries until then.
- Server: only in `/root/tenure/.env`. `compose.yml` must pass it on to the game; that line comes together with O1.
- Never in the image, the repository, a workflow file, a repository variable, an issue or `.do/app.yaml`.

## Deployment handoff, rotation 4

Branch `deployment/rotation-4` (`origin/main` plus E1 to E4 and the fixes from the review). Changes only Deployment's files; no file of another role is edited. The change to Quality Control's template `.github/ISSUE_TEMPLATE/qc-evidence.md` was taken back and is now a proposal (below).

### Changed AIM addresses

All in `tenure.release` (owner Deployment):

| Address | Change |
|---|---|
| `tenure.release#Requirements[RELEASE-URL]`, `[CONTINUOUS-DELIVERY]`, `[STABLE-TAG]` | added: two stages (decision of the lecturer and the team). CONTINUOUS-DELIVERY now also restarts an unchanged digest and allows the switch `DO_CONTINUOUS=off` for App Platform |
| `tenure.release#Requirements[CHECKED-ONLY]`, `[RELEASE-RECORD]`, `[ROLLBACK]` | reworded: CHECKED-ONLY holds for the stable stage; the continuous stage is recorded in its run summary; rollback in both stages |
| `tenure.release#Requirements[EVIDENCE-FORM]` | added, and reworded as what Deploy release reads. It excludes an Evidence opened by the Deployer, leaves the gate list to Quality Control and refuses every stable release until QC's template has the form |
| `tenure.release#Requirements[SAME-BUILD]` | both stages; a rollback also starts what ran before by its digest |
| `tenure.release#Requirements[RESULTS-KEPT]` | note: on App Platform every delivery empties the leaderboard until the image supports `DATABASE_URL` and the app sets it |
| `tenure.release#Process:DeliverLatest` | added. Step 3 satisfies RESULTS-KEPT on App Platform only once `DATABASE_URL` is supported and set. Step 4 checks a startable round and test mode off. On Error names `DO_CONTINUOUS` and the refusal when the running image has no digest |
| `tenure.release#Process:DeliverRelease` | the stable stage. Step 2 also checks the digest and excludes the Deployer's own Evidence. Step 3 has the same condition as DeliverLatest. Step 4 checks test mode off. New step 5 moves `stable`. It binds `deploy/fixtures/qc-evidence-example.md` and the scripts |
| `tenure.release` (Summary, `owner`), `#Persona:Deployer`, `#Record:Release` | two stages; owner `"Deployment"`; a Release records a stable release only |

Unchanged satisfiers that still hold: the gates `same-digest` and `image-contract` that check `SAME-BUILD` and `CONTAINER` (`tenure.verification`, `tenure.rotation_4`). The rollback by digest only adds to what they check. `tenure.verification` RESULTS-KEPT-CASE draws from RESULTS-KEPT; its case stays right, but on App Platform it fails until O1 (see the questions for Quality Control).

### Expected outcome

- A green Build image run on `main` (with the variables of step 2 set and `DO_CONTINUOUS` unset or `on`) is followed by a green Deploy latest run. Its summary says "Delivered latest", and `curl -s https://the-art-of-tenure-druw3.ondigitalocean.app/version.json` shows `{"version":"<12-char SHA of that commit>",…}`. The log has the warning "Leaderboard not kept" until O1.
- `gh workflow run deploy.yml -f version=<sha12> -f qc_evidence=<issue>` with an issue in QC's current template fails at *Check the QC evidence* with `::error title=QC evidence refused::the Evidence is not in the Evidence format Deploy release reads (deploy/fixtures/qc-evidence-example.md) …`, and nothing is delivered. With an issue written in that format, opened by a QC member who is not the one starting the run, it delivers, moves `:stable` and writes the Release "Delivered <sha12>".
- A build whose `/api/config` reports `"testMode":true` at the shared URL is rolled back. The run fails with `… does not serve a startable round of <sha12>: /api/config does not report "testMode":false`.

### Open points for other roles

**Quality Control**

1. Will you adopt the Evidence format of [`fixtures/qc-evidence-example.md`](fixtures/qc-evidence-example.md) in `.github/ISSUE_TEMPLATE/qc-evidence.md`? It needs the three lines `Version:`, `Digest:` and `Verdict:`. Until you do, every stable release is refused.
2. The gates `same-digest`, `live-version` and `results-kept` (template *QC delivery check*) now refer to the stable stage: a later Deploy latest replaces the stable release at the shared URL. Do you agree, or should they be checked after a continuous delivery too?
3. `tenure.verification`, line 14, says "Deployment delivers only a candidate whose Evidence passed". This now holds only for `:stable`. Builds of `main` go live without an Evidence. Will you reword it?
4. `verification/HANDOFF.md`, lines 71 and 132, says that `deploy.yml` checks only that `qc_evidence` is a link. That is outdated: `deploy/check-evidence.js` checks the issue as listed under "What Deploy release checks". Will you update it?
5. Which gate ids are required in an Evidence? The check accepts any rows you list with Blocking = `yes` and has no list of its own. Please define the required gate ids in `tenure.verification#Record:QualityGate`.
6. RESULTS-KEPT-CASE and the gate `results-kept` fail on App Platform until O1. Do you record them as Failed with that reason, or as Not run?

**Management**

1. In `tenure.rotation_4` (line numbers as of `origin/main` `cedb9d7`), E1 ("Deploy never uses `latest`", line 242), the gate `latest-tag` ("no workflow delivers by `latest`", line 571) and ProposedValue `imageTags` ("`:latest` … is never delivered", lines 748–749) contradict the continuous stage. Deploy latest delivers the build that `:latest` names, always by its digest. Will you reword them, e.g. "no workflow delivers by the tag `latest`; Deploy latest delivers the digest that `latest` names"?
2. The text of work package E4 names only the SSH variables (`DEPLOY_SSH_TARGET`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_SSH_KEY`, and `DATABASE_URL` in the server's `.env`). The primary target is App Platform (`DO_APP_ID`, `DIGITALOCEAN_ACCESS_TOKEN`, `TENURE_HOST`, `DEPLOY_TARGET`, `DO_CONTINUOUS`). Will you update E4 and its done text?

**Development · Online**

1. O1 (PostgreSQL through `DATABASE_URL`) is now urgent, because every delivery to App Platform empties the leaderboard. Can O1 come first? Could the game then report its store in `/api/health` or `/api/config`, e.g. `"store":"postgres"`? `deliver.sh` stops its warning once a store other than SQLite is reported there.
2. `/api/health` reports the `package.json` version (`0.1.0`), not `TENURE_VERSION`. Will you report `TENURE_VERSION` there, so that the health check and `/version.json` agree?
3. The server reads `DB_PATH`, not `TENURE_DATA_DIR`. Deployment now sets `DB_PATH=/data/tenure.sqlite` in `compose.yml`, as the `Dockerfile` does. Is `DB_PATH` the name you will keep?

**Admin, one-time**

1. Who holds the DigitalOcean account of the shared URL? The Deployment role does not know.
2. Set the repository variables `DO_APP_ID`, `TENURE_HOST`, `DEPLOY_TARGET` (`digitalocean`) and `DO_CONTINUOUS` (`on` or `off`), and the secret `DIGITALOCEAN_ACCESS_TOKEN` in the environment `production`. The commands are under "First delivery, step by step", step 2.
3. Create the environment `production`, allowed from `main` only and without required reviewers (step 2).
