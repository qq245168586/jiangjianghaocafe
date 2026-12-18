#!/usr/bin/env bash
# Git, compilation, test suites and packaging stay on this workstation.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
host="${CAFE_TEST_HOST:-cafe}"
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]
rev=$(git rev-parse --verify HEAD)
if [[ -n "$(git status --porcelain)" ]]; then
  echo 'Commit the intended changes before deploying.' >&2
  exit 1
fi
node tools/freeze.cjs
node --test tools/tests/tunnel.test.cjs
npm run test:swagger
mkdir -p .local/swagger
stage=$(mktemp -d "$root/.local/swagger/deploy.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/app" "$stage/runtime"
git archive "$rev" server tools/swagger apps/web packages brand | tar -xf - -C "$stage/app"
go_bin="$root/.tools/go/bin/go"
if [[ ! -x "$go_bin" ]]; then go_bin=go; fi
(
  cd "$stage/app/server"
  CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOCACHE="$root/server/.local/build" \
    "$go_bin" build -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' -o "$stage/runtime/cafe" ./cmd/cafe
)
(
  cd "$stage/app/apps/web"
  cmp package-lock.json "$root/apps/web/package-lock.json"
  ln -s "$root/apps/web/node_modules" node_modules
  env -i PATH="$PATH" HOME="$HOME" npm run build -- --mode tunnel --base /admin/
  mv dist "$stage/runtime/admin"
)
printf '%s\n' "$rev" > "$stage/runtime/REVISION"
cp "$stage/app/tools/swagger/jiangjianghao-test.service" "$stage/runtime/"
bundle="$stage/runtime.tar.gz"
python3 "$stage/app/tools/swagger/package.py" "$stage/runtime" > "$bundle"
digest=$(shasum -a 256 "$bundle"|cut -d ' ' -f1)
printf 'Deploying %s on %s\n' "$rev" "$host"
# Remote command exists for this SSH session only. Only a validated release is streamed on stdin.
remote=$(python3 -c 'import shlex, sys; print(shlex.quote(sys.stdin.read()))' < "$stage/app/tools/swagger/promote.sh")
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 "$host" \
  "bash -c $remote -- $rev $digest" < "$bundle"
printf 'Verified private deployment %s. Run npm run tunnel to connect.\n' "$rev"
