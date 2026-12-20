// Cross-client test. The coordinator owns the private Go instance and its lifecycle.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const { expected } = require('./fixture.json')

const root = path.resolve(__dirname, '..')
const fixture = require('../../../server/internal/commerce/demo.json')
const skuId = 'huakui'
const customerId = 'daylight'
const salesId = 'sales'
const quantity = 2
const priceFen = 16800
const availableBefore = 84
const totalFen = quantity * priceFen
const productName = fixture.products.find((p) => p.id === skuId).name
const customerName = fixture.customers.find((c) => c.id === customerId).name
const cases = []
const result = { cases }
const pages = new Map()
const components = new Map()
const memory = new Map()
const submissions = []
const orderLists = []
const requests = []
let render, navigation, customer, role, latestProducts, detail, requestError
let stage = 'setup'

class CheckError extends Error {}
function check(condition, label) {
  if (!condition) throw new CheckError(label)
}
function pass(actual) {
  cases.push({ id: stage, status: 'PASS', actual })
}

// Compile the unmodified mini-program in an ephemeral private directory. Do not
// overwrite the normal dev build or leave the temporary buyer code in dist/.
function compile(tmp, origin, buyerCode) {
  const app = path.join(tmp, 'apps/mini')
  for (const name of ['scripts', 'src']) {
    fs.cpSync(path.join(root, name), path.join(app, name), { recursive: true })
  }
  fs.cpSync(path.resolve(root, '../../packages/client'), path.join(tmp, 'packages/client'), {
    recursive: true,
  })
  execFileSync(process.execPath, ['scripts/build.cjs', '--dev', '--check'], {
    cwd: app,
    env: {
      PATH: process.env.PATH,
      NODE_PATH: path.join(root, 'node_modules'),
      CAFE_API_BASE_URL: origin,
      CAFE_BUYER_CODE: buyerCode,
    },
    stdio: 'pipe',
  })
  const output = path.resolve(app, 'dist/checks/mp-weixin')
  const source = fs.readFileSync(path.join(output, '../compiled-wxml.js'), 'utf8')
  render = new Function('global', 'window', source + ';return $gwx')({}, {})
  for (const route of require(path.join(output, 'app.json')).pages) {
    global.Page = (options) => pages.set(route, options)
    require(path.join(output, route + '.js'))
  }
  for (const name of ['stepper', 'address']) {
    global.Component = (options) => components.set(name, options)
    require(path.join(output, 'components/' + name + '.js'))
  }
}

function host(origin) {
  async function send(options) {
    const url = new URL(options.url)
    const endpoint = url.pathname
    const { header, method, data: body } = options
    const mini = '/api/v1/mini/'
    const route = endpoint.slice(mini.length)
    check(
      url.origin === origin &&
        endpoint.startsWith(mini) &&
        !url.search &&
        ((method === 'GET' && /^(products|customer|orders(?:\/[\w.-]+)?)$/.test(route)) ||
          (method === 'POST' && ['sessions', 'orders'].includes(route))),
      'unexpected request'
    )
    const response = await fetch(url, {
      method,
      headers: header,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeout),
    })
    // Public test evidence contains only route templates, counts and HTTP status codes.
    requests.push({
      method,
      path: route.startsWith('orders/') ? 'orders/{id}' : route,
      status: response.status,
    })
    check(response.ok, 'HTTP ' + response.status)
    const data = await response.json()
    if (route === 'products') latestProducts = data
    if (route === 'sessions') role = data.user?.role
    if (route === 'customer') customer = data
    if (route.startsWith('orders/')) detail = data
    if (route === 'orders' && method === 'GET') orderLists.push(data)
    if (route === 'orders' && method === 'POST') {
      submissions.push({ body, key: header['Idempotency-Key'], order: data })
      // The server has committed successfully. Suppress only the first delivery.
      if (submissions.length === 1) return options.fail()
    }
    options.success({ statusCode: response.status, data })
  }
  const navigate = ({ url, success }) => {
    navigation = url
    success?.()
  }
  global.wx = {
    getRandomValues: async ({ length }) => ({
      randomValues: Uint8Array.from(randomBytes(length)).buffer,
    }),
    request: (options) =>
      send(options).catch((err) => {
        requestError = err instanceof CheckError ? err.message : 'transport failure'
        options.fail()
      }),
    getStorageSync: (key) => structuredClone(memory.get(key)),
    setStorageSync: (key, data) => memory.set(key, structuredClone(data)),
    removeStorageSync: (key) => memory.delete(key),
    showToast() {},
    setTabBarBadge() {},
    removeTabBarBadge() {},
    getWindowInfo: () => ({ statusBarHeight: 32 }),
    navigateTo: navigate,
    redirectTo: navigate,
    switchTab: navigate,
  }
}

function flatten(tree) {
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...(tree.children ?? []).flatMap(flatten)]
}
function view(path, data, handlers) {
  const template = render(path + '.wxml')
  const tree = () => template(structuredClone(data))
  return {
    ...handlers,
    data,
    setData(patch) {
      Object.assign(data, patch)
    },
    text: () => JSON.stringify(tree()),
    action(name, filter = () => true) {
      const node = flatten(tree()).find(
        (entry) =>
          Object.entries(entry.attr ?? {}).some(
            ([key, value]) => /^(bind|catch)/.test(key) && value === name
          ) && filter(entry.attr)
      )
      check(
        node && !node.attr.disabled && typeof this[name] === 'function',
        'missing active control ' + name
      )
      const dataset = Object.fromEntries(
        Object.entries(node.attr)
          .filter(([key]) => key.startsWith('data-'))
          .map(([key, value]) => [key.slice(5), value])
      )
      return (detail = {}) => this[name]({ currentTarget: { dataset }, detail })
    },
  }
}
async function open(name, params = {}) {
  const route = 'pages/' + name
  const handlers = pages.get(route)
  const page = view(route, structuredClone(handlers.data), handlers)
  page.onLoad?.(params)
  await page.onShow()
  check(!requestError && !page.data.error && !page.data.busy && page.text(), 'load ' + name)
  return page
}
function checkProduct(item, available) {
  check(
    item?.id === skuId &&
      item.name === productName &&
      item.weightGrams === 1000 &&
      item.priceFen === priceFen &&
      !item.unlimited &&
      item.available === available,
    'product snapshot'
  )
}
function checkItems(items) {
  const row = items[0]
  check(
    items.length === 1 &&
      row.skuId === skuId &&
      row.name === productName &&
      row.quantity === quantity &&
      row.priceFen === priceFen &&
      row.weightGrams === 1000,
    'line snapshot'
  )
}
function checkOrder(order) {
  check(
    order?.id &&
      order.customerId === customerId &&
      order.salesId === salesId &&
      order.customerName === customerName &&
      order.salesName === expected.seller &&
      order.totalFen === totalFen &&
      order.status === 'UNPAID' &&
      !order.carrier &&
      !order.trackingNo,
    'order snapshot'
  )
  checkItems(order.items)
}

async function run() {
  stage = 'MINI-001'
  const catalog = await open('catalog')
  checkProduct(
    latestProducts.find((p) => p.id === skuId),
    availableBefore
  )
  catalog.action('search')({ value: productName })
  check(catalog.text().includes(productName), 'catalog search')
  catalog.action('detail', (a) => a['data-id'] === skuId)()
  check(navigation === '/pages/product?id=' + skuId, 'product navigation')
  const product = await open('product', { id: skuId })
  checkProduct(product.data.item, availableBefore)
  check(
    product.text().includes(productName) && product.text().includes(product.data.item.price),
    'product render'
  )
  pass({ skuId, priceFen, availableBefore, weightGrams: product.data.item.weightGrams })

  stage = 'MINI-002'
  const history = await open('orders')
  const previous = orderLists.at(-1)
  check(
    role === 'BUYER' && previous.length > 0 && previous.every((o) => o.customerId === customerId),
    'buyer scope'
  )
  const prior = new Set(previous.map((order) => order.id))
  check(history.rows.length === previous.length && !history.data.pending, 'order baseline')
  history.onHide()
  await product.onShow()
  pass({ role, customerId, priorOrders: prior.size })

  stage = 'MINI-003'
  const definition = components.get('stepper')
  const stepper = view(
    'components/stepper',
    {
      ...definition.data,
      quantity: product.data.quantity,
      max: product.data.item.limit,
    },
    definition.methods
  )
  check(stepper.data.quantity === 1 && stepper.data.max === availableBefore, 'initial stepper')
  stepper.triggerEvent = (name, detail) => product.action(name)(detail)
  stepper.action('increase')()
  check(
    product.data.quantity === quantity && product.data.amount === expected.amount,
    'product total'
  )
  product.action('addItem')()
  product.action('cart')()
  check(navigation === '/pages/cart', 'bag navigation')
  const cart = await open('cart')
  checkItems(cart.data.items)
  check(
    cart.data.valid &&
      cart.data.count === quantity &&
      cart.text().includes(expected.amount) &&
      submissions.length === 0,
    'bag totals'
  )
  pass({ lines: cart.data.items.length, quantity, totalFen, submissions: submissions.length })

  stage = 'MINI-004'
  cart.action('checkout')()
  check(navigation === '/pages/checkout', 'checkout navigation')
  const checkout = await open('checkout')
  const c = checkout.data.customer
  check(
    customer.id === customerId &&
      customer.salesId === salesId &&
      customer.name === customerName &&
      customer.salesName === expected.seller &&
      c.id === customerId &&
      c.version === customer.version &&
      c.name === customerName &&
      c.salesName === expected.seller,
    'customer assignment'
  )
  const address = view(
    'components/address',
    { ...components.get('address').data, customer: c },
    {}
  ).text()
  check(
    /^\d{3}\*{4}\d{4}$/.test(c.phone) &&
      address.includes(c.phone) &&
      address.includes(expected.seller) &&
      address.includes(customerName),
    'address component'
  )
  checkItems(checkout.data.items)
  check(checkout.data.valid && checkout.text().includes(expected.amount), 'checkout total')
  checkProduct(
    latestProducts.find((p) => p.id === skuId),
    availableBefore
  )
  pass({ customerId, salesId, maskedPhone: true, totalFen, availableBefore })

  stage = 'MINI-005'
  const place = checkout.action('place')
  await Promise.all([place(), place()])
  check(!requestError && submissions.length === 1, 'duplicate submit guard')
  const first = submissions[0]
  check(
    first.key &&
      isDeepStrictEqual(first.body, {
        customerVersion: customer.version,
        items: [{ skuId, quantity, expectedPriceFen: priceFen }],
      }),
    'submit payload'
  )
  checkOrder(first.order)
  const orderId = first.order.id
  check(
    !prior.has(orderId) &&
      checkout.data.pending &&
      !checkout.data.customer &&
      checkout.text().includes(checkout.data.t.recover),
    'pending recovery'
  )
  Object.assign(result, {
    orderId,
    skuId,
    customerId,
    salesId,
    quantity,
    priceFen,
    totalFen,
    status: first.order.status,
    availableBefore,
  })
  pass({ requests: submissions.length, status: first.order.status, pending: true })

  stage = 'MINI-006'
  checkout.onHide()
  const retry = await open('checkout')
  check(retry.data.pending, 'saved request')
  await retry.action('place')()
  check(submissions.length === 2 && isDeepStrictEqual(first, submissions[1]), 'idempotent result')
  check(navigation === '/pages/receipt?id=' + orderId, 'receipt navigation')
  const cleared = await open('cart')
  check(!cleared.data.count && cleared.data.items.length === 0, 'bag not emptied')
  pass({ requests: submissions.length, sameKey: true, sameOrder: true, remaining: 0 })

  stage = 'MINI-007'
  const receipt = await open('receipt', { id: orderId })
  checkOrder(detail)
  check(
    detail.id === orderId &&
      receipt.data.order.unpaid &&
      receipt.text().includes(expected.unpaid) &&
      receipt.text().includes(expected.amount) &&
      receipt.text().includes(orderId),
    'receipt details'
  )
  receipt.action('orders')()
  check(navigation === '/pages/orders', 'history navigation')
  const orders = await open('orders')
  const current = orderLists.at(-1)
  const added = current.filter((o) => !prior.has(o.id))
  check(
    !orders.data.pending &&
      current.length === prior.size + 1 &&
      added.length === 1 &&
      added[0].id === orderId &&
      current.every((o) => o.customerId === customerId),
    'single new order'
  )
  checkOrder(added[0])
  orders.action('choose', (a) => a['data-status'] === 'UNPAID')()
  check(
    orders.data.shown.every((o) => o.unpaid) && orders.text().includes(orderId),
    'unpaid filter'
  )
  orders.action('detail', (a) => a['data-id'] === orderId)()
  check(navigation === '/pages/receipt?id=' + orderId, 'same receipt')
  const reopened = await open('receipt', { id: orderId })
  check(reopened.data.order.id === orderId && reopened.data.order.unpaid, 'reopened order')
  const updated = await open('catalog')
  const sku = updated.data.products.find((p) => p.id === skuId)
  checkProduct(sku, availableBefore - quantity)
  result.availableAfter = sku.available
  pass({ addedOrders: added.length, status: detail.status, availableAfter: sku.available })
}

async function main() {
  process.umask(0o077)
  check(process.argv.length === 3, 'expected private directory')
  const dir = fs.realpathSync(process.argv[2])
  const config = path.join(dir, 'mini-config.json')
  const dest = path.join(dir, 'mini-order.json')
  check(
    (fs.statSync(dir).mode & 0o077) === 0 && fs.lstatSync(config).isFile() && !fs.existsSync(dest),
    'private directory required or output already exists'
  )
  const { origin, buyerCode } = JSON.parse(fs.readFileSync(config, 'utf8'))
  check(
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
      new URL(origin).origin === origin &&
      typeof buyerCode === 'string' &&
      buyerCode,
    'expected loopback configuration'
  )
  const tmp = fs.mkdtempSync(path.join(dir, 'mini-build-'))
  try {
    host(origin)
    compile(tmp, origin, buyerCode)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  try {
    await run()
  } catch (err) {
    const actual = requestError || (err instanceof CheckError ? err.message : 'runtime failure')
    cases.push({ id: stage, status: 'FAIL', actual })
    while (cases.length < 7)
      cases.push({
        id: 'MINI-' + String(cases.length + 1).padStart(3, '0'),
        status: 'BLOCKED',
        actual: stage,
      })
    process.exitCode = 1
  }
  fs.writeFileSync(dest, JSON.stringify({ ...result, requests }, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  for (const row of cases) console.log(row.id, row.status, row.status === 'FAIL' ? row.actual : '')
}

main().catch((err) => {
  console.error(
    stage,
    err instanceof CheckError ? err.message : 'local test initialization failed',
    err.code || ''
  )
  process.exitCode = 1
})
