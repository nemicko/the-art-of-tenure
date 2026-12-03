#!/usr/bin/env bash
# Quality Control, PR #26 (Deployment E3, Handoff H6): host-side checks that need docker.
#
# Usage: verification/pr/26/docker-check.sh [image]
#   image defaults to ghcr.io/nemicko/the-art-of-tenure:668e2e12323c (must be pulled).
#
# 1. Runs verification/pr/26/*.test.js on the host against the PR head (expect pass), where
#    bash, curl and jq exist (the node:22-alpine runner of run.sh skips the HTTP part), and
#    against the state before E3 (expect fail).
# 2. Runs the PR's deploy/smoke-test.sh against the real image (expect pass) and against
#    small variants built from it (expect pass or fail as listed).
# 3. Runs the smoke-test.sh from before E3 (origin/main, or the first parent of the
#    merge of PR #26 once merged) against the post-O5 variant (expect fail: that is
#    why E3 is needed) and the PR's checks.sh against a real server with 200 better
#    Results (expect fail: known limit of board_count, reported as a finding).
# Needs git, docker, node, bash, curl and jq. Exit 0 when every expectation held.
set -uo pipefail

image=${1:-ghcr.io/nemicko/the-art-of-tenure:668e2e12323c}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
scratch=${QC_SCRATCH:-${TMPDIR:-/tmp}}/qc-pr26-docker.$$
mkdir -p "$scratch"
tags=()
cleanup() {
  docker rm -f qc26-big >/dev/null 2>&1 || true
  docker volume rm qc26-big-data >/dev/null 2>&1 || true
  for t in "${tags[@]}"; do docker rmi -f "$t" >/dev/null 2>&1 || true; done
  rm -rf "$scratch"
}
trap cleanup EXIT

for t in git docker node bash curl jq; do command -v $t >/dev/null || { echo "needs $t" >&2; exit 2; }; done
docker image inspect "$image" >/dev/null 2>&1 || { echo "image $image not present, pull it first" >&2; exit 2; }

git -C "$repo" fetch -q origin "pull/26/head:refs/remotes/pr/26" main
mkdir -p "$scratch/pr" "$scratch/main"
git -C "$repo" archive refs/remotes/pr/26 | tar -x -C "$scratch/pr"
# "Before E3": origin/main, or, once PR #26 is merged, the first parent of its merge commit.
before=refs/remotes/origin/main
if git -C "$repo" merge-base --is-ancestor refs/remotes/pr/26 refs/remotes/origin/main; then
  merge=$(git -C "$repo" rev-list --ancestry-path --merges --reverse refs/remotes/pr/26..refs/remotes/origin/main | head -n1)
  before="$merge^1"
fi
git -C "$repo" archive "$before" | tar -x -C "$scratch/main"
echo "PR head $(git -C "$repo" rev-parse --short=12 refs/remotes/pr/26), before E3 $(git -C "$repo" rev-parse --short=12 "$before"), image $image"

version=$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.version"}}')
revision=$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')

ok=0 bad=0
expect() { # expect pass|fail <name> <cmd...>
  local want=$1 name=$2 log rc got; shift 2
  log="$scratch/$name.log"
  "$@" >"$log" 2>&1; rc=$?
  got=$([[ $rc == 0 ]] && echo pass || echo fail)
  if [[ $got == "$want" ]]; then ok=$((ok + 1)); echo "OK      $name: $got as expected"
  else bad=$((bad + 1)); echo "UNEXPECTED $name: $got, expected $want"; fi
  grep -E '^(PASS|FAIL|OK:)' "$log" | sed 's/^/          /' | head -20
}

# --- 1. the node:test file on the host -------------------------------------------
mkdir -p "$scratch/pr/test/qc-pr26"
cp "$here"/*.test.js "$scratch/pr/test/qc-pr26/"
echo "== node --test on the host (PR head) =="
(cd "$scratch/pr" && node --test --test-reporter=spec test/qc-pr26/*.test.js) >"$scratch/node-test.log" 2>&1
rc=$?
grep -E '^ℹ (tests|pass|fail|skipped|todo)' "$scratch/node-test.log" | sed 's/^/          /'
if [[ $rc == 0 ]]; then ok=$((ok + 1)); echo "OK      node-test: all passed (todo tests do not count)"
else bad=$((bad + 1)); echo "UNEXPECTED node-test failed"; grep -E '^✖' "$scratch/node-test.log" | sed 's/^/          /'; fi

mkdir -p "$scratch/main/test/qc-pr26"
cp "$here"/*.test.js "$scratch/main/test/qc-pr26/"
echo "== node --test on the host (before E3: must fail) =="
(cd "$scratch/main" && node --test --test-reporter=spec test/qc-pr26/*.test.js) >"$scratch/node-test-before.log" 2>&1
rc=$?
grep -E '^ℹ (tests|pass|fail|skipped|todo)' "$scratch/node-test-before.log" | sed 's/^/          /'
if [[ $rc != 0 ]]; then ok=$((ok + 1)); echo "OK      node-test-before-E3: failed as expected"
else bad=$((bad + 1)); echo "UNEXPECTED node-test-before-E3 passed"; fi

# --- 2. variants of the image -----------------------------------------------------
build() { # build <tag> <dockerfile lines...>
  local tag=$1 dir="$scratch/build-$1"; shift
  mkdir -p "$dir"
  { echo "FROM $image"; printf '%s\n' "$@"; } >"$dir/Dockerfile"
  docker build -q -t "qc26-$tag:local" "$dir" >/dev/null || { echo "build of $tag failed" >&2; exit 2; }
  tags+=("qc26-$tag:local")
}
node_cmd='node --experimental-sqlite --disable-warning=ExperimentalWarning server/index.js'
# After O5: /api/levels and /api/players answer 404 like any unknown API path.
build post-o5 'USER root' \
  "RUN sed -i \"s#app.use(express.json({ limit: '16kb' }));#&\\n  app.use(['/api/levels', '/api/players'], (_q, r) => r.status(404).json({ error: 'gone' }));#\" server/app.js && grep -q \"'/api/levels', '/api/players'\" server/app.js" \
  'USER node'
build db-outside-data 'ENV DB_PATH=/tmp/tenure.sqlite'
build wipe-on-start "CMD [\"sh\", \"-c\", \"rm -f /data/tenure.sqlite*; exec $node_cmd\"]"
build test-mode 'ENV TENURE_TEST_MODE=1'
build as-root 'USER root' 'RUN chmod 777 /data'

smoke() { "$1/deploy/smoke-test.sh" "$2" "$version" "$revision"; }
echo "== PR deploy/smoke-test.sh =="
expect pass smoke-real-image          smoke "$scratch/pr" "$image"
expect pass smoke-post-o5             smoke "$scratch/pr" qc26-post-o5:local
expect fail smoke-db-outside-data     smoke "$scratch/pr" qc26-db-outside-data:local
expect fail smoke-wipe-on-start       smoke "$scratch/pr" qc26-wipe-on-start:local
expect fail smoke-test-mode           smoke "$scratch/pr" qc26-test-mode:local
expect fail smoke-as-root             smoke "$scratch/pr" qc26-as-root:local
expect fail smoke-wrong-version       "$scratch/pr/deploy/smoke-test.sh" "$image" not-this-version "$revision"

# --- 3. contrasts -----------------------------------------------------------------
echo "== deploy/smoke-test.sh before E3 =="
expect pass main-smoke-real-image     smoke "$scratch/main" "$image"
expect fail main-smoke-post-o5        smoke "$scratch/main" qc26-post-o5:local

echo "== PR checks.sh against a real server with 200 better Results (known limit) =="
big() { # fails only when checks.sh misses the smoke Result; a setup error counts as pass, so it shows as UNEXPECTED
  docker run -d --name qc26-big -p 127.0.0.1::8080 -v qc26-big-data:/data --memory 192m --cap-drop ALL "$image" >/dev/null || { echo "SETUP: run"; return 0; }
  local url key gen i out
  url=http://$(docker port qc26-big 8080/tcp | head -n1)
  for _ in $(seq 1 30); do curl -fsS "$url/api/health" >/dev/null 2>&1 && break; sleep 1; done
  gen=$(curl -fsS "$url/api/health" | jq -er .generatorVersion) || { echo "SETUP: health"; return 0; }
  key=$(curl -fsS -H 'Content-Type: application/json' -d '{"alias":"qc-filler"}' "$url/api/aliases" | jq -er .key) || { echo "SETUP: alias"; return 0; }
  for i in $(seq 1 200); do
    curl -fsS -o /dev/null -H 'Content-Type: application/json' "$url/api/results" -d "$(jq -nc --arg k "$key" --arg id "qc-filler-$i" --argjson g "$gen" \
      '{id:$id,alias:"qc-filler",key:$k,outcome:"loss",lossReason:"health",roundSeconds:30,roomsCleared:1,genuineAlliesDestroyed:0,impostorEnd:"undetected",seed:"filler",generatorVersion:$g,version:"x"}')" ||
      { echo "SETUP: filler $i"; return 0; }
  done
  out=$("$scratch/pr/deploy/checks.sh" create "$url" "$version" 2>&1); echo "$out"
  [[ $out != *"0 times in the leaderboard"* ]]
}
expect fail checks-200-better-results big

echo "Expectations held: $ok, not held: $bad"
[[ $bad == 0 ]]
