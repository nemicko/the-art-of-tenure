#!/usr/bin/env bash
# Read-only delivery status: what is on main, what the tags name, what is live.
# Changes nothing anywhere. Needs curl and node; gh is optional (build state).
# It reads GHCR anonymously, so it works only while the image package is public.
#
#   deploy/status.sh [host]
#
# host defaults to $TENURE_HOST, then to the DigitalOcean URL of the README.
# Exit code: 0 = live serves the newest main build, 1 = live is behind or
# differs, 2 = something could not be read.
set -uo pipefail

repo=${GITHUB_REPOSITORY:-nemicko/the-art-of-tenure}
host=${1:-${TENURE_HOST:-the-art-of-tenure-druw3.ondigitalocean.app}}
image=ghcr.io/$repo

json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o==null?o:o[k],JSON.parse(s));console.log(v==null?"":typeof v=="object"?JSON.stringify(v):v)}catch{console.log("")}})' "$1"; }

token=$(curl -fsS --max-time 10 "https://ghcr.io/token?scope=repository:$repo:pull" | json token)
[[ -n $token ]] || { echo "cannot get a GHCR read token"; exit 2; }
accept='application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json,application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json'

# tag_info TAG -> "digest version" ("- -" if the tag does not exist)
tag_info() {
  local headers digest manifest config labels
  headers=$(curl -fsSI --max-time 10 -H "Authorization: Bearer $token" -H "Accept: $accept" \
    "https://ghcr.io/v2/$repo/manifests/$1" 2>/dev/null) || { echo "- -"; return; }
  digest=$(tr -d '\r' <<<"$headers" | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: //p')
  manifest=$(curl -fsS --max-time 10 -H "Authorization: Bearer $token" -H "Accept: $accept" \
    "https://ghcr.io/v2/$repo/manifests/$1")
  config=$(json config.digest <<<"$manifest")
  if [[ -z $config ]]; then # an index: take its first manifest
    local first; first=$(json manifests.0.digest <<<"$manifest")
    manifest=$(curl -fsS --max-time 10 -H "Authorization: Bearer $token" -H "Accept: $accept" \
      "https://ghcr.io/v2/$repo/manifests/$first")
    config=$(json config.digest <<<"$manifest")
  fi
  labels=$(curl -fsSL --max-time 10 -H "Authorization: Bearer $token" "https://ghcr.io/v2/$repo/blobs/$config" |
    json config.Labels)
  echo "${digest:--} $(json org.opencontainers.image.version <<<"$labels")"
}

main_sha=$(git ls-remote "https://github.com/$repo.git" refs/heads/main 2>/dev/null | cut -c1-12)
[[ -n $main_sha ]] || { echo "cannot read main"; exit 2; }
build="?"
if command -v gh >/dev/null; then
  build=$(gh api "repos/$repo/actions/runs?head_sha=$(git ls-remote "https://github.com/$repo.git" refs/heads/main | cut -f1)&event=push" \
    --jq '[.workflow_runs[] | select(.name == "Build image")][0] | "\(.status)/\(.conclusion // "-")"' 2>/dev/null || echo "?")
fi
read -r main_digest _ <<<"$(tag_info "$main_sha")"
read -r latest_digest latest_version <<<"$(tag_info latest)"
read -r stable_digest stable_version <<<"$(tag_info stable)"
live=$(curl -fsS --max-time 10 "https://$host/version.json" | json version)
config=$(curl -fsS --max-time 10 "https://$host/api/config" 2>/dev/null)

printf '%-14s %-14s %s\n' "what" "version" "detail"
printf '%-14s %-14s %s\n' "main" "$main_sha" "Build image: $build; image: ${main_digest:0:19}"
printf '%-14s %-14s %s\n' ":latest" "${latest_version:--}" "${latest_digest:0:19}"
printf '%-14s %-14s %s\n' ":stable" "${stable_version:--}" "${stable_digest:0:19}"
printf '%-14s %-14s %s\n' "live" "${live:-no answer}" "https://$host (testMode: $(json testMode <<<"$config"))"
echo

if [[ -z $live ]]; then echo "VERDICT: the shared URL does not answer"; exit 2; fi
if [[ $live == "$main_sha" ]]; then echo "VERDICT: live serves the newest main build"; exit 0; fi
if [[ $main_digest == "-" ]]; then
  echo "VERDICT: main $main_sha has no image yet (Build image: $build); live is $live"
elif [[ $latest_version == "$main_sha" ]]; then
  echo "VERDICT: :latest is main, but live is still $live (Deploy latest not run, off, or failed)"
else
  echo "VERDICT: live is $live, main is $main_sha, :latest is ${latest_version:-none}"
fi
exit 1
