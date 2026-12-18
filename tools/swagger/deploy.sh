#!/usr/bin/env bash
# Build exactly the tracked revision. User data, the Python environment and keys stay on the host.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
host="${CAFE_TEST_HOST:-cafe}"
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12)
remote=/opt/jiangjianghao-test
rev=$(git rev-parse --verify HEAD)
sources=(server tools/swagger brand contracts/openapi.local.json apps/web packages)
if [[ -n "$(git status --porcelain -- "${sources[@]}")" ]]; then
  echo 'Commit the test API changes before deploying.' >&2
  exit 1
fi
mkdir -p .local/swagger output
stage=$(mktemp -d "$root/.local/swagger/deploy.XXXXXXXX")
mkdir "$stage/app"
git archive "$rev" "${sources[@]}" | tar -xf - -C "$stage/app"
printf '%s\n' "$rev" > "$stage/app/REVISION"
go_bin="$root/.tools/go/bin/go"
if [[ ! -x "$go_bin" ]]; then go_bin=go; fi
(
  cd "$stage/app/server"
  CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOCACHE="$root/server/.local/build" \
    "$go_bin" build -mod=readonly -trimpath -buildvcs=false -o ../cafe ./cmd/cafe
)
(
  cd "$stage/app/apps/web"
  cmp package-lock.json "$root/apps/web/package-lock.json"
  ln -s "$root/apps/web/node_modules" node_modules
  npm run build -- --mode tunnel --base /admin/
  mv dist "$stage/app/admin"
)
# Bundle the static site without dependencies, source tree or environment files.
bundle="$stage/$rev.tar.gz"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$bundle" -C "$stage/app" cafe REVISION tools/swagger admin \
  brand/mark.svg contracts/openapi.local.json server/internal/commerce/{demo,client_fixtures}.json
digest=$(shasum -a 256 "$bundle"|cut -d ' ' -f1)
printf 'Deploying %s on %s\n' "$rev" "$host"
scp "${ssh_options[@]}" -q "$bundle" "$host:$remote/$rev-$digest.tar.gz"
ssh "${ssh_options[@]}" "$host" bash -se -- "$rev" "$digest" < "$stage/app/tools/swagger/promote.sh"
for type in html json; do
  scp "${ssh_options[@]}" -q "$host:$remote/releases/$rev/report.$type" "$stage/report.$type"
  cp "$stage/report.$type" "output/姜姜好咖啡-远端接口验收.$type"
done
printf 'Verified deployment %s. Run npm run tunnel to connect.\n' "$rev"
