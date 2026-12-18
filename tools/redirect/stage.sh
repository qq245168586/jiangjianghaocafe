#!/usr/bin/env bash
# Build and pre-stage an inactive, standalone redirector. Never publish an HTTP site.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
target=${CAFE_TEST_HOST:-cafe}
domain=${CAFE_HTTPS_HOST:?Set the HTTPS domain}
ip=${CAFE_HTTP_IPV4:?Set the public IPv4 address}
[[ $target =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ && $domain =~ ^[a-z0-9][a-z0-9.-]*[a-z]$ && $ip =~ ^[0-9.]+$ ]]
[[ -z $(git status --porcelain) ]] || { echo 'Commit the intended changes first.' >&2; exit 1; }
revision=$(git rev-parse --verify HEAD)
mkdir -p .local/redirect
work=$(mktemp -d "$root/.local/redirect/build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
git archive "$revision" server/cmd/redirect server/go.mod server/go.sum tools/redirect | tar -x -C "$work"
go_bin="$root/.tools/go/bin/go"
if [[ ! -x "$go_bin" ]]; then go_bin=go; fi
(
  cd "$work/server"
  export GOCACHE="$root/server/.local/build"
  "$go_bin" test -mod=readonly -count=1 ./cmd/redirect
  CGO_ENABLED=0 GOOS=linux GOARCH=amd64 "$go_bin" build -mod=readonly -buildvcs=false -trimpath -ldflags='-s -w' -o "$work/redirect" ./cmd/redirect
)
digest=$(shasum -a 256 "$work/redirect" | cut -d' ' -f1)
unit=$work/tools/redirect/jiangjianghao-http.service
sed -e "s/@DOMAIN@/$domain/g" -e "s/@IPV4@/$ip/g" "$unit.in" > "$unit"
unit_sum=$(shasum -a 256 "$unit" | cut -d' ' -f1)
unit64=$(base64 < "$unit" | tr -d '\r\n')
remote=$(python3 -c 'import shlex,sys;print(shlex.quote(sys.stdin.read()))' < "$work/tools/redirect/install.sh")
# Only a binary and rendered systemd unit are installed. The SSH command is ephemeral.
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 "$target" \
  "bash -c $remote -- $digest $unit_sum $unit64 $domain $ip" < "$work/redirect"
printf 'Verified inactive redirect, source revision %s\n' "$revision"
