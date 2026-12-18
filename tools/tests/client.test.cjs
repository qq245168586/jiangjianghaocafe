const { test } = require('node:test')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { at } = require('../local.cjs')
const { randomUUID } = require('node:crypto')
execFileSync(at('node_modules/.bin/tsc'),['--target','ES2022','--module','commonjs','--strict','--resolveJsonModule','--outDir',at('.local/tdd/client'),'packages/client/index.ts'],{stdio:'inherit'})
const { createStaffClient, createMiniClient, ErrorCode, Role, OrderStatus, errorText, statusText } = require('../../.local/tdd/client')
const secret = randomUUID()
const ok = data => ({status:200,data})
const session = token => ok({token,user:{id:'s',role:Role.Sales,name:'staff'}})
test('SDK01 | stale login cannot revive a cleared token', async () => {
 let resolve
 const calls=[]
 const client = createStaffClient(async req => {
   calls.push(req)
   if(req.path.endsWith('/sessions'))return new Promise(done=>{resolve=done})
   return ok([])
 })
 const login=client.staffLogin('sales',secret)
 client.setToken('')
 resolve(session(secret))
 await assert.rejects(login, {code:ErrorCode.Unauthorized})
 await client.staffOrders()
 assert.ok(!calls.at(-1).headers.Authorization)
})
test('SDK02 | revocation clears local state even on transport failure', async () => {
 for (const init of [createMiniClient,createStaffClient]){
  const calls=[]
  const client=init(async req=>{
   calls.push(req)
   if(req.method==='DELETE')throw Error('offline')
   return ok([])
  })
  client.setToken(secret)
  await assert.rejects(client.logout())
  assert.equal(calls[0].path,'/api/v1/common/sessions/current')
  assert.ok(calls[0].headers.Authorization==='Bearer '+secret && !calls[0].body)
  if(client.miniOrders) await client.miniOrders(); else await client.staffOrders()
  assert.ok(!calls[1].headers.Authorization)
 }
})
test('SDK03 | arbitrary server text cannot become an error or a log message',async()=>{
 const api=createStaffClient(async()=>({status:500,data:{code:secret}}))
 await assert.rejects(api.sales(),err=>err.code===ErrorCode.InternalError && !err.message.includes(secret))
})
test('SDK04 | revocation of stale login cannot invalidate a later login',async()=>{
 let first
 const calls=[]
 const api=createStaffClient(async req=>{
  calls.push(req)
  if (req.body?.account==='earlier') return new Promise(resolve=>{first=resolve})
  return req.method==='POST' ? session(secret) : ok([])
 })
 const pending=api.staffLogin('earlier',randomUUID())
 await api.staffLogin('later',randomUUID())
 first(session(randomUUID()))
 await assert.rejects(pending,{code:ErrorCode.Unauthorized})
 await api.messages()
 assert.ok(calls.at(-1).headers.Authorization==='Bearer '+secret)
})
test('SDK05 | resource dictionary covers all codes and order states',()=>{
 const copy=require('../../packages/client/zh-CN.json')
 for (const code of Object.values(OrderStatus)) assert.ok(statusText(code) && statusText(code)!==copy.unknownStatus)
 for (const code of Object.values(ErrorCode)) assert.ok(copy.errors[code])
 assert.ok(errorText(null))
})
test('SDK06 | revoke only the obsolete token on a late server login response', async()=>{
 const requests=[]
 let first
 const old=randomUUID()
 const api=createStaffClient(async req=>{
   requests.push(req)
   if(req.body?.account==='old')return new Promise(ready=>{first=ready})
   return req.method==='POST'?session(secret):ok([])
 })
 const pending=api.staffLogin('old',randomUUID())
 await api.staffLogin('fresh',randomUUID())
 first(session(old))
 await assert.rejects(pending,{code:ErrorCode.Unauthorized})
 const earlier=requests.filter(r=>r.method==='DELETE')
 assert.equal(earlier.length,1)
 assert.ok(earlier[0].headers.Authorization==='Bearer '+old)
 await api.messages()
 assert.ok(requests.at(-1).headers.Authorization==='Bearer '+secret)
})
test('SDK07 | admin commands use typed routes, scoped resource IDs and idempotency', async () => {
 const calls=[]
 const api=createStaffClient(async req=>{ calls.push(req);return ok({}) })
 api.setToken(secret)
 const query={from:'2026-01-01',to:'2026-12-31',salesId:'a&to=1999-01-01'}
 const input={quantityDelta:2,reason:'recount',version:4}
 const key=randomUUID()
 await api.reports(query)
 await api.adjustStock('sku/a',input,key)
 await api.markRead('customer?#1')
 await api.staffPayment('order/a')
 await api.printCopy('order/a')
 await api.editSku('catalog/a','sku/a',{})
 await api.upload({})
 await api.ocr('asset/a')
 assert.deepEqual(calls.map(c=>c.method+' '+c.path),[
  'GET /api/v1/staff/reports/sales?from=2026-01-01&to=2026-12-31&salesId=a%26to%3D1999-01-01',
  'POST /api/v1/staff/skus/sku%2Fa/movements',
  'PUT /api/v1/staff/messages/customer%3F%231/read',
  'GET /api/v1/staff/orders/order%2Fa/payment',
  'GET /api/v1/web/orders/order%2Fa/print',
  'PUT /api/v1/staff/catalog/catalog%2Fa/skus/sku%2Fa',
  'POST /api/v1/common/files',
  'POST /api/v1/common/files/asset%2Fa/ocr',
 ])
 assert.deepEqual(calls[1].body,input)
 assert.equal(calls[1].headers['Idempotency-Key'],key)
 assert(!calls[2].body)
 assert(calls.every(req=>req.headers.Authorization==='Bearer '+secret))
 assert.throws(()=>api.editSku('catalog','..',{}),{code:ErrorCode.InvalidInput})
 const customer=createMiniClient(async()=>ok([]))
 for(const k of ['catalog','markRead','employees','staffPayment','publish','adjustStock'])assert.equal(k in customer,false)
})
test('SDK08 | inventory revisions come from the same HTTP response as movement rows', async () => {
 const rows=[{reason:'RESERVE'},{reason:'EXPIRE'}]
 let current='1'
 const api=createStaffClient(async()=>({...ok(rows),headers:{get:key=>key==='X-Stock-Version'?current:null}}))
 assert.deepEqual(await api.stockLedger('item'),{version:1,movements:rows})
 assert.deepEqual(await api.movements('item'),rows)
 for (current of [null,'','-1','0','1.2','0x10','1e2','1,2','9007199254740992']){
  await assert.rejects(api.stockLedger('item'),{code:ErrorCode.InvalidStatus})
 }
 const incompatible=createStaffClient(async()=>ok(rows))
 await assert.rejects(incompatible.stockLedger('item'),{code:ErrorCode.InvalidStatus})
})
