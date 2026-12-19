const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { resolve } = require('node:path')
const fs = require('node:fs')

const root =
  process.argv[2] || resolve(__dirname, '../../apps/mini/dist/phone/mp-weixin')
const storage = new Map()
const blocked = []
const pages = new Map()
let route, destination, active
const reject = (name) => () => {
  blocked.push(name)
  throw new Error('Unexpected external call: ' + name)
}
const navigate = ({ url, success }) => {
  destination = new URL(url, 'https://offline.invalid')
  success?.()
}
global.fetch = reject('fetch')
global.wx = {
  getStorageSync: (key) => structuredClone(storage.get(key)),
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  removeStorageSync: (key) => storage.delete(key),
  getRandomValues: async ({ length }) => ({
    randomValues: Uint8Array.from(randomBytes(length)).buffer,
  }),
  getWindowInfo: () => ({ statusBarHeight: 40 }),
  navigateTo: navigate,
  redirectTo: navigate,
  switchTab: navigate,
  showToast() {},
  setTabBarBadge() {},
  removeTabBarBadge() {},
}
for (const api of [
  'request',
  'uploadFile',
  'downloadFile',
  'connectSocket',
  'login',
  'requestPayment',
]) {
  wx[api] = reject('wx.' + api)
}
global.Page = (definition) => pages.set(route, definition)
const event = (dataset) => ({ currentTarget: { dataset } })

async function show(name) {
  assert.ok(destination, 'Expected a route to ' + name)
  assert.equal(destination.pathname, '/pages/' + name)
  const query = Object.fromEntries(destination.searchParams)
  destination = null
  active?.onHide?.()
  const def = pages.get('pages/' + name)
  assert.ok(def, 'Missing page ' + name)
  active = {
    ...def,
    data: structuredClone(def.data),
    setData(patch, done) {
      Object.assign(this.data, patch)
      done?.()
    },
  }
  await active.onLoad?.(query)
  await active.onShow()
  assert.equal(blocked.length, 0, blocked.join(', '))
  assert.ok(!active.data.busy && !active.data.error, name + ' not ready')
  return active
}

async function run() {
  assert.ok(
    fs.existsSync(resolve(root, 'app.json')),
    'Missing phone preview bundle',
  )
  for (route of require(resolve(root, 'app.json')).pages)
    require(resolve(root, route + '.js'))
  navigate({ url: '/pages/orders' })
  const before = new Set((await show('orders')).data.shown.map((o) => o.id))
  navigate({ url: '/pages/catalog' })
  const catalog = await show('catalog')
  const sku = catalog.data.shown.find((item) => item.available > 0)
  assert.ok(sku, 'No available bean')
  catalog.search({ detail: { value: sku.name } })
  catalog.detail(event({ id: sku.id }))
  const product = await show('product')
  assert.equal(product.data.item.id, sku.id)
  product.buy()
  const checkout = await show('checkout')
  assert.ok(checkout.data.customer && checkout.data.valid)
  assert.equal(checkout.data.items[0].skuId, sku.id)
  const amount = checkout.data.amount
  await Promise.all([checkout.place(), checkout.place()])
  const receipt = await show('receipt')
  const order = receipt.data.order
  assert.ok(order?.id && !before.has(order.id))
  assert.equal(order.status, 'UNPAID')
  assert.equal(order.unpaid, true)
  assert.equal(order.amount, amount)
  assert.equal(order.items[0].skuId, sku.id)
  receipt.orders()
  const list = await show('orders')
  assert.equal(list.data.shown.length, before.size + 1)
  assert.equal(list.data.pending, false)
  list.choose(event({ status: order.status }))
  assert.ok(list.data.shown.some((row) => row.id === order.id && row.unpaid))
  list.detail(event({ id: order.id }))
  assert.equal((await show('receipt')).data.order.id, order.id)
  navigate({ url: '/pages/cart' })
  await show('cart')
  navigate({ url: '/pages/profile' })
  assert.ok((await show('profile')).data.customer)
  assert.deepEqual(blocked, [])
  console.log(
    'PASS 7 native Page handlers, search, direct checkout, double tap, one new UNPAID order, list and detail, no network/login/payment calls',
  )
}
run().catch((error) => {
  console.error(error.message, blocked, error.stack.split('\n')[1])
  process.exitCode = 1
})
