const { randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const compiled = path.join(root, 'dist/checks')
const output = path.join(compiled, 'mp-weixin')
const contracts = require('../contracts.json')
const origin = 'http://127.0.0.1:18082'
const code = randomBytes(16).toString('hex')
const token = randomBytes(24).toString('hex')
const secret = randomBytes(12).toString('hex')
let generate

function compile() {
  execFileSync(process.execPath, ['scripts/build.cjs', '--dev', '--check'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CAFE_API_BASE_URL: origin, CAFE_BUYER_CODE: code },
  })
  const source = fs.readFileSync(path.join(compiled, 'compiled-wxml.js'), 'utf8')
  generate = new Function('global', 'window', source + ';return $gwx')({}, {})
}
function flatten(tree) {
  if (typeof tree !== 'object' || tree === null) return []
  return [tree, ...(tree.children ?? []).flatMap(flatten)]
}
function event(data = {}, detail = {}) {
  return { currentTarget: { dataset: data }, detail }
}
function create() {
  for (const item of Object.keys(require.cache))
    if (item.startsWith(output + path.sep)) delete require.cache[item]
  const memory = new Map(),
    requests = [],
    navigation = [],
    messages = [],
    events = []
  const wx = {
    getRandomValues: async ({ length }) => ({
      randomValues: Uint8Array.from(randomBytes(length)).buffer,
    }),
    getStorageSync: (key) => structuredClone(memory.get(key)),
    setStorageSync: (key, val) => memory.set(key, structuredClone(val)),
    removeStorageSync: (key) => memory.delete(key),
    showToast: ({ title }) => messages.push(title),
    getWindowInfo: () => ({ statusBarHeight: 36 }),
    navigateTo: ({ url }) => navigation.push(url),
    switchTab: ({ url, success }) => {
      navigation.push(url)
      success?.()
    },
    redirectTo: ({ url }) => navigation.push(url),
    setTabBarBadge() {},
    removeTabBarBadge() {},
    request(options) {
      const { url, header, method, data } = options
      assert.equal(new URL(url).origin, origin)
      requests.push({ path: new URL(url).pathname, method, data, header })
      const name = new URL(url).pathname.split('/').pop()
      const route = name === 'orders' && method === 'POST' ? 'place' : name
      const result = api[route]
      if (!result)
        return options.success({ statusCode: 404, data: { code: sdk.ErrorCode.NotFound } })
      if (typeof result === 'function') return result(options)
      options.success({ statusCode: 200, data: structuredClone(result) })
    },
  }
  global.wx = wx
  const js = (name) => require(path.join(output, name + '.js'))
  const sdk = js('sdk/index'),
    { t, Route } = js('resources')
  const product = {
    id: 'new-sku',
    name: 'Bourbon',
    category: 'single',
    origin: 'Brazil',
    roast: 'light',
    process: 'natural',
    available: 4,
    priceFen: 1299,
    weightGrams: 500,
    featured: true,
    flavor: 'apple',
    internal: secret,
  }
  const sold = {
    ...product,
    id: 'sold',
    name: 'Other',
    category: 'blend',
    available: 0,
    featured: false,
  }
  const customer = {
    id: 'c1',
    contact: 'Demo',
    phone: '13800001234',
    address: 'Fixture street',
    name: 'Company',
    salesId: 's1',
    salesName: 'Seller',
    licenseRef: secret,
    creditCode: secret,
    operatorName: secret,
    version: 3,
  }
  const item = {
    skuId: product.id,
    quantity: 2,
    name: product.name,
    priceFen: product.priceFen,
    weightGrams: product.weightGrams,
    extra: secret,
  }
  const unpaid = {
    id: 'o1',
    customerId: customer.id,
    customerName: customer.name,
    salesId: customer.salesId,
    salesName: customer.salesName,
    items: [item],
    totalFen: 2598,
    status: sdk.OrderStatus.Unpaid,
    createdAt: '2026-12-01T01:23:00Z',
    privateNotes: secret,
  }
  const paid = {
    ...unpaid,
    id: 'o2',
    status: sdk.OrderStatus.Shipped,
    carrier: 'EXP',
    trackingNo: 'N001',
  }
  const api = {
    sessions: { token, user: { id: 'u1', role: sdk.Role.Buyer, name: 'buyer' } },
    products: [product, sold],
    customer,
    orders: [unpaid, paid],
    o1: unpaid,
    o2: paid,
    place: unpaid,
  }
  function mount(name, params = {}) {
    const route = contracts.find((c) => c.id === 'mini.' + name)
    const id = route.source.slice(4, -3)
    const component = !!route.props
    let spec
    global.Page = global.Component = (options) => {
      spec = options
    }
    delete require.cache[require.resolve(path.join(output, id + '.js'))]
    js(id)
    assert.deepEqual(Object.keys(spec.data).sort(), [...route.state].sort())
    const handlers = component ? (spec.methods ?? {}) : spec
    const data = structuredClone(spec.data)
    const obj = {
      ...handlers,
      data,
      triggerEvent: (type, detail) => events.push({ type, detail }),
      setData(patch) {
        for (const key in patch) assert(route.state.includes(key), name + ': unknown state ' + key)
        Object.assign(this.data, patch)
      },
    }
    if (component) {
      assert.deepEqual(
        Object.fromEntries(Object.entries(spec.properties).map(([key, type]) => [key, type.name])),
        route.props
      )
      Object.assign(obj.data, params)
    } else obj.onLoad?.(params)
    const template = generate(id + '.wxml')
    obj.tree = () => template(structuredClone(obj.data))
    obj.text = () => JSON.stringify(obj.tree())
    obj.nodes = (handler) =>
      flatten(obj.tree()).filter((n) =>
        Object.entries(n.attr ?? {}).some(
          ([key, value]) => /^(bind|catch)/.test(key) && value === handler
        )
      )
    obj.click = (handler, detail = {}, at = 0) => {
      const node = obj.nodes(handler)[at]
      assert(node, name + ': not visible ' + handler)
      assert(!node.attr.disabled, name + ': disabled ' + handler)
      const dataset = Object.fromEntries(
        Object.entries(node.attr)
          .filter(([k]) => k.startsWith('data-'))
          .map(([k, v]) => [k.slice(5), v])
      )
      return obj[handler](event(dataset, detail))
    }
    const wxml = fs.readFileSync(path.join(output, id + '.wxml'), 'utf8')
    const bindings = new Set()
    for (const [, type, handler] of wxml.matchAll(/((?:bind|catch):?\w+)="(\w+)"/g)) {
      assert.equal(typeof obj[handler], 'function', name + ' missing ' + handler)
      bindings.add(type + '=' + handler)
    }
    assert.deepEqual([...bindings].sort(), [...route.bindings].sort())
    return obj
  }
  async function load(name, params = {}, error = false) {
    const p = mount(name, params)
    await p.onShow()
    assert.equal(!!p.data.error, error, name + ': unexpected load state')
    assert.equal(p.data.busy, false)
    p.tree()
    return p
  }
  const posts = () => requests.filter((r) => r.path.endsWith('/orders') && r.method === 'POST')
  const fail = (statusCode, code) => (r) =>
    r.success({ statusCode, data: { code, message: secret } })
  const privateFree = (data) => {
    const value = JSON.stringify(data)
    assert(
      ![code, token, secret, customer.phone].some((s) => value.includes(s)),
      'Private data escaped the allowed boundary'
    )
  }
  return {
    root,
    mount,
    load,
    api,
    wx,
    memory,
    requests,
    navigation,
    messages,
    events,
    posts,
    fail,
    privateFree,
    sdk,
    t,
    Route,
    product,
    sold,
    customer,
    paid,
    unpaid,
    item,
    event,
  }
}
module.exports = { compile, create, root, contracts }
