# Deployment

How the release process of [`tenure.release`](../aim/tenure/release/tenure.release.aim) is realized. The requirements live in the AIM file; this page only explains the tooling.

Shared URL: **https://tenure.5-222-0-179.sslip.io** (version: `/version.json`)

## Flow

```
push to main ──▶ Build image (CI) ──▶ ghcr.io/<repo>:<12-char sha>   ◀── QC checks this image
                                              │
         Deploy release (CI, started by hand, needs version + QC evidence link)
                                              ▼
server: deploy.sh pulls the image by digest ─▶ health check ─▶ ok: GitHub Release = release record
                                                             └▶ failed: previous version again
```

1. **Build image** (`.github/workflows/build.yml`) runs on every push to `main`. The version identifier is the first 12 characters of the commit SHA. The run summary shows version, revision and image digest. That summary is what Quality Control receives.
   Before the push, Build image runs the tests and checks the running game container with `smoke-test.sh`. A rerun keeps an already published image. On pull requests it runs the checks without pushing. Locally: `docker build -t tenure:local --build-arg APP_VERSION=local --build-arg SOURCE_REVISION=none . && ./deploy/smoke-test.sh tenure:local local none`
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
