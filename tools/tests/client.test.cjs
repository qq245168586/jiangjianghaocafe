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
