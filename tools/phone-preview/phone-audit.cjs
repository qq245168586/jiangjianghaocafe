const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../../apps/mini')
const base = process.argv[2] || path.join(root, 'dist/phone/mp-weixin')
const app = require(base + '/project.config.json')
assert(
  app.appid ===
    require('node:util').parseEnv(
      fs.readFileSync(path.join(root, '.env.local'), 'utf8'),
    ).MINI_APP_ID,
)
assert(app.setting.urlCheck)
assert.equal(require(base + '/app.json').pages.length, 7)
let bytes = 0,
  count = 0
for (const name of fs.readdirSync(base, { recursive: true })) {
  const f = path.join(base, name)
  const st = fs.lstatSync(f)
  if (st.isDirectory()) continue
  assert(st.isFile() && /^[^.]\S*\.(js|json|wxss|png|wxml)$/.test(name), name)
  count++
  bytes += st.size
  if (name.endsWith('.png')) continue
  const body = fs.readFileSync(f, 'utf8')
  if (name !== 'project.config.json') assert(!body.includes(app.appid))
  assert(
    !/127\.0\.0\.1|localhost|https?:\/\/|wx\.(request|login|uploadFile|connectSocket|requestPayment|downloadFile)|CAFE_|AppSecret|BEGIN .*PRIVATE KEY|\b1\d{10}\b|creditCode|licenseRef|yuroast\.mini|\/api\/v1/.test(
      body,
    ),
    name,
  )
}
console.log(
  'PASS isolated preview, app id, manifest, 7 pages, no live interfaces, address/config/credential checks',
  count,
  'files',
  bytes,
  'bytes',
)
