#!/usr/bin/env bash
# Quality Control smoke check of one release candidate image (rotation 4, work package Q2).
#
# Usage: verification/smoke.sh <image-ref> [expected-version]
#
# Starts the image by digest with the limits of the shared server (--memory 192m --cap-drop ALL)
# on a random local port with its own named data volume, and checks the gates of
# tenure.verification Record QualityGate (and Record NewGate of tenure.rotation_4):
#   container-health, image-contract, version-visible, name-entry, result-case, results-kept
# It prints one line "Passed <gate>" or "Failed <gate>" per gate (details indented below)
# and exits 1 when a blocking gate failed, 2 on a usage or setup error.
#
# expected-version defaults to the image label org.opencontainers.image.version.
# Needs bash, docker, curl and jq. Leaves no container or volume behind.
set -uo pipefail

usage() { echo "usage: $0 <image-ref> [expected-version]" >&2; exit 2; }
[[ $# -ge 1 && $# -le 2 ]] || usage
ref=$1
for tool in docker curl jq; do
  command -v "$tool" >/dev/null || { echo "smoke.sh needs $tool" >&2; exit 2; }
done

# Gates and whether they block (tenure.verification Record QualityGate; container-health from Record NewGate).
gates=(container-health image-contract version-visible name-entry result-case results-kept)
declare -A blocking=(
  [container-health]=true [image-contract]=true [version-visible]=true
  [name-entry]=true [result-case]=true [results-kept]=true
)
healthy_within=30 # seconds, Record Proposal healthyWithinSeconds
memory_bytes=$((192 * 1024 * 1024))

name=tenure-qc-smoke-$$
volume=$name-data
url=
declare -A verdict=()
declare -A detail=()

# shellcheck disable=SC2317 # called by the EXIT trap
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm -f "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 2' INT TERM

note() { detail[$1]+="    $2"$'\n'; } # gate text
fail() { verdict[$1]=Failed; note "$1" "$2"; }
pass_unless_failed() { [[ ${verdict[$1]:-} == Failed ]] || verdict[$1]=Passed; }

http() { # method path [json-body] -> sets code and body
  local out
  if [[ $# -ge 3 ]]; then
    out=$(curl -sS --max-time 5 -X "$1" -H 'Content-Type: application/json' --data-binary "$3" \
      -w '\n%{http_code}' "$url$2" 2>&1) || true
  else
    out=$(curl -sS --max-time 5 -X "$1" -w '\n%{http_code}' "$url$2" 2>&1) || true
  fi
  code=${out##*$'\n'}
  body=${out%$'\n'*}
  body=${body%$'\n'}
}

# --- Resolve the image to its digest ------------------------------------------

if ! docker image inspect "$ref" >/dev/null 2>&1; then
  docker pull -q "$ref" >/dev/null || { echo "cannot pull $ref" >&2; exit 2; }
fi
if [[ $ref == *@sha256:* ]]; then
  digest_ref=$ref
else
  # A pulled image runs by its registry digest; a local build only has its image id (also a content digest).
  repo=$ref
  [[ ${ref##*/} == *:* ]] && repo=${ref%:*}
  digest_ref=$(docker image inspect "$ref" --format '{{range .RepoDigests}}{{println .}}{{end}}' |
    grep -F "$repo@" | head -n1)
  [[ -n $digest_ref ]] || digest_ref=$(docker image inspect "$ref" --format '{{.Id}}')
fi
image_id=$(docker image inspect "$digest_ref" --format '{{.Id}}') || { echo "no image $digest_ref" >&2; exit 2; }
label_version=$(docker image inspect "$image_id" --format '{{index .Config.Labels "org.opencontainers.image.version"}}')
label_revision=$(docker image inspect "$image_id" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
expected=${2:-$label_version}

echo "Image:    $digest_ref"
echo "Version:  ${expected:-<none>} (expected), revision ${label_revision:-<none>}"

# --- Start ----------------------------------------------------------------------

started_at=0
start() {
  started_at=$(date +%s)
  docker run -d --name "$name" -p 127.0.0.1::8080 -v "$volume:/data" \
    --memory 192m --cap-drop ALL "$digest_ref" >/dev/null || return 1
  local port
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    port=$(docker port "$name" 8080/tcp 2>/dev/null | head -n1) && [[ -n $port ]] && break
    sleep 0.5
  done
  url=http://$port
  echo "Started:  $name at $url ($(date -u +%H:%M:%SZ))"
}

# Waits until /api/health answers ok (at most healthy_within s from the start). Returns 0 when it did.
wait_ready() {
  while (($(date +%s) - started_at <= healthy_within)); do
    curl -fsS --max-time 2 "$url/api/health" 2>/dev/null | jq -e '.ok == true' >/dev/null 2>&1 && return 0
    [[ $(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null) == true ]] || return 1
    sleep 1
  done
  return 1
}

# Waits for the Docker health state of the image (HEALTHCHECK) to become healthy.
wait_healthy() { # gate
  local hc status
  hc=$(docker image inspect "$image_id" --format '{{if .Config.Healthcheck}}{{json .Config.Healthcheck.Test}}{{end}}')
  if [[ -z $hc ]]; then
    fail "$1" "the image defines no HEALTHCHECK, so it reports no health state (expected: healthy within ${healthy_within} s)"
    return
  fi
  while :; do
    status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$name" 2>/dev/null)
    [[ $status == healthy ]] && { note "$1" "healthy after $(($(date +%s) - started_at)) s ($hc)"; return; }
    if (($(date +%s) - started_at > healthy_within)); then
      fail "$1" "state '${status:-none}' after ${healthy_within} s ($hc)"
      return
    fi
    sleep 1
  done
}

if ! start; then
  for g in "${gates[@]}"; do fail "$g" "the container did not start"; done
else
  ready=0
  wait_ready && ready=1

  # --- container-health ---------------------------------------------------------
  wait_healthy container-health
  if ((ready)); then
    note container-health "/api/health answered ok after $(($(date +%s) - started_at)) s or less"
  else
    fail container-health "/api/health did not answer ok within ${healthy_within} s"
  fi
  pass_unless_failed container-health

  if ! ((ready)); then
    for g in image-contract version-visible name-entry result-case results-kept; do
      fail "$g" "not run: the game did not answer within ${healthy_within} s"
    done
    docker logs --tail 20 "$name" 2>&1 | sed 's/^/    log: /'
  else
    # --- image-contract ---------------------------------------------------------
    g='image-contract'
    mem=$(docker inspect -f '{{.HostConfig.Memory}}' "$name")
    caps=$(docker inspect -f '{{json .HostConfig.CapDrop}}' "$name")
    [[ $mem == "$memory_bytes" ]] || fail $g "memory limit is $mem, expected $memory_bytes"
    [[ $caps == '["ALL"]' ]] || fail $g "dropped capabilities are $caps, expected [\"ALL\"]"
    [[ $(docker image inspect "$image_id" --format '{{json .Config.ExposedPorts}}') == *'"8080/tcp"'* ]] ||
      fail $g "the image does not expose port 8080"
    http GET /
    if [[ $code == 200 && $body == *'The Art of Tenure'* ]]; then note $g "port 8080 serves the start page"
    else fail $g "GET / on port 8080 answered $code without 'The Art of Tenure'"; fi
    uid=$(docker exec "$name" id -u 2>/dev/null)
    if [[ -n $uid && $uid != 0 ]]; then note $g "runs as uid $uid ($(docker exec "$name" id -un 2>/dev/null))"
    else fail $g "runs as root (uid '${uid}')"; fi
    http GET /version.json
    vj=$body
    if [[ $code == 200 ]] && jq -e '(.version|type=="string" and length>0) and (.revision|type=="string" and length>0)' <<<"$vj" >/dev/null 2>&1; then
      note $g "/version.json = $vj"
    else fail $g "/version.json answered $code: $vj"; fi
    vols=$(docker image inspect "$image_id" --format '{{json .Config.Volumes}}')
    [[ $vols == '{"/data":{}}' ]] || fail $g "image volumes are $vols, expected only /data"
    dbpath=$(docker exec "$name" printenv DB_PATH 2>/dev/null)
    [[ $dbpath == /data/* ]] || fail $g "DB_PATH is '$dbpath', not under /data"
    sleep 1 # let the first writes settle before docker diff
    written=$(docker diff "$name" 2>/dev/null | grep -vE '^[ACD] /(data|tmp)(/|$)' || true)
    if [[ -n $written ]]; then fail $g "files written outside /data: $(tr '\n' ' ' <<<"$written")"
    else note $g "writes nothing outside /data (docker diff)"; fi
    oom=$(docker inspect -f '{{.State.OOMKilled}}' "$name")
    usage=$(docker stats --no-stream --format '{{.MemUsage}}' "$name" 2>/dev/null)
    [[ $oom == false ]] || fail $g "killed for memory"
    note $g "memory $usage, capabilities dropped $caps"
    pass_unless_failed $g

    # --- version-visible --------------------------------------------------------
    g='version-visible'
    vj_version=$(jq -r '.version // empty' <<<"$vj" 2>/dev/null)
    vj_revision=$(jq -r '.revision // empty' <<<"$vj" 2>/dev/null)
    if [[ -n $expected && $vj_version == "$expected" ]]; then note $g "/version.json version $vj_version = expected"
    else fail $g "/version.json version '$vj_version', expected '${expected}'"; fi
    [[ $vj_version =~ ^[0-9a-f]{12}$ ]] ||
      fail $g "version '$vj_version' is not the 12-character commit identifier (tenure.release RELEASE-ID)"
    if [[ -n $vj_revision && $vj_revision == "$label_revision" && $vj_revision == "$vj_version"* ]]; then
      note $g "revision $vj_revision matches the image label and the version"
    else fail $g "revision '$vj_revision' does not match label '$label_revision' and version '$vj_version'"; fi
    tv=$(docker exec "$name" printenv TENURE_VERSION 2>/dev/null || true)
    if [[ $tv == "$vj_version" && -n $tv ]]; then note $g "game server TENURE_VERSION = $tv"
    else fail $g "game server TENURE_VERSION is '${tv}', /version.json says '$vj_version'"; fi
    http GET /src/main.js
    if [[ $code == 200 && $body == *"/version.json"* && $body == *app-version* ]]; then
      note $g "the start page shows the version from /version.json (#app-version)"
    else fail $g "the client does not show the version from /version.json (GET /src/main.js: $code)"; fi
    http GET /api/health
    hv=$(jq -r '.version // empty' <<<"$body" 2>/dev/null)
    generator=$(jq -r '.generatorVersion // empty' <<<"$body" 2>/dev/null)
    [[ $hv == "$vj_version" ]] || note $g "note: /api/health reports version '$hv' (not part of this gate; E2)"
    pass_unless_failed $g

    # --- name-entry -------------------------------------------------------------
    g='name-entry'
    alias="QC Smoke $$"
    http POST /api/aliases "$(jq -nc --arg a "  $alias " '{alias:$a}')"
    key=$(jq -r '.key // empty' <<<"$body" 2>/dev/null)
    got_alias=$(jq -r '.alias // empty' <<<"$body" 2>/dev/null)
    if [[ $code == 201 && -n $key && $got_alias == "$alias" ]]; then note $g "alias '$alias' registered (201) with a key"
    else fail $g "registering '$alias' answered $code: $body"; fi
    http POST /api/aliases "$(jq -nc --arg a "${alias,,}" '{alias:$a}')"
    if [[ $code == 409 ]]; then note $g "the alias is kept: '${alias,,}' is refused as taken (409)"
    else fail $g "registering '${alias,,}' again answered $code (expected 409)"; fi
    refused=0
    for bad in 'x' '<b>hi</b>' 'aaaaaaaaaaaaaaaaaaaaaaaaa'; do
      http POST /api/aliases "$(jq -nc --arg a "$bad" '{alias:$a}')"
      if [[ $code == 400 ]]; then refused=$((refused + 1))
      else fail $g "alias '$bad' answered $code (expected 400)"; fi
    done
    note $g "$refused of 3 invalid aliases refused (400): too short, markup, 25 characters"
    pass_unless_failed $g

    # --- result-case ------------------------------------------------------------
    # One lost and one won round under the alias, the loss submitted first, so the order is the server's.
    # Fields: tenure.results SubmitResult; values within RESULT-PLAUSIBLE. Seeds are fixed (REPEATABLE).
    g='result-case'
    config=$(curl -fsS --max-time 5 "$url/api/config" 2>/dev/null)
    note $g "seeds qc-smoke-loss / qc-smoke-win, generatorVersion ${generator:-?}, /api/config $config"
    loss=$(jq -nc --arg a "$alias" --arg k "$key" --arg v "$vj_version" --argjson gv "${generator:-1}" \
      '{id:"qc-smoke-loss-'$$'", alias:$a, key:$k, outcome:"loss", lossReason:"health", roundSeconds:95.5,
        roomsCleared:2, genuineAlliesDestroyed:1, impostorEnd:"wronglyAccused", seed:"qc-smoke-loss",
        generatorVersion:$gv, version:$v}')
    win=$(jq -nc --arg a "$alias" --arg k "$key" --arg v "$vj_version" --argjson gv "${generator:-1}" \
      '{id:"qc-smoke-win-'$$'", alias:$a, key:$k, outcome:"win", roundSeconds:312.25,
        roomsCleared:5, genuineAlliesDestroyed:0, impostorEnd:"exposed", seed:"qc-smoke-win",
        generatorVersion:$gv, version:$v}')
    http POST /api/results "$(jq -c '.key="wrong-key-0000"' <<<"$loss")"
    [[ $code == 403 ]] || fail $g "a result with a wrong key answered $code (expected 403)"
    for r in "$loss" "$win"; do
      http POST /api/results "$r"
      [[ $code == 201 ]] || fail $g "submitting $(jq -r .outcome <<<"$r") answered $code: $body"
    done
    http GET '/api/leaderboard?limit=200'
    board=$body
    fields='["alias","outcome","lossReason","roundSeconds","roomsCleared","genuineAlliesDestroyed","impostorEnd","seed","generatorVersion","version"]'
    check_result() { # submitted-json -> 0 when the leaderboard holds it with every field
      jq -e --argjson s "$1" --argjson f "$fields" --arg a "$alias" '
        [.results[] | select(.seed == $s.seed and .alias == $a)] | length == 1 and
        (.[0] as $r | all($f[]; . as $k | if $k == "alias" then $r.alias == $a
                                         else ($r[$k] // null) == ($s[$k] // null) end))' <<<"$board" >/dev/null 2>&1
    }
    for r in "$loss" "$win"; do
      if check_result "$r"; then note $g "$(jq -r .outcome <<<"$r") found in the leaderboard with every field"
      else fail $g "$(jq -r .outcome <<<"$r") not in the leaderboard with every field: $(jq -c --arg a "$alias" '[.results[]|select(.alias==$a)]' <<<"$board" 2>/dev/null)"; fi
    done
    order=$(jq -r --arg a "$alias" '[.results[] | select(.alias == $a) | .outcome] | join(",")' <<<"$board" 2>/dev/null)
    if [[ $order == win,loss ]]; then note $g "order: win before loss"
    else fail $g "order of the alias's results is '$order', expected 'win,loss'"; fi
    [[ $(jq -r '[.results[] | has("id")] | any' <<<"$board" 2>/dev/null) == false ]] ||
      fail $g "the leaderboard shows the result id"
    pass_unless_failed $g

    # --- results-kept -----------------------------------------------------------
    g='results-kept'
    docker stop -t 10 "$name" >/dev/null && docker rm "$name" >/dev/null
    if ! start || ! wait_ready; then
      fail $g "the recreated container did not answer within ${healthy_within} s"
    else
      http GET '/api/leaderboard?limit=200'
      board=$body
      for r in "$loss" "$win"; do
        check_result "$r" || fail $g "$(jq -r .outcome <<<"$r") is gone after recreating the container"
      done
      http POST /api/aliases "$(jq -nc --arg a "$alias" '{alias:$a}')"
      [[ $code == 409 ]] || fail $g "the alias is gone after recreating the container (register answered $code)"
      http POST /api/results "$win"
      [[ $code == 200 ]] || fail $g "the key no longer matches after recreating the container (resubmit answered $code)"
      note $g "recreated the container on volume $volume: both results, the alias and its key are kept"
    fi
    pass_unless_failed $g
  fi
fi

# --- Report -----------------------------------------------------------------------

echo
status=0
for g in "${gates[@]}"; do
  v=${verdict[$g]:-Failed}
  b=${blocking[$g]}
  [[ $b == true ]] && label=blocking || label=not-blocking
  printf '%s %s (%s)\n' "$v" "$g" "$label"
  printf '%s' "${detail[$g]:-}"
  [[ $v == Failed && $b == true ]] && status=1
done
echo
if ((status)); then echo "Verdict: Failed for $digest_ref"; else echo "Verdict: Passed for $digest_ref"; fi
exit $status
