const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { relay } = require('../showcase/linked.cjs')

const prefix = '/api/v1/mini/'
const sample = 'e'.repeat(32)
const remoteToken = 'remote-only'
const json = { 'Content-Type': 'application/json' }
const login = code => ({ method:'POST', headers: json, body:JSON.stringify({code}) })

async function setup(t, role = 'BUYER') {
  const calls = []
  const app = relay(sample, async () => ({token:remoteToken,user:{id:'demo', role}}), async (url,options) => {
    calls.push({url, ...options})
    return new Response('[]', { headers:json })
  })
  t.after(() => {app.close(); app.closeAllConnections()})
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  return {calls, run:(path,opts) => fetch('http://127.0.0.1:'+app.address().port+path,opts)}
}
test('only public product data and exact image routes may pass without a buyer',async t=>{
  const {run,calls}=await setup(t)
  for (const path of ['/admin/', '/api/v1/staff/orders',prefix+'customer',prefix+'orders','/media/products/a.png?url=1','/media/products/a%2fb.png']) {
    assert.ok((await run(path)).status>=400)
  }
  assert.ok((await run(prefix+'sessions', login('invalid'))).status>=400)
  assert.ok((await run(prefix+'sessions', {...login(sample),headers:{...json,Origin:'https://untrusted.example'}})).status>=400)
  assert.equal(calls.length,0)
  for(const path of [prefix+'products','/media/products/kenya.png']) {
    assert.ok((await run(path,{headers:{Authorization:'Bearer untrusted'}})).ok)
    assert.equal(calls.at(-1).url,'http://127.0.0.1:8000'+path)
    assert.equal(new Headers(calls.at(-1).headers).get('Authorization'),null)
  }
})
test('maps only buyer sessions and keeps server credentials away from the simulator',async t=>{
  const {run,calls}=await setup(t)
  const loginResult = await (await run(prefix+'sessions',login(sample))).json()
  assert.equal(loginResult.user.role,'BUYER')
  assert.ok(loginResult.token && !JSON.stringify(loginResult).includes(remoteToken))
  const headers={...json,Authorization:'Bearer '+loginResult.token,'Idempotency-Key':'sample-order'}
  assert.ok((await run(prefix+'orders/JJH0001',{headers})).ok)
  assert.ok((await run(prefix+'orders',{method:'POST',headers,body:'{}'})).ok)
  assert.equal(new Headers(calls[1].headers).get('Authorization'),'Bearer '+remoteToken)
  assert.equal(new Headers(calls[1].headers).get('Idempotency-Key'),'sample-order')
  assert.ok(!(await run('/api/v1/staff/orders',{headers})).ok)
  const other=await setup(t,'ADMIN')
  assert.ok(!(await other.run(prefix+'sessions',login(sample))).ok)
})
