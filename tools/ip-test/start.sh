#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
ip=$1
node -e 'if(!require("node:net").isIPv4(process.argv[1]))process.exit(1)' "$ip"
host=${CAFE_TEST_HOST:-cafe}
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]
dir="$PWD/.local/experience"
mkdir -p "$dir"
chmod 700 "$dir"
site=$(mktemp -d "$dir/preview.XXXXXXXX")
trap 'rm -rf -- "$site"' EXIT
env -i PATH="$PATH" HOME="$HOME" VITE_API_BASE_URL="http://$ip" npm --prefix apps/web run build -- --mode ip-test --base /admin/ --outDir "$site/admin"
cp tools/ip-test/{nginx.conf.in,jjh-ip-api.service,jjh-ip-web.service} "$site/"
(cd "$site" && COPYFILE_DISABLE=1 tar --format=ustar -czf start.tar.gz nginx.conf.in jjh-ip-*.service admin/index.html admin/assets/*)
digest=$(shasum -a 256 "$site/start.tar.gz" | cut -d ' ' -f1)
remote=$(python3 -c 'import shlex, sys; print(shlex.quote(sys.stdin.read()))' < tools/ip-test/activate.sh)
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 "$host" \
  "bash -c $remote -- $ip $digest" < "$site/start.tar.gz"
node tools/ip-test/accounts.cjs "$host" "$ip"
node tools/swagger/management-check.cjs --ip-test "http://$ip"
