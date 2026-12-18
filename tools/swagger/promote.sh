#!/usr/bin/env bash
# Executed on the test machine via SSH by deploy.sh.
set -euo pipefail
rev=$1
digest=$2
[[ "$rev" =~ ^[0-9a-f]{40}$ && "$digest" =~ ^[0-9a-f]{64}$ ]]
base=/opt/jiangjianghao-test
state=/var/lib/cafe-test
envfile=/etc/jiangjianghao-test.env
unit=jiangjianghao-test.service
run_as=cafe-test
cd "$base"
exec 9>"$base/deploy.lock"
flock -n 9
archive="$rev-$digest.tar.gz"
printf '%s  %s\n' "$digest" "$archive" | sha256sum --check -
release="$base/releases/$rev"
if [[ ! -d "$release" ]]; then
  incoming=$(mktemp -d "$base/releases/incoming.XXXXXXXX")
  tar --no-same-owner --no-same-permissions -xzf "$archive" -C "$incoming"
  [[ "$(cat "$incoming/REVISION")" == "$rev" ]]
  chmod 755 "$incoming"
  printf '%s\n' "$digest" > "$incoming/SHA256"
  mv "$incoming" "$release"
fi
cd "$release"
[[ "$(cat REVISION)" == "$rev" ]]
# Never silently replace an existing release with a different executable.
test "$(tar -xOzf "$base/$archive" cafe | sha256sum)" = "$(sha256sum < cafe)"
python="$base/venv/bin/python"
cmp "$base/requirements.txt" tools/swagger/requirements.txt
"$python" -m pip check
test -x cafe
report="$state/verification-$rev.json"
runuser -u "$run_as" -- "$python" -B tools/swagger/main.py verify --binary ./cafe --report "$report"
install -m 644 "$report" report.json
"$python" -B tools/swagger/report.py report.json report.html
if [[ ! -e "$envfile" ]]; then
  (umask 077; printf 'CAFE_SNAPSHOT_KEY=%s\n' "$(openssl rand -base64 32)" > "$envfile")
fi
chmod 600 "$envfile"
for key in CAFE_ADMIN_PASSWORD CAFE_SALES_PASSWORD; do
  if ! grep -q "^$key=" "$envfile"; then
    secret=$(openssl rand -hex 10)
    printf '%s=%s\n' "$key" "$secret" >> "$envfile"
    unset secret
  fi
done
previous=$(readlink -f "$base/current" || true)
switch_to() {
  ln -s "$1" "$base/current-$$"
  mv -Tf "$base/current-$$" "$base/current"
  install -m 644 "$1/tools/swagger/$unit" "/etc/systemd/system/$unit"
  systemctl daemon-reload
  systemctl enable "$unit"
  systemctl restart "$unit"
}
rollback() {
  trap - ERR
  if [[ "$previous" != "$release" && -f "$previous/REVISION" ]]; then
    echo "Returning to previous release" >&2
    switch_to "$previous"
  fi
  exit 1
}
trap rollback ERR
switch_to "$release"
url=http://127.0.0.1:8000
for attempt in {1..35}; do
  if curl -fs "$url/healthz" | grep -F '"status":"ok"' >/dev/null && \
     curl -fs "$url/admin/" | grep -F '/admin/assets/' >/dev/null && \
     curl -fs "$url/docs" | grep -F "${rev:0:10}" >/dev/null && \
     curl -fs "$url/checks" | grep -F "${rev:0:12}" >/dev/null; then
    systemctl is-active "$unit"
    printf 'Serving %s on loopback\n' "$rev"
    exit 0
  fi
  sleep 1
done
echo 'Service readiness check failed' >&2
rollback
