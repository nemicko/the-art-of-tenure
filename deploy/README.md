# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://tenure.5-222-0-179.sslip.io** (version: `/version.json`)

## Flow

![Release pipeline: a merge to main is tested, built and published; Quality Control checks that image; Deploy release starts exactly that image on the server, checks the shared URL and records the release or rolls back](pipeline.png)

Source: [`pipeline.html`](pipeline.html). After a change to the flow, edit it and export `pipeline.png` again at scale 2.

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision, image digest, the state of `latest` and the exact `docker run` command by digest. That summary is what Quality Control receives. It ends in machine-readable lines (`image=`, `version=`, `revision=`, `digest=`, `latest -> <version> <digest>`); the same values are outputs of the job `publish` and a "Release candidate" annotation of the run.
   Before the push, Build image runs the tests, checks the running game container with `smoke-test.sh` and runs Quality Control's checks (below). A failure in any of them pushes nothing. A rerun keeps an already published image, but only if its revision label is this commit; otherwise it fails. Pull requests, also from forks, run all checks in the job `build` with read-only rights and push nothing; only the job `publish` on `main` may write packages. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`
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
- Keeps data that must survive a deployment (e.g. leaderboard) only under `/data`. That directory is a persistent volume, and its path is also in `TENURE_DATA_DIR`.
- Stays within **192 MB RAM**. The server is small (1 CPU, 1 GB).

## Server

- Stack in `/root/tenure` on the shared server: `compose.yml`, `Caddyfile`, `deploy.sh`, `.env` (host name only), `state/`, `releases.log`.
- Caddy terminates HTTPS on port 443 (Let's Encrypt) and redirects port 80, including the bare IP, to the shared URL.
- The CI key in `authorized_keys` is restricted to `deploy.sh` (forced command). It can only run `deploy <version> <image>`, `rollback` or `status`.
- Manual use with an admin key: `ssh root@<server> /root/tenure/deploy.sh status|rollback`.

## Repository settings (once)

| Kind | Name | Content |
|---|---|---|
| Secret | `DEPLOY_SSH_KEY` | private CI deploy key |
| Variable | `DEPLOY_SSH_TARGET` | `root@5.222.0.179` |
| Variable | `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -t ed25519 5.222.0.179` output |
| Variable | `TENURE_HOST` | `tenure.5-222-0-179.sslip.io` |
| Environment | `production` | optional: required reviewers = deployment group |

No credentials belong in this repository.
