#!/usr/bin/env bash
# Starts a game image with the limits of the shared server and checks it.
# Usage: smoke-test.sh <image> <version> <revision>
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

start() {
  docker run -d --name "$name" -p 127.0.0.1::8080 -v "$volume:/data" \
    --memory 192m --cap-drop ALL "$image" >/dev/null
  url=http://$(docker port "$name" 8080/tcp | head -n1)
  # Gate container-health: the image's HEALTHCHECK reports healthy within 30 s.
  local health=
  for _ in $(seq 1 30); do
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null || true)
    [[ $health == healthy ]] && return 0
    [[ $health == none ]] && fail "the image has no HEALTHCHECK"
    sleep 1
  done
  fail "container is '$health', not healthy within 30 s"
}

start
got=$(curl -fsS "$url/version.json")
[[ $got == "{\"version\":\"$version\",\"revision\":\"$revision\"}" ]] || fail "version.json is $got"
curl -fsS "$url/" | grep 'The Art of Tenure' >/dev/null || fail "start page missing"
curl -fsS "$url/shared/rng.js" >/dev/null || fail "shared code missing"
curl -fsS "$url/api/levels" -H 'Content-Type: application/json' -d '{"seed":"smoke"}' >/dev/null ||
  fail "cannot create a level"
[[ $(docker exec "$name" id -u) != 0 ]] || fail "runs as root"

# Data must survive replacing the container.
docker stop "$name" >/dev/null
docker rm "$name" >/dev/null
start
levels=$(curl -fsS "$url/api/levels")
[[ $levels == *'"seed":"smoke"'* ]] || fail "data lost after recreating the container"

echo "OK: $image serves version $version"
