const { test } = require('node:test')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { at } = require('../local.cjs')
const { randomUUID } = require('node:crypto')
execFileSync(at('node_modules/.bin/tsc'),['--target','ES2022','--module','commonjs','--strict','--resolveJsonModule','--outDir',at('.local/tdd/client'),'packages/client/index.ts'],{stdio:'inherit'})
const { createStaffClient, createMiniClient, ErrorCode, Role, OrderStatus, errorText, statusText } = require('../../.local/tdd/client')
const secret = randomUUID()
const deferredPost=()=>{let posted;const started=new Promise(resolve=>{posted=resolve});return {started,posted}}
const ok = data => ({status:200,data})
const session = token => ok({token,user:{id:'s',role:Role.Sales,name:'staff'}})
test('SDK01 | stale login cannot revive a cleared token', async () => {
 let resolve
 const post=deferredPost()
 const calls=[]
 const client = createStaffClient(async req => {
   calls.push(req)
   if(req.path===challengePath)return newChallenge()
   if(req.path.endsWith('/sessions'))return new Promise(done=>{resolve=done;post.posted()})
   return ok([])
 })
 const login=client.staffLogin('sales',secret)
 await post.started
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
 const post=deferredPost()
 const calls=[]
 const api=createStaffClient(async req=>{
  calls.push(req)
  if(req.path===challengePath)return newChallenge()
  if(req.method==='POST' && !first) return new Promise(resolve=>{first=resolve;post.posted()})
  return req.method==='POST' ? session(secret) : ok([])
 })
 const pending=api.staffLogin('earlier',randomUUID())
 await post.started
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
 const post=deferredPost()
 const old=randomUUID()
 const api=createStaffClient(async req=>{
   requests.push(req)
   if(req.path===challengePath)return newChallenge()
   if(req.method==='POST' && !first)return new Promise(ready=>{first=ready;post.posted()})
   return req.method==='POST'?session(secret):ok([])
 })
 const pending=api.staffLogin('old',randomUUID())
 await post.started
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

const {generateKeyPairSync,privateDecrypt,createDecipheriv,randomBytes}=require('node:crypto')
const loginKey=generateKeyPairSync('rsa',{modulusLength:2048})
const challengePath='/api/v1/staff/login-challenge'
function newChallenge(){
 return ok({challenge:randomBytes(32).toString('base64url'),publicKey:loginKey.publicKey.export({type:'spki',format:'der'}).toString('base64')})
}
function unpack(value){
 const [protectedHeader,wrapped,iv,body,tag]=value.split('.')
 const read=value=>Buffer.from(value,'base64url')
 const key=privateDecrypt({key:loginKey.privateKey,oaepHash:'sha256'},read(wrapped))
 const dec=createDecipheriv('aes-256-gcm',key,read(iv))
 dec.setAAD(Buffer.from(protectedHeader))
 dec.setAuthTag(read(tag))
 const plain=Buffer.concat([dec.update(read(body)),dec.final()])
 return [JSON.parse(read(protectedHeader)),JSON.parse(plain)]
}
test('SDK09 | staff transport never sees either credential, uses fresh challenge and no bearer',async()=>{
 const account=randomUUID()
 const challenges=[]
 const posted=[]
 const api=createStaffClient(async req=>{
  assert.equal(req.headers.Authorization,undefined)
  const serialized=JSON.stringify(req)
  assert(!serialized.includes(account) && !serialized.includes(secret))
  if(req.path===challengePath){
   assert.equal(req.method,'GET')
   const item=newChallenge()
   challenges.push(item.data.challenge)
   return item
  }
  assert.equal(req.path,'/api/v1/staff/sessions')
  assert.deepEqual(Object.keys(req.body),['envelope'])
  posted.push(req.body.envelope)
  return session(randomUUID())
 })
 api.setToken('previous')
 await api.staffLogin(account,secret)
 await api.staffLogin(account,secret)
 assert.equal(posted.length,2)
 assert.notEqual(posted[0],posted[1])
 for(const [i,wire] of posted.entries()){
  const [header,payload]=unpack(wire)
  assert.deepEqual(header,{alg:'RSA-OAEP-256',enc:'A256GCM',kid:challenges[i],typ:'login+jwe'})
  assert.deepEqual(payload,{account,password:secret})
 }
})
test('SDK10 | bad handshake never falls back and an obsolete challenge cannot start a login',async()=>{
 const calls=[]
 const fail=createStaffClient(async req=>{calls.push(req.method);return ok({})})
 await assert.rejects(fail.staffLogin('sales',secret))
 assert.deepEqual(calls,['GET'])
 let answer
 const api=createStaffClient(async req=>{calls.push(req.method);return new Promise(done=>{answer=done})})
 const pending=api.staffLogin('sales',secret)
 api.setToken('')
 answer(newChallenge())
 await assert.rejects(pending,{code:ErrorCode.Unauthorized})
 assert.deepEqual(calls,['GET','GET'])
})

test('Catalog | category permissions and typed item/SKU payloads stay distinct', async () => {
  const calls=[]
  const client=createStaffClient(async req=>{calls.push(req);return ok([])})
  const input={name:'器具',description:'手冲',attributeNames:['材质'],tags:['便携']}
  await client.categories()
  await client.createCategory(input)
  await client.updateCategory('gear',{...input,version:1})
  await client.deleteCategory('gear')
  assert.deepEqual(calls.map(c=>[c.method,c.path]),[
    ['GET','/api/v1/staff/categories'],['POST','/api/v1/staff/categories'],
    ['PUT','/api/v1/staff/categories/gear'],['DELETE','/api/v1/staff/categories/gear']])
  assert.deepEqual(calls[1].body,input)
  const spec={code:'paper',weightGrams:0,threshold:0,specName:'一盒',priceFen:3100}
  await client.createBean({categoryId:'gear',initialSpec:spec})
  await client.editSku('paper','large',{...spec,stock:0})
  assert.ok(!Object.hasOwn(calls[4].body.initialSpec,'stock'))
  assert.equal(calls[5].body.stock,0)
})

test('Catalog | additive schemas distinguish a quantity of zero from unlimited', () => {
  const doc=require('../../contracts/openapi.local.json')
  const {Spec,Bean,Product,OrderLine}=doc.components.schemas
  assert.equal(Spec.properties.stock?.minimum,0)
  assert.equal(Spec.required.includes('stock'),false)
  assert.equal(Product.properties.unlimited?.type,'boolean')
  assert.equal(OrderLine.properties.specName?.type,'string')
  assert.equal(Bean.properties.initialSpec?.$ref,'#/components/schemas/Spec')
  assert.equal(doc.paths['/api/v1/staff/categories'].get['x-access'],'staff')
  assert.equal(doc.paths['/api/v1/staff/categories/{id}'].delete['x-access'],'admin')
})

test('Catalog | attribute choices are optional in both contracts and cross the SDK unchanged',async()=>{
  for (const name of ['openapi','openapi.local']) {
    const {schemas}=require('../../contracts/'+name+'.json').components
    const choices=schemas.CategoryAttributeOptions
    assert.ok(choices)
    assert.deepEqual(choices.required,['name','values'])
    assert.equal(choices.properties.values.maxItems,10)
    assert.equal(choices.properties.values.items.maxLength,32)
    assert.equal(choices.properties.multiple.default,false)
    for (const model of [schemas.CategoryInput,schemas.ProductCategory]) {
      assert(!model.required.includes('attributeOptions'))
      assert.equal(model.properties.attributeOptions.maxItems,20)
      assert.equal(model.properties.attributeOptions.items.$ref,'#/components/schemas/CategoryAttributeOptions')
    }
  }
  const calls=[]
  const client=createStaffClient(async req=>{calls.push(req);return ok(req.body)})
  const input={name:'Coffee',attributeNames:['Roast','Notes'],tags:[]}
  const attributeOptions=[{name:'Roast',values:['Medium','Dark']},{name:'Notes',values:['Cocoa','Citrus'],multiple:true}]
  const created=await client.createCategory({...input,attributeOptions})
  assert.deepEqual(created.attributeOptions,attributeOptions)
  await client.updateCategory('coffee',{...input,version:1})
  assert.equal(Object.hasOwn(calls[1].body,'attributeOptions'),false)
  await client.updateCategory('coffee',{...input,version:2,attributeOptions:[]})
  assert.deepEqual(calls[2].body.attributeOptions,[])
})

test('SDK14 | only staff can access internal articles and search terms stay out of URLs',async()=>{
 const calls=[]
 const record=async req=>{calls.push(req);return ok({})}
 const client=createStaffClient(record)
 const buyer=createMiniClient(record)
 assert.equal(buyer.knowledge,undefined)
 client.setToken(secret)
 const folder={name:'工厂',parentId:'',version:0}
 const article={title:'供货',folderId:'a',version:0,content:'[]'}
 await client.knowledge()
 await client.createFolder(folder)
 await client.updateFolder('a',folder)
 await client.createArticle(article)
 await client.article('a/b')
 await client.updateArticle('b',article)
 await client.searchKnowledge('内部标签')
 await client.deleteArticle('b',3)
 await client.deleteFolder('a',2)
 assert.ok(calls.every(c=>c.headers.Authorization==='Bearer '+secret))
 const root='/api/v1/staff/knowledge'
 assert.deepEqual(calls.map(c=>[c.method,c.path,c.body]),[
   ['GET',root,undefined],['POST',root+'/folders',folder],['PUT',root+'/folders/a',folder],
   ['POST',root+'/articles',article],['GET',root+'/articles/a%2Fb',undefined],
   ['PUT',root+'/articles/b',article],['POST',root+'/search',{query:'内部标签'}],
   ['POST',root+'/articles/b/delete',{version:3}],['POST',root+'/folders/a/delete',{version:2}],
 ])
})
