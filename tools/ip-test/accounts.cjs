// Credentials go only to the user's private local output, never stdout.
const { execFileSync } = require('node:child_process')
const { isIPv4 } = require('node:net')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { role } = require('../../packages/staff/resources/zh-CN.json')
const labels = require('./zh-CN.json')
const [host, ip] = process.argv.slice(2)
assert(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host) && isIPv4(ip))
const origin = 'http://' + ip
const dir = path.join(__dirname, '../../.local/experience')
const result = execFileSync(
  'ssh',
  [
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=yes',
    host,
    "systemctl is-active --quiet jjh-ip-web.service && grep -Fq 'server_name " +
      ip +
      ";' /run/jjh-ip-test/nginx.conf && grep -E '^CAFE_(ADMIN|SALES|ORDER)_PASSWORD=' /run/jjh-ip-test/private/preview.env",
  ],
  { encoding: 'utf8' },
)
const entries = Object.fromEntries(
  result
    .trim()
    .split('\n')
    .map((line) => line.split('=')),
)
const data = {
  origin,
  admin: entries.CAFE_ADMIN_PASSWORD,
  sales: entries.CAFE_SALES_PASSWORD,
  orders: entries.CAFE_ORDER_PASSWORD,
}
const roles = {
  admin: role.ADMIN,
  sales: role.SALES,
  orders: role.ORDER_MANAGER,
}
const lines = [origin + '/admin/', labels.notice, '', labels.columns.join('\t')]
for (const [id, title] of Object.entries(roles)) {
  assert(/^[0-9a-f]{16}$/.test(data[id]))
  lines.push([title, id, data[id]].join('\t'))
}
for (const [file, body] of [
  ['accounts.json', JSON.stringify(data)],
  [labels.file, lines.join('\n') + '\n'],
]) {
  const tmp = path.join(dir, file + '.' + process.pid)
  fs.writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' })
  fs.renameSync(tmp, path.join(dir, file))
}
