#!/usr/bin/env bash
# Tests deliver.sh without a server: ssh, doctl and curl are replaced by small
# fakes that write down how they were called. Needs bash and node.
# Run: bash deploy/deliver.test.sh
set -u
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"

cat > "$tmp/bin/ssh" <<'FAKE'
#!/usr/bin/env bash
# The last argument is the command for the server, the one before it the target.
command=${!#}
echo "$command" >> "$CALLS"
printf '%s\n' "$*" >> "$SSH_ARGS"
while [ "$#" -gt 0 ]; do
  [ "$1" = "-i" ] && { cp "$2" "$SEEN_KEY"; echo "$2" > "$KEY_PATH"; }
  shift
done
case "$command" in
  deploy\ *) [ "${FAKE_DEPLOY:-ok}" = ok ] || { echo "ERROR: not healthy" >&2; exit 1; }
             touch "$DEPLOYED"; echo "DEPLOYED_VERSION=x"; echo "PREVIOUS_VERSION=${FAKE_PREVIOUS-aaaaaaaaaaaa}" ;;
  rollback)  echo "DEPLOYED_VERSION=old" ;;
esac
FAKE

cat > "$tmp/bin/doctl" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
[ -n "${DIGITALOCEAN_ACCESS_TOKEN:-}" ] || exit 9
case "$1 $2" in
  "apps spec")
    [ "${FAKE_SPEC:-ok}" = ok ] || exit 1
    echo '{"name":"t","services":[{"name":"game","image":{"registry_type":"GHCR","registry":"nemicko","repository":"'"${FAKE_REPOSITORY:-the-art-of-tenure}"'",'"$FAKE_IMAGE"'},"envs":[{"key":"DATABASE_URL","type":"SECRET","value":"EV[1:a:b]"}]}]}' ;;
  "apps update")
    n=$(grep -c "^apps update\|^apps create-deployment" "$CALLS"); cp "$5" "$APPLIED.$n"
    [ "${FAKE_DEPLOY:-ok}" = ok ] || exit 1
    touch "$DEPLOYED"; echo "app-id" ;;
  "apps create-deployment")
    [ "${FAKE_DEPLOY:-ok}" = ok ] || exit 1
    touch "$DEPLOYED"; echo "deployment-id" ;;
esac
FAKE

# docker buildx imagetools inspect <ref> --format …: prints FAKE_RESOLVED.
cat > "$tmp/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "docker $*" >> "$CALLS"
[ "${FAKE_RESOLVE:-ok}" = ok ] || { echo "ERROR: not found" >&2; exit 1; }
echo "$FAKE_RESOLVED"
FAKE

# The shared URL. /version.json names FAKE_BEFORE until something was deployed
# and FAKE_SERVED afterwards; the deployed game reports testMode FAKE_TESTMODE.
cat > "$tmp/bin/curl" <<'FAKE'
#!/usr/bin/env bash
url=${!#}
echo "$url" >> "$CURLS"
path=/${url#https://*/}
if [ -e "$DEPLOYED" ]; then served=${FAKE_SERVED:-}; test_mode=${FAKE_TESTMODE:-false}
else served=${FAKE_BEFORE-aaaaaaaaaaaa}; test_mode=false; fi
case "$path" in
  /version.json) echo "{\"version\":\"$served\",\"revision\":\"r\"}" ;;
  /) echo '<script type="module" src="src/main.js"></script>' ;;
  /src/main.js | /src/round.js | /shared/sim.js) echo 'export {};' ;;
  /rooms.json) echo '{"rooms":[{"id":"lobby"}]}' ;;
  /api/config) echo "{\"testMode\":$test_mode,\"online\":true}" ;;
  /api/health) echo "{\"ok\":true,\"version\":\"0.1.0\"${FAKE_STORE:+,\"store\":\"$FAKE_STORE\"}}" ;;
  /api/leaderboard*) echo '{"results":[]}' ;;
  *) echo "curl: (22) 404" >&2; exit 22 ;;
esac
FAKE
chmod +x "$tmp/bin/ssh" "$tmp/bin/curl" "$tmp/bin/doctl" "$tmp/bin/docker"

version=668e2e12323c
digest="sha256:$(printf 'ab%.0s' $(seq 32))"
image="ghcr.io/nemicko/the-art-of-tenure@$digest"
former="sha256:$(printf 'cd%.0s' $(seq 32))"
app=0f8fad5b-d9cb-469f-a165-70867728950e
failed=0

run() { # name expected-exit [VAR=value …] -- args…
  local name=$1 want=$2; shift 2
  local -a vars=()
  while [ "$1" != "--" ]; do vars+=("$1"); shift; done
  shift
  : > "$tmp/calls"; : > "$tmp/curls"; : > "$tmp/ssh_args"; : > "$tmp/output"
  rm -f "$tmp/seen_key" "$tmp/key_path" "$tmp/deployed" "$tmp"/applied.*
  env PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" CURLS="$tmp/curls" SSH_ARGS="$tmp/ssh_args" \
    SEEN_KEY="$tmp/seen_key" KEY_PATH="$tmp/key_path" GITHUB_OUTPUT="$tmp/output" \
    DEPLOYED="$tmp/deployed" APPLIED="$tmp/applied" DELIVER_TRIES=2 DELIVER_PAUSE=0 \
    TENURE_HOST="tenure.example.org" \
    DEPLOY_TARGET=ssh DEPLOY_SSH_KEY=$'line1\r\nline2' \
    DEPLOY_KNOWN_HOSTS="203.0.113.7 ssh-ed25519 AAAA" DEPLOY_SSH_TARGET="root@203.0.113.7" \
    DO_APP_ID="$app" DIGITALOCEAN_ACCESS_TOKEN=token \
    FAKE_IMAGE="\"digest\":\"$former\"" FAKE_RESOLVED="$former" \
    "${vars[@]}" bash "$here/deliver.sh" "$@" > "$tmp/log" 2>&1
  local got=$?
  if [ "$got" -ne "$want" ]; then
    echo "FAIL $name: exit $got, expected $want"; sed 's/^/    /' "$tmp/log"; failed=1; return 1
  fi
  echo "ok   $name"
}

expect() { # name file text
  grep -qF -- "$3" "$2" 2>/dev/null || { echo "FAIL $1: \"$3\" not in $(basename "$2")"; failed=1; }
}
refute() { # name file text
  if grep -qF -- "$3" "$2" 2>/dev/null; then echo "FAIL $1: \"$3\" in $(basename "$2")"; failed=1; fi
}
check() { # name command…
  local name=$1; shift
  "$@" || { echo "FAIL $name"; failed=1; }
}
key_removed() { [ ! -e "$(cat "$tmp/key_path" 2>/dev/null || echo /nonexistent)" ]; }
no_calls() { [ ! -s "$tmp/calls" ]; }
log_is() { [ "$(tr '\n' ' ' < "$tmp/log")" = "$1" ]; }

echo "--- target ssh"
run "delivers and confirms the version" 0 FAKE_SERVED=$version -- "$version" "$image"
expect "command for the server with the channel" "$tmp/calls" "deploy $version $image latest"
refute "no rollback" "$tmp/calls" "rollback"
refute "no doctl" "$tmp/calls" "apps"
expect "previous version as output" "$tmp/output" "previous=aaaaaaaaaaaa"
expect "public check" "$tmp/curls" "https://tenure.example.org/version.json"
for path in / /src/main.js /src/round.js /shared/sim.js /rooms.json /api/config "/api/leaderboard?limit=1"; do
  expect "public probe $path" "$tmp/curls" "https://tenure.example.org$path"
done
refute "no store check on the server target" "$tmp/curls" "/api/health"
expect "host key is checked" "$tmp/ssh_args" "StrictHostKeyChecking=yes"
expect "target after --" "$tmp/ssh_args" "-- root@203.0.113.7 deploy"
check "key without carriage returns" [ "$(cat "$tmp/seen_key")" = $'line1\nline2' ]
check "key removed after a delivery" key_removed

run "passes the channel stable to the server" 0 FAKE_SERVED=$version -- "$version" "$image" stable
expect "channel stable" "$tmp/calls" "deploy $version $image stable"
run "refuses another channel" 1 -- "$version" "$image" "stable; id"
check "nothing called" no_calls

run "first delivery has no previous version" 0 FAKE_SERVED=$version FAKE_PREVIOUS=none -- "$version" "$image"
expect "previous none" "$tmp/output" "previous=none"

run "rolls back when the shared URL serves another version" 1 FAKE_SERVED=aaaaaaaaaaaa -- "$version" "$image"
expect "rollback called" "$tmp/calls" "rollback"
expect "error in the log" "$tmp/log" "::error::https://tenure.example.org does not serve a startable round of $version: /version.json does not name $version"
check "key removed after a rollback" key_removed

run "rolls back when the shared URL reports test mode on" 1 FAKE_SERVED=$version FAKE_TESTMODE=true -- "$version" "$image"
expect "rollback called" "$tmp/calls" "rollback"
expect "reason in the log" "$tmp/log" "/api/config does not report \"testMode\":false"

run "does not roll back to an older version when the version before is the same" 1 FAKE_SERVED=other FAKE_PREVIOUS=$version -- "$version" "$image"
refute "no rollback" "$tmp/calls" "rollback"
expect "says why" "$tmp/log" "the version before was $version itself"

run "does not roll back twice when the server refused the image" 1 FAKE_DEPLOY=broken -- "$version" "$image"
refute "no second rollback" "$tmp/calls" "rollback"
check "the shared URL is not asked when nothing was started" [ ! -s "$tmp/curls" ]
check "key removed after a failed start" key_removed

run "first delivery that fails has nothing to roll back to" 1 FAKE_SERVED=other FAKE_PREVIOUS=none -- "$version" "$image"
refute "no rollback without previous" "$tmp/calls" "rollback"

run "output of the server cannot add workflow outputs" 0 FAKE_SERVED=$version "FAKE_PREVIOUS=x y=1" -- "$version" "$image"
expect "previous none" "$tmp/output" "previous=none"

run "refuses a tag in place of a digest" 1 -- "$version" "ghcr.io/nemicko/the-art-of-tenure:latest"
check "nothing called" no_calls
run "refuses a version that is not 12 hex characters" 1 -- "latest" "$image"
run "refuses a command in the version" 1 -- "$version; id" "$image"
run "refuses an ssh option as target" 1 DEPLOY_SSH_TARGET="-oProxyCommand=id" -- "$version" "$image"
check "nothing called" no_calls
run "refuses a host with a path" 1 TENURE_HOST="evil.example/x?" -- "$version" "$image"
run "refuses a missing key" 1 DEPLOY_SSH_KEY= -- "$version" "$image"
run "refuses missing known hosts" 1 DEPLOY_KNOWN_HOSTS= -- "$version" "$image"
check "nothing called" no_calls

echo "--- target digitalocean"
do=(DEPLOY_TARGET=digitalocean DEPLOY_SSH_KEY= DEPLOY_KNOWN_HOSTS= DEPLOY_SSH_TARGET=)

run "sets the digest in the app spec and confirms the version" 0 "${do[@]}" FAKE_SERVED=$version -- "$version" "$image"
expect "reads the spec" "$tmp/calls" "apps spec get $app --format json"
expect "updates and waits" "$tmp/calls" "--wait"
expect "digest applied" "$tmp/applied.1" "\"digest\": \"$digest\""
refute "former digest replaced" "$tmp/applied.1" "$former"
expect "previous version as output" "$tmp/output" "previous=aaaaaaaaaaaa"
for path in / /src/main.js /src/round.js /shared/sim.js /rooms.json /api/config "/api/leaderboard?limit=1"; do
  expect "public probe $path" "$tmp/curls" "https://tenure.example.org$path"
done
refute "no ssh" "$tmp/calls" "deploy $version"
refute "a digest needs no resolving" "$tmp/calls" "docker"
refute "no fresh deployment of the same image" "$tmp/calls" "create-deployment"
check "one update only" [ ! -e "$tmp/applied.2" ]

run "digitalocean is the default target" 0 "${do[@]}" DEPLOY_TARGET= FAKE_SERVED=$version -- "$version" "$image"
expect "doctl used" "$tmp/calls" "apps update"

run "nothing answered before the first delivery" 0 "${do[@]}" FAKE_BEFORE= FAKE_SERVED=$version -- "$version" "$image"
expect "previous none" "$tmp/output" "previous=none"

run "warns that the leaderboard is emptied while the game reports no store" 0 "${do[@]}" FAKE_SERVED=$version -- "$version" "$image"
expect "warning" "$tmp/log" "::warning title=Leaderboard not kept::"
expect "reported nothing" "$tmp/log" "reports its result store as nothing"
expect "says when it stops" "$tmp/log" "This warning stops once the game reports a store other than SQLite"
expect "store asked" "$tmp/curls" "https://tenure.example.org/api/health"
run "warns when the game reports SQLite" 0 "${do[@]}" FAKE_STORE=SQLite FAKE_SERVED=$version -- "$version" "$image"
expect "warning" "$tmp/log" "reports its result store as SQLite"
run "no warning when the game reports another store" 0 "${do[@]}" FAKE_STORE=postgres FAKE_SERVED=$version -- "$version" "$image"
refute "no warning" "$tmp/log" "::warning"

run "deploys an unchanged digest again" 0 "${do[@]}" "FAKE_IMAGE=\"digest\":\"$digest\"" FAKE_SERVED=$version -- "$version" "$image"
expect "fresh deployment" "$tmp/calls" "apps create-deployment $app --force-rebuild --wait"
refute "no spec update" "$tmp/calls" "apps update"
run "an unchanged digest that fails has nothing else to put back" 1 "${do[@]}" "FAKE_IMAGE=\"digest\":\"$digest\"" FAKE_SERVED=other -- "$version" "$image"
refute "no spec update" "$tmp/calls" "apps update"
expect "says why" "$tmp/log" "what ran before is the same image"
run "a spec on a tag is pinned even when the live version is the delivered one" 0 "${do[@]}" 'FAKE_IMAGE="tag":"latest"' FAKE_SERVED=$version FAKE_RESOLVED=$digest -- "$version" "$image"
expect "spec update" "$tmp/calls" "apps update"
refute "no plain redeploy" "$tmp/calls" "apps create-deployment"

run "puts the former spec back when the shared URL serves another version" 1 "${do[@]}" FAKE_SERVED=aaaaaaaaaaaa -- "$version" "$image"
expect "former digest applied again" "$tmp/applied.2" "$former"
refute "not the new digest" "$tmp/applied.2" "$digest"

run "puts the former spec back when the shared URL reports test mode on" 1 "${do[@]}" FAKE_SERVED=$version FAKE_TESTMODE=true -- "$version" "$image"
expect "former digest applied again" "$tmp/applied.2" "$former"
expect "reason in the log" "$tmp/log" "/api/config does not report \"testMode\":false"

run "puts the former spec back when App Platform refuses the deployment" 1 "${do[@]}" FAKE_DEPLOY=broken -- "$version" "$image"
expect "former digest applied again" "$tmp/applied.2" "$former"
refute "no round probes when nothing was started" "$tmp/curls" "/src/main.js"

run "a former spec with the tag latest is rolled back by the digest of the running version" 1 "${do[@]}" 'FAKE_IMAGE="tag":"latest"' FAKE_SERVED=other -- "$version" "$image"
expect "resolves the version the shared URL serves" "$tmp/calls" "docker buildx imagetools inspect ghcr.io/nemicko/the-art-of-tenure:aaaaaaaaaaaa"
refute "not the moving tag" "$tmp/calls" "the-art-of-tenure:latest"
expect "rollback spec pinned" "$tmp/applied.2" "\"digest\": \"$former\""
refute "rollback spec without the tag" "$tmp/applied.2" "\"tag\""
run "a former spec with a version tag resolves that tag" 0 "${do[@]}" 'FAKE_IMAGE="tag":"0123456789ab"' FAKE_SERVED=$version -- "$version" "$image"
expect "resolves the version tag" "$tmp/calls" "imagetools inspect ghcr.io/nemicko/the-art-of-tenure:0123456789ab"
run "a former spec with a tag is refused when no version answers" 1 "${do[@]}" 'FAKE_IMAGE="tag":"latest"' FAKE_BEFORE= -- "$version" "$image"
refute "no update" "$tmp/calls" "apps update"
expect "says why" "$tmp/log" "has no digest to roll back to"
run "a former spec with a tag is refused when it cannot be resolved" 1 "${do[@]}" 'FAKE_IMAGE="tag":"latest"' FAKE_RESOLVE=broken -- "$version" "$image"
refute "no update" "$tmp/calls" "apps update"
expect "says why" "$tmp/log" "cannot resolve ghcr.io/nemicko/the-art-of-tenure:aaaaaaaaaaaa to a digest"
run "a former spec with a tag is refused when the registry answers no digest" 1 "${do[@]}" 'FAKE_IMAGE="tag":"latest"' "FAKE_RESOLVED=sha256:x; id" -- "$version" "$image"
refute "no update" "$tmp/calls" "apps update"

run "changes nothing when the spec has another image" 1 "${do[@]}" FAKE_REPOSITORY=other -- "$version" "$image"
refute "no update" "$tmp/calls" "apps update"
run "changes nothing when the spec cannot be read" 1 "${do[@]}" FAKE_SPEC=broken -- "$version" "$image"
refute "no update" "$tmp/calls" "apps update"
run "refuses an app id that is not an id" 1 "${do[@]}" "DO_APP_ID=--spec x" -- "$version" "$image"
check "nothing called" no_calls
run "refuses a missing token" 1 "${do[@]}" DIGITALOCEAN_ACCESS_TOKEN= -- "$version" "$image"
check "nothing called" no_calls
run "refuses an unknown target" 1 DEPLOY_TARGET=elsewhere -- "$version" "$image"
check "nothing called" no_calls

echo "--- config"
run "complete for ssh" 0 -- config
run "complete for digitalocean" 0 "${do[@]}" -- config
run "lists what is missing for digitalocean" 3 "${do[@]}" DO_APP_ID= DIGITALOCEAN_ACCESS_TOKEN= TENURE_HOST= -- config
check "names for digitalocean" log_is "TENURE_HOST DO_APP_ID DIGITALOCEAN_ACCESS_TOKEN "
run "lists what is missing for ssh" 3 DEPLOY_SSH_KEY= DEPLOY_KNOWN_HOSTS= -- config
check "names for ssh" log_is "DEPLOY_KNOWN_HOSTS DEPLOY_SSH_KEY "
run "an unknown target is an error, not a missing value" 1 DEPLOY_TARGET=elsewhere -- config

if [ "$failed" -eq 0 ]; then echo "all passed"; else echo "FAILED"; exit 1; fi
