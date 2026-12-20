import { createDocs,findDocs } from './knowledge.mjs'
// Run against disposable, loopback-only services. Never read existing credentials.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdirSync, existsSync, unlinkSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

const fixture = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url)))
const copy = JSON.parse(readFileSync(new URL('../../../packages/staff/resources/zh-CN.json', import.meta.url)))
const identity = JSON.parse(readFileSync(new URL('../../../brand/identity.json', import.meta.url)))
const root = fileURLToPath(new URL('../../../', import.meta.url))
const paths = { web: root + 'apps/web/', server: root + 'server/' }
const tmp = paths.web + '.e2e/'
const testBinary = tmp + 'cafe-' + randomUUID()
const go = existsSync(root + '.tools/go/bin/go') ? root + '.tools/go/bin/go' : 'go'
const password = { admin: randomUUID(), sales: randomUUID(), orders: randomUUID(), buyer: randomUUID() }
const loopback = '127.0.0.1'
const ports = { api: 18081, web: 5173 }
const origin = 'http://' + loopback + ':'
const api = origin + ports.api
// Keep an active local development server untouched while exercising the same allowed port.
let webHost = loopback
try { await available(ports.web, loopback) } catch (err) {
  if (err.code !== 'EADDRINUSE') throw err
  webHost = '::1'
  await available(ports.web, webHost)
}
const web = (webHost === loopback ? origin : 'http://[::1]:') + ports.web
const procs = []
const errors = []
const observed = new Set()
async function step(id, name, action) {
  assert.ok(!observed.has(id))
  await action()
  observed.add(id)
  console.log('PASS', id, name)
}
const staffAPI = api + '/api/v1/staff/'
const deliverySettingsLabel = '配送设置'
const startPage = async browser => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('request',req=>{
    const path = new URL(req.url()).pathname
    if(/^\/api\/v1\/web\/orders\/[^/]+\/print\/?$/.test(path)) errors.push('unexpected order print request')
    if(/^\/api\/v1\/staff\/settings\/?$/.test(path)) errors.push('unexpected delivery settings request')
    if(req.url()!==staffAPI+'sessions'||req.method()!=='POST')return
    const raw=req.postData()||''
    if(!/^\{"envelope":"[\w-]+(?:\.[\w-]+){4}"\}$/.test(raw) ||
       Object.values(password).some(p=>raw.includes(p))) errors.push('unencrypted login')
  })
  await page.addInitScript(base => {
    const fromBrowser = window.fetch.bind(window)
    window.accessAudit = { reads: 0, invalidPolicies: 0, unsafeRequests: 0 }
    window.fetch = function(input, init) {
      const req = new Request(input, init)
      if (req.url.startsWith(base)) {
        const url = new URL(req.url)
        window.accessAudit.reads++
        if (req.cache !== 'no-store' || req.credentials !== 'omit' || req.redirect !== 'error' ||
            req.referrerPolicy !== 'no-referrer') window.accessAudit.invalidPolicies++
        const reports = url.pathname === '/api/v1/staff/reports/sales' && req.method === 'GET' &&
          [...url.searchParams].every(([k,v]) => ['from','to'].includes(k) && /^\d{4}-\d{2}-\d{2}$/.test(v))
        if ((url.search && !reports) || url.hash || url.pathname.includes('/mini/') ||
            (req.method !== 'GET' && url.pathname.endsWith('/orders'))) window.accessAudit.unsafeRequests++
      }
      return fromBrowser(input, init)
    }
  }, api)
  await page.goto(web)
  await page.locator('input').first().waitFor()
  return page
}

function available(port, host) {
  return new Promise((resolve, reject) => {
    const socket = createServer()
    socket.once('error', reject)
    socket.listen(port, host, () => socket.close(resolve))
  })
}
function start(cwd, exe, args, settings = {}) {
  const child = spawn(exe, args, { cwd, env: { ...process.env, ...settings }, stdio: 'inherit', detached: true })
  procs.push(child)
}
function stop() {
  for (const proc of procs) {
    if (proc.pid && proc.exitCode === null) {
      try { process.kill(-proc.pid, 'SIGTERM') } catch { proc.kill() }
    }
  }
}
async function waitFor(url) {
  for (let attempt = 0; attempt < 160; attempt++) {
    if (procs.some(p => p.exitCode !== null)) throw Error('child process stopped')
    if (await fetch(url).then(r => r.ok).catch(() => false)) return
    await delay(250)
  }
  throw Error('server unavailable ' + url)
}
async function signIn(browser, account) {
  const page = await startPage(browser)
  if (account === 'admin') {
    assert.equal(await page.title(), [identity.name, copy.title].join(copy.separator))
    assert.equal(await exact(page, identity.name).count(), 1)
    assert.equal(await exact(page, identity.slogan).count(), 1)
    assert.equal(await exact(page, identity.company).count(), 1)
    await capture(page, 'login')
    await page.setViewportSize({ width: 320, height: 640 })
    await inspect(page)
    await capture(page, 'login-narrow')
    await page.setViewportSize({ width: 1440, height: 950 })
  }
  await page.locator('input').first().fill(account)
  await page.locator('input').last().fill(password[account])
  await page.locator('.primary').click()
  await page.locator('h1').filter({ hasText: account === 'admin' ? copy.home : copy.workspace }).waitFor()
  await capture(page, account)
  await inspect(page)
  return page
}
const capture = (page, name) => page.screenshot({ path: tmp + 'web-' + name + '.png' })
const exact = (page, text) => page.getByText(text, { exact: true }).first()
const goto = (page, text) => page.locator('nav button').filter({ hasText: text }).click()
const close = page => page.getByRole('button', { name: copy.close, exact: true }).click()
const drawer = page => page.locator('.drawer')

async function inspectOrder(page) {
  const detail = drawer(page)
  await detail.locator('.item > div > b').first().waitFor()
  await detail.locator('.item').filter({ hasText: copy.amount }).locator('h2').waitFor()
  assert.equal(await detail.getByRole('button', { name: /打印|客户联|预览/ }).count(), 0, 'unexpected order print action')
  assert.equal(await detail.locator('.printable, .lucide-printer').count(), 0)
}

async function inspect(page) {
  assert.equal(await page.getByText(new RegExp(fixture.blocked.join('|'))).count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}

async function scope(page, admin) {
  await goto(page, copy.customers)
  await exact(page, fixture.primaryCustomer).waitFor()
  assert.equal(await exact(page, fixture.otherCustomer).count(), admin ? 1 : 0)
  await exact(page, fixture.primaryCustomer).click()
  await exact(page, copy.customerDetail).waitFor()
  assert.equal(await exact(page, copy.transfer).count(), admin ? 1 : 0)
  await exact(page, copy.customerOrders).click()
  await exact(page, 'YR000086').waitFor()
  await goto(page, copy.messages)
  await page.getByText('YR000086').first().click()
  await exact(page, copy.detail).waitFor()
  await inspectOrder(page)
  await inspect(page)
  assert.equal(await exact(page, copy.shipment).count(), admin ? 1 : 0)
}

async function shipment(page) {
  const form = drawer(page).locator('input')
  await form.nth(0).fill(fixture.carrier)
  await form.nth(1).fill('SF000086')
  await capture(page, 'shipping')
  await exact(page, copy.shipment).click()
  await exact(page, copy.shipDone).waitFor()
  await page.getByText('YR000086').first().click()
  await page.getByText('SF000086').first().waitFor()
  assert.equal(await exact(page, copy.shipment).count(), 0)
  await close(page)
}

async function registration(page) {
  await goto(page, copy.customers)
  await exact(page, copy.addCustomer).click()
  const fields = [fixture.duplicate, '91330106MA0YU0001L', 'archive-duplicate', fixture.contact, '13800001234', fixture.address]
  const form = drawer(page)
  for (const [i, val] of fields.entries()) await form.locator('input').nth(i).fill(val)
  await form.locator('button.primary').click()
  await form.locator('[role=alert]').filter({ hasText: fixture.taken }).waitFor()
  assert.equal(await form.locator('input').first().inputValue(), fields[0])
  await form.locator('input').nth(0).fill(fixture.newName)
  await form.locator('input').nth(1).fill('91330108MA0YU0005X')
  await form.locator('button.primary').click()
  await exact(page, copy.saved).waitFor()
  await page.locator('tr').filter({ hasText: fixture.newName }).getByText(fixture.owner).waitFor()
  await exact(page, fixture.newName).click()
  await form.locator('select').selectOption({ label: fixture.employee })
  await form.locator('button.primary').click()
  await exact(page, copy.transferred).waitFor()
  await page.locator('tr').filter({ hasText: fixture.newName }).getByText(fixture.employee).waitFor()
  await capture(page, 'customers')
}

// This buyer fixture lives outside the shipped management application.
async function buyerOrder() {
  const endpoint = api + '/api/v1/mini/'
  const auth = await fetch(endpoint + 'sessions', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: password.buyer }) })
  assert.ok(auth.ok)
  const { token } = await auth.json()
  const headers = { Authorization: 'Bearer ' + token }
  const customer = await fetch(endpoint + 'customer', { headers }).then(r => r.json())
  const [product] = await fetch(endpoint + 'products', { headers }).then(r => r.json())
  const response = await fetch(endpoint + 'orders', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ customerVersion: customer.version,
      items: [{ skuId: product.id, quantity: 1, expectedPriceFen: product.priceFen }] }),
  })
  assert.ok(response.ok)
  return response.json()
}

async function inbox(page, id) {
  const alert = page.locator('.message').filter({ hasText: id })
  await alert.waitFor()
  assert.equal(await alert.count(), 1)
  await alert.click()
  await drawer(page).getByText(fixture.unpaid).waitFor()
  await inspectOrder(page)
  assert.equal(await exact(page, copy.shipment).count(), 0)
  await close(page)
}

async function loginFailure(browser) {
  const page = await startPage(browser)
  try {
    const session = staffAPI + 'sessions'
    await page.route(session, route => route.abort())
    await page.locator('input').first().fill('admin')
    await page.locator('input').last().fill(randomUUID())
    await page.locator('.primary').click()
    await page.getByRole('alert').waitFor()
    assert.equal(Boolean(await page.locator('input').last().inputValue()), false)
    assert.equal(await page.locator('nav').count(),0)
    await inspect(page)
  } finally { await page.close() }
}

async function verifyInputs(page) {
  await goto(page,copy.customers)
  await exact(page,copy.addCustomer).click()
  const form = drawer(page)
  const type = form.locator('select').nth(1)
  assert.equal(await form.locator('select').first().isDisabled(), true)
  assert.equal(await form.locator('input').count(), 6)
  await type.selectOption({label:copy.kinds.SOLE_TRADER})
  const operator = form.getByLabel(copy.operatorName)
  await operator.fill('Test')
  assert.equal(await form.locator('input').count(),7)
  await type.selectOption({label:copy.kinds.COMPANY})
  assert.equal(await form.getByLabel(copy.operatorName).count(),0)
  await type.selectOption({label:copy.kinds.SOLE_TRADER})
  assert.equal(Boolean(await operator.inputValue()),false)
  await form.locator('button.primary').click()
  assert.ok(await form.locator('input:invalid').count() > 0)
  await page.keyboard.press('Escape')
  await form.waitFor({state:'detached'})
}

async function expire(page) {
  const path = staffAPI + 'orders'
  await page.route(path, route => route.fulfill({
    status:401, json:{code:'UNAUTHORIZED'}, headers:{'Access-Control-Allow-Origin':web},
  }))
  await page.getByRole('button',{name:copy.refresh}).click()
  await exact(page,copy.welcome).waitFor()
  await page.getByRole('alert').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 0)
}

async function offline(page) {
  const path = staffAPI + 'messages'
  await page.route(path,route => route.abort())
  try {
    await page.getByRole('alert').waitFor()
    await exact(page,copy.addCustomer).click()
    assert.ok(await drawer(page).locator('button.primary').isDisabled())
    await close(page)
  } finally { await page.unroute(path) }
  await page.getByRole('button',{name:copy.refresh}).click()
  await page.getByRole('alert').waitFor({state:'detached'})
}

let browser
try {
  await available(ports.api, loopback)
  mkdirSync(tmp, { recursive: true })
  execFileSync(go, ['build', '-o', testBinary, './cmd/cafe'], {
    cwd: paths.server, env: { ...process.env, GOCACHE: paths.server + '.local/build' },
  })
  start(paths.server, testBinary, [], {
    CAFE_PORT: String(ports.api), CAFE_STATE: '', CAFE_ADMIN_PASSWORD: password.admin,
    CAFE_SALES_PASSWORD: password.sales, CAFE_ORDER_PASSWORD: password.orders, CAFE_BUYER_CODE: password.buyer,
  })
  start(paths.web, './node_modules/.bin/vite', ['--host', webHost], { VITE_API_BASE_URL: api })
  await Promise.all([waitFor(api + '/healthz'), waitFor(web)])
  browser = await chromium.launch({ channel: 'chrome' })
  await step('WEB-UI01','login offline clears password and stays signed out',()=>loginFailure(browser))
  let admin, sales
  await step('WEB-UI02','brand and role landing pages', async () => {
    sales = await signIn(browser,'sales')
    admin = await signIn(browser,'admin')
    for (const page of [admin, sales]) {
      await exact(page, identity.caption).waitFor()
      assert.equal(await exact(page, identity.name).count(), 1)
      assert.equal(await exact(page, identity.company).count(), 1)
    }
    assert.equal(await admin.locator('meter').count(), 2)
    assert.equal(await sales.locator('meter').count(), 1)
    assert.equal(await sales.getByLabel(copy.sales).count(), 0)
  })
  await step('WEB-UI03','owner picker and paid totals', async () => {
    assert.ok((await admin.locator('.amount strong').innerText()).includes('3000.00'))
    await admin.getByLabel(copy.sales).selectOption({ label: copy.me })
    assert.equal(await exact(admin,'YR000086').count(),0)
    assert.ok((await admin.locator('.amount strong').innerText()).includes('1320.00'))
    await admin.getByLabel(copy.sales).selectOption({ label: copy.team })
  })
  await step('WEB-UI04','metric navigation, status, empty state, search, reset and keyboard',async () => {
    await admin.locator('.metrics button').filter({hasText:fixture.unpaid}).click()
    await exact(admin,copy.noOrders).waitFor()
    await admin.getByLabel(copy.progress).selectOption({label:fixture.toShip})
    assert.equal(await admin.locator('tbody tr').count(),2)
    await admin.getByRole('searchbox').fill('yr000086')
    assert.equal(await admin.locator('tbody tr').count(),1)
    await admin.getByRole('button',{name:'YR000086'}).press('Enter')
    await drawer(admin).getByText(fixture.toShip).waitFor()
    await inspectOrder(admin)
    await admin.keyboard.press('Escape')
    await exact(admin,copy.reset).click()
    assert.equal(await admin.locator('tbody tr').count(),3)
    await goto(admin,copy.home)
    await exact(admin,copy.seeMore).click()
    assert.equal(await admin.locator('tbody tr').count(),3)
  })
  await step('WEB-UI05','employee form fields, owner lock, required validation and escape',()=>verifyInputs(sales))
  await step('WEB-UI06','employee scope and forbidden actions',async () => {
    await scope(sales,false)
    await close(sales)
  })
  await step('WEB-UI07','owner scope and message detail',()=>scope(admin,true))
  await step('WEB-UI08','shipment required, trim and duplicate guard',async () => {
    const fields = drawer(admin).locator('input')
    await fields.nth(0).fill(' ')
    await fields.nth(1).fill(' ')
    await exact(admin,copy.shipment).click()
    await drawer(admin).getByRole('alert').waitFor()
    await shipment(admin)
  })
  await step('WEB-UI09','duplicate license, instant registration and transfer',()=>registration(admin))
  await step('WEB-UI10','directory search, masking and reset',async () => {
    await admin.getByRole('searchbox').fill(fixture.query)
    assert.equal(await admin.locator('tbody tr').count(),1)
    await exact(admin,fixture.newName).click()
    assert.ok(!new RegExp(['13800001234',fixture.address,'91330108MA0YU0005X'].join('|')).test(await admin.locator('body').innerText()))
    assert.ok(await drawer(admin).locator('button.primary').isDisabled())
    await close(admin)
    await admin.getByRole('searchbox').fill('no-customer')
    await exact(admin,copy.noCustomers).waitFor()
    await exact(admin,copy.reset).click()
  })
  await step('WEB-UI11','network loss locks writes and refresh recovers',()=>offline(admin))
  await step('WEB-UI12','new buyer order notifies each role once, unpaid blocked',async () => {
    await goto(admin,copy.messages)
    await goto(sales,copy.messages)
    const order = await buyerOrder()
    await Promise.all([inbox(sales,order.id),inbox(admin,order.id)])
  })
  await step('WEB-UI13','transferred owner, narrow layout, no browser persistence',async () => {
    await goto(sales,copy.customers)
    await exact(sales,fixture.newName).waitFor()
    await sales.setViewportSize({width:390,height:844})
    await inspect(sales)
    for(const page of [admin,sales]) {
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0)
      assert.equal(page.url(), web+'/')
    }
  })
  await step('WEB-UI14','401 clears authenticated page',()=>expire(sales))
  await step('WEB-UI15','explicit logout revokes session and clears store',async () => {
    const revoked = admin.waitForResponse(r => r.url()===api+'/api/v1/common/sessions/current' && r.request().method()==='DELETE')
    await admin.getByRole('button',{name:copy.logout}).click()
    await exact(admin,copy.welcome).waitFor()
    assert.equal(await exact(admin,fixture.newName).count(),0)
    assert.ok((await revoked).ok())
  })
  await step('WEB-UI16','back-forward cache lifecycle drops credentials',async () => {
    const page = await signIn(browser,'sales')
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
    await exact(page,copy.welcome).waitFor()
    assert.equal(await page.locator('nav').count(),0)
  })
  await step('WEB-UI17','staff registers sole trader, body omits owner override and payment data',async () => {
    const page = await signIn(browser,'sales')
    await goto(page,copy.customers)
    await exact(page,copy.addCustomer).click()
    const form = drawer(page)
    await form.locator('select').nth(1).selectOption({label:copy.kinds.SOLE_TRADER})
    for(const [key,value] of Object.entries(fixture.soleTrader)) {
      await form.getByLabel(copy[key],{exact:true}).fill(value)
    }
    const request = page.waitForRequest(req => req.url()===staffAPI+'customers' && req.method()==='POST')
    await form.locator('button.primary').click()
    assert.deepEqual(Object.keys((await request).postDataJSON()).sort(),[...Object.keys(fixture.soleTrader),'type'].sort())
    await page.locator('tr').filter({hasText:fixture.soleTrader.name}).getByText(fixture.employee).waitFor()
    await exact(page,fixture.soleTrader.name).click()
    const body = await page.locator('body').innerText()
    for(const field of ['contact','address','phone','licenseRef','creditCode','operatorName']) assert.ok(!body.includes(fixture.soleTrader[field]))
    await close(page)
    await page.close()
  })
  await step('WEB-UI18','empty messages, orders and paid balance, then restore live data',async () => {
    const page = await signIn(browser,'sales')
    const paths = ['messages','orders'].map(name=>staffAPI+name)
    for(const path of paths) await page.route(path,route=>route.fulfill({json:[],headers:{'Access-Control-Allow-Origin':web}}))
    await page.getByRole('button',{name:copy.refresh}).click()
    await exact(page,copy.noPaid).waitFor()
    await exact(page,copy.noOrders).waitFor()
    await goto(page,copy.messages)
    await exact(page,copy.noMessages).waitFor()
    for (const path of paths) await page.unroute(path)
    await page.getByRole('button',{name:copy.refresh}).click()
    await page.locator('.message').first().waitFor()
    await page.close()
  })
  await step('WEB-UI19','failed revocation safely warns with a signed-out shell',async () => {
    const page = await signIn(browser,'sales')
    await page.route(api+'/api/v1/common/sessions/current',route=>route.abort())
    await page.getByRole('button',{name:copy.logout}).click()
    await exact(page,copy.logoutLocalOnly).waitFor()
    assert.equal(await page.locator('nav').count(),0)
    await page.close()
  })
  await step('WEB-UI20','request metadata only, no browser cache, cookies or referrer',async () => {
    for (const page of [admin,sales]) {
      const audit=await page.evaluate(()=>window.accessAudit)
      assert.ok(audit.reads>4)
      assert.equal(audit.invalidPolicies,0)
      assert.equal(audit.unsafeRequests,0)
    }
  })
  let owner, rep
  await step('WEB-UI21','real chart, selected date range and message state',async()=>{
    owner=await signIn(browser,'admin')
    rep=await signIn(browser,'sales')
    assert.equal(await owner.locator('.chart-dot').count(),7)
    await exact(owner,copy.fortnight).click()
    assert.equal(await owner.locator('.chart-dot').count(),14)
    await owner.locator('.chart-dot').last().focus()
    await owner.locator('.plot-tip').waitFor()
    await goto(owner,copy.messages)
    const first=owner.locator('.message').first()
    await first.click()
    await drawer(owner).waitFor()
    await drawer(owner).getByText(copy.paidAmount).waitFor()
    await close(owner)
    await owner.locator('.message.read').first().waitFor()
  })
  await step('WEB-UI22','sales read-only beans, owner visibility and guarded stock ledger',async()=>{
    for(const page of [owner,rep]){
      await goto(page,copy.catalog)
      await page.locator('.bean-card').first().waitFor()
      assert.equal(await page.locator('.bean-card').count(),4)
    }
    assert.equal(await exact(rep,copy.stockAdjustment).count(),0)
    assert.equal(await exact(rep,copy.newBean).count(),0)
    assert.equal(await exact(rep,copy.manageCategories).count(),0)
    assert.equal(await exact(rep,copy.editSpec).count(),0)
    assert.equal(await exact(rep,copy.staffTeam).count(),0)
    const card=owner.locator('.bean-card').filter({hasText:'黄波旁'})
    await card.getByText(copy.unlist,{exact:true}).click()
    await card.getByText(copy.publish,{exact:true}).click()
    await card.getByText(copy.unlist,{exact:true}).waitFor()
    await capture(owner,'beans')
    await card.getByText(copy.stockAdjustment,{exact:true}).click()
    const d=drawer(owner)
    for(const num of ['3','1']){
      await d.getByLabel(copy.qty).fill(num)
      await d.getByLabel(copy.reason).fill('batch-'+num)
      await d.getByText(copy.applyStock,{exact:true}).click()
      await d.getByText('batch-'+num).waitFor()
    }
    await capture(owner,'stock')
    await close(owner)
    await card.getByText('66',{exact:true}).waitFor()
    await rep.setViewportSize({width:390,height:844})
    await inspect(rep)
  })
  await step('WEB-UI23','period report with role scope, downloads and member drill-down', async()=>{
    for(const page of [owner,rep]){
      await goto(page,copy.reports)
      await page.locator('.reports tbody tr').first().waitFor()
      assert.equal(await page.locator('.reports tbody tr').count(),page===owner?2:1)
      await inspect(page)
    }
    const download=owner.waitForEvent('download')
    await owner.getByRole('button',{name:copy.downloadSales}).click()
    const csv=await download
    assert.ok(csv.suggestedFilename().endsWith('.csv'))
    assert.ok(readFileSync(await csv.path(),'utf8').includes('netFen'))
    await capture(owner,'reports')
    await goto(owner,copy.staffTeam)
    await owner.locator('.team-members tr').filter({hasText:fixture.employee}).getByText(copy.viewClients).click()
    await exact(owner,fixture.primaryCustomer).waitFor()
    assert.equal(await exact(owner,fixture.otherCustomer).count(),0)
    await goto(owner,copy.staffTeam)
    await exact(owner,copy.inviteEmployee).click()
    await drawer(owner).getByLabel(copy.employeeName).fill('新员工')
    await drawer(owner).getByLabel(copy.employeePhone).fill('13800009993')
    await drawer(owner).getByText(copy.sendInvite).click()
    await owner.locator('.team-members tr').filter({hasText:'新员工'}).waitFor()
  })
  await step('WEB-UI24','license upload, OCR, scoped buyer invitation and order details without printing',async()=>{
    await goto(owner,copy.customers)
    await exact(owner,copy.addCustomer).click()
    const file=owner.waitForEvent('filechooser')
    await exact(owner,copy.uploadLicense).click()
    await (await file).setFiles({name:'archive.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC','base64')})
    await drawer(owner).getByText(copy.ocrReview).waitFor()
    assert.equal(await drawer(owner).getByLabel(copy.creditCode).inputValue(),'91330106MA0YU0003T')
    await close(owner)
    await exact(owner,fixture.primaryCustomer).click()
    await exact(owner,copy.inviteBuyer).click()
    await drawer(owner).getByLabel(copy.buyerPhone).fill('13800009883')
    await exact(owner,copy.generateInvite).click()
    await exact(owner,copy.inviteGenerated).waitFor()
    await close(owner)
    await goto(owner,copy.orders)
    await exact(owner,'YR000086').click()
    await drawer(owner).getByText(copy.paidAmount).waitFor()
    await inspectOrder(owner)
    await close(owner)
  })
  await step('WEB-UI25','create draft with mandatory first specification, add another and publish',async()=>{
    await goto(owner,copy.catalog)
    await exact(owner,copy.newBean).click()
    const d=drawer(owner)
    const file=owner.waitForEvent('filechooser')
    await exact(owner,copy.uploadBean).click()
    await (await file).setFiles(root+'apps/mini/src/static/mist.png')
    await exact(owner,copy.uploaded).waitFor()
    await d.getByLabel(copy.beanName,{exact:true}).fill('雨林')
    for (const [name,value] of [[copy.origin,'云南'],[copy.roast,'中烘'],[copy.flavor,'坚果']]) {
      await d.getByLabel(name,{exact:true}).fill(value)
    }
    await d.getByLabel(copy.specName,{exact:true}).fill('小袋')
    await d.getByLabel(copy.skuPrice,{exact:true}).fill('29.90')
    await exact(owner,copy.saveDraft).click()
    const card=owner.locator('.bean-card').filter({hasText:'雨林'})
    await card.getByText(copy.addSpec,{exact:true}).click()
    await d.getByLabel(copy.specName,{exact:true}).fill('标准装')
    await d.getByText(copy.specOptions,{exact:true}).click()
    await d.getByLabel(copy.skuCode).fill('new-bean')
    await d.getByLabel(copy.weightGrams).fill('250')
    await d.getByLabel(copy.skuPrice).fill('59.05')
    await exact(owner,copy.saveSpec).click()
    await card.getByText('¥59.05').waitFor()
    await card.getByText(copy.publish,{exact:true}).click()
    await card.getByText(copy.unlist,{exact:true}).waitFor()
    await rep.close()
    await owner.close()
  })
  await step('WEB-UI31','category templates, arbitrary attributes, tags and multiple stocks',async()=>{
    const page=await signIn(browser,'admin')
    await goto(page,copy.catalog)
    const d=drawer(page)
    await exact(page,copy.manageCategories).click()
    await exact(d,copy.newCategory).click()
    await d.getByLabel(copy.categoryName).fill('手冲器具')
    await d.getByLabel(copy.categoryDescription).fill('滤杯与分享壶')
    await d.getByLabel(copy.categoryTemplate).fill('材质、容量')
    await d.getByLabel(copy.categoryTags).fill('实用、送礼')
    await exact(d,copy.save).click()
    await exact(d,'手冲器具').waitFor()
    await exact(d,copy.newCategory).click()
    await d.getByLabel(copy.categoryName).fill('临时器具')
    await exact(d,copy.save).click()
    const unused=d.locator('.category-row').filter({hasText:'临时器具'})
    await exact(unused,copy.edit).click()
    await d.getByLabel(copy.categoryName).fill('独立器具')
    await exact(d,copy.save).click()
    const renamed=d.locator('.category-row').filter({hasText:'独立器具'})
    await renamed.getByRole('button',{name:copy.categoryDelete}).click()
    await renamed.locator('.category-confirm .primary').click()
    await renamed.waitFor({state:'detached'})
    await close(page)
    await exact(page,copy.newBean).click()
    await d.getByLabel(copy.beanName).fill('流光滤杯')
    await d.getByLabel(copy.category,{exact:true}).selectOption({label:'手冲器具'})
    await d.getByLabel(copy.productDescription).fill('双层陶瓷杯身')
    await d.getByLabel('材质',{exact:true}).fill('陶瓷')
    await exact(d,copy.addAttribute).click()
    await d.getByLabel(copy.attributeName,{exact:true}).last().fill('釉色')
    await d.getByLabel('釉色',{exact:true}).fill('青白')
    await exact(d,'送礼').click()
    await d.getByLabel(copy.productTags,{exact:true}).fill('送礼、新品')
    await capture(page,'general-product-draft')
    await exact(d,copy.saveDraft).click()
    assert.ok(await d.getByLabel(copy.specName,{exact:true}).evaluate(input=>input.validity.valueMissing))
    await d.getByLabel(copy.specName,{exact:true}).fill('单只装')
    await d.getByLabel(copy.skuPrice,{exact:true}).fill('79')
    const created=page.waitForResponse(r=>r.url()===staffAPI+'catalog' && r.request().method()==='POST')
    await exact(d,copy.saveDraft).click()
    const result=await (await created).json()
    assert.equal(result.skus.length,1)
    assert.equal(result.skus[0].unlimited,true)
    const card=page.locator('.bean-card').filter({hasText:'流光滤杯'})
    await card.getByText('双层陶瓷杯身').waitFor()
    for(const v of ['陶瓷','青白','送礼','新品','单只装'])await card.getByText(v).first().waitFor()
    assert.equal(await card.getByText(copy.stockAdjustment).count(),0)
    assert.ok(!(await card.locator('.sku').innerText()).includes(copy.stock))
    await card.getByText(copy.addSpec,{exact:true}).click()
    await d.getByLabel(copy.specName,{exact:true}).fill('双只装')
    await d.getByLabel(copy.skuPrice,{exact:true}).fill('139.99')
    await d.getByLabel(copy.specStock).fill('0')
    await exact(d,copy.saveSpec).click()
    const pair=card.locator('.sku').filter({hasText:'双只装'})
    await exact(pair,copy.soldOut).waitFor()
    await exact(pair,copy.editSpec).click()
    await d.getByLabel(copy.specStock).fill('7')
    await exact(d,copy.saveSpec).click()
    await exact(pair,'7').waitFor()
    await exact(card,copy.publish).click()
    await exact(card,copy.unlist).waitFor()
    await page.getByLabel(copy.categoryFilter).selectOption({label:'手冲器具'})
    assert.equal(await page.locator('.bean-card').count(),1)
    await page.getByLabel(copy.beanSearch).fill('青白')
    await card.waitFor()
    await capture(page,'general-catalog')
    await exact(card,copy.editBean).click()
    assert.equal(await d.getByLabel('釉色',{exact:true}).inputValue(),'青白')
    await page.setViewportSize({width:390,height:844})
    await inspect(page)
    await close(page)
    await exact(page,copy.manageCategories).click()
    await d.locator('.category-row').filter({hasText:'手冲器具'}).getByRole('button',{name:copy.categoryDelete}).click()
    await exact(d,copy.categoryInUse).waitFor()
    assert.equal(await d.locator('.category-confirm .primary').count(),0)
    await close(page)
    await page.close()
  })
  await step('WEB-UI32','owner edits options per field, saves multiple mode and reopens the category',async()=>{
    const page=await signIn(browser,'admin')
    await goto(page,copy.catalog)
    const d=drawer(page)
    await exact(page,copy.manageCategories).click()
    const edit=()=>d.locator('.category-row').filter({hasText:'手冲器具'}).getByText(copy.edit,{exact:true}).click()
    await edit()
    const material=d.getByLabel('材质'+copy.choiceSettings,{exact:true})
    const capacity=d.getByLabel('容量'+copy.choiceSettings,{exact:true})
    const mode=d.getByLabel('容量'+copy.multipleChoices,{exact:true})
    await material.fill('陶瓷\n陶瓷')
    await exact(d,copy.save).click()
    await exact(d,copy.invalidChoices).waitFor()
    await material.fill('陶瓷\n金属')
    await capacity.fill('单人\n双人')
    await mode.check()
    const saved=page.waitForResponse(r=>r.url().startsWith(staffAPI+'categories/')&&r.request().method()==='PUT')
    await exact(d,copy.save).click()
    const result=await (await saved).json()
    assert.deepEqual(result.attributeOptions.map(g=>g.values),[['陶瓷','金属'],['单人','双人']])
    assert.equal(result.attributeOptions[1].multiple,true)
    await exact(d,copy.categorySaved).waitFor()
    await close(page)
    await exact(page,copy.manageCategories).click()
    await edit()
    assert.equal(await mode.isChecked(),true)
    assert.equal(await capacity.inputValue(),'单人\n双人')
    await capture(page,'attribute-settings')
    await close(page)
    await page.close()
  })
  await step('WEB-UI33','coffee chips preserve manual values, avoid stale cross-category choices and restore drafts',async()=>{
    const page=await signIn(browser,'admin')
    await goto(page,copy.catalog)
    const d=drawer(page)
    await exact(page,copy.newBean).click()
    const fill=name=>d.getByLabel(name,{exact:true})
    const choices=d.locator('.attribute-choices')
    const pick=text=>choices.getByRole('button',{name:text,exact:true}).click()
    await fill(copy.beanName).fill('清晨特调')
    await fill(copy.specName).fill('试饮装')
    await fill(copy.skuPrice).fill('18')
    assert.equal(await fill(copy.roast).inputValue(),'')
    await pick('中烘')
    await pick('深烘')
    assert.equal(await fill(copy.roast).inputValue(),'深烘')
    await pick('深烘')
    assert.equal(await fill(copy.roast).inputValue(),'')
    await pick('中烘')
    await fill(copy.flavor).fill('自选风味')
    await pick('草莓')
    await pick('茉莉')
    await pick('草莓')
    assert.equal(await fill(copy.flavor).inputValue(),'自选风味、茉莉')
    await fill(copy.productTags).fill('早春')
    await fill(copy.category).selectOption({label:'手冲器具'})
    assert.equal(await fill(copy.productTags).inputValue(),'')
    assert.equal(await fill(copy.roast).count(),0)
    await pick('金属')
    await pick('单人')
    await pick('双人')
    assert.equal(await fill('容量').inputValue(),'单人、双人')
    await fill(copy.category).selectOption('coffee')
    assert.equal(await fill(copy.productTags).inputValue(),'早春')
    assert.equal(await fill(copy.roast).inputValue(),'中烘')
    assert.equal(await fill(copy.flavor).inputValue(),'自选风味、茉莉')
    assert.equal(await fill('容量').count(),0)
    await fill(copy.flavor).scrollIntoViewIfNeeded()
    await capture(page,'coffee-choices')
    const saved=page.waitForResponse(r=>r.url()===staffAPI+'catalog'&&r.request().method()==='POST')
    await exact(d,copy.saveDraft).click()
    const {bean}=await (await saved).json()
    assert.deepEqual(bean.attributes.map(a=>a.value),['中烘','自选风味、茉莉'])
    assert.equal(bean.roast,'中烘')
    assert.equal(bean.flavor,'自选风味、茉莉')
    const card=page.locator('.bean-card').filter({hasText:'清晨特调'})
    await exact(card,copy.editBean).click()
    assert.equal(await fill(copy.flavor).inputValue(),'自选风味、茉莉')
    assert.equal(await choices.getByRole('button',{name:'茉莉'}).getAttribute('aria-pressed'),'true')
    await close(page)
    await page.close()
  })
  await step('WEB-UI34','sales and owner filter configured and actual values, OR within fields and AND across fields',async()=>{
    for(const role of ['admin','sales']){
      const page=await signIn(browser,role)
      await goto(page,copy.catalog)
      const category=page.getByLabel(copy.categoryFilter)
      const panel=page.locator('.attribute-filters')
      const options=name=>panel.locator('.filter-options').filter({has:page.getByText(name,{exact:true})})
      const click=(name,value)=>options(name).getByRole('button',{name:value,exact:true}).click()
      const cards=page.locator('.bean-card')
      await page.locator('.bean-card').first().waitFor()
      await category.selectOption('coffee')
      await click(copy.roast,'中烘')
      await cards.filter({hasText:'烤杏仁'}).waitFor()
      await click(copy.roast,'中浅烘')
      await cards.filter({hasText:'草莓'}).waitFor()
      await click(copy.flavor,'烤杏仁')
      assert.equal(await cards.count(),1)
      await click(copy.flavor,'草莓')
      assert.equal(await cards.count(),2)
      await page.getByLabel(copy.beanSearch).fill('茉莉')
      assert.equal(await cards.count(),1)
      await page.getByLabel(copy.beanSearch).fill('')
      if(role==='admin')await capture(page,'attribute-filters')
      await category.selectOption({label:'手冲器具'})
      assert.equal(await panel.locator('[aria-pressed=true]').count(),0)
      await click('釉色','青白')
      assert.equal(await cards.count(),1)
      await click('材质','金属')
      await exact(page,copy.noBeans).waitFor()
      await exact(panel,copy.clearFilters).click()
      assert.equal(await panel.count(),0)
      assert.equal(await category.inputValue(),'')
      assert.ok(await cards.count()>1)
      await category.selectOption('coffee')
      await page.setViewportSize({width:390,height:844})
      await inspect(page)
      if(role==='sales')await capture(page,'attribute-filters-mobile')
      await page.close()
    }
  })
  await step('WEB-UI35','knowledge folders and rich article round trip',async()=>{
    const page=await signIn(browser,'admin')
    await goto(page,'知识库')
    await createDocs(page,capture)
    await page.close()
  })
  await step('WEB-UI36','sales full-text search and read-only article',async()=>{
    const page=await signIn(browser,'sales')
    await goto(page,'知识库')
    await findDocs(page,capture,inspect)
    await page.close()
  })
  await step('WEB-UI26','owner and sales retain order navigation without delivery settings',async()=>{
    for(const role of ['admin','sales']){
      const page=await signIn(browser,role)
      assert.equal(await exact(page,deliverySettingsLabel).count(),0)
      assert.equal(await page.locator('nav button').count(),role==='admin'?8:7)
      await goto(page,copy.orders)
      await page.getByRole('heading',{name:copy.orders,exact:true}).waitFor()
      assert.equal(await exact(page,deliverySettingsLabel).count(),0)
      await page.close()
    }
  })
  await step('WEB-UI27','admin invites a dispatcher without making them a sales owner',async()=>{
    const page=await signIn(browser,'admin')
    await goto(page,copy.staffTeam)
    await exact(page,copy.inviteEmployee).click()
    const dialog=drawer(page)
    const role=dialog.getByLabel(copy.employeeRole)
    assert.equal(await role.inputValue(),'SALES')
    await role.selectOption('ORDER_MANAGER')
    await dialog.getByLabel(copy.employeeName).fill('发货同事')
    await dialog.getByLabel(copy.employeePhone).fill('13800009994')
    const sending=page.waitForRequest(req=>req.method()==='POST' && req.url()===staffAPI+'employees')
    await dialog.getByText(copy.sendInvite).click()
    assert.equal((await sending).postDataJSON().role,'ORDER_MANAGER')
    const row=page.locator('.team-members tbody tr').filter({hasText:'发货同事'})
    await row.getByText(copy.role.ORDER_MANAGER).waitFor()
    assert.equal(await row.locator('button').count(),0)
    await goto(page,copy.customers)
    assert.equal(await page.getByLabel(copy.sales).locator('option').filter({hasText:'发货同事'}).count(),0)
    await page.close()
  })
  let dispatch
  const requests=[]
  const segment = status => dispatch.locator('.dispatch .segments button[data-status="'+status+'"]')
  await step('WEB-UI28','dispatch landing has only orders, status filters and scoped search',async()=>{
    dispatch=await startPage(browser)
    dispatch.on('request',req=>{
      if(req.url().startsWith(api+'/')) requests.push(req.method()+' '+req.url().slice(api.length))
    })
    await dispatch.locator('input').first().fill('orders')
    await dispatch.locator('input').last().fill(password.orders)
    await dispatch.locator('.primary').click()
    await dispatch.locator('.dispatch h1').filter({hasText:copy.dispatch}).waitFor()
    await dispatch.locator('.profile').getByText(copy.role.ORDER_MANAGER).waitFor()
    assert.equal(await segment('TO_SHIP').getAttribute('aria-pressed'),'true')
    assert.equal(await dispatch.locator('nav,aside,select,.metrics,.reports,.stats,.bean-card,.message').count(),0)
    for(const text of [copy.home,copy.customers,copy.messages,copy.staffTeam,copy.addCustomer,copy.catalog,copy.reports,deliverySettingsLabel,copy.downloadSales]) {
      assert.equal(await exact(dispatch,text).count(),0)
    }
    await exact(dispatch,'YR000087').waitFor()
    await dispatch.locator('tbody').getByText(copy.paid,{exact:true}).waitFor()
    assert.ok((await dispatch.locator('tbody .num').innerText()).includes('552.00'))
    assert.ok(!requests.some(path=>path.endsWith('/payment')))
    await capture(dispatch,'orders')
    await segment('').click()
    await exact(dispatch,'YR000086').waitFor()
    assert.equal(await dispatch.locator('tbody tr').count(),4)
    const search=dispatch.getByRole('searchbox')
    await search.fill('yr000086')
    assert.equal(await dispatch.locator('tbody tr').count(),1)
    await exact(dispatch,'YR000086').click()
    await drawer(dispatch).getByText('SF000086').waitFor()
    await inspectOrder(dispatch)
    assert.equal(await exact(dispatch,copy.shipment).count(),0)
    await close(dispatch)
    await search.fill('')
    await segment('UNPAID').click()
    assert.equal(await dispatch.locator('tbody').getByText(copy.paid,{exact:true}).count(),0)
    await dispatch.locator('tbody button.link').first().click()
    await drawer(dispatch).getByText(copy.paidAmount).waitFor()
    assert.equal(await drawer(dispatch).locator('input,form').count(),0)
    await close(dispatch)
    await dispatch.setViewportSize({width:375,height:812})
    await inspect(dispatch)
    await capture(dispatch,'orders-narrow')
    await dispatch.setViewportSize({width:1440,height:950})
  })
  await step('WEB-UI29','shipment rejection refresh, successful dispatch and server parcel visibility',async()=>{
    await segment('TO_SHIP').click()
    await exact(dispatch,'YR000087').click()
    const d=drawer(dispatch)
    await d.getByLabel(copy.carrier).fill(fixture.carrier)
    await d.getByLabel(copy.trackingNo).fill('SF000087')
    await inspectOrder(dispatch)
    await capture(dispatch,'dispatch-detail')
    const path=staffAPI+'orders/YR000087/shipment'
    await dispatch.route(path,r=>r.fulfill({status:409,json:{code:'INVALID_STATUS'},headers:{'Access-Control-Allow-Origin':web}}),{times:1})
    const refreshed=dispatch.waitForResponse(r=>r.url()===staffAPI+'orders')
    await d.getByText(copy.shipment).click()
    await d.getByRole('alert').waitFor()
    await refreshed
    await d.getByText(copy.shipment).click()
    await exact(dispatch,copy.shipDone).waitFor()
    await exact(dispatch,copy.noOrders).waitFor()
    await segment('SHIPPED').click()
    await exact(dispatch,'YR000087').click()
    await d.getByText('SF000087').waitFor()
    assert.equal(await d.locator('input,form').count(),0)
    await close(dispatch)
  })
  await step('WEB-UI30','dispatch request allowlist through refresh and explicit logout',async()=>{
    await dispatch.getByRole('button',{name:copy.refresh}).click()
    const out=dispatch.waitForResponse(r=>r.url()===api+'/api/v1/common/sessions/current')
    await dispatch.getByRole('button',{name:copy.logout}).click()
    assert.ok((await out).ok())
    await exact(dispatch,copy.welcome).waitFor()
    const allowed=[
      'GET /api/v1/staff/login-challenge','POST /api/v1/staff/sessions','GET /api/v1/staff/orders','DELETE /api/v1/common/sessions/current',
      'POST /api/v1/staff/orders/YR000087/shipment',
    ]
    assert.ok(requests.some(path=>path.endsWith('/parcel')))
    assert.ok(requests.some(path=>path.endsWith('/payment')))
    for(const path of requests) assert.ok(allowed.includes(path) || /^GET \/api\/v1\/staff\/orders\/[^/?]+(?:\/(payment|parcel))?$/.test(path),path)
    await inspect(dispatch)
    await dispatch.close()
  })
  assert.deepEqual(errors, [])
  const entries=JSON.parse(readFileSync(new URL('../contracts.json',import.meta.url)))
  const promised=entries.flatMap(c=>c.cases).filter(id=>id.startsWith('WEB-UI'))
  assert.deepEqual(observed,new Set(promised))
  console.log('PASS Web Chrome',observed.size,'cases')
} finally {
  await browser?.close()
  stop()
  if (existsSync(testBinary)) unlinkSync(testBinary)
}
