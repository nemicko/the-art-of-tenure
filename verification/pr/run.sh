#!/usr/bin/env bash
# Quality Control: run QC's tests for one open pull request against its head.
#
# Usage: verification/pr/run.sh <pr-number> [--base]
#   Fetches pull/<n>/head into a scratch clone, copies verification/pr/<n>/*.test.js
#   into test/qc-pr<n>/ of that clone, installs dependencies and runs those tests,
#   then the whole `npm test` of the pull request. With --base the same QC tests run
#   against origin/main instead, to show which of them the pull request makes pass.
#   Needs git, and Node >= 22.5 or docker (falls back to node:22-alpine).
# Exit: 0 when every QC test and npm test pass, 1 otherwise, 2 on a setup error.
set -euo pipefail

pr="${1:-}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "usage: $0 <pr-number> [--base]" >&2; exit 2; }
mode="${2:-}"
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
tests="$repo/verification/pr/$pr"
[[ -d "$tests" ]] || { echo "no QC tests in $tests" >&2; exit 2; }

work="$(mktemp -d "${TMPDIR:-/tmp}/qc-pr$pr.XXXXXX")"
trap 'rm -rf "$work"' EXIT

git -C "$repo" fetch -q origin "pull/$pr/head:refs/remotes/pr/$pr" main
git clone -q --no-hardlinks --no-checkout "$repo" "$work/src"
if [[ "$mode" == "--base" ]]; then ref="refs/remotes/origin/main"; else ref="refs/remotes/pr/$pr"; fi
git -C "$work/src" fetch -q "$repo" "+$ref:refs/qc/target"
git -C "$work/src" checkout -q refs/qc/target
echo "QC tests of PR #$pr against $( [[ "$mode" == "--base" ]] && echo origin/main || echo "pr/$pr" ) at $(git -C "$work/src" rev-parse --short=12 HEAD)"

mkdir -p "$work/src/test/qc-pr$pr"
cp -r "$tests"/. "$work/src/test/qc-pr$pr/"

# shellcheck disable=SC2016  # $qc and $full expand inside the inner shell
script='npm ci --silent --no-audit --no-fund >/dev/null 2>&1 || npm install --silent --no-audit --no-fund >/dev/null
qc=0; full=0
node --experimental-sqlite --disable-warning=ExperimentalWarning --test --test-reporter=spec "test/qc-pr'"$pr"'/**/*.test.js" || qc=1
echo "---- npm test of the pull request ----"
npm test --silent 2>&1 | grep -E "^# (tests|pass|fail|todo)" || true
npm test --silent >/dev/null 2>&1 || full=1
echo "QC tests: $([ $qc = 0 ] && echo Passed || echo Failed); npm test: $([ $full = 0 ] && echo Passed || echo Failed)"
[ $qc = 0 ] && [ $full = 0 ]'

major="$(node -p 'process.versions.node.split(".").map(Number).reduce((a,b,i)=>i<2?a*1000+b:a,0)' 2>/dev/null || echo 0)"
if (( major >= 22005 )); then
  (cd "$work/src" && bash -c "$script")
else
  command -v docker >/dev/null || { echo "needs Node >= 22.5 or docker" >&2; exit 2; }
  # Root inside the container for apk; give the files back to the host user afterwards so the cleanup works.
  docker run --rm -v "$work/src:/app" -w /app -e QC_UID="$(id -u)" -e QC_GID="$(id -g)" node:22-alpine sh -c \
    "apk add --no-cache -q bash curl jq >/dev/null 2>&1; ( $script ); rc=\$?; chown -R \$QC_UID:\$QC_GID /app; exit \$rc"
fi
