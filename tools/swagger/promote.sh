#!/usr/bin/env bash
# Ephemeral SSH command for an already provisioned private host. Never install tooling here.
set -euo pipefail
rev=$1
digest=$2
[[ "$rev" =~ ^[0-9a-f]{40}$ && "$digest" =~ ^[0-9a-f]{64}$ ]]
base=/opt/jiangjianghao-test
state=/var/lib/cafe-test/test.enc
envfile=/etc/jiangjianghao-test.env
unit=jiangjianghao-test.service
config=/etc/systemd/system/$unit
url=http://127.0.0.1:8000
cd "$base"
exec 9>"$base/deploy.lock"
flock -n 9
previous=$(readlink -e "$base/current")
release="$base/releases/$rev"
[[ "$previous" == "$base/releases/"* && -x "$previous/cafe" && -s "$config" ]]
[[ -s "$envfile" && ! -L "$envfile" && "$(stat -c %a:%U "$envfile")" == 600:root ]]
[[ -s "$state" && ! -L "$state" && "$(stat -c %a:%U "$state")" == 600:cafe-test ]]
for key in CAFE_SNAPSHOT_KEY CAFE_ADMIN_PASSWORD CAFE_SALES_PASSWORD; do
  grep -q "^$key=." "$envfile"
done
if grep -Evq '^CAFE_(SNAPSHOT_KEY|ADMIN_PASSWORD|SALES_PASSWORD|ORDER_PASSWORD|BUYER_CODE)=.+$' "$envfile"; then
  echo 'Unexpected runtime settings' >&2
  exit 1
fi
# Use RAM for transport and the previous unit. Never persist a deployment archive.
[[ "$(stat -f -c %T /run)" == tmpfs ]]
work=$(mktemp -d /run/cafe-release.XXXXXXXX)
incoming=''
cleanup() {
  rm -rf -- "$work"
  if [[ "$incoming" == "$base/releases/incoming."* ]]; then rm -rf -- "$incoming"; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
archive=$work/runtime.tar.gz
cat > "$archive"
printf '%s  %s\n' "$digest" "$archive" | sha256sum --check --status
allowed='^(cafe|REVISION|jiangjianghao-test\.service|admin/index\.html|admin/assets/[A-Za-z0-9_][A-Za-z0-9_-]*-[A-Za-z0-9_-]{8,}\.(js|css|svg))$'
tar -tzf "$archive" > "$work/files"
tar -tvzf "$archive" > "$work/details"
if grep -Evq "$allowed" "$work/files" || grep -qv '^-' "$work/details"; then
  echo 'Unexpected archive entries' >&2
  exit 1
fi
incoming=$(mktemp -d "$base/releases/incoming.XXXXXXXX")
umask 022
tar --no-same-owner --no-same-permissions -xzf "$archive" -C "$incoming"
[[ "$(cat "$incoming/REVISION")" == "$rev" && -x "$incoming/cafe" && -s "$incoming/$unit" ]]
grep -Fq '/admin/assets/' "$incoming/admin/index.html"
if [[ -e "$release" ]]; then
  [[ ! -L "$release" ]]
  diff -qr "$release" "$incoming" > /dev/null
else
  chmod 755 "$incoming"
  mv -T "$incoming" "$release"
  incoming=''
fi
if ! grep -q '^CAFE_BUYER_CODE=' "$envfile"; then
  code=$(openssl rand -hex 24)
  printf 'CAFE_BUYER_CODE=%s\n' "$code" >> "$envfile"
  unset code
fi
# Generate the dedicated shipping login on the host once. Reuse it across releases.
if ! grep -q '^CAFE_ORDER_PASSWORD=' "$envfile"; then
  dispatch_secret=$(openssl rand -hex 12)
  printf 'CAFE_ORDER_PASSWORD=%s\n' "$dispatch_secret" >> "$envfile"
  unset dispatch_secret
fi
cp "$config" "$work/previous.service"
activate() {
  ln -s "$1" "$base/current-$$" &&
    mv -Tf "$base/current-$$" "$base/current" &&
    install -m 644 "$2" "$config" &&
    systemctl daemon-reload &&
    systemctl restart "$unit"
}
ready() {
  curl --max-time 3 -fs "$url/healthz" | grep -F '"status":"ok"' >/dev/null || return 1
  curl --max-time 3 -fs "$url/api/v1/staff/login-challenge" |
    python3 -IB -c 'import json,sys; x=json.load(sys.stdin); sys.exit(not (set(x)=={"challenge","publicKey"} and len(x["challenge"])==43 and x["publicKey"]))' 2>/dev/null || return 1
  curl --max-time 3 -fs "$url/media/products/kenya.png" -o /dev/null || return 1
  [[ "$(stat -c %a:%U /var/lib/cafe-test/showcase-v1.sqlite3)" == 600:cafe-test ]] || return 1
  curl --max-time 3 -fs "$url/admin/" | grep -F '/admin/assets/' >/dev/null || return 1
  for route in /docs /checks /openapi.json /_lab/otp /.git/config /tools/swagger/main.py /admin/assets/main.js.map; do
    [[ "$(curl --max-time 3 -so /dev/null -w '%{http_code}' "$url$route")" == 404 ]] || return 1
  done
  systemctl is-active --quiet "$unit"
}
rollback() {
  trap - HUP INT TERM
  echo 'Promotion failed. Restoring previous release.' >&2
  activate "$previous" "$work/previous.service"
  exit 1
}
trap rollback HUP INT TERM
activate "$release" "$release/$unit" || rollback
for attempt in {1..12}; do
  if ready; then
    trap - HUP INT TERM
    printf 'Serving %s on loopback\n' "$rev"
    exit 0
  fi
  sleep 1
done
rollback
