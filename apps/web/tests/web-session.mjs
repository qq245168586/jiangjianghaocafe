// No external server, browser profile, stored keys or real credentials.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const built=await build({
  absWorkingDir:root,bundle:true,platform:'node',write:false,format:'esm',logLevel:'error',
  alias:{'@client':'../../packages/client/index.ts'},
  stdin:{resolveDir:root,contents:`
    export * from './src/web-session'
    export * from '../../packages/staff/store'
    export * from '../../packages/client/index'
  `},
})
const {createWebClient,allowRestore,createWorkspaceStore,Role,ErrorCode}=await import(
  'data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'))
const user={id:'seller',name:'Staff',role:Role.Sales}
const refresh='/api/v1/common/sessions/refresh', revoke='/api/v1/common/sessions/current'
const challenge='/api/v1/staff/login-challenge', login='/api/v1/staff/sessions'
const denied={status:401,data:{code:ErrorCode.Unauthorized}}
const good=(token='nonce',id='family',actor=user)=>({
  status:200,headers:new Headers({Authorization:'Bearer '+token,'X-Session-ID':id}),data:{user:actor},
})
const ok={status:200,data:[]}
const expect401={code:ErrorCode.Unauthorized}
const fixture=(doApi=async()=>ok,doCookie=async()=>good())=>{
  const api=[],cookies=[]
  const client=createWebClient(
    async req=>{api.push(req);return doApi(req,api.length)},
    async req=>{cookies.push(req);return doCookie(req,cookies.length)})
  return {client,api,cookies}
}

test('only an exact same-origin HTTPS endpoint enables cookie sessions',()=>{
  assert.equal(allowRestore('https://site.test','https://site.test'),true)
  for(const [a,b] of [['',''],['http://site.test','http://site.test'],['https://site.test','https://site.test:123']]) {
    assert.equal(allowRestore(a,b),false)
  }
})
test('challenge and credential envelope are preserved, only the login uses web mode',async()=>{
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{format:'der',type:'spki'}})
  const {client,api,cookies}=fixture(async req=>req.path===challenge ? {status:200,data:{
    challenge:randomBytes(32).toString('base64url'),publicKey:publicKey.toString('base64'),
  }}:ok)
  const secret=randomBytes(24).toString('base64url')
  assert.deepEqual((await client.staffLogin(user.id,secret)).user,user)
  assert.deepEqual(api[0].headers,{})
  assert.equal(cookies[0].path,login)
  assert.equal(cookies[0].headers['X-Session-Mode'],'web')
  assert.deepEqual(Object.keys(cookies[0].body),['envelope'])
  assert.ok(!JSON.stringify(cookies[0]).includes(secret))
  await client.staffOrders()
  assert.deepEqual(api[1].headers,{Authorization:'Bearer nonce'})
})
test('cold restore reads headers and fills the workspace, not its form or password',async()=>{
  const {client,api,cookies}=fixture()
  const store=createWorkspaceStore(client,true)
  await store.restoreSession()
  assert.deepEqual(cookies,[{path:refresh,method:'POST',headers:{'X-Session-Mode':'web'}}])
  assert.deepEqual(store.getState().user,user)
  assert.equal(store.getState().password,'')
  assert.equal(api.length,4)
  assert.ok(api.every(req=>req.headers.Authorization==='Bearer nonce'))
})
test('signed out restore completes quietly and never queries private data',async()=>{
  const {client,api}=fixture(undefined,async()=>denied)
  const store=createWorkspaceStore(client,true)
  await store.restoreSession()
  assert.equal(store.getState().user,undefined)
  assert.equal(store.getState().error,'')
  assert.equal(store.getState().busy,false)
  assert.equal(api.length,0)
})
test('concurrent 401s merge and a late 401 uses the current token while preserving writes',async()=>{
  const held=Promise.withResolvers()
  const {client,api,cookies}=fixture(async(req,n)=>n===1 ? held.promise : req.headers.Authorization==='Bearer nonce' ?
    denied : ok, async(_,n)=>n===1?good():good('rotated'))
  await client.restoreSession()
  const slow=client.adjustStock('sku',{version:1},'same-key')
  await Promise.all([client.customers(),client.staffOrders(),client.messages()])
  held.resolve(denied)
  await slow
  assert.equal(cookies.length,2)
  assert.deepEqual(cookies[1],{path:refresh,method:'POST',headers:{'X-Session-Mode':'web','X-Session-ID':'family'}})
  assert.equal(api.length,8)
  assert.deepEqual(api.at(-1),{...api[0],headers:{...api[0].headers,Authorization:'Bearer rotated'}})
})
test('no repeat on errors other than 401, no retry loop on a second 401',async()=>{
  for (const status of [401,403,500]) {
    const {client,api,cookies}=fixture(async()=>({...denied,status}),async(_,n)=>good('t'+n))
    await client.restoreSession()
    await assert.rejects(client.messages())
    assert.equal(api.length,status===401?2:1)
    assert.equal(cookies.length,api.length)
  }
})
test('different session IDs, roles, users or missing credentials cannot resume the old request',async()=>{
  for (const bad of [good('other','mismatch'),good('other','family',{...user,id:'other'}),
    good('other','family',{...user,role:Role.Admin}),{status:200,data:{user}}]) {
    const {client,api}=fixture(async()=>denied,async(_,n)=>n===1?good():bad)
    await client.restoreSession()
    await assert.rejects(client.staffOrders(),expect401)
    assert.equal(api.length,1)
  }
})
test('a delayed refresh can neither revive a logged out workspace nor replay the action',async()=>{
  const pending=Promise.withResolvers(),started=Promise.withResolvers()
  const {client,cookies,api}=fixture(async()=>denied,async(req,n)=>{
    if(req.path===revoke) return ok
    if(n===1) return good()
    started.resolve()
    return pending.promise
  })
  await client.restoreSession()
  const action=client.messages()
  await started.promise
  const out=client.logout()
  client.setToken('')
  pending.resolve(good('late'))
  await assert.rejects(action,expect401)
  await out
  assert.equal(api.length,1)
  const logout=cookies.find(req=>req.path===revoke)
  assert.equal(logout.headers.Authorization,'Bearer nonce')
  assert.equal(logout.headers['X-Session-ID'],'family')
  await assert.rejects(client.messages(),expect401)
})
test('a delayed business response never reaches the next user',async()=>{
  const response=Promise.withResolvers()
  const {client}=fixture(()=>response.promise)
  await client.restoreSession()
  const reading=client.messages()
  client.setToken('')
  await client.restoreSession()
  response.resolve(ok)
  await assert.rejects(reading,expect401)
})
test('a server restart can be followed immediately by targeted logout',async()=>{
  const {client,cookies}=fixture(undefined,async(req,n)=>n===1 ? good() : n===2 ? denied : n===3 ? good('restarted') : ok)
  await client.restoreSession()
  await client.logout()
  assert.deepEqual(cookies.map(req=>req.path),[refresh,revoke,refresh,revoke])
  assert.equal(cookies.at(-1).headers.Authorization,'Bearer restarted')
  await assert.rejects(client.messages(),expect401)
})
