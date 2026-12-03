#!/usr/bin/env bash
# Delivers one image, named by its digest, to the shared URL and checks the
# result there. Used by both stages: Deploy latest (every green build of main)
# and Deploy release (a version checked by Quality Control).
#
#   deploy/deliver.sh config
#       lists every missing variable and secret of the chosen target, one name
#       per line. Exit 0: complete. Exit 3: something is missing.
#   deploy/deliver.sh <version> <image@sha256:digest>
#       Exit 0: the shared URL serves <version>.
#       Exit 1: it does not; what ran before is served again (ROLLBACK).
#
# The target is the repository variable DEPLOY_TARGET:
#   digitalocean (default)  DigitalOcean App Platform. Needs DO_APP_ID and
#                           DIGITALOCEAN_ACCESS_TOKEN, and doctl and node on the
#                           PATH. The image of the app is set to the digest and
#                           the app is deployed again; a rollback puts the
#                           former app spec back.
#   ssh                     The team's own server. Needs DEPLOY_SSH_TARGET,
#                           DEPLOY_KNOWN_HOSTS and DEPLOY_SSH_KEY. Runs
#                           deploy/server/deploy.sh there, which rolls back itself.
# Both need TENURE_HOST, the host name of the shared URL.
#
# Secrets stay in the environment or in a temporary directory that is removed
# when this script ends, however it ends.
#
# Tests: bash deploy/deliver.test.sh
set -euo pipefail
umask 077

here=$(cd "$(dirname "$0")" && pwd)
target=${DEPLOY_TARGET:-digitalocean}

fail() { echo "::error::$*"; exit 1; }

case "$target" in
  digitalocean) needed="TENURE_HOST DO_APP_ID DIGITALOCEAN_ACCESS_TOKEN" ;;
  ssh) needed="TENURE_HOST DEPLOY_SSH_TARGET DEPLOY_KNOWN_HOSTS DEPLOY_SSH_KEY" ;;
  *) fail "repository variable DEPLOY_TARGET must be digitalocean or ssh" ;;
esac

if [ "$#" -eq 1 ] && [ "$1" = config ]; then
  missing=0
  for name in $needed; do
    [ -n "${!name:-}" ] || { echo "$name"; missing=3; }
  done
  exit "$missing"
fi

[ "$#" -eq 2 ] || fail "usage: deliver.sh config | deliver.sh <version> <image@sha256:digest>"
version=$1
image=$2

# Every value is checked before it reaches ssh, doctl, curl or the server.
[[ "$version" =~ ^[0-9a-f]{12}$ ]] || fail "version must be the 12-char commit SHA"
[[ "$image" =~ ^ghcr\.io/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}$ ]] \
  || fail "the image must be named by its digest (ghcr.io/…@sha256:…), never by a tag"
for name in $needed; do
  [ -n "${!name:-}" ] || fail "$name is missing; see deploy/README.md, \"First delivery, step by step\""
done
[[ "$TENURE_HOST" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$ ]] \
  || fail "TENURE_HOST must be a host name without scheme or path"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

running() { # prints the version the shared URL serves, or nothing
  curl -fsS --max-time 10 "https://$TENURE_HOST/version.json" 2>/dev/null \
    | sed -n 's/.*"version": *"\([A-Za-z0-9._-]\{1,64\}\)".*/\1/p' | head -n 1
}

confirmed() { # version: true once the shared URL serves it
  local tries=${DELIVER_TRIES:-20} pause=${DELIVER_PAUSE:-5}
  for _ in $(seq 1 "$tries"); do
    [ "$(running || true)" = "$1" ] && return 0
    sleep "$pause"
  done
  return 1
}

record_previous() { # version or nothing
  previous=$1
  [[ "$previous" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || previous=none
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    echo "previous=$previous" >> "$GITHUB_OUTPUT"
  fi
}

# --- DigitalOcean App Platform ------------------------------------------------

do_start() {
  [[ "$DO_APP_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] \
    || fail "DO_APP_ID must be the id of the app (doctl apps list)"
  record_previous "$(running || true)"

  # The spec holds secrets in encrypted form only; it is still never printed.
  doctl apps spec get "$DO_APP_ID" --format json > "$work/spec.json" \
    || fail "cannot read the app spec; check DO_APP_ID and the rights of DIGITALOCEAN_ACCESS_TOKEN"
  node "$here/pin-image.js" "$work/spec.json" "$image" > "$work/next.json" \
    || fail "the app spec has no single component with this GHCR image; see .do/app.yaml"
  grep -q '"DATABASE_URL"' "$work/spec.json" \
    || echo "::warning::the app has no DATABASE_URL: App Platform keeps no files, so the leaderboard is empty after this deployment (RESULTS-KEPT)"

  # A changed digest makes App Platform pull that image and restart the app.
  # It switches over only when its own health check passes.
  doctl apps update "$DO_APP_ID" --spec "$work/next.json" --wait --format ID --no-header
}

do_rollback() {
  doctl apps update "$DO_APP_ID" --spec "$work/spec.json" --wait --format ID --no-header
}

# --- The team's own server -----------------------------------------------------

# The server accepts this key only for deploy.sh (forced command), and this
# side accepts only the host key recorded in DEPLOY_KNOWN_HOSTS.
remote() {
  ssh -i "$work/key" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$work/known_hosts" \
    -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=20 \
    -- "$DEPLOY_SSH_TARGET" "$1"
}

ssh_start() {
  [[ "$DEPLOY_SSH_TARGET" =~ ^[a-z_][a-z0-9_-]{0,31}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}$ ]] \
    || fail "DEPLOY_SSH_TARGET must have the form user@host"
  # Values pasted on Windows may carry carriage returns, which ssh refuses.
  printf '%s\n' "${DEPLOY_SSH_KEY//$'\r'/}" > "$work/key"
  printf '%s\n' "${DEPLOY_KNOWN_HOSTS//$'\r'/}" > "$work/known_hosts"

  # deploy.sh starts the image, waits until it is healthy and restores the
  # previous version itself when it is not.
  remote "deploy $version $image" | tee "$work/deploy.out" || return 1
  record_previous "$(sed -n 's/^PREVIOUS_VERSION=//p' "$work/deploy.out" | head -n 1 | tr -d '\r')"
}

ssh_rollback() {
  [ "$previous" != none ] || { echo "::error::there is no previous version to roll back to"; return 1; }
  remote "rollback"
}

# --- Deliver, confirm, or roll back --------------------------------------------

previous=none
case "$target" in
  digitalocean)
    if ! do_start; then
      echo "::error::App Platform did not deploy $version; putting the former app spec back"
      [ ! -s "$work/next.json" ] || do_rollback || echo "::error::the rollback failed; see deploy/README.md, Rollback"
      exit 1
    fi
    ;;
  ssh)
    ssh_start || fail "the server did not start $version; it restored the version that ran before"
    ;;
esac

if confirmed "$version"; then
  echo "https://$TENURE_HOST serves $version (replaces $previous)"
  exit 0
fi

echo "::error::https://$TENURE_HOST does not serve $version; rolling back to $previous"
"${target/digitalocean/do}_rollback" || echo "::error::the rollback failed; see deploy/README.md, Rollback"
exit 1
