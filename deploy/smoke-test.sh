#!/usr/bin/env bash
# Starts a game image with the limits of the shared server and checks it.
# Usage: smoke-test.sh <image> <version> <revision>
# Needs docker, curl and jq. Prints one "PASS <check>" line per check.
set -euo pipefail

image=${1:?image} version=${2:?version} revision=${3:?revision}
name=tenure-smoke-$$
volume=$name-data

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() { echo "FAIL: $*" >&2; docker logs "$name" >&2 || true; exit 1; }

# The HTTP checks, shared with a local run against `npm start`.
source "$(dirname "$0")/checks.sh"

start() {
  docker run -d --name "$name" -p 127.0.0.1::8080 -v "$volume:/data" \
    --memory 192m --cap-drop ALL --read-only --tmpfs /tmp "$image" >/dev/null
  url=http://$(docker port "$name" 8080/tcp | head -n1)
  # Gate container-health: the image's HEALTHCHECK reports healthy within 30 s.
  local health=
  for _ in $(seq 1 30); do
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null || true)
    [[ $health == healthy ]] && { pass health; return 0; }
    [[ $health == none ]] && fail "the image has no HEALTHCHECK"
    sleep 1
  done
  fail "container is '$health', not healthy within 30 s"
}

start
check_static "$url" "$version" "$revision"
[[ $(docker exec "$name" id -u) != 0 ]] || fail "runs as root"
pass non-root

# Data must survive replacing the container (RESULTS-KEPT, ALIAS-KEY).
results_create "$url" "$version"
docker stop "$name" >/dev/null
docker rm "$name" >/dev/null
start
results_kept "$url" "$version" "$smoke_alias" "$smoke_key"

echo "OK: $image serves version $version"
