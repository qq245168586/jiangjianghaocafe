const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const Ajv=require('ajv')
const {start,stop,at}=require('./local.cjs')
const spec=require('../contracts/openapi.local.json')
const sdk=require('./spec/sdk.json')
const ajv=new Ajv({strict:false,allErrors:true,formats:{'date-time':s=>Number.isFinite(Date.parse(s)),password:true}})
const routes=Object.entries(spec.paths).flatMap(([path,methods])=>Object.entries(methods).map(([m,op])=>{
  if(!sdk.includes(op.operationId))return null
  const compile=s=>ajv.compile({...s,components:spec.components})
  return {id:op.operationId,method:m.toUpperCase(),pattern:new RegExp('^'+path.replace(/\{\w+\}/g,'[^/]+')+'$'),
    body:op.requestBody&&compile(op.requestBody.content['application/json'].schema),
    ok:compile(op.responses[200].content['application/json'].schema)}
})).filter(Boolean)
assert.equal(routes.length,sdk.length)
const received=new Set()
const validate=(validator,data,op)=>assert.ok(validator(data),op+' '+ajv.errorsText(validator.errors))
async function check() {
  execFileSync(at('node_modules/.bin/tsc'),['--target','ES2022','--module','commonjs','--strict','--resolveJsonModule','--outDir',at('.local/client'),'packages/client/index.ts'],{stdio:'inherit'})
  const {createMiniClient,createStaffClient,OrderStatus,ErrorCode,CustomerType}=require('../.local/client')
  const {base,config}=await start(true)
  const request=async ({path,method,headers,body})=>{
    const route=routes.find(r=>r.method===method&&r.pattern.test(path))
    assert.ok(route,method+' '+path)
    if(route.body)validate(route.body,body,route.id)
    const response=await fetch(base+path,{method,headers,body:JSON.stringify(body)})
    const data=await response.json()
    if(response.ok){ validate(route.ok,data,route.id);received.add(route.id) }
    else assert.deepEqual(Object.keys(data),['code'])
    return {status:response.status,data}
  }
  await request({path:'/healthz',method:'GET'})
  const admin=createStaffClient(request),sales=createStaffClient(request),buyer=createMiniClient(request)
  const [{user:owner,token:bossToken},{user:employee,token:salesToken},{token:buyerToken}]=await Promise.all([
    admin.staffLogin('admin',config.CAFE_ADMIN_PASSWORD),
    sales.staffLogin('sales',config.CAFE_SALES_PASSWORD),buyer.miniLogin(config.CAFE_BUYER_CODE)])
  const customer=await buyer.customer(),[sku]=await buyer.products()
  const proposal={customerVersion:customer.version,items:[{skuId:sku.id,quantity:2,expectedPriceFen:sku.priceFen}]}
  const key=randomUUID()
  assert.equal((await admin.sales()).length,2)
  assert.equal((await sales.sales()).length,1)
  assert.ok((await sales.customers()).every(c=>c.salesId===employee.id))
  assert.equal('placeOrder' in admin,false)
  assert.equal('staffOrders' in buyer,false)
  for(const token of [bossToken,salesToken]){
    const wrongScope=createMiniClient(request)
    wrongScope.setToken(token)
    await assert.rejects(wrongScope.placeOrder(proposal,key),{code:ErrorCode.Forbidden})
  }
  const unauthorizedStaff=createStaffClient(request)
  unauthorizedStaff.setToken(buyerToken)
  await assert.rejects(unauthorizedStaff.staffOrders(),{code:ErrorCode.Forbidden})
  const newProfile={type:CustomerType.Company,name:'青屿咖啡',contact:'周一',phone:'13800001111',address:'浙江省杭州市白昼路一号',creditCode:'91330106MA0YU0002P',licenseRef:'fixture-license'}
  const created=await admin.createCustomer(newProfile)
  assert.equal(created.salesId,owner.id)
  await assert.rejects(sales.createCustomer({...newProfile,name:'变更后的名称'}),{code:ErrorCode.DuplicateCustomer})
  const repeated=await Promise.all(Array.from({length:8},()=>buyer.placeOrder(proposal,key)))
  const [order]=repeated
  assert.equal(new Set(repeated.map(o=>o.id)).size,1)
  assert.equal(order.totalFen,sku.priceFen*2)
  assert.equal(order.status,OrderStatus.Unpaid)
  assert.equal((await buyer.products())[0].available,sku.available-2)
  assert.ok((await buyer.miniOrders()).some(o=>o.id===order.id))
  assert.deepEqual(await buyer.miniOrder(order.id),order)
  for(const client of [admin,sales]){
    assert.deepEqual(await client.staffOrder(order.id),order)
    assert.equal((await client.messages()).filter(m=>m.orderId===order.id).length,1)
  }
  await assert.rejects(admin.ship(order.id,'顺丰速运','SF00123'),{code:ErrorCode.InvalidStatus})
  const ready=(await admin.staffOrders()).find(o=>o.status===OrderStatus.ToShip)
  await assert.rejects(sales.ship(ready.id,'顺丰速运','SF00123'),{code:ErrorCode.Forbidden})
  assert.equal((await admin.ship(ready.id,'顺丰速运','SF00123')).status,OrderStatus.Shipped)
  await assert.rejects(sales.transfer(customer.id,owner.id,customer.version),{code:ErrorCode.Forbidden})
  const after=await admin.transfer(customer.id,owner.id,customer.version)
  await assert.rejects(buyer.placeOrder(proposal,randomUUID()),{code:ErrorCode.CustomerChanged})
  const own=await buyer.placeOrder({...proposal,customerVersion:after.version},randomUUID())
  assert.equal(own.salesId,owner.id)
  assert.equal((await sales.staffOrder(order.id)).salesId,employee.id)
  await assert.rejects(sales.staffOrder(own.id),{code:ErrorCode.NotFound})
  assert.equal((await admin.messages()).filter(m=>m.orderId===own.id).length,1)
  assert.equal((await sales.messages()).filter(m=>m.orderId===own.id).length,0)
  for (const client of [buyer, sales, admin]) {
    const receipt = await client.logout()
    assert.equal(receipt.state,'REVOKED')
  }
  for (const token of [bossToken,salesToken,buyerToken]) {
    const fresh = createStaffClient(request)
    fresh.setToken(token)
    await assert.rejects(fresh.staffOrders(),{code:ErrorCode.Unauthorized})
  }
  assert.deepEqual(routes.filter(r=>!received.has(r.id)).map(r=>r.id),[])
  const fs=require('node:fs')
  fs.mkdirSync(at('.local/tdd'),{recursive:true,mode:0o700})
  fs.writeFileSync(at('.local/tdd/sdk-results.json'),JSON.stringify([...received].sort()))
  console.log('OK',received.size,'operations · 3 sessions · 8 simultaneous retries · scope, inventory, transfer, notifications and shipping verified')
}
check().catch(err=>{console.error(err.message);process.exitCode=1}).finally(stop)
