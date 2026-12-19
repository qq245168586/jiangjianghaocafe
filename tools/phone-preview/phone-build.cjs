const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '../../apps/mini')
const src = path.join(root, 'dist/build/mp-weixin')
const dir = path.join(root, 'dist/phone')
fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
const target = path.join(dir, 'mp-weixin')
const appid = require('node:util').parseEnv(
  fs.readFileSync(path.join(root, '.env.local'), 'utf8'),
).MINI_APP_ID
assert(/^wx[\da-f]{16}$/.test(appid))
const out = fs.mkdtempSync(path.join(dir, '.candidate-'))
for (const name of [
  'app.js',
  'app.json',
  'app.wxss',
  'pages',
  'presentation.js',
  'components',
  'resources.js',
  'zh-CN.json.js',
  'sdk/zh-CN.json.js',
  'sdk/locale.js',
  'sdk/models.js',
  'static',
]) {
  fs.cpSync(path.join(src, name), path.join(out, name), { recursive: true })
}
const read = (f) => fs.readFileSync(path.join(src, f), 'utf8')
const write = (f, data) =>
  fs.writeFileSync(path.join(out, f), data, { mode: 0o600 })
const config = JSON.parse(read('project.config.json'))
write(
  'project.config.json',
  JSON.stringify(
    { ...config, appid, setting: { ...config.setting, urlCheck: true } },
    null,
    2,
  ),
)
const demo = require('../../server/internal/commerce/demo.json')
const { id, name, contact, address, phone, salesId } = demo.customers.find(
  (c) => c.id === demo.bindings.buyer,
)
const customer = {
  id,
  name,
  contact,
  address,
  phone: phone.slice(0, 3) + '****' + phone.slice(-4),
  salesName: demo.users.find((u) => u.id === salesId).name,
  version: 1,
}
const products = demo.products.map(
  ({
    id,
    name,
    origin,
    roast,
    flavor,
    priceFen,
    weightGrams,
    available,
    process,
    category,
    artworkKey,
    featured,
  }) => ({
    id,
    name,
    origin,
    roast,
    flavor,
    priceFen,
    weightGrams,
    available,
    process,
    category,
    artworkKey,
    featured,
  }),
)
const history = demo.history
  .filter((r) => r.customerId === id)
  .map(({ id, skuId, quantity, status, hoursAgo }) => ({
    id,
    skuId,
    quantity,
    status,
    hoursAgo,
  }))
write(
  'samples.js',
  'module.exports=' + JSON.stringify({ customer, products, history }) + '\n',
)
write(
  'sdk/index.js',
  "module.exports = Object.assign({},require('./models'),require('./locale'))\n",
)
write(
  'cart.js',
  read('cart.js').replaceAll('yuroast.mini.', 'cafe.phone.preview.'),
)
const loader = read('service.js'),
  start = loader.indexOf('const requests = new WeakMap()')
assert(start > 0)
write(
  'service.js',
  fs.readFileSync(path.join(__dirname, 'phone-service.js'), 'utf8') +
    loader.slice(start),
)
// Validate a fresh directory, never mix old IDE settings or linked credentials into a build.
for (const check of ['phone-audit.cjs', 'phone-check.cjs']) {
  execFileSync(process.execPath, [path.join(__dirname, check), out], {
    stdio: 'inherit',
  })
}
if (fs.existsSync(target)) {
  assert(
    fs.lstatSync(target).isDirectory() &&
      fs.existsSync(path.join(target, 'samples.js')),
    'Unexpected phone build directory',
  )
  const unknown = fs
    .readdirSync(target, { recursive: true })
    .some((name) => !fs.existsSync(path.join(out, name)))
  assert(
    !unknown,
    'Move local IDE files out of the phone build directory before rebuilding',
  )
  const previous = fs.mkdtempSync(path.join(dir, '.previous-'))
  const backup = path.join(previous, 'mp-weixin')
  fs.renameSync(target, backup)
  try {
    fs.renameSync(out, target)
  } catch (error) {
    fs.renameSync(backup, target)
    throw error
  }
  fs.rmSync(previous, { recursive: true })
} else fs.renameSync(out, target)
console.log('Verified offline preview:', target)
