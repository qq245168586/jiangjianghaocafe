#!/usr/bin/env bash
# Executed through SSH only. The archive on stdin contains static assets and configuration.
set -euo pipefail
ip=$1
digest=$2
preview=/run/jjh-ip-test
api=jjh-ip-api.service
web=jjh-ip-web.service
units=/run/systemd/system
[[ $digest =~ ^[a-f0-9]{64}$ && $(stat -f -c %T /run) == tmpfs ]]
test -x /opt/jiangjianghao-test/current/cafe
test -x /usr/sbin/nginx
systemctl is-active --quiet jiangjianghao-test.service
for unit in "$api" "$web"; do
  [[ $(systemctl show -p LoadState --value "$unit") == not-found ]]
done
[[ -z $(ss -ltnH '( sport = :80 or sport = :18082 )') ]]
umask 022
mkdir -m 755 "$preview"
mkdir -m 700 "$preview/private"
cd "$preview"
cleanup() {
  systemctl stop "$web" "$api" >/dev/null 2>&1 || true
  unlink "$units/$web" 2>/dev/null || true
  unlink "$units/$api" 2>/dev/null || true
  systemctl daemon-reload
  # Only the fresh ephemeral test directory created by this invocation.
  find "$preview" -xdev -depth -delete
}
trap cleanup EXIT
read -r tester _ <<< "$SSH_CONNECTION"
python3 -IB -c 'from ipaddress import IPv4Address as ip; import sys
for value in sys.argv[1:]:
    if str(ip(value)) != value or not ip(value).is_global or ip(value).is_multicast: sys.exit(1)' "$ip" "$tester"
printf '%s/32 1;\n' "$tester" > testers.conf
archive=private/start.tar.gz
cat > "$archive"
printf '%s  %s\n' "$digest" "$archive" | sha256sum --check --status
tar -tzf "$archive" > private/list
tar -tvzf "$archive" > private/details
if grep -Evq '^(jjh-ip-(api|web)\.service|nginx\.conf\.in|admin/index\.html|admin/assets/[A-Za-z0-9_][A-Za-z0-9_-]*\.(js|css|svg))$' private/list ||
  grep -qv '^-' private/details; then exit 1; fi
tar --no-same-owner --no-same-permissions -xzf "$archive"
unlink "$archive"
grep -Fq '/admin/assets/' admin/index.html
grep -Fq "http://$ip" admin/assets/*.js
sed "s/@IP@/$ip/g" nginx.conf.in > nginx.conf
chmod 755 admin admin/assets
chmod 644 admin/index.html admin/assets/*
install -m 644 "$api" "$web" "$units/"
systemctl daemon-reload
umask 077
{
  for key in ADMIN SALES ORDER; do
    printf 'CAFE_%s_PASSWORD=%s\n' "$key" "$(openssl rand -hex 8)"
  done
  printf 'CAFE_BUYER_CODE=%s\n' "$(openssl rand -hex 24)"
  printf 'CAFE_SNAPSHOT_KEY=%s\n' "$(openssl rand -base64 32)"
} > private/preview.env
ready() {
  for attempt in {1..20}; do
    systemctl is-active --quiet "$api" || break
    if curl -fs --max-time 2 "http://127.0.0.1:18082/$1" -o /dev/null; then return 0; fi
    sleep 0.5
  done
  return 1
}
systemctl start "$api"
ready healthz
test -s /run/jjh-ip-data/test.enc
printf 'CAFE_SHOWCASE=coffee-showcase-v1\n' >> private/preview.env
systemctl restart "$api"
ready media/products/kenya.png
test -s /run/jjh-ip-data/showcase-v1.sqlite3
# Test as the web unit's own user so the nginx scratch directories have the right owner.
systemctl start "$web"
sleep 1
systemctl is-active --quiet "$web"
ss -ltnH 'sport = :80' | grep -Fq '0.0.0.0:80'
curl -fs --max-time 3 http://127.0.0.1:8000/healthz -o /dev/null
trap - EXIT
systemctl show "$api" -p ActiveEnterTimestamp -p RuntimeMaxUSec
