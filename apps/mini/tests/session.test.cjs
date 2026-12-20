const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const origin = 'https://shop.example.org'
const login = '/api/v1/mini/sessions'
const renewal = '/api/v1/common/sessions/refresh'
const orders = '/api/v1/mini/orders'
const customer = '/api/v1/mini/customer'
const products = '/api/v1/mini/products'
const mode = 'X-Session-Mode'
const refresh = 'X-Refresh-Token'
const denied = { statusCode: 401, data: { code: 'UNAUTHORIZED' } }
const unsuccessful = { code: 'UNAUTHORIZED' }
const ok = (data) => ({ statusCode: 200, data })
const accepted = (key, id = 'owner', role = 'BUYER') => ({
  ...ok({ user: { role, id, name: 'Fixture' } }),
  header: { authorization: 'Bearer access-' + key, 'X-REFRESH-TOKEN': 'refresh-' + key },
})
let folder, script
before(() => {
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true })
  folder = fs.mkdtempSync(path.join(root, 'dist/session-test-'))
  const cwd = path.join(folder, 'apps/mini')
  for (const entry of ['src', 'scripts', '../../packages/client']) {
    fs.cpSync(path.resolve(root, entry), path.resolve(cwd, entry), { recursive: true })
  }
  execFileSync(process.execPath, ['scripts/build.cjs'], {
    cwd,
    env: { MINI_APP_ID: 'wx' + 'a'.repeat(16), CAFE_API_BASE_URL: origin },
  })
  script = path.join(cwd, 'dist/build/mp-weixin/service.js')
})
after(() => {
  delete global.wx
  if (folder) fs.rmSync(folder, { recursive: true, force: true })
})
function load(answer) {
  const requests = []
  let count = 0
  global.wx = {
    login: async () => ({ code: 'ticket-' + ++count }),
    request(options) {
      const request = { path: options.url.slice(origin.length), ...options }
      assert(options.url.startsWith(origin + '/'))
      requests.push(request)
      const result = answer(request)
      if (result) options.success(result)
    },
  }
  delete require.cache[script]
  return { ...require(script), requests }
}

test('HTTPS uses wx.login once, rotates header credentials once across concurrent 401s, and preserves order keys', async () => {
  let wait
  const app = load(({ path, header, data, success, method }) => {
    if (path === login) {
      assert.equal(header[mode], 'mini')
      assert.deepEqual(data, { code: 'ticket-1' })
      assert(!header.Authorization)
      return accepted(1)
    }
    if (path === products) {
      assert.deepEqual(header, {})
      return ok([])
    }
    if (path === renewal) {
      assert.equal(method, 'POST')
      assert.equal(data, undefined)
      assert.deepEqual(header, { [mode]: 'mini', [refresh]: 'refresh-1' })
      wait = success
      return
    }
    assert(!header[refresh])
    if (header.Authorization === 'Bearer access-1') return denied
    assert.equal(header.Authorization, 'Bearer access-2')
    return ok(path)
  })
  assert.deepEqual(await Promise.all([app.buyer(), app.buyer()]), ['owner', 'owner'])
  const answers = Promise.all([app.client.customer(), app.client.placeOrder({ items: [] }, 'once')])
  await new Promise(setImmediate)
  assert.equal(app.requests.filter((r) => r.path === renewal).length, 1)
  wait(accepted(2))
  assert.deepEqual(await answers, [customer, orders])
  await app.client.products()
  await app.client.miniOrders()
  const posts = app.requests.filter((r) => r.path === orders && r.method === 'POST')
  assert.equal(posts.length, 2)
  assert.deepEqual(
    posts.map((p) => p.header['Idempotency-Key']),
    ['once', 'once']
  )
  assert.deepEqual(posts[0].data, posts[1].data)
})
test('late 401 reuses the new access token and a retry cannot enter a loop', async () => {
  let delayed,
    expired = false
  const app = load(({ path, header, success }) => {
    if (path === login) return accepted(1)
    if (path === renewal) return accepted(2)
    if (header.Authorization === 'Bearer access-1' && path === orders) {
      delayed = success
      return
    }
    return header.Authorization === 'Bearer access-1' || expired ? denied : ok(path)
  })
  await app.buyer()
  const waiting = app.client.miniOrders()
  assert.equal(await app.client.customer(), customer)
  delayed(denied)
  assert.equal(await waiting, orders)
  assert.equal(app.requests.filter((r) => r.path === renewal).length, 1)
  expired = true
  await assert.rejects(app.client.customer(), unsuccessful)
  assert.equal(app.requests.filter((r) => r.path === renewal).length, 2)
})
test('invalid, missing, or cross-buyer renewal never replays checkout; the next buyer requires a fresh ticket', async () => {
  for (const reply of [
    denied,
    accepted(2, 'other'),
    accepted(2, 'owner', 'SALES'),
    { ...accepted(2), header: {} },
    ok({ token: 'body', user: { id: 'owner', role: 'BUYER' } }),
  ]) {
    const app = load(({ path, data }) => {
      if (path === login) return data.code === 'ticket-1' ? accepted(1) : accepted(3, 'another')
      if (path === renewal) return reply
      return denied
    })
    await app.buyer()
    await assert.rejects(app.client.placeOrder({ items: [] }, 'same-key'), unsuccessful)
    assert.equal(app.requests.filter((r) => r.path === orders).length, 1)
    assert.equal(await app.buyer(), 'another')
  }
})
test('a delayed response from the previous session cannot clear the new buyer or expose the old profile', async () => {
  let stale
  const app = load(({ path, data, success }) => {
    if (path === login) return data.code === 'ticket-1' ? accepted(1) : accepted(3, 'another')
    if (path === customer) {
      stale = success
      return
    }
    return denied
  })
  await app.buyer()
  const previous = app.client.customer()
  await assert.rejects(app.client.miniOrders(), unsuccessful)
  assert.equal(await app.buyer(), 'another')
  stale(ok({ id: 'owner' }))
  const rejected = await previous.then(
    () => null,
    (error) => error
  )
  assert.equal(rejected?.code, 'UNAUTHORIZED')
  app.failure(rejected)
  assert.equal(await app.buyer(), 'another')
  assert.equal(app.requests.filter((r) => r.path === login).length, 2)
})
test('public catalog and unrelated failures cannot trigger refresh or credential storage', async () => {
  const app = load(({ path }) => {
    if (path === login) return accepted(1)
    if (path === products) return denied
    return { statusCode: 403, data: { code: 'FORBIDDEN' } }
  })
  await app.buyer()
  await assert.rejects(app.client.products(), unsuccessful)
  await assert.rejects(app.client.customer(), { code: 'FORBIDDEN' })
  assert(!app.requests.some((r) => r.path === renewal))
  const cold = load(() => accepted(4, 'cold'))
  assert.equal(await cold.buyer(), 'cold')
  assert.equal(cold.requests[0].path, login)
  assert(!cold.requests[0].header.Authorization)
})
