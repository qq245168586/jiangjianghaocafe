// Isolated state-machine tests. No DOM, sockets, persistent credentials or production data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'

const compile = await build({
  bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'error',
  alias: { '@client': '../../packages/client/index.ts' },
  stdin: { contents: `
    export * from '../../packages/staff/store'
    export * from '../../packages/staff/model'
    export * from '../../packages/staff/summary'
    export * from '../../packages/client/index'
  `, resolveDir: process.cwd() },
})
const { createWorkspaceStore, Role, Panel, Tab, CustomerType, OrderStatus, ApiError, ErrorCode,
  paidTimeline, periodDays, priceInFen, paidSummary, shortTime, select, isPaidOrder } = await import('data:text/javascript;base64,' + Buffer.from(compile.outputFiles[0].contents).toString('base64'))

const record = (id, purpose, scenario) => test(id + ' ' + purpose, scenario)
const source = JSON.parse(readFileSync('../../server/internal/commerce/demo.json', 'utf8'))
const owner = source.users.find(user => user.role === Role.Admin)
const staff = source.users.find(user => user.role === Role.Sales)
const buyer = source.users.find(user => user.role === Role.Buyer)
const raw = { ...source.customers[0], salesName: staff.name, version: 1 }
const sale = { id: 'order', status: OrderStatus.ToShip, customerId: raw.id, customerName: raw.name,
  salesId: staff.id, salesName: staff.name, totalFen: 150, createdAt: '2026-01-01T23:20:00Z', items: [] }

function fixture(user = owner, available = true) {
  const calls = []
  const client = {
    logout: async () => calls.push(['revoke']),
    setToken: value => calls.push(['token', Boolean(value)]),
    staffLogin: async () => ({ user, token: randomUUID() }),
    customers: async () => [raw],
    sales: async () => user === staff ? [staff] : [owner, staff],
    messages: async () => [],
    staffOrders: async () => [sale],
    staffOrder: async () => sale,
    staffPayment: async id => ({ ...settled,orderId:id }),
    transfer: async (...args) => calls.push(['transfer', ...args]),
    ship: async (...args) => calls.push(['ship', ...args]),
    createCustomer: async draft => calls.push(['register', draft]),
  }
  const { getState: state, actions: act } = createWorkspaceStore(client, available)
  async function signIn() {
    act.setField('account', user.id)
    act.setField('password', randomUUID())
    await act.login()
  }
  return { state, act, signIn, calls, client }
}
function draft(act) {
  act.openCustomer()
  for (const key of ['name','creditCode','licenseRef','contact','address','phone']) act.setDraft(key, raw[key])
}

record('WEB-S01','missing backend never retains submitted secret', async () => {
  const t = fixture(owner, false)
  await t.signIn()
  assert.equal(Boolean(t.state().password), false)
  assert.ok(t.state().error)
  assert.equal(t.state().user, undefined)
})
record('WEB-S02','password discarded before network settles and after failure', async () => {
  const t = fixture()
  const wait = Promise.withResolvers()
  t.client.staffLogin = () => wait.promise
  const pending = t.signIn()
  const retained = Boolean(t.state().password)
  wait.reject(new Error('private-debug-value'))
  await pending
  assert.deepEqual([retained, Boolean(t.state().password)], [false, false])
  assert.ok(!t.state().error.includes('private-debug-value'))
})
record('WEB-S03','buyer cannot access management data', async () => {
  const t = fixture(buyer)
  await t.signIn()
  assert.equal(t.state().user, undefined)
  assert.deepEqual(t.calls, [['token',false]])
  assert.equal(t.state().orders.length, 0)
})
record('WEB-S04','minimize directory data even if server returns raw registration', async () => {
  const t = fixture()
  await t.signIn()
  const saved = t.state().customers[0]
  assert.ok(!Object.hasOwn(saved,'creditCode') && !Object.hasOwn(saved,'licenseRef'))
  assert.ok(saved.phone.endsWith(raw.phone.slice(-4)) && !saved.phone.includes(raw.phone))
  assert.ok(!saved.address.includes(raw.address))
  t.act.navigate(Tab.Orders, undefined, raw)
  assert.deepEqual(Object.keys(t.state().linked).sort(), ['id','name'])
})
record('WEB-S05','transfer removes stale linked name but preserves historical order', async () => {
  const t = fixture(staff)
  await t.signIn()
  t.act.navigate(Tab.Orders, undefined, t.state().customers[0])
  t.client.customers = async () => []
  await t.act.poll()
  assert.equal(Boolean(t.state().linked), false)
  assert.equal(select(t.state()).visibleOrders.length, 1)
})
record('WEB-S06','stale profile closes when owner or version changes', async () => {
  const t = fixture()
  await t.signIn()
  t.act.openCustomer(t.state().customers[0])
  t.client.customers = async () => [{ ...raw, version: 2, salesId: owner.id }]
  await t.act.poll()
  assert.equal(t.state().panel, undefined)
  assert.equal(Boolean(t.state().customer), false)
})
record('WEB-S07','hidden operator field erased, staff registration omits sales override', async () => {
  const t = fixture(staff)
  await t.signIn()
  draft(t.act)
  t.act.setDraft('type', CustomerType.SoleTrader)
  await t.act.create()
  assert.equal(t.calls.length,0)
  t.act.setDraft('operatorName','Example')
  t.act.setDraft('type', CustomerType.Company)
  assert.equal(Boolean(t.state().draft.operatorName),false)
  t.act.setDraft('salesId',owner.id)
  await t.act.create()
  assert.equal(t.calls.length,1)
  assert.equal(Object.hasOwn(t.calls[0][1],'salesId'), false)
  assert.equal(Object.hasOwn(t.calls[0][1],'operatorName'), false)
  assert.equal(Boolean(t.state().draft.phone),false)
  t.act.logout()
})
record('WEB-S08','staff callbacks cannot transfer or ship; offline admin cannot write', async () => {
  for (const user of [staff, owner]) {
    const t = fixture(user)
    await t.signIn()
    if (user === owner) {
      t.client.sales = async () => { throw Error() }
      await t.act.poll()
      assert.ok(t.state().offline)
    }
    t.act.openCustomer(t.state().customers[0])
    t.act.setField('assignedTo',owner.id)
    await t.act.transfer()
    await t.act.openOrder(sale.id)
    t.act.setField('trackingNo','test')
    t.act.setField('carrier','test')
    await t.act.ship()
    assert.deepEqual(t.calls, [])
  }
})
record('WEB-S09','double shipment submit locks drawer and sends once', async () => {
  const t = fixture()
  await t.signIn()
  await t.act.openOrder(sale.id)
  t.act.setField('carrier',' carrier ')
  t.act.setField('trackingNo',' number ')
  const pending = t.act.ship()
  t.act.close()
  assert.equal(t.state().panel, Panel.Order)
  await Promise.all([pending, t.act.ship()])
  assert.deepEqual(t.calls, [['ship',sale.id,'carrier','number']])
  assert.equal(t.state().panel, undefined)
  t.act.logout()
})
record('WEB-S10','logout invalidates delayed response and clears form', async () => {
  const t = fixture()
  await t.signIn()
  const wait = Promise.withResolvers()
  t.client.customers = () => wait.promise
  const pending = t.act.poll()
  draft(t.act)
  t.act.logout()
  wait.resolve([raw])
  await pending
  assert.deepEqual(t.state(), fixture().state())
})
record('WEB-S11','expired session clears open data', async () => {
  const t = fixture()
  await t.signIn()
  draft(t.act)
  t.client.staffOrders = async () => { throw new ApiError(ErrorCode.Unauthorized) }
  await t.act.poll()
  assert.ok(t.state().error)
  assert.deepEqual({ ...t.state(), error:'' }, fixture().state())
  assert.deepEqual(t.calls,[['token',false]])
})
record('WEB-S12','paid summary excludes unpaid and closed; local time handles rollover', () => {
  const orders = Object.values(OrderStatus).map(status => ({...sale,status}))
  const summary = paidSummary(orders,true)
  assert.equal(summary.count,3)
  assert.equal(summary.totalFen,450)
  assert.equal(summary.rows[0].id,staff.id)
  assert.equal(paidSummary(orders,false).rows[0].id,raw.id)
  assert.equal(shortTime(sale.createdAt),'01-02 07:20')
})
record('WEB-S13','login blocked outside management and register blocked without active form', async () => {
  const t = fixture()
  draft(t.act)
  await t.act.create()
  assert.deepEqual(t.calls,[])
  assert.equal(t.state().panel,undefined)
})
record('WEB-S14','logout drops late login token', async () => {
  const t = fixture()
  const wait = Promise.withResolvers()
  t.client.staffLogin = async () => {
    await wait.promise
    t.client.setToken(randomUUID())
    return { user: owner, token: randomUUID() }
  }
  const pending = t.signIn()
  t.act.logout()
  wait.resolve()
  await pending
  assert.deepEqual(t.calls.at(-1),['token',false])
  assert.equal(t.state().user, undefined)
})
record('WEB-S15','never preserve raw contact name if an unredacted row slips through', async () => {
  const t = fixture()
  await t.signIn()
  const saved = t.state().customers[0]
  assert.ok(!saved.contact.includes(raw.contact))
  assert.ok(saved.contact.startsWith(Array.from(raw.contact)[0]))
})
record('WEB-S16','manual refresh outage locks writes until an authoritative snapshot succeeds', async () => {
  const t = fixture()
  await t.signIn()
  const recover = t.client.staffOrders
  t.client.staffOrders = async () => { throw Error() }
  await t.act.refresh()
  assert.equal(t.state().offline,true)
  draft(t.act)
  await t.act.create()
  assert.deepEqual(t.calls,[])
  t.client.staffOrders = recover
  await t.act.poll()
  assert.equal(t.state().offline,false)
  assert.equal(Boolean(t.state().error),false)
})
record('WEB-S17','403 on mandatory snapshot clears revoked role and its local snapshot', async () => {
  for(const sync of ['poll','refresh']) {
    const t = fixture()
    await t.signIn()
    t.client.staffOrders = async () => { throw new ApiError(ErrorCode.Forbidden) }
    await t.act[sync]()
    assert.equal(Boolean(t.state().user),false)
    assert.equal(t.state().customers.length,0)
    assert.equal(t.state().orders.length,0)
  }
})
record('WEB-S18','logout network failure warns safely and cannot taint a new session', async () => {
  for (const reconnect of [false,true]) {
    const t = fixture()
    await t.signIn()
    const wait = Promise.withResolvers()
    t.client.logout = () => wait.promise
    t.act.logout()
    assert.equal(Boolean(t.state().user),false)
    if(reconnect) await t.signIn()
    wait.reject(Error('private-debug-value'))
    await Promise.resolve()
    assert.equal(Boolean(t.state().error),!reconnect)
    assert.equal(t.state().error.includes('private-debug-value'),false)
  }
})
record('WEB-S19','reject mismatched order detail rather than acting on the wrong order', async () => {
  const t = fixture()
  await t.signIn()
  await t.act.openOrder('different-order')
  assert.equal(t.state().panel,undefined)
  assert.ok(t.state().error)
})
record('WEB-S20','signed-out refresh cannot restore private rows', async () => {
  const t = fixture()
  await t.signIn()
  t.act.logout()
  await t.act.refresh()
  assert.deepEqual(t.state(),fixture().state())
})
record('WEB-S21','production accepts HTTPS origins only, dev HTTP is loopback only', async () => {
  const compile = await build({
    bundle:true, write:false, platform:'node', format:'esm',
    entryPoints:['./src/config.ts'], define:{ 'import.meta.env': '{}' },
  })
  const { resolveOrigin } = await import('data:text/javascript;base64,'+Buffer.from(compile.outputFiles[0].contents).toString('base64'))
  for (const invalid of ['http://127.0.0.1:8080','http://example.test','https://a:b@example.test','https://example.test/path','https://example.test?q=1','https://example.test#id','javascript:void(0)']) {
    assert.equal(resolveOrigin(invalid,false),'')
  }
  assert.equal(resolveOrigin('http://127.0.0.1:8080',true),'http://127.0.0.1:8080')
  assert.equal(resolveOrigin('https://example.test/',false),'https://example.test')
  assert.equal(resolveOrigin('http://example.test',true),'')
})
record('WEB-S22','component projections do not carry credentials or unrestricted state writers', async () => {
  const compile = await build({
    bundle:true, write:false, platform:'node', format:'esm',
    entryPoints:['./src/views.ts'], alias:{ '@staff':'../../packages/staff' },
  })
  const { View, project } = await import('data:text/javascript;base64,'+Buffer.from(compile.outputFiles[0].contents).toString('base64'))
  for(const [name,keys] of Object.entries(View)) {
    const { vm } = project({password:randomUUID(), token:randomUUID()},keys)
    assert.equal(Object.hasOwn(vm,'password'),name==='SessionForm')
    for(const key of ['token','setField','poll','logout']) assert.ok(!Object.hasOwn(vm,key))
    assert.ok(Object.isFrozen(vm))
  }
})

record('WEB-S23','timeline is Shanghai-local, includes today, excludes future, expired and unpaid', () => {
  const now = Date.parse('2026-12-31T17:00:00Z')
  const base = { ...sale, createdAt:'2026-12-31T16:00:00Z' }
  const daily = paidTimeline([
    {...base, createdAt:'2026-12-31T15:59:59Z'}, base, base,
    {...base,status: OrderStatus.Unpaid}, {...base,status:OrderStatus.Closed},
    {...base, createdAt:'2026-12-24T15:59:59Z'}, {...base, createdAt:'2027-01-01T16:00:00Z'},
  ], 7, now)
  assert.deepEqual(periodDays(7,now), {from:'2026-12-26',to:'2027-01-01'})
  assert.equal(daily.length,7)
  assert.deepEqual(daily.map(d=>d.amount), [0,0,0,0,0,150,300])
  assert.equal(daily.at(-1).count,2)
  assert.equal(daily.at(-1).date,'2027-01-01')
})
record('WEB-S24','price entry is decimal yuan with exact fen precision', () => {
  assert.equal(priceInFen('0.01'),1)
  assert.equal(priceInFen('16.3'),1630)
  assert.equal(priceInFen('1.15'),115)
  assert.equal(priceInFen('100000'),10000000)
  for(const amount of ['','1.001','  ','100000.01','-1','1e3']) assert.equal(priceInFen(amount),undefined)
})
record('WEB-S25','opening a message marks only that read, preserving its detail and account isolation', async () => {
  const t = fixture()
  const m={id:'m1',orderId:sale.id,read:false,createdAt:sale.createdAt}
  t.client.messages=async()=>[m]
  t.client.markRead=async id=>{assert.equal(id,m.id);return {id}}
  await t.signIn()
  await t.act.openMessage(sale.id)
  assert.equal(t.state().messages[0].read,true)
  assert.equal(t.state().order.id,sale.id)
  t.act.logout()
  assert.deepEqual(t.state().messages,[])
})

const dispatcher = {id:'orders',name:'Dispatch',role:'ORDER_MANAGER'}
const unpaid = {...sale,id:'next',status:OrderStatus.Unpaid,salesId:owner.id}
const sent = {...sale,id:'sent',status:OrderStatus.Shipped,carrier:'SF',trackingNo:'TEST-89'}
const settled = { orderId:sale.id, status:sale.status, paidFen:sale.totalFen, paidAt:sale.createdAt, verifying:false }
function dispatchFixture() {
  const t=fixture(dispatcher)
  t.client.staffOrders=async()=>[sale,unpaid,sent]
  t.client.staffPayment=async id=>({...settled,orderId:id})
  for (const name of ['sales','customers','messages','catalog','reports','markRead']) {
    t.client[name]=async()=>{ t.calls.push([name]); throw Error(name) }
  }
  return t
}
record('WEB-S26','dispatch login, refresh and poll request only orders and expose no other destinations', async()=>{
  const t=dispatchFixture()
  await t.signIn()
  assert.equal(t.state().user?.role,dispatcher.role)
  assert.equal(Role.OrderManager,dispatcher.role)
  await t.act.refresh()
  await t.act.poll()
  for (const tab of [Tab.Home,Tab.Customers,Tab.Messages]) t.act.navigate(tab)
  for (const tool of ['catalog','reports','staffTeam','settings']) t.act.openTool(tool)
  draft(t.act)
  await t.act.create()
  await t.act.openMessage(sale.id)
  assert.equal(t.state().tool,undefined)
  assert.equal(t.state().tab,Tab.Orders)
  assert.equal(t.state().panel,undefined)
  assert.equal(t.state().status,OrderStatus.ToShip)
  assert.deepEqual(select(t.state()).metrics,[])
  for (const status of Object.values(OrderStatus)) {
    assert.equal(isPaidOrder(status),[OrderStatus.ToShip,OrderStatus.Shipped,OrderStatus.Completed].includes(status))
  }
  assert.deepEqual(select(t.state()).visibleOrders,[sale])
  t.act.clear()
  assert.equal(select(t.state()).visibleOrders.length,3)
  t.act.setField('query','test-89')
  assert.deepEqual(select(t.state()).visibleOrders,[sent])
  assert.deepEqual(t.calls,[])
  t.act.logout()
  assert.deepEqual(t.state(),fixture().state())
})
record('WEB-S27','dispatch and owner both require an exact and verified payment',async()=>{
  for(const user of [owner,dispatcher]) {
   for(const [order,change] of [[unpaid,{}],[sale,{verifying:true}],[sale,{paidFen:0}],[sale,{paidAt:undefined}],
    [sale,{paidAt:' '}],[sale,{paidFen:sale.totalFen-1}],[sale,{orderId:sent.id}],[sale,{status:OrderStatus.Shipped}]]) {
    const t=user===owner?fixture(owner):dispatchFixture()
    t.client.staffOrder=async()=>order
    t.client.staffPayment=async()=>({...settled,...change})
    await t.signIn()
    await t.act.openOrder(order.id)
    assert.equal(t.state().user?.role,user.role)
    assert.equal(select(t.state()).canShip,false)
    t.act.setField('carrier','SF')
    t.act.setField('trackingNo','TEST-88')
    await t.act.ship()
    assert.deepEqual(t.calls,[])
   }
  }
})
record('WEB-S28','server rejection refreshes the shipment queue and removes stale write access', async()=>{
  const t=dispatchFixture()
  await t.signIn()
  await t.act.openOrder(sale.id)
  assert.ok(select(t.state()).canShip)
  t.act.setField('carrier','SF')
  t.act.setField('trackingNo','TEST-88')
  t.client.ship=async()=>{throw new ApiError(ErrorCode.InvalidStatus)}
  t.client.staffOrders=async()=>[{...sent,id:sale.id}]
  await t.act.ship()
  assert.ok(t.state().error)
  assert.equal(t.state().orders[0].status,OrderStatus.Shipped)
  assert.equal(select(t.state()).canShip,false)
  assert.equal(select(t.state()).visibleOrders.length,0)
  assert.deepEqual(t.calls,[])
})
record('WEB-S29','dispatch accepts only one submission and preserves the authoritative result under delayed polling',async()=>{
  const t=dispatchFixture()
  await t.signIn()
  await t.act.openOrder(sale.id)
  const slow=Promise.withResolvers()
  t.client.staffOrders=()=>slow.promise
  const old=t.act.poll()
  t.client.staffOrders=async()=>[{...sent,id:sale.id}]
  t.act.setField('carrier',' SF ')
  t.act.setField('trackingNo',' TEST-88 ')
  await Promise.all([t.act.ship(),t.act.ship()])
  slow.resolve([sale])
  await old
  assert.deepEqual(t.calls,[['ship',sale.id,'SF','TEST-88']])
  assert.equal(t.state().orders[0].status,OrderStatus.Shipped)
  assert.equal(t.state().panel,undefined)
  t.act.logout()
})

record('WEB-S30','retired delivery settings cannot be opened even by a stale action', async()=>{
  for(const user of [owner,staff,dispatcher]){
    const t=fixture(user)
    await t.signIn()
    t.act.navigate(Tab.Orders)
    t.act.openTool('settings')
    assert.equal(t.state().tool,undefined)
    assert.equal(t.state().tab,Tab.Orders)
  }
})
