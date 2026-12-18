const fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { compile, create, contracts, root } = require('./harness.cjs')
const identity = require('../../../brand/identity.json')
const clickChange = (value) => ({ detail: { value } })
const productPage = (ctx) => ctx.load('product', { id: ctx.product.id })
const direct = (ctx, n = '2') => ctx.load('checkout', { id: ctx.product.id, quantity: n })
const loadCart = async (ctx) => {
  const page = await productPage(ctx)
  page.click('addItem')
  return ctx.load('cart')
}
const offline = (request) => request.fail()
const badQuantities = [0, -1, 1.5, Infinity, NaN, 5, '2', null]
const cases = {
  catalog: {
    async public({ load, requests, t }) {
      const p = await load('catalog')
      assert.equal(p.data.inset, 36)
      assert.equal(p.data.filter, '')
      assert(p.text().includes(t.all))
      assert(p.text().includes(identity.name))
      assert(p.text().includes(identity.caption))
      assert(p.text().includes(identity.slogan))
      assert.equal(p.data.shown.length, 2)
      assert.equal(requests.length, 1)
      assert.equal(requests[0].header.Authorization, undefined)
    },
    async search({ load, t }) {
      const p = await load('catalog')
      p.click('choose', {}, 1)
      assert.equal(p.data.shown.length, 1)
      assert(!p.text().includes(identity.slogan))
      p.click('search', { value: ' APPLE ' })
      assert.equal(p.data.shown.length, 1)
      p.click('search', { value: 'not a flavor' })
      assert(p.text().includes(t.noMatch))
      p.click('reset')
      assert.equal(p.data.shown.length, 2)
    },
    async select({ load, navigation, Route, product }) {
      const p = await load('catalog')
      p.click('addItem')
      assert.equal(navigation.length, 0)
      assert.equal((await load('cart')).data.count, 1)
      p.click('detail')
      assert.deepEqual(navigation, [Route.Product + '?id=' + product.id])
    },
    async sold({ load, memory, event, navigation, sold }) {
      const p = await load('catalog')
      assert(p.nodes('addItem')[1].attr.disabled)
      p.addItem(event({ id: sold.id }))
      p.detail(event({ id: 'unknown' }))
      assert.equal(memory.size, 0)
      assert.equal(navigation.length, 0)
    },
    async offline({ load, api }) {
      const before = api.products
      api.products = offline
      const p = await load('catalog', {}, true)
      assert.equal(p.nodes('addItem').length, 0)
      api.products = before
      await p.click('reload')
      assert.equal(p.data.shown.length, 2)
    },
    async privacy({ load, privateFree }) {
      privateFree((await load('catalog')).data)
    },
    async labels(ctx) {
      ctx.product.category = ctx.t.all
      const p = await ctx.load('catalog')
      assert.equal(p.nodes('choose').length, 3)
      p.click('choose', {}, 1)
      assert.equal(p.data.shown.length, 1)
      assert.equal(p.data.shown[0].id, ctx.product.id)
    },
  },
  product: {
    async detail(ctx) {
      const p = await productPage(ctx)
      assert(p.text().includes(ctx.product.name))
      p.click('change', { value: 3 })
      assert.equal(p.data.amount, ctx.sdk.money(3 * ctx.product.priceFen))
      p.click('cart')
      assert.deepEqual(ctx.navigation, [ctx.Route.Cart])
    },
    async quantity(ctx) {
      const p = await productPage(ctx)
      for (const quantity of badQuantities) {
        p.change(clickChange(quantity))
        assert.equal(p.data.quantity, 1)
      }
    },
    async direct(ctx) {
      const p = await productPage(ctx)
      p.click('change', { value: 2 })
      p.click('buy')
      assert.deepEqual(ctx.navigation, [
        ctx.Route.Checkout + '?id=' + ctx.product.id + '&quantity=2',
      ])
      assert.equal(ctx.memory.size, 0)
    },
    async missing({ load, navigation }) {
      const p = await load('product', { id: 'unknown' }, true)
      assert.equal(p.nodes('buy').length, 0)
      p.buy()
      assert.equal(navigation.length, 0)
    },
    async stale(ctx) {
      const p = await productPage(ctx)
      ctx.api.products = []
      await p.reload()
      p.addItem()
      p.buy()
      assert.equal(ctx.navigation.length, 0)
      assert.equal(ctx.memory.size, 0)
    },
  },
  cart: {
    async empty({ load, Route, navigation }) {
      const p = await load('cart')
      p.checkout()
      p.click('shop')
      assert.deepEqual(navigation, [Route.Catalog])
    },
    async adjust(ctx) {
      const p = await loadCart(ctx)
      p.click('adjust', { value: 2 })
      assert.equal(p.data.count, 2)
      assert.equal(p.data.amount, ctx.sdk.money(ctx.product.priceFen * 2))
      p.click('checkout')
      assert.deepEqual(ctx.navigation, [ctx.Route.Checkout])
      p.click('remove')
      assert.equal(p.data.count, 0)
    },
    async bounds(ctx) {
      const p = await loadCart(ctx)
      for (const quantity of badQuantities) {
        p.adjust(ctx.event({ id: ctx.product.id }, { value: quantity }))
        assert.equal(p.data.count, 1)
      }
      p.adjust(ctx.event({ id: 'unknown' }, { value: 2 }))
      assert.equal(p.data.count, 1)
    },
    async storage(ctx) {
      ctx.memory.set('yuroast.mini.bag.v1', {
        [ctx.product.id]: 2,
        invalid: -40,
        junk: '12',
        fractional: 0.3,
        unsafe: Number.MAX_SAFE_INTEGER + 1,
      })
      const p = await ctx.load('cart')
      assert.equal(p.data.items.length, 1)
      assert.equal(p.data.count, 2)
      ctx.privateFree(p.data)
    },
    async shortage(ctx) {
      const p = await loadCart(ctx)
      ctx.product.available = 0
      await p.reload()
      assert.equal(p.data.valid, false)
      p.checkout()
      assert.equal(ctx.navigation.length, 0)
      p.click('remove')
      assert.equal(p.data.count, 0)
    },
    async disk(ctx) {
      const p = await loadCart(ctx)
      ctx.wx.setStorageSync = () => {
        throw Error()
      }
      p.click('adjust', { value: 2 })
      assert.equal(p.data.count, 1)
      assert.equal(ctx.messages.at(-1), ctx.t.saveError)
    },
  },
  checkout: {
    async payload(ctx) {
      await loadCart(ctx)
      const p = await ctx.load('checkout')
      ctx.privateFree(p.data)
      await Promise.all([p.click('place'), p.place()])
      assert.equal(ctx.posts().length, 1)
      const post = ctx.posts()[0]
      assert.deepEqual(post.data, {
        customerVersion: ctx.customer.version,
        items: [{ skuId: ctx.product.id, expectedPriceFen: ctx.product.priceFen, quantity: 1 }],
      })
      assert(post.header['Idempotency-Key'])
      assert.deepEqual(ctx.navigation, [ctx.Route.Receipt + '?id=' + ctx.unpaid.id])
      assert.equal((await ctx.load('cart')).data.count, 0)
    },
    async direct(ctx) {
      await loadCart(ctx)
      const p = await direct(ctx)
      await p.click('place')
      assert.equal(ctx.posts()[0].data.items[0].quantity, 2)
      assert.equal((await ctx.load('cart')).data.count, 1)
    },
    async invalid(ctx) {
      for (const quantity of ['0', '-2', '1.3', '9', 'Infinity', 'abc']) {
        const p = await direct(ctx, quantity)
        assert.equal(p.data.valid, false)
        await p.place()
        assert.equal(ctx.posts().length, 0)
      }
      const page = await direct(ctx, '0')
      page.click('cart')
      assert.equal(ctx.navigation.at(-1), ctx.Route.Cart)
    },
    async recovery(ctx) {
      const p = await direct(ctx)
      ctx.api.place = offline
      await p.click('place')
      ctx.privateFree([...ctx.memory])
      assert.equal(p.data.pending, true)
      p.click('orders')
      assert.equal(ctx.navigation.at(-1), ctx.Route.Orders)
      const retry = await ctx.load('checkout')
      ctx.api.place = ctx.unpaid
      await retry.click('place')
      const [a, b] = ctx.posts()
      assert.equal(a.header['Idempotency-Key'], b.header['Idempotency-Key'])
      assert.deepEqual(a.data, b.data)
      assert.equal(ctx.memory.size, 0)
    },
    async storage(ctx) {
      const p = await direct(ctx)
      ctx.wx.setStorageSync = () => {
        throw Error()
      }
      await p.click('place')
      assert.equal(ctx.posts().length, 0)
      assert.equal(p.data.problem, ctx.t.saveError)
      assert.equal(p.data.submitting, false)
    },
    async corrupt(ctx) {
      const p = await direct(ctx)
      ctx.api.place = offline
      await p.click('place')
      const [k, a] = [...ctx.memory][0]
      a.data.phone = ctx.customer.phone
      a.data.items[0].quantity = 0
      ctx.memory.set(k, a)
      await p.place()
      assert.equal(ctx.posts().length, 1)
      assert(p.data.error || p.data.problem)
    },
    async conflict(ctx) {
      const p = await direct(ctx)
      ctx.api.place = ctx.fail(409, ctx.sdk.ErrorCode.PriceChanged)
      ctx.product.priceFen++
      await p.click('place')
      assert.equal(ctx.memory.size, 0)
      assert.equal(p.data.pending, false)
      assert.equal(p.data.amount, ctx.sdk.money(2 * ctx.product.priceFen))
      assert.equal(
        p.data.problem,
        ctx.sdk.errorText(new ctx.sdk.ApiError(ctx.sdk.ErrorCode.PriceChanged))
      )
    },
    async expired(ctx) {
      const p = await direct(ctx)
      ctx.api.place = ctx.fail(401, ctx.sdk.ErrorCode.Unauthorized)
      await p.click('place')
      assert.equal(p.data.customer, null)
      assert.equal(p.data.pending, true)
      ctx.api.place = ctx.unpaid
      await p.click('place')
      assert.equal(ctx.posts().length, 2)
      assert.equal(
        ctx.posts()[0].header['Idempotency-Key'],
        ctx.posts()[1].header['Idempotency-Key']
      )
    },
    async identity(ctx) {
      const p = await direct(ctx)
      ctx.api.place = ctx.fail(401, ctx.sdk.ErrorCode.Unauthorized)
      await p.click('place')
      ctx.api.sessions.user.id = 'another'
      await p.click('place')
      assert.equal(ctx.posts().length, 1)
      assert.equal(p.data.pending, false)
    },
    async denied(ctx) {
      ctx.api.customer = ctx.fail(403, ctx.sdk.ErrorCode.Forbidden)
      const p = await ctx.load('checkout', {}, true)
      await p.place()
      assert.equal(ctx.posts().length, 0)
      assert.equal(p.data.customer, null)
    },
    async hide(ctx) {
      const p = await direct(ctx)
      p.onHide()
      assert.equal(p.data.customer, null)
      await p.place()
      assert.equal(ctx.posts().length, 0)
    },
    async route(ctx) {
      await loadCart(ctx)
      for (const options of [
        { quantity: '2' },
        { id: '', quantity: '2' },
        { id: ctx.product.id, quantity: '0x2' },
      ]) {
        const p = await ctx.load('checkout', options)
        await p.place()
        assert.equal(ctx.posts().length, 0)
      }
    },
    async random(ctx) {
      const p = await direct(ctx)
      await p.click('place')
      assert(/^mini-v2-[a-f0-9]{32}$/.test(ctx.posts()[0].header['Idempotency-Key']))
    },
    async randomFail(ctx) {
      const p = await direct(ctx)
      ctx.wx.getRandomValues = async () => {
        throw Error()
      }
      await p.click('place')
      assert.equal(ctx.posts().length, 0)
      assert(!p.data.submitting && p.data.problem)
    },
    async parallel(ctx) {
      const a = await direct(ctx)
      const b = await direct(ctx, '3')
      ctx.api.place = offline
      await Promise.all([a.click('place'), b.click('place')])
      assert.equal(ctx.posts().length, 1)
      assert(a.data.pending && b.data.pending)
    },
    async lockChanged(ctx) {
      const a = await direct(ctx)
      const b = await direct(ctx, '3')
      ctx.api.place = offline
      await a.click('place')
      await b.click('place')
      assert.equal(ctx.posts().length, 1)
      assert.equal(b.data.pending, true)
    },
    async cleanup(ctx) {
      const p = await direct(ctx)
      ctx.api.place = ctx.fail(409, ctx.sdk.ErrorCode.PriceChanged)
      ctx.wx.removeStorageSync = () => {
        throw Error()
      }
      await p.click('place')
      assert(!p.data.submitting && p.data.problem)
      assert.equal(p.data.pending, true)
    },
  },
  orders: {
    async filter(ctx) {
      const p = await ctx.load('orders')
      assert.equal(p.data.shown.length, 2)
      p.click('choose', {}, 1)
      assert.deepEqual(
        p.data.shown.map((x) => x.id),
        [ctx.unpaid.id]
      )
      p.choose(ctx.event({ status: 'fake' }))
      assert.equal(p.data.chosen, ctx.sdk.OrderStatus.Unpaid)
      p.click('choose')
      assert.equal(p.data.shown.length, 2)
    },
    async detail(ctx) {
      const p = await ctx.load('orders')
      p.click('detail')
      p.detail(ctx.event({ id: 'not-visible' }))
      assert.deepEqual(ctx.navigation, [ctx.Route.Receipt + '?id=' + ctx.unpaid.id])
      ctx.privateFree(p.data)
    },
    async empty(ctx) {
      ctx.api.orders = []
      const p = await ctx.load('orders')
      p.click('shop')
      assert.deepEqual(ctx.navigation, [ctx.Route.Catalog])
    },
    async retry(ctx) {
      const p = await direct(ctx)
      ctx.api.place = offline
      await p.click('place')
      const orders = await ctx.load('orders')
      orders.click('retryOrder')
      assert.equal(ctx.navigation.at(-1), ctx.Route.Checkout)
    },
    async unauthorized(ctx) {
      const p = await ctx.load('orders')
      ctx.api.orders = ctx.fail(401, ctx.sdk.ErrorCode.Unauthorized)
      await p.reload()
      assert(p.data.error)
      assert.deepEqual(p.rows, [])
      p.choose(ctx.event({ status: '' }))
      assert.deepEqual(p.data.shown, [])
    },
    async late(ctx) {
      const p = ctx.mount('orders')
      const orders = ctx.api.orders
      let release
      const started = new Promise((resolve) => {
        ctx.api.orders = (r) => {
          release = () => r.success({ statusCode: 200, data: orders })
          resolve()
        }
      })
      const work = p.onShow()
      await started
      p.onHide()
      release()
      await work
      assert.deepEqual(p.data.shown, [])
      assert.deepEqual(p.rows, [])
    },
    async malformed(ctx) {
      ctx.memory.set('yuroast.mini.pending.v1.u1', { key: 'corrupt' })
      const p = await ctx.load('orders')
      assert.equal(p.data.shown.length, 2)
      assert(p.data.pending)
    },
  },
  receipt: {
    async unpaid(ctx) {
      const p = await ctx.load('receipt', { id: ctx.unpaid.id })
      assert.equal(p.nodes('again').length, 0)
      await p.again()
      assert.equal(ctx.memory.size, 0)
      p.click('shop')
      p.click('orders')
      assert.deepEqual(ctx.navigation, [ctx.Route.Catalog, ctx.Route.Orders])
    },
    async refresh(ctx) {
      const p = await ctx.load('receipt', { id: ctx.unpaid.id })
      ctx.api.o1 = { ...ctx.paid, id: ctx.unpaid.id }
      await p.click('reload')
      assert.equal(p.data.order.unpaid, false)
      assert(p.text().includes(ctx.paid.trackingNo))
      ctx.privateFree(p.data)
      assert.equal(ctx.posts().length, 0)
    },
    async reorder(ctx) {
      const p = await ctx.load('receipt', { id: ctx.paid.id })
      await Promise.all([p.click('again'), p.again()])
      assert.equal((await ctx.load('cart')).data.count, ctx.item.quantity)
      assert.equal(ctx.posts().length, 0)
    },
    async mismatch(ctx) {
      ctx.api.o1 = ctx.paid
      const p = await ctx.load('receipt', { id: ctx.unpaid.id }, true)
      assert.equal(p.data.order, null)
    },
    async forbidden(ctx) {
      const p = await ctx.load('receipt', { id: ctx.paid.id })
      ctx.api.o2 = ctx.fail(403, ctx.sdk.ErrorCode.Forbidden)
      await p.reload()
      await p.again()
      assert.equal(p.data.order, null)
      assert.equal(ctx.memory.size, 0)
    },
  },
  profile: {
    async customer(ctx) {
      const p = await ctx.load('profile')
      assert(p.text().includes(ctx.customer.name))
      assert(p.text().includes(identity.company))
      ctx.privateFree(p.data)
      assert.equal(p.data.customer.phone, '138****1234')
      p.click('orders')
      assert.deepEqual(ctx.navigation, [ctx.Route.Orders])
      assert.equal(ctx.memory.size, 0)
    },
    async unauthorized(ctx) {
      const p = await ctx.load('profile')
      ctx.api.customer = ctx.fail(401, ctx.sdk.ErrorCode.Unauthorized)
      await p.reload()
      assert.equal(p.data.customer, null)
      assert(p.data.error)
    },
    async hidden(ctx) {
      const p = await ctx.load('profile')
      p.onHide()
      assert.equal(p.data.customer, null)
      await p.onShow()
      assert.equal(p.data.customer.name, ctx.customer.name)
    },
    async role(ctx) {
      ctx.api.sessions.user.role = ctx.sdk.Role.Sales
      await ctx.load('profile', {}, true)
      assert.equal(ctx.requests.length, 1)
    },
    async blockedLogin(ctx) {
      ctx.api.sessions.user.id = '  '
      await ctx.load('profile', {}, true)
      assert.equal(ctx.requests.length, 1)
    },
  },
  address: {
    display(ctx) {
      const c = ctx.mount('address', { customer: { ...ctx.customer, phone: '138****1234' } })
      const text = c.text()
      for (const key of ['name', 'contact', 'address', 'salesName'])
        assert(text.includes(ctx.customer[key]))
      ctx.privateFree(text)
      assert.equal(ctx.events.length, 0)
    },
    empty(ctx) {
      assert.equal(ctx.mount('address', { customer: null }).tree().children.length, 0)
    },
  },
  feedback: {
    retry(ctx) {
      const p = ctx.mount('feedback', { busy: false, error: ctx.t.noStock })
      p.click('retry')
      assert.deepEqual(ctx.events, [{ type: 'retry', detail: undefined }])
    },
    busy(ctx) {
      const p = ctx.mount('feedback', { busy: true, error: ctx.t.noStock })
      assert.equal(p.nodes('retry').length, 0)
      p.retry()
      assert.equal(ctx.events.length, 0)
    },
    idle(ctx) {
      const p = ctx.mount('feedback', { busy: false, error: '' })
      assert.equal(p.tree().children.length, 0)
      p.retry()
      assert.equal(ctx.events.length, 0)
    },
  },
  'order-items': {
    display(ctx) {
      const line = {
        ...ctx.item,
        weightLabel: '500 g',
        art: { tone: 'mist', src: 'cover' },
        amount: ctx.sdk.money(2598),
      }
      const c = ctx.mount('order-items', {
        items: [line, { ...line, name: 'Last', skuId: 'last' }],
      })
      const text = c.text()
      assert(
        text.includes(line.amount) && text.includes(line.weightLabel) && text.includes(line.name)
      )
      assert(text.indexOf(line.name) < text.indexOf('Last'))
      ctx.privateFree(text)
      assert.equal(ctx.events.length, 0)
    },
    empty(ctx) {
      assert.equal(ctx.mount('order-items', { items: [] }).tree().children.length, 0)
    },
  },
  stepper: {
    emit(ctx) {
      const p = ctx.mount('stepper', { quantity: 2, max: 3 })
      p.click('increase')
      p.click('decrease')
      assert.deepEqual(ctx.events, [
        { type: 'change', detail: { value: 3 } },
        { type: 'change', detail: { value: 1 } },
      ])
    },
    bounds(ctx) {
      const p = ctx.mount('stepper', { quantity: 1, max: 1 })
      p.decrease()
      p.increase()
      assert.equal(ctx.events.length, 0)
      p.data.quantity = 3
      p.click('decrease')
      assert.deepEqual(ctx.events, [{ type: 'change', detail: { value: 2 } }])
    },
    invalid(ctx) {
      for (const quantity of [0, '2', -1, 1.2, NaN, Infinity]) {
        const p = ctx.mount('stepper', { quantity, max: 4 })
        p.decrease()
        p.increase()
      }
      assert.equal(ctx.events.length, 0)
    },
  },
}
function verifyManifest() {
  const pages = require('../src/app.json').pages
  const components = fs
    .readdirSync(path.join(root, 'src/components'))
    .filter((f) => f.endsWith('.wxml'))
    .map((f) => 'components/' + f.slice(0, -5))
  const paths = [...pages, ...components].map((p) => 'src/' + p + '.ts')
  assert.deepEqual(contracts.map((c) => c.source).sort(), paths.sort())
  assert.deepEqual(Object.keys(cases).sort(), contracts.map((c) => c.id.slice(5)).sort())
  for (const c of contracts) {
    assert.deepEqual(
      Object.keys(cases[c.id.slice(5)])
        .map((k) => c.id + '.' + k)
        .sort(),
      [...c.cases].sort()
    )
    if (c.props) continue
    const config = require('../' + c.source.replace(/\.ts$/, '.json'))
    const file = fs.readFileSync(path.join(root, c.source.replace(/\.ts$/, '.wxml')), 'utf8')
    for (const [name, relative] of Object.entries(config.usingComponents)) {
      const target = contracts.find(
        (x) => x.source === path.posix.join('src/pages', relative + '.ts')
      )
      assert(target?.props, 'missing ' + name + ' contract')
      const usages = [...file.matchAll(new RegExp('<' + name + '\\s+([^>]+)>', 'g'))]
      assert(usages.length)
      for (const [, attributes] of usages) {
        const fields = [...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key]) => key)
        assert.deepEqual(
          fields.filter((key) => !/^(bind:|data-)/.test(key)).sort(),
          Object.keys(target.props).sort()
        )
      }
    }
  }
}
function verifyResources() {
  const locale = require('../src/zh-CN.json')
  const config = require('../dist/checks/mp-weixin/app.json')
  assert.equal(config.window.navigationBarTitleText, locale.t.brand)
  assert.equal(locale.t.brand, identity.name)
  assert.equal(locale.t.company, identity.company)
  assert.equal(config.tabBar.selectedColor, identity.espresso)
  assert.equal(config.window.navigationBarBackgroundColor, identity.milk)
  const styles = fs.readFileSync(path.join(root, 'dist/checks/mp-weixin/app.wxss'), 'utf8')
  // WeChat's default fixed button width would force each catalog filter onto its own row.
  assert.match(styles, /\.catalog\s+\.filters\s+button\s*\{[^}]*\swidth:\s*auto\b/)
  assert.match(styles, /\.filters\s*\{[^}]*flex-wrap:\s*wrap\b/)
  for (const tab of config.tabBar.list)
    assert.equal(tab.text, locale.tabs[tab.pagePath.split('/')[1]])
  for (const f of fs.readdirSync(path.join(root, 'src'), { recursive: true })) {
    if (!/\.(ts|wxml)$/.test(f)) continue
    const contents = fs.readFileSync(path.join(root, 'src', f), 'utf8')
    assert(!/\p{Script=Han}/u.test(contents), 'inline Han text in ' + f)
    if (f.endsWith('.wxml')) {
      for (const [, key] of contents.matchAll(/\bt\.(\w+)/g))
        assert.equal(typeof locale.t[key], 'string', 'unknown label ' + key)
    }
    if (/^(pages|components)\//.test(f))
      assert(!/\bicon\(['"]/.test(contents), 'inline icon name in ' + f)
    assert(!/\bconsole\.(log|warn|error|info|debug)\b/.test(contents), 'log in ' + f)
  }
}
async function run() {
  compile()
  verifyManifest()
  const checks = [['mini.resources', verifyResources]]
  for (const [scope, suite] of Object.entries(cases))
    for (const [name, test] of Object.entries(suite))
      checks.push(['mini.' + scope + '.' + name, () => test(create())])
  let failures = 0
  const results = []
  for (const [id, execute] of checks) {
    try {
      await execute()
      console.log('PASS', id)
      results.push({ id, pass: true })
    } catch (error) {
      failures++
      const line = String(error.stack)
        .split('\n')
        .find((line) => line.includes('contracts.cjs:'))
      console.error('FAIL', id, error.name, line?.split('contracts.cjs:')[1]?.split(':')[0] ?? '')
      results.push({ id, pass: false })
    }
  }
  fs.writeFileSync(
    path.join(root, 'dist/checks/contract-results.json'),
    JSON.stringify(results, null, 2)
  )
  console.log(checks.length - failures, 'passed,', failures, 'failed')
  if (failures) process.exitCode = 1
}
run().catch((err) => {
  console.error(err.name)
  process.exitCode = 1
})
