#!/usr/bin/env bash
# Delivers one image, named by its digest, to the shared URL and checks the
# result there. Used by both stages: Deploy latest (every green build of main)
# and Deploy release (a version checked by Quality Control).
#
#   deploy/deliver.sh config
#       lists every missing variable and secret of the chosen target, one name
#       per line. Exit 0: complete. Exit 3: something is missing.
#   deploy/deliver.sh <version> <image@sha256:digest> [latest|stable]
#       Exit 0: the shared URL serves <version> and a startable round.
#       Exit 1: it does not; what ran before is served again (ROLLBACK).
#       The channel (default latest) names the stage; the server target
#       writes it into its releases.log.
#
# The target is the repository variable DEPLOY_TARGET:
#   digitalocean (default)  DigitalOcean App Platform. Needs DO_APP_ID and
#                           DIGITALOCEAN_ACCESS_TOKEN, and doctl, node and
#                           docker buildx on the PATH. The image of the app is
#                           set to the digest and the app is deployed again
#                           (with an unchanged digest: a fresh deployment of the
#                           same image). A rollback puts the former app spec
#                           back, with the image that ran before named by its
#                           digest.
#   ssh                     The team's own server. Needs DEPLOY_SSH_TARGET,
#                           DEPLOY_KNOWN_HOSTS and DEPLOY_SSH_KEY. Runs
#                           deploy/server/deploy.sh there, which rolls back itself.
# Both need TENURE_HOST, the host name of the shared URL. For both, the shared
# URL is checked over HTTPS with the same probes as deploy/server/deploy.sh:
# version, start page, game code, rooms, test mode off, leaderboard.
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

[ "$#" -eq 2 ] || [ "$#" -eq 3 ] \
  || fail "usage: deliver.sh config | deliver.sh <version> <image@sha256:digest> [latest|stable]"
version=$1
image=$2
channel=${3:-latest}

# Every value is checked before it reaches ssh, doctl, docker, curl or the server.
[[ "$version" =~ ^[0-9a-f]{12}$ ]] || fail "version must be the 12-char commit SHA"
[[ "$image" =~ ^ghcr\.io/[a-z0-9][a-z0-9._/-]*@sha256:[0-9a-f]{64}$ ]] \
  || fail "the image must be named by its digest (ghcr.io/…@sha256:…), never by a tag"
[[ "$channel" =~ ^(latest|stable)$ ]] || fail "the channel must be latest or stable"
for name in $needed; do
  [ -n "${!name:-}" ] || fail "$name is missing; see deploy/README.md, \"First delivery, step by step\""
done
[[ "$TENURE_HOST" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$ ]] \
  || fail "TENURE_HOST must be a host name without scheme or path"
repo=${image%@*}
digest=${image#*@}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fetch() { # path: prints the body of https://$TENURE_HOST<path>, fails on any error
  curl -fsS --max-time 10 "https://$TENURE_HOST$1" 2>/dev/null
}

contains() { # path pattern: the body of <path> matches the extended regex <pattern>
  local body
  body=$(fetch "$1") || return 1
  grep -Eq -- "$2" <<< "$body"
}

running() { # prints the version the shared URL serves, or nothing
  local body re='"version": *"([A-Za-z0-9._-]{1,64})"'
  body=$(fetch /version.json) || return 0
  if [[ "$body" =~ $re ]]; then echo "${BASH_REMATCH[1]}"; fi
  return 0
}

playable() { # version: everything the browser needs to start a round (ROLLBACK)
  # The same probes as playable() in deploy/server/deploy.sh, over HTTPS.
  [ "$(running)" = "$1" ] || { why="/version.json does not name $1"; return 1; }
  contains / 'src/main\.js' || { why="the start page does not load src/main.js"; return 1; }
  local path
  for path in /src/main.js /src/round.js /shared/sim.js; do
    fetch "$path" > /dev/null || { why="$path is not served"; return 1; }
  done
  contains /rooms.json '"rooms"' || { why="/rooms.json has no rooms"; return 1; }
  # Test mode is never on at the shared URL (tenure TEST-MODE).
  contains /api/config '"testMode": *false' || { why="/api/config does not report \"testMode\":false"; return 1; }
  contains '/api/leaderboard?limit=1' '"results"' || { why="/api/leaderboard does not answer"; return 1; }
}

confirmed() { # version: true once the shared URL serves it and a startable round
  local tries=${DELIVER_TRIES:-20} pause=${DELIVER_PAUSE:-5}
  why="nothing answered"
  for _ in $(seq 1 "$tries"); do
    playable "$1" && return 0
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

reported_store() { # prints the result store the running game reports, or nothing
  local path body re='"(store|database)": *"([A-Za-z0-9._-]{1,32})"'
  for path in /api/health /api/config; do
    body=$(fetch "$path") || continue
    if [[ "$body" =~ $re ]]; then echo "${BASH_REMATCH[2]}"; return 0; fi
  done
  return 0
}

warn_results_lost() { # RESULTS-KEPT: App Platform keeps no files of the container
  local store
  store=$(reported_store)
  case "${store,,}" in
    "" | sqlite*)
      echo "::warning title=Leaderboard not kept::App Platform keeps no files, so the leaderboard is empty after this deployment unless the game keeps its results in the database of DATABASE_URL (tenure.release RESULTS-KEPT). The running game reports its result store as ${store:-nothing} in /api/health and /api/config. This warning stops once the game reports a store other than SQLite there (Development · Online, O1)."
      ;;
  esac
}

do_start() {
  [[ "$DO_APP_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] \
    || fail "DO_APP_ID must be the id of the app (doctl apps list)"
  record_previous "$(running)"

  # The spec holds secrets in encrypted form only; it is still never printed.
  doctl apps spec get "$DO_APP_ID" --format json > "$work/spec.json" \
    || fail "cannot read the app spec; check DO_APP_ID and the rights of DIGITALOCEAN_ACCESS_TOKEN"
  node "$here/pin-image.js" "$work/spec.json" "$image" > "$work/next.json" \
    || fail "the app spec has no single component with this GHCR image; see .do/app.yaml"
  local now from tag
  now=$(node "$here/pin-image.js" running "$work/spec.json" "$image") \
    || fail "the image in the app spec cannot be read; see .do/app.yaml"

  # The rollback must start what runs now by its digest (SAME-BUILD, ROLLBACK).
  case "$now" in
    "digest "*)
      former=${now#digest }
      cp "$work/spec.json" "$work/rollback.json"
      ;;
    "tag "*)
      tag=${now#tag }
      # A tag that moves (latest, stable) has moved on already: Build image
      # moved latest before this run. The version tag of what the shared URL
      # serves names exactly that build and never moves (RELEASE-ID).
      if [[ "$tag" =~ ^[0-9a-f]{12}$ ]]; then from=$tag; else from=$previous; fi
      [[ "$from" =~ ^[0-9a-f]{12}$ ]] \
        || fail "the app runs the tag $tag and the shared URL names no version, so what runs now has no digest to roll back to. Nothing was delivered. Pin the running image by its digest once; see deploy/README.md, Rollback"
      former=$(docker buildx imagetools inspect "$repo:$from" --format '{{.Manifest.Digest}}' 2> /dev/null) || former=
      [[ "$former" =~ ^sha256:[0-9a-f]{64}$ ]] \
        || fail "cannot resolve $repo:$from to a digest. Nothing was delivered: a rollback to the tag $tag would start whatever it names then"
      node "$here/pin-image.js" "$work/spec.json" "$repo@$former" > "$work/rollback.json" \
        || fail "cannot pin the former image in the app spec"
      echo "The app ran the tag $tag; a rollback starts $from by its digest $former"
      ;;
    *) fail "the image in the app spec cannot be read" ;;
  esac

  warn_results_lost

  # Only a spec pinned to this digest may be redeployed as it is; a spec on a
  # tag is always pinned first, so the tag can never start another build.
  if [ "$former" = "$digest" ] && [[ "$now" == "digest "* ]]; then
    # An unchanged spec deploys nothing. A fresh deployment of the same image
    # restarts the game, as CONTINUOUS-DELIVERY asks.
    echo "The app runs $digest already; App Platform deploys it again"
    doctl apps create-deployment "$DO_APP_ID" --force-rebuild --wait --format ID --no-header
  else
    # A changed digest makes App Platform pull that image and restart the app.
    # It switches over only when its own health check passes.
    doctl apps update "$DO_APP_ID" --spec "$work/next.json" --wait --format ID --no-header
  fi
}

do_rollback() {
  if [ "$former" = "$digest" ]; then
    echo "::warning::what ran before is the same image $digest; there is nothing else to put back"
    return 0
  fi
  doctl apps update "$DO_APP_ID" --spec "$work/rollback.json" --wait --format ID --no-header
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
  remote "deploy $version $image $channel" | tee "$work/deploy.out" || return 1
  record_previous "$(sed -n 's/^PREVIOUS_VERSION=//p' "$work/deploy.out" | head -n 1 | tr -d '\r')"
}

ssh_rollback() {
  [ "$previous" != none ] || { echo "::error::there is no previous version to roll back to"; return 1; }
  if [ "$previous" = "$version" ]; then
    # deploy.sh rollback would start the delivery before that one.
    echo "::warning::the version before was $version itself; there is nothing else to put back"
    return 0
  fi
  remote "rollback"
}

# --- Deliver, confirm, or roll back --------------------------------------------

previous=none
former=
case "$target" in
  digitalocean)
    if ! do_start; then
      echo "::error::App Platform did not deploy $version; putting the former app spec back"
      [ ! -s "$work/rollback.json" ] || do_rollback || echo "::error::the rollback failed; see deploy/README.md, Rollback"
      exit 1
    fi
    ;;
  ssh)
    ssh_start || fail "the server did not start $version; it restored the version that ran before"
    ;;
esac

if confirmed "$version"; then
  echo "https://$TENURE_HOST serves $version and a startable round (replaces $previous)"
  exit 0
fi

echo "::error::https://$TENURE_HOST does not serve a startable round of $version: $why. Rolling back to $previous"
"${target/digitalocean/do}_rollback" || echo "::error::the rollback failed; see deploy/README.md, Rollback"
exit 1
