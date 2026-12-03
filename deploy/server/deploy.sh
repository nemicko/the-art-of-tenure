#!/bin/sh
# Delivers one container image to the shared URL, with rollback.
#
#   deploy.sh deploy <version> <image@digest> [latest|stable]
#                                        start <image> as <version>; the channel
#                                        (default latest) goes into releases.log
#   deploy.sh rollback                   start the previously delivered version again
#   deploy.sh restart                    start the running version again in a fresh container
#   deploy.sh status                     print the running version and its health
#
# Every delivery pulls the image, recreates the game container (also when the
# digest is unchanged), waits until Docker reports it healthy and checks that
# it serves its version and a startable round. Otherwise the version that ran
# before is started again. The CI deploy key is restricted to this script
# (forced command), so the arguments may also arrive in SSH_ORIGINAL_COMMAND.
set -eu
set -f
umask 077

BASE=/root/tenure
STATE="$BASE/state"
LOG="$BASE/releases.log"
HEALTHY_WITHIN=30 # seconds; tenure.rotation_4 healthyWithinSeconds, gate container-health
cd "$BASE"
mkdir -p "$STATE"

if [ "$#" -eq 0 ] && [ -n "${SSH_ORIGINAL_COMMAND:-}" ]; then
  # shellcheck disable=SC2086 # word splitting is intended, globbing is off
  set -- $SSH_ORIGINAL_COMMAND
fi
case "${1:-}" in */deploy.sh) shift ;; esac

. "$BASE/.env"
# The only repository whose images this server starts; set in .env.
TENURE_IMAGE_REPO=${TENURE_IMAGE_REPO:-ghcr.io/nemicko/the-art-of-tenure}

die() { echo "ERROR: $*" >&2; exit 1; }
matches() { printf '%s' "$1" | grep -Eq "$2"; }

compose() {
  docker compose --progress quiet --env-file "$BASE/.env" --env-file "$STATE/current.env" -f "$BASE/compose.yml" "$@"
}

read_var() { # file name
  [ -f "$1" ] && sed -n "s/^$2=//p" "$1" || true
}

game_state() { # prints "<container state> <health state>" of the game container
  id=$(compose ps -aq game 2>/dev/null) || id=
  [ -n "$id" ] || { echo "missing none"; return 0; }
  docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \
    "$id" 2>/dev/null || echo "missing none"
}

wait_healthy() { # Docker's health state of the game container (Dockerfile HEALTHCHECK, compose healthcheck)
  i=0
  while [ "$i" -lt $((HEALTHY_WITHIN / 2)) ]; do
    state=$(game_state)
    case "$state" in
      *" healthy") return 0 ;;
      *" unhealthy" | exited* | dead* | restarting* | *" none") break ;;
    esac
    i=$((i + 1)); sleep 2
  done
  echo "Game container is '$(game_state)', not healthy within ${HEALTHY_WITHIN} s" >&2
  return 1
}

probe() { # path [pattern]: the game answers <path> as seen from the proxy, and the body matches <pattern>
  # Runs inside the proxy container, so the host needs no extra tools.
  if [ "$#" -eq 1 ]; then
    compose exec -T caddy wget -qO /dev/null -T 5 "http://game:8080$1" >/dev/null 2>&1
  else
    compose exec -T caddy wget -qO- -T 5 "http://game:8080$1" 2>/dev/null | grep -q "$2"
  fi
}

playable() { # version: everything the browser needs to start a round (tenure.release ROLLBACK)
  probe /version.json "\"version\": *\"$1\"" || { why="/version.json does not name $1"; return 1; }
  probe / 'src/main\.js' || { why="the start page does not load src/main.js"; return 1; }
  for path in /src/main.js /src/round.js /shared/sim.js; do
    probe "$path" || { why="$path is not served"; return 1; }
  done
  probe /rooms.json '"rooms"' || { why="/rooms.json has no rooms"; return 1; }
  # Test mode is never on at the shared URL (tenure TEST-MODE).
  probe /api/config '"testMode": *false' || { why="/api/config does not report testMode false"; return 1; }
  # The database under /data answers, so Results can be stored and shown (RESULTS-KEPT).
  probe '/api/leaderboard?limit=1' '"results"' || { why="/api/leaderboard does not answer"; return 1; }
}

healthy() { # version
  # The public HTTPS check runs in the Deploy workflow.
  why=
  i=0
  while [ "$i" -lt 5 ]; do
    playable "$1" && return 0
    i=$((i + 1)); sleep 2
  done
  echo "Version $1 does not serve a startable round: $why" >&2
  return 1
}

start() { # version image channel: a fresh game container, then the proxy once the game is healthy
  printf 'TENURE_VERSION=%s\nTENURE_IMAGE=%s\nTENURE_CHANNEL=%s\n' "$1" "$2" "$3" > "$STATE/current.env" || return 1
  compose up -d --no-deps --force-recreate game || return 1
  wait_healthy || return 1
  # Recreates the proxy only if its configuration changed.
  compose up -d --remove-orphans
}

deliver() { # action version image channel
  action=$1; version=$2; image=$3; channel=$4
  matches "$version" '^[A-Za-z0-9._-]{1,64}$' || die "invalid version"
  matches "$TENURE_IMAGE_REPO" '^[a-z0-9][a-z0-9./_-]{0,200}$' || die "invalid TENURE_IMAGE_REPO in .env"
  case "$image" in
    "$TENURE_IMAGE_REPO"@*) matches "${image#"$TENURE_IMAGE_REPO"@}" '^sha256:[0-9a-f]{64}$' ;;
    *) false ;;
  esac || die "invalid image (needs $TENURE_IMAGE_REPO@sha256:<digest>)"
  matches "$channel" '^(latest|stable)$' || die "invalid channel (latest or stable)"

  # Always pull by digest. A copy already here with that digest is the same image.
  docker pull -q "$image" >/dev/null 2>&1 || docker image inspect "$image" >/dev/null 2>&1 \
    || die "cannot pull $image"

  run_version=$(read_var "$STATE/current.env" TENURE_VERSION)
  run_image=$(read_var "$STATE/current.env" TENURE_IMAGE)
  run_channel=$(read_var "$STATE/current.env" TENURE_CHANNEL)
  # Fallback after a failure: what ran before, or the previous delivery when
  # the same image ran before (restart, or the same digest again).
  if [ -n "$run_image" ] && [ "$run_image" != "$image" ]; then
    back_version=$run_version; back_image=$run_image; back_channel=${run_channel:-latest}
    cp "$STATE/current.env" "$STATE/previous.env.next"
  else
    back_version=$(read_var "$STATE/previous.env" TENURE_VERSION)
    back_image=$(read_var "$STATE/previous.env" TENURE_IMAGE)
    back_channel=$(read_var "$STATE/previous.env" TENURE_CHANNEL)
    back_channel=${back_channel:-latest}
    rm -f "$STATE/previous.env.next"
  fi

  if start "$version" "$image" "$channel" && healthy "$version"; then
    [ -f "$STATE/previous.env.next" ] && mv "$STATE/previous.env.next" "$STATE/previous.env"
    printf '%s\tversion=%s\timage=%s\tchannel=%s\taction=%s\treplaces=%s\n' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$version" "$image" "$channel" "$action" "${run_version:-none}" >> "$LOG"
    echo "DEPLOYED_VERSION=$version"
    echo "PREVIOUS_VERSION=${run_version:-none}"
    echo "CHANNEL=$channel"
    return 0
  fi

  echo "Version $version is not healthy, restoring ${back_version:-nothing}" >&2
  rm -f "$STATE/previous.env.next"
  if [ -n "$back_image" ]; then
    { start "$back_version" "$back_image" "$back_channel" && healthy "$back_version"; } \
      || echo "WARNING: previous version $back_version is not healthy either" >&2
  elif [ -z "$run_image" ]; then
    # Nothing was delivered before.
    compose down || true
    rm -f "$STATE/current.env"
  else
    echo "WARNING: no previous version recorded, $version stays as it is" >&2
  fi
  exit 1
}

cmd_deploy() {
  [ "$#" -eq 2 ] || [ "$#" -eq 3 ] || die "usage: deploy <version> <image@digest> [latest|stable]"
  deliver deploy "$1" "$2" "${3:-latest}"
}

cmd_rollback() {
  [ -f "$STATE/previous.env" ] || die "no previous version recorded"
  channel=$(read_var "$STATE/previous.env" TENURE_CHANNEL)
  deliver rollback "$(read_var "$STATE/previous.env" TENURE_VERSION)" \
    "$(read_var "$STATE/previous.env" TENURE_IMAGE)" "${channel:-latest}"
}

cmd_restart() {
  [ -f "$STATE/current.env" ] || die "no version is running"
  channel=$(read_var "$STATE/current.env" TENURE_CHANNEL)
  deliver restart "$(read_var "$STATE/current.env" TENURE_VERSION)" \
    "$(read_var "$STATE/current.env" TENURE_IMAGE)" "${channel:-latest}"
}

cmd_status() {
  echo "RUNNING_VERSION=$(read_var "$STATE/current.env" TENURE_VERSION)"
  echo "RUNNING_IMAGE=$(read_var "$STATE/current.env" TENURE_IMAGE)"
  echo "RUNNING_CHANNEL=$(read_var "$STATE/current.env" TENURE_CHANNEL)"
  if [ -f "$STATE/current.env" ]; then state=$(game_state); else state="missing none"; fi
  echo "GAME_STATE=${state% *}"
  echo "GAME_HEALTH=${state#* }"
}

case "${1:-}" in
  deploy) shift; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  restart) cmd_restart ;;
  status) cmd_status ;;
  *) die "usage: deploy.sh deploy <version> <image@digest> [latest|stable] | rollback | restart | status" ;;
esac
