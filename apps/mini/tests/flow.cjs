const { spawn, execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: pause } = require('node:timers/promises')

const root = resolve(__dirname, '..')
const work = resolve(root, 'dist/checks')
const output = resolve(work, 'mp-weixin')
const binary = resolve(work, 'cafe')
const goPath = resolve(root, '../../.tools/go/bin/go')
const api = 'http://127.0.0.1:18082'
const secret = () => randomBytes(24).toString('hex')
const sampleCode = secret()
const memory = new Map()
const submitted = []
const handlers = new Map()
let child
let navigation = ''
let redirect = ''
let overrideCatalog = false
let expireOnce = false
const { custom, expected } = require('./fixture.json')
function compile() {
  fs.mkdirSync(work, { recursive: true })
  execFileSync(fs.existsSync(goPath) ? goPath : 'go', ['build', '-o', binary, './cmd/cafe'], {
    cwd: resolve(root, '../../server'),
    env: { ...process.env, GOCACHE: resolve(work, 'cache') },
  })
  execFileSync(process.execPath, ['scripts/build.cjs', '--dev', '--check'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CAFE_API_BASE_URL: api, CAFE_BUYER_CODE: sampleCode },
  })
  const app = require(resolve(output, 'app.json'))
  for (const route of app.pages) {
    global.Page = (options) => handlers.set(route, options)
    require(resolve(output, route + '.js'))
    const wxml = fs.readFileSync(resolve(output, route + '.wxml'), 'utf8')
    for (const match of wxml.matchAll(/(?:bind|catch):?\w+="(\w+)"/g)) {
      assert.equal(typeof handlers.get(route)[match[1]], 'function', route + ': ' + match[1])
    }
  }
  // WCC generates a render function. Run only our own local, compiled templates.
  const source = fs.readFileSync(resolve(work, 'compiled-wxml.js'), 'utf8')
  return new Function('global', 'window', source + ';return $gwx')({}, {})
}
async function launch() {
  child = spawn(binary, [], {
    cwd: work,
    stdio: 'inherit',
    env: {
      ...process.env,
      CAFE_PORT: new URL(api).port,
      CAFE_STATE: '',
      CAFE_ADMIN_PASSWORD: secret(),
      CAFE_SALES_PASSWORD: secret(),
      CAFE_BUYER_CODE: sampleCode,
    },
  })
  for (let attempt = 0; attempt < 70; attempt++) {
    if (child.exitCode !== null) throw Error('Go service failed to start')
    try {
      if ((await fetch(api + '/healthz')).ok) return
    } catch {}
    await pause(100)
  }
  throw Error('Go service startup timed out')
}
async function request(options) {
  assert.equal(new URL(options.url).origin, api)
  if (expireOnce && options.url.endsWith('/orders') && options.method === 'POST') {
    expireOnce = false
    return options.success({ statusCode: 401, data: { code: 'UNAUTHORIZED' } })
  }
  const response = await fetch(options.url, {
    method: options.method,
    headers: options.header,
    body: JSON.stringify(options.data),
  })
  let data = await response.json()
  if (options.url.endsWith('/orders') && options.method === 'POST') {
    assert(response.ok)
    submitted.push({ key: options.header['Idempotency-Key'], result: data })
    // Wipe the first response only after Go has committed the inventory reservation.
    if (submitted.length === 1) return options.fail()
  }
  if (overrideCatalog && options.url.endsWith('/products')) data = [{ ...data[0], ...custom }]
  options.success({ statusCode: response.status, data })
}
global.wx = {
  getRandomValues: async ({ length }) => ({
    randomValues: Uint8Array.from(randomBytes(length)).buffer,
  }),
  request,
  login() {
    throw Error('Local package cannot call wx.login')
  },
  getStorageSync: (key) => structuredClone(memory.get(key)),
  setStorageSync: (key, val) => memory.set(key, structuredClone(val)),
  removeStorageSync: (key) => memory.delete(key),
  showToast() {},
  setTabBarBadge() {},
  removeTabBarBadge() {},
  getWindowInfo: () => ({ statusBarHeight: 32 }),
  navigateTo({ url }) {
    navigation = url
  },
  switchTab({ url, success }) {
    navigation = url
    success?.()
  },
  redirectTo({ url }) {
    redirect = url
  },
}
const event = (dataset) => ({ currentTarget: { dataset } })
const change = (id, value) => ({ ...event({ id }), detail: { value } })
const remaining = new Set()
let generate
function render(name, screen) {
  const tree = generate('pages/' + name + '.wxml')(structuredClone(screen.data))
  assert(tree.children.length > 0)
  remaining.delete(name)
  return JSON.stringify(tree)
}
async function load(name, params = {}) {
  const options = handlers.get('pages/' + name)
  const page = {
    ...options,
    data: structuredClone(options.data),
    setData(patch) {
      Object.assign(this.data, patch)
    },
  }
  page.onLoad?.(params)
  await page.onShow()
  assert.equal(page.data.error, '', name)
  render(name, page)
  return page
}
async function verify() {
  generate = compile()
  for (const page of handlers.keys()) remaining.add(page.split('/')[1])
  await launch()
  const { OrderStatus } = require(resolve(output, 'sdk/index.js'))
  const catalog = await load('catalog')
  const feature = catalog.data.feature
  assert(feature?.featured && feature.category && feature.process)
  assert(render('catalog', catalog).includes(feature.name))
  const labels = catalog.data.t
  assert(catalog.data.filters.includes(labels.coffeeCategory))
  catalog.choose(event({ name: labels.coffeeCategory }))
  catalog.toggleFacets()
  assert(render('catalog', catalog).includes(labels.roast))
  catalog.toggleValue(event({ name: labels.roast, value: '中烘' }))
  assert(catalog.data.shown.length > 0)
  assert(catalog.data.shown.every((p) => p.roast === '中烘焙'))
  catalog.reset()
  catalog.choose(event({ name: feature.category }))
  catalog.toggleFacets()
  catalog.toggleValue(event({ name: labels.flavor, value: feature.flavor.split('、')[0] }))
  catalog.toggleValue(event({ name: labels.origin, value: feature.origin }))
  assert.equal(catalog.data.selected.length, 2)
  assert.deepEqual(
    catalog.data.shown.map((p) => p.id),
    [feature.id]
  )
  assert(catalog.data.shown.every((p) => p.category === feature.category))
  catalog.search({ detail: { value: feature.name } })
  assert.equal(catalog.data.shown.length, 1)
  catalog.reset()
  catalog.detail(event({ id: feature.id }))
  assert(navigation.endsWith('?id=' + feature.id))
  const product = await load('product', { id: feature.id })
  product.change(change(feature.id, 2))
  product.addItem()
  const cart = await load('cart')
  assert.equal(cart.data.count, 2)
  cart.checkout()
  const checkout = await load('checkout')
  const customerId = checkout.data.customer.id
  assert.equal(checkout.data.customer.salesName, expected.seller)
  assert.equal(checkout.data.amount, expected.amount)
  await Promise.all([checkout.place(), checkout.place()])
  assert.equal(submitted.length, 1)
  assert.equal(checkout.data.pending, true)
  assert.equal(checkout.data.customer, null)
  assert(render('checkout', checkout).includes(checkout.data.t.recover))
  const retry = await load('checkout')
  await retry.place()
  assert.equal(submitted.length, 2)
  assert.equal(submitted[0].key, submitted[1].key)
  const first = submitted[0].result
  assert.equal(first.id, submitted[1].result.id)
  assert.equal(first.status, OrderStatus.Unpaid)
  assert(redirect.endsWith('?id=' + first.id))
  const receipt = await load('receipt', { id: first.id })
  assert(receipt.data.order.unpaid)
  assert.equal(receipt.data.order.items[0].art.src, feature.art.src)
  assert(render('receipt', receipt).includes(expected.unpaid))
  assert.equal((await load('cart')).data.count, 0)
  const orders = await load('orders')
  orders.choose(event({ status: OrderStatus.Unpaid }))
  assert.equal(orders.data.shown.length, 1)
  const historical = orders.rows.find((p) => p.status === OrderStatus.ToShip)
  const prior = await load('receipt', { id: historical.id })
  await prior.again()
  const previousQuantity = (await load('cart')).data.count
  assert(previousQuantity > 0)
  // Direct purchase may not consume the pre-existing basket or replay an earlier idempotency key.
  product.buy()
  const direct = await load('checkout', { id: feature.id, quantity: '2' })
  expireOnce = true
  await direct.place()
  assert.equal(direct.data.pending, true)
  await direct.place()
  assert.equal(submitted.length, 3)
  assert.notEqual(submitted[0].key, submitted[2].key)
  assert.equal((await load('cart')).data.count, previousQuantity)
  const profile = await load('profile')
  assert.equal(profile.data.customer.id, customerId)
  assert(!profile.data.customer.phone.match(/^\d{11}$/))
  profile.onHide()
  assert.equal(profile.data.customer, null)
  overrideCatalog = true
  await catalog.reload()
  assert.equal(catalog.data.feature.name, custom.name)
  assert(catalog.data.feature.description.includes(custom.process))
  assert(catalog.data.filters.includes(custom.category))
  assert.equal(catalog.data.feature.art.src, catalog.data.image.brand)
  const script = fs.readFileSync(resolve(root, 'dist/build/mp-weixin/service.js'), 'utf8')
  assert(script.includes('wx.login('))
  assert(!script.includes(api))
  assert(!script.includes(sampleCode))
  assert.equal(remaining.size, 0)
  console.log(
    'PASS 7 native WXML trees and Page logic + Go. Search, dynamic SKU, buyer binding, double tap, response loss, persisted retry, only one unpaid order, reorder and direct checkout.'
  )
}
verify()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    child?.kill()
  })
