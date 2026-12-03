#!/usr/bin/env bash
# HTTP checks of a running game server. smoke-test.sh sources this file and
# runs the checks against the container; they also run against `npm start`.
# Each check prints one "PASS <check>" line; a failed check calls fail().
#
# Run directly (needs curl and jq):
#   deploy/checks.sh static <url> <version> <revision>
#   deploy/checks.sh create <url> <version>              last line: alias=<alias> key=<key>
#   deploy/checks.sh kept   <url> <version> <alias> <key>
# create writes an alias and a result: never run it against the shared server.

declare -F fail >/dev/null || fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "PASS $*"; }

# api METHOD URL [JSON] sets $status and $body. Only a missing answer fails here.
api() {
  local data=() out
  [[ $# -ge 3 ]] && data=(-H 'Content-Type: application/json' --data "$3")
  out=$(curl -sS --max-time 10 -X "$1" "${data[@]}" -w '\n%{http_code}' "$2") || fail "$1 $2: no answer"
  status=${out##*$'\n'}
  body=${out%$'\n'*}
}

# The image contract: exact version.json, start page, shared code.
check_static() {
  local url=$1 version=$2 revision=$3 got
  got=$(curl -fsS --max-time 10 "$url/version.json") || fail "version.json missing"
  [[ $got == "{\"version\":\"$version\",\"revision\":\"$revision\"}" ]] || fail "version.json is $got"
  pass version-json
  curl -fsS --max-time 10 "$url/" | grep 'The Art of Tenure' >/dev/null || fail "start page missing"
  pass start-page
  curl -fsS --max-time 10 "$url/shared/rng.js" >/dev/null || fail "shared code missing"
  pass shared-code
}

# The smallest Result that passes shared/resultRules.js: a loss by health in the first room.
# The generator version comes from the running server, so the check follows the image.
result_body() { # url version id alias key
  local gen
  api GET "$1/api/health"
  [[ $status == 200 ]] || fail "/api/health: HTTP $status"
  gen=$(jq -er .generatorVersion <<<"$body") || fail "/api/health has no generatorVersion: $body"
  jq -nc --arg v "$2" --argjson g "$gen" --arg id "$3" --arg a "$4" --arg k "$5" \
    '{id: $id, alias: $a, key: $k, outcome: "loss", lossReason: "health", roundSeconds: 1,
      roomsCleared: 0, genuineAlliesDestroyed: 0, impostorEnd: "undetected", seed: "smoke",
      generatorVersion: $g, version: $v}'
}

# How often the smoke Result of this alias is in the leaderboard.
board_count() { # url version alias
  api GET "$1/api/leaderboard?limit=200"
  [[ $status == 200 ]] || fail "/api/leaderboard: HTTP $status"
  jq -r --arg a "$3" --arg v "$2" \
    '[.results[] | select(.alias == $a and .seed == "smoke" and .version == $v)] | length' <<<"$body" ||
    fail "/api/leaderboard is not a leaderboard: $body"
}

# RegisterAlias, SubmitResult, View Leaderboard. Sets $smoke_alias and $smoke_key.
results_create() { # url version
  local url=$1 version=$2 n
  smoke_alias=smoke-$(printf '%04x%04x%04x' $RANDOM $RANDOM $RANDOM)
  api POST "$url/api/aliases" "$(jq -nc --arg a "$smoke_alias" '{alias: $a}')"
  [[ $status == 201 ]] || fail "register alias $smoke_alias: HTTP $status $body"
  smoke_key=$(jq -er .key <<<"$body") || fail "no key for the alias: $body"
  pass alias-registered
  api POST "$url/api/results" "$(result_body "$url" "$version" "$smoke_alias-1" "$smoke_alias" "$smoke_key")"
  [[ $status == 201 ]] || fail "submit result: HTTP $status $body"
  pass result-submitted
  n=$(board_count "$url" "$version" "$smoke_alias")
  [[ $n == 1 ]] || fail "result of $smoke_alias is $n times in the leaderboard, expected once"
  pass result-in-leaderboard
}

# After a new container on the same volume: alias, key and result are still there.
results_kept() { # url version alias key
  local url=$1 version=$2 alias=$3 key=$4 n
  n=$(board_count "$url" "$version" "$alias")
  [[ $n == 1 ]] || fail "result of $alias is $n times in the leaderboard after recreating, expected once (RESULTS-KEPT)"
  pass results-kept
  api POST "$url/api/aliases" "$(jq -nc --arg a "$alias" '{alias: $a}')"
  [[ $status == 409 ]] || fail "alias $alias could be registered again: HTTP $status $body (ALIAS-KEY)"
  pass alias-kept
  # The same Result again with the old key is accepted as a retry and stores nothing new.
  api POST "$url/api/results" "$(result_body "$url" "$version" "$alias-1" "$alias" "$key")"
  [[ $status == 200 ]] || fail "old key or result no longer accepted: HTTP $status $body (ALIAS-KEY)"
  n=$(board_count "$url" "$version" "$alias")
  [[ $n == 1 ]] || fail "the retry stored the result again ($n times)"
  pass key-kept
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  set -euo pipefail
  cmd=${1:-} && shift || true
  case $cmd in
    static) check_static "${1:?url}" "${2:?version}" "${3:?revision}" ;;
    create) results_create "${1:?url}" "${2:?version}"; echo "alias=$smoke_alias key=$smoke_key" ;;
    kept) results_kept "${1:?url}" "${2:?version}" "${3:?alias}" "${4:?key}" ;;
    *) echo "usage: $0 static|create|kept <url> <version> ..." >&2; exit 2 ;;
  esac
fi
