# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://tenure.5-222-0-179.sslip.io** (version: `/version.json`)

## Flow

![Release pipeline: a merge to main is tested, built and published; Quality Control checks that image; Deploy release starts exactly that image on the server, checks the shared URL and records the release or rolls back](pipeline.png)

Source: [`pipeline.html`](pipeline.html). After a change to the flow, edit it and export `pipeline.png` again at scale 2.

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision and image digest. That summary is what Quality Control receives.
   Before the push, Build image runs the tests and checks the running game container with `smoke-test.sh`. A rerun keeps an already published image. On pull requests it runs the checks without pushing. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`

   **What the smoke test checks.** It starts the image with the server's limits (192 MB, no capabilities) on a fresh volume and prints one `PASS <check>` line per check: `health`, `version-json` (exactly `{"version":…,"revision":…}`), `start-page`, `shared-code`, `non-root`. Then it registers an alias `smoke-<random>` (`POST /api/aliases`), submits one valid Result under it (`POST /api/results`) and finds it in `GET /api/leaderboard` (`alias-registered`, `result-submitted`, `result-in-leaderboard`). It replaces the container on the same volume and checks that the Result is still listed (`results-kept`, RESULTS-KEPT), that the alias cannot be registered again (`alias-kept`) and that its key still works (`key-kept`, ALIAS-KEY). It uses only these three endpoints. It ends with `OK: …`. The HTTP checks are in `checks.sh`, which also runs against `npm start` (needs curl and jq): `./deploy/checks.sh create http://localhost:3000 dev` prints the alias and key; after a server restart on the same `DB_PATH`, `./deploy/checks.sh kept http://localhost:3000 dev <alias> <key>` checks them. These checks write an alias and a Result, so never run them against the shared URL.
2. **Deploy release** (`.github/workflows/deploy.yml`) is started by hand under *Actions → Deploy release → Run workflow* with the version and a link to QC's passed round check. It resolves the image digest, so exactly the checked image goes live, and runs `deploy.sh` on the server. Then it checks the public URL and writes a GitHub Release as the release record. If the check fails, it rolls back.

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
