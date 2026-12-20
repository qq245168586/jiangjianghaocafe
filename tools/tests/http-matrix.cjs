// Independent, real HTTP denials against the ordinary unconfigured worker.
// Credentials, raw bodies and error text never enter the published result.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { start, stop, at } = require('../local.cjs')
const spec = require('../../contracts/openapi.local.json')
const ts=require('typescript')
const loadSealer = async () => {
  const source = fs.readFileSync(at('packages/client/envelope.ts'), 'utf8')
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText
  return import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
}
const routes = Object.entries(spec.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, op]) => ({
    id: op.operationId, method: method.toUpperCase(), path, op,
  })))
const byID = Object.fromEntries(routes.map(route => [route.id, route]))
const permissions = {
  staff: ['sales', 'admin'], buyer: ['buyer'], admin: ['admin'], signed: ['sales', 'admin', 'buyer', 'order_manager'],
  management: ['sales', 'admin', 'order_manager'], shipping: ['admin', 'order_manager'],
  documents: ['sales','admin','buyer'],
}
const roles = ['guest', 'invalid', 'sales', 'admin', 'buyer', 'order_manager']
const header = { json: 'Content-Type', auth: 'Authorization', retry: 'Idempotency-Key' }
const bodyType = 'application/json'
const codes = {400:'INVALID_INPUT',401:'UNAUTHORIZED',403:'FORBIDDEN',404:'NOT_FOUND',409:'INVALID_STATUS'}
const rows = []

function dereference(schema) {
  return schema.$ref ? spec.components.schemas[schema.$ref.split('/').pop()] : schema
}

// Omit one required field at a time, including nested profiles and array items.
// All other fields have the expected wire types; the fixtures cannot authorize
// anything because credentials and business references are synthetic.
function sample(schema) {
  const s = dereference(schema)
  if (s.enum) return s.enum[0]
  switch (s.type) {
    case 'object': return Object.fromEntries(s.required.map(key => [key, sample(s.properties[key])]))
    case 'array': return [sample(s.items)]
    case 'integer': return 1
    case 'boolean': return false
    case 'string':
      if (s.format === 'date') return '2025-01-01'
      if (s.format === 'date-time') return '2025-01-01T00:00:00Z'
      return 'synthetic-input'
    default: throw Error('Unsupported command type')
  }
}
function* requiredPaths(schema, prefix = []) {
  const s = dereference(schema)
  if (s.type === 'array') yield* requiredPaths(s.items, [...prefix, 0])
  for (const key of s.required || []) {
    const path = [...prefix, key]
    yield path
    yield* requiredPaths(s.properties[key], path)
  }
}
function* malformed(schema) {
  const validShape = sample(schema)
  const first = Object.keys(validShape)[0]
  const raw = JSON.stringify(validShape)
  yield* Object.entries({
    emptyBody: undefined, missing: '{}', null: 'null',
    unknown: '{"unexpected":true}', broken: '{', trailing: '{}{}', wrongType: '[]',
    extraField: JSON.stringify({...validShape, unexpected: true}),
    duplicateKey: raw.slice(0, -1)+','+JSON.stringify(first)+':'+JSON.stringify(validShape[first])+'}',
    nullField: JSON.stringify({...validShape, [first]: null}),
  })
  for (const path of requiredPaths(schema)) {
    if (path.length === 1 && Object.keys(validShape).length === 1) continue // covered by missing
    const body = structuredClone(validShape)
    const container = path.slice(0, -1).reduce((obj, part) => obj[part], body)
    delete container[path.at(-1)]
    yield ['missing:'+path.join('/'), JSON.stringify(body)]
  }
}

async function run() {
  const {base, config} = await start(true)
  const tokens = {invalid: randomUUID()}
  const call = async (op, role, body, {headers = {}, query = '', id = 'synthetic-id'} = {}) => {
    const options = {method:op.method, headers:{[header.json]:bodyType,...headers}, body}
    if (tokens[role]) options.headers[header.auth] = 'Bearer '+tokens[role]
    const url = base+op.path.replaceAll(/\{\w+\}/g, () => encodeURIComponent(id))+query
    const response = await fetch(url, options)
    assert.equal(response.headers.get('cache-control'), 'no-store', op.id)
    assert.match(response.headers.get('content-type') || '', /^application\/json\b/, op.id)
    return {status:response.status, data:await response.json()}
  }
  const {sealCredentials,CredentialPurpose}=await loadSealer()
  const loginBody = async (op,data)=>{
    if(op==='miniLogin')return JSON.stringify(data)
    const handshake=await call(byID.loginChallenge,null)
    assert.equal(handshake.status,200)
    return JSON.stringify(await sealCredentials(handshake.data,data,CredentialPurpose.login))
  }
  const login = async (role, op, data) => {
    const wire=await loginBody(op,data)
    const response = await call(byID[op], null, wire)
    assert.ok(response.status===200 && response.data.token && response.data.user.role.toLowerCase()===role, op)
    tokens[role] = response.data.token
    if(op==='staffLogin')await rejects(byID[op],role,'replayed',wire,400)
  }
  await login('sales', 'staffLogin', {account:'sales',password:config.CAFE_SALES_PASSWORD})
  await login('admin', 'staffLogin', {account:'admin',password:config.CAFE_ADMIN_PASSWORD})
  await login('order_manager', 'staffLogin', {account:'orders',password:config.CAFE_ORDER_PASSWORD})
  await login('buyer', 'miniLogin', {code:config.CAFE_BUYER_CODE})

  async function rejects(op,role,variant,body,status,options) {
    const id = [op.id,role,variant].join('.')
    const result = await call(op,role,body,options)
    const pass = result.status===status && result.data?.code===codes[status] && Object.keys(result.data).length===1
    rows.push({id,pass,status:result.status,expected:status})
    if (!pass) console.error('FAIL',id,'expected',status,'got',result.status)
  }

  for (const route of routes) {
    const {op,id} = route
    const scope = op['x-access']
    // Payment callback routes exist only with a complete verification config.
    // The isolated signed webhook tests exercise that configuration separately.
    if (scope==='wechat') {
      for (const role of roles) await rejects(route,role,'notExposed','{}',404)
      continue
    }
    if (scope==='renewable') {
      await rejects(route,'guest','missingRefresh',undefined,401)
      await rejects(route,'guest','malformedRefresh',undefined,401,{headers:{'X-Session-Mode':'app','X-Refresh-Token':randomUUID()}})
      await rejects(route,'guest','unexpectedBody','{}',400)
      continue
    }
    const allowed = permissions[scope]
    assert.ok(allowed || ['open','monitor'].includes(scope), 'unknown scope: '+id)
    if (allowed) {
      for (const role of roles) {
        if (allowed.includes(role)) continue
        await rejects(route,role,'scope',undefined,['guest','invalid'].includes(role)?401:403)
      }
    }
    const actor = allowed?.[0] || 'guest'
    if (id==='staffLogin'||id==='miniLogin') {
      const empty = id==='staffLogin'?{account:'admin',password:' '}:{code:''}
      await rejects(route,'guest','emptyCredential',await loginBody(id,empty),400)
      const invalid = id==='staffLogin'?{account:'admin',password:randomUUID()}:{code:randomUUID()}
      await rejects(route,'guest','invalidCredential',await loginBody(id,invalid),401)
    }
    if (op.requestBody) {
      const schema = op.requestBody.content[bodyType].schema
      for (const [variant,body] of malformed(schema)) await rejects(route,actor,variant,body,400)
      await rejects(route,actor,'mediaType',JSON.stringify(sample(schema)),400,{headers:{[header.json]:'text/plain'}})
    } else if (['POST','PUT','PATCH'].includes(route.method)) {
      await rejects(route,actor,'unexpectedBody','{}',400)
    }
    if (route.method==='GET') {
      await rejects(route,actor,'unknownQuery',undefined,400,{query:'?unexpected=value'})
    }
  }

  // Preserve the historical blocked-path rows, including the non-public payment
  // callback in ordinary dev mode. Management accounts cannot create orders.
  for (const path of ['/api/v1/staff/orders','/api/v1/staff/orders/x/confirm-payment','/api/v1/hooks/wechat/transactions','/api/v1/hooks/wechat/refunds']) {
    for (const actor of ['sales','admin','buyer','order_manager']) {
      await rejects({id:'blocked'+path,path,method:'POST'},actor,'notExposed','{}',404)
    }
  }

  const expectedAccess = ['logout','profile','ship','staffOrder','staffOrders','staffParcel','staffPayment']
  assert.deepEqual(routes.filter(r=>permissions[r.op['x-access']]?.includes('order_manager')).map(r=>r.id).sort(),expectedAccess)
  const dateRange = '?from=2025-01-01&to=2026-12-31'
  await rejects(byID.reports,'sales','anotherSeller',undefined,403,{query:dateRange+'&salesId=admin'})
  await rejects(byID.reports,'admin','duplicateFrom',undefined,400,{query:dateRange+'&from=2025-01-01'})
  await rejects(byID.reports,'admin','missingFrom',undefined,400,{query:'?to=2026-01-01'})
  await rejects(byID.reports,'admin','missingTo',undefined,400,{query:'?from=2026-01-01'})
  await rejects(byID.newExport,'sales','adminOnlyExport',JSON.stringify({
    from:'2025-01-01',to:'2026-12-31',kind:'INVOICES',
  }),403)
  await rejects(byID.customerDetail,'sales','anotherCustomer',undefined,404,{id:'south'})
  for (const id of ['staffOrder','staffPayment','staffParcel','printCopy']) {
    await rejects(byID[id],'sales','anotherOrder',undefined,404,{id:'YR000085'})
  }
  for (const id of ['miniOrder','paymentState','miniParcel']) {
    await rejects(byID[id],'buyer','anotherOrder',undefined,404,{id:'YR000085'})
  }

  // These fixtures are otherwise valid. Read the order first, so a missing
  // idempotency header cannot be obscured by an unrelated 404.
  const known = {id:'YR000086'}
  const order = await call(byID.miniOrder,'buyer',undefined,known)
  assert.equal(order.status,200,'seeded order')
  const claim = JSON.stringify({
    type:'REFUND', reason:'wire-test', items:order.data.items.map(({skuId,quantity})=>({skuId,quantity})),
  })
  const opened = await call(byID.newCase,'buyer',claim,{...known,headers:{[header.retry]:randomUUID()}})
  assert.ok(opened.status===200 && opened.data.id,'refund precondition')
  const shipment=require('../swagger/fixtures.json').bodies.ship
  for (const actor of ['admin','order_manager']) {
    await rejects(byID.ship,actor,'pendingRefund',JSON.stringify(shipment),409,known)
    await rejects(byID.ship,actor,'forgedPayment',JSON.stringify({...shipment,paidFen:order.data.totalFen}),400,known)
  }
  assert.equal((await call(byID.staffOrder,'order_manager',undefined,known)).data.status,order.data.status)
  const {skuId,priceFen} = order.data.items[0]
  const inputs = {
    placeOrder:['buyer',{customerVersion:1,items:[{skuId,expectedPriceFen:priceFen,quantity:1}]}],
    newCase:['buyer',JSON.parse(claim),known.id],
    preparePay:['buyer',undefined,known.id],
    adjustStock:['admin',{quantityDelta:1,reason:'wire-test',version:1},skuId],
    refund:['admin',{version:opened.data.version,proof:randomUUID(),freightFen:0},opened.data.id],
  }
  for (const route of routes.filter(r=>r.op.parameters.some(p=>p.in==='header'&&p.name===header.retry&&p.required))) {
    const [actor,data,id] = inputs[route.id]
    await rejects(route,actor,'missingHeader',JSON.stringify(data),400,{id})
    await rejects(route,actor,'oversizeHeader',JSON.stringify(data),400,{id,headers:{[header.retry]:'x'.repeat(129)}})
  }
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'duplicate checks')
  const failures = rows.filter(r=>!r.pass).length
  console.log('HTTP denial matrix:',rows.length-failures,'passed,',failures,'failed')
  assert.equal(failures,0)
  fs.mkdirSync(at('.local/tdd'),{recursive:true,mode:0o700})
  fs.writeFileSync(at('.local/tdd/http-results.json'),JSON.stringify(rows,null,2))
}

run().catch(e=>{console.error(e.name, e.message); process.exitCode=1}).finally(stop)
