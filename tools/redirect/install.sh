#!/usr/bin/env bash
# Run over SSH with the compiled binary on stdin. No enable/start operation here.
set -euo pipefail
umask 077
digest=$1
unit_sum=$2
unit64=$3
domain=$4
ip=$5
name=jiangjianghao-http.service
config=/etc/systemd/system/$name
root=/opt/jiangjianghao-http
ready=/etc/jiangjianghao-http/ready
live=jiangjianghao-test.service
health=http://127.0.0.1:8000/healthz
[[ $EUID == 0 && $(uname -m) == x86_64 && $(stat -f -c %T /run) == tmpfs ]]
[[ $digest =~ ^[a-f0-9]{64}$ && $unit_sum =~ ^[a-f0-9]{64}$ ]]
exec 9>/run/jiangjianghao-http-stage.lock
flock -n 9

assert_private() {
  local listeners
  listeners=$(ss -H -ltn 'sport = :80')
  [[ ! -e $ready && ! -L $ready && -z $listeners ]]
  [[ $(systemctl show -p ActiveState --value "$name") == inactive ]]
  systemctl is-active --quiet "$live"
  curl -q --noproxy '*' --max-time 4 -fsS "$health" | grep -F '"status":"ok"' >/dev/null
}
assert_private
pid=$(systemctl show -p MainPID --value "$live")
work=$(mktemp -d /run/jjh-http.XXXXXXXX)
created_root=0
created_unit=0
complete=0
cleanup() {
  if [[ $complete == 0 ]]; then
    if [[ $created_unit == 1 ]]; then
      unlink "$config"
      systemctl daemon-reload
    fi
    if [[ $created_root == 1 ]]; then
      [[ ! -f $root/redirect ]] || unlink "$root/redirect"
      rmdir "$root"
    fi
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cat > "$work/redirect"
printf '%s' "$unit64" | base64 --decode > "$work/$name"
printf '%s  %s\n%s  %s\n' "$digest" "$work/redirect" "$unit_sum" "$work/$name" | sha256sum --check --status
if [[ -e $root || -L $root || -e $config || -L $config ]]; then
  # Idempotent recheck, never replace existing or locally managed installations.
  [[ -d $root && ! -L $root && -f $root/redirect && ! -L $root/redirect && -f $config && ! -L $config ]]
  cmp "$work/redirect" "$root/redirect"
  cmp "$work/$name" "$config"
  [[ $(systemctl show -p UnitFileState --value "$name") == disabled ]]
else
  [[ $(systemctl show -p LoadState --value "$name") == not-found ]]
  mkdir -m 755 "$root"
  created_root=1
  install -m 755 "$work/redirect" "$root/redirect"
fi

# Test the actual port and target in a network namespace containing only lo.
# If isolation is unavailable, fail closed before attempting to bind anything.
host_net=$(readlink /proc/self/ns/net)
unshare --net bash -se -- "$host_net" "$root/redirect" "$domain" "$ip" <<'VERIFY'
set -euo pipefail
[[ $(readlink /proc/self/ns/net) != "$1" ]]
[[ $(ip -o link show | wc -l) -eq 1 ]]
ip link set lo up
export CAFE_HTTPS_HOST=$3 CAFE_HTTP_IPV4=$4
setpriv --reuid=nobody --regid=nobody --clear-groups --inh-caps=+net_bind_service --ambient-caps=+net_bind_service --no-new-privs "$2" &
child=$!
trap 'kill "$child" 2>/dev/null || :; wait "$child" 2>/dev/null || :' EXIT
for _ in {1..30}; do
  kill -0 "$child"
  if [[ -n $(ss -H -ltn 'sport = :80') ]]; then break; fi
  sleep 0.1
done
probe() {
  curl -q --noproxy '*' --max-time 3 -sS -o /dev/null -w '%{http_code}:%{redirect_url}' \
    -H "Host: $1" -X "$2" "http://127.0.0.1:80$3"
}
for host in "$3" "www.$3" "$4" "$4:80"; do
  for route in / /admin /admin/; do
    [[ $(probe "$host" GET "$route") == "308:https://$3/admin/" ]]
  done
done
[[ $(probe 'other.invalid' GET /) == 421: ]]
[[ $(probe "$4" GET '/admin/?next=test') == 404: ]]
[[ $(probe "$4" GET /healthz) == 404: ]]
[[ $(probe "$4" POST /api/v1/staff/sessions) == 405: ]]
echo 'Isolated :80 passed 12 redirects and 4 rejection checks.'
VERIFY

if [[ $created_root == 1 ]]; then
  install -m 644 "$work/$name" "$config"
  created_unit=1
  systemctl daemon-reload
fi
systemd-analyze verify "$config"
assert_private
[[ $(systemctl show -p MainPID --value "$live") == "$pid" ]]
[[ $(systemctl show -p UnitFileState --value "$name") == disabled ]]
[[ $(systemctl show -p LoadState --value "$name") == loaded ]]
printf '%s  %s\n%s  %s\n' "$digest" "$root/redirect" "$unit_sum" "$config" | sha256sum --check
systemctl show -p LoadState -p UnitFileState -p ActiveState "$name"
echo 'No host port 80 listener, original management process healthy and unchanged.'
complete=1
