const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')

const root = path.resolve(__dirname, '..')
const origin = 'http://127.0.0.1:18083'
const keys = ['sun', 'gold', 'mist', 'pine', 'kenya', 'huila', 'mandheling', 'harbor']
const id = 'wx' + 'a'.repeat(16)
const code = randomBytes(16).toString('hex')

// Isolate generated projects from the running simulator, even during a full test run.
function sandbox(t) {
  const dist = path.join(root, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  const dir = fs.mkdtempSync(path.join(dist, 'linked-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const cwd = path.join(dir, 'apps/mini')
  for (const entry of ['src', 'scripts', '../../packages/client']) {
    fs.cpSync(path.resolve(root, entry), path.resolve(cwd, entry), { recursive: true })
  }
  fs.writeFileSync(path.join(cwd, '.env.local'), 'MINI_APP_ID=' + id)
  function build(env = {}, flags = ['--linked']) {
    return spawnSync(process.execPath, ['scripts/build.cjs', ...flags], {
      cwd,
      encoding: 'utf8',
      env: { MINI_APP_ID: id, CAFE_API_BASE_URL: origin, CAFE_BUYER_CODE: code, ...env },
    })
  }
  return { build, folder: path.join(cwd, 'dist/linked/mp-weixin') }
}

test('linked mode rejects any other origin, guest AppID, invalid proxy code or mixed target', (t) => {
  const { build, folder } = sandbox(t)
  for (const value of [
    '',
    'https://example.org',
    origin + '/',
    origin + '@example.org',
    'http://127.0.0.1:8000',
  ]) {
    assert.notEqual(build({ CAFE_API_BASE_URL: value }).status, 0)
  }
  for (const value of ['', 'touristappid', 'invalid']) {
    assert.notEqual(build({ MINI_APP_ID: value }).status, 0)
  }
  for (const value of ['', code.toUpperCase() + 'Z', code.slice(1), code + '\n']) {
    const result = build({ CAFE_BUYER_CODE: value })
    assert.notEqual(result.status, 0)
    if (value) assert.ok(!result.stderr.includes(value))
  }
  assert.notEqual(build({}, ['--linked', '--dev']).status, 0)
  assert.notEqual(build({}, ['--linked', '--check']).status, 0)
  assert.ok(!fs.existsSync(folder))
})

test('linked mode refuses to reuse a package containing sample data or product assets', (t) => {
  const { build, folder } = sandbox(t)
  fs.mkdirSync(path.join(folder, 'static'), { recursive: true })
  for (const name of ['static/sun.png', 'static/sun-primary.png', 'samples.js']) {
    const stale = path.join(folder, name)
    fs.writeFileSync(stale, '')
    const result = build()
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Unexpected linked asset/)
    fs.unlinkSync(stale)
  }
})

test('linked package gets product and order artwork from the proxy and has no offline catalog', async (t) => {
  const { build, folder } = sandbox(t)
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  const config = require(path.join(folder, 'project.config.json'))
  assert.equal(config.appid, id)
  assert.equal(config.setting.urlCheck, false)
  const ui = fs
    .readdirSync(path.join(root, 'src/static'))
    .filter((name) => name.endsWith('.png') && !keys.includes(path.basename(name, '.png')))
  assert.deepEqual(fs.readdirSync(path.join(folder, 'static')).sort(), ui.sort())
  assert.ok(!fs.existsSync(path.join(folder, 'samples.js')))
  const original = global.wx
  t.after(() => {
    global.wx = original
  })
  const calls = []
  global.wx = {
    getStorageSync(key) {
      assert.ok(!key.startsWith('yuroast.mini.'))
    },
    request(options) {
      calls.push(options.url)
      options.fail()
    },
  }
  const { styleFor, image } = require(path.join(folder, 'resources.js'))
  const { presentProduct, presentOrder, presentBasket } = require(
    path.join(folder, 'presentation.js')
  )
  for (const artworkKey of keys) {
    const item = {
      id: 'sku',
      skuId: 'sku',
      quantity: 1,
      artworkKey,
      priceFen: 100,
      weightGrams: 500,
      available: 2,
    }
    const url = origin + '/media/products/' + artworkKey + '.png'
    assert.equal(presentProduct(item).art.src, url)
    assert.equal(presentBasket([item], { id: item.id, quantity: 1 }).items[0].art.src, url)
    assert.equal(presentOrder({ items: [item], totalFen: 100 }, true).items[0].art.src, url)
  }
  for (const key of [null, 'unknown', '../sun', 'sun?x', 'toString', '__proto__', ['sun']]) {
    assert.equal(styleFor(key).src, image.brand)
  }
  const { client } = require(path.join(folder, 'service.js'))
  await assert.rejects(client.products())
  assert.deepEqual(calls, [origin + '/api/v1/mini/products'])
})
