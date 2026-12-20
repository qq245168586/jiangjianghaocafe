const assert=require('node:assert/strict')
const {createHash,randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const Ajv=require('ajv')
const {start,stop,at}=require('./local.cjs')
const spec=require('../contracts/openapi.local.json')
const sdk=require('./spec/sdk.json')
const ajv=new Ajv({strict:false,allErrors:true,formats:{
  'date-time':s=>Number.isFinite(Date.parse(s)),
  date:s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,
  uri:s=>URL.canParse(s), password:true
}})
const routes=Object.entries(spec.paths).flatMap(([path,methods])=>Object.entries(methods).map(([m,op])=>{
  if(!sdk.includes(op.operationId))return null
  const compile=s=>ajv.compile({...s,components:spec.components})
  return {id:op.operationId,method:m.toUpperCase(),pattern:new RegExp('^'+path.replace(/\{\w+\}/g,'[^/]+')+'$'),
    parameters:op.parameters.filter(p=>p.in!=='path').map(p=>({...p,validate:compile(p.schema)})),
    body:op.requestBody&&compile(op.requestBody.content['application/json'].schema),
    ok:compile(op.responses[200].content['application/json'].schema)}
})).filter(Boolean)
assert.equal(routes.length,sdk.length)
const received=new Set()
const validate=(validator,data,op)=>assert.ok(validator(data),op+' '+ajv.errorsText(validator.errors))
async function check() {
  execFileSync(at('node_modules/.bin/tsc'),['--target','ES2022','--module','commonjs','--strict','--resolveJsonModule','--outDir',at('.local/client'),'packages/client/index.ts'],{stdio:'inherit'})
  const {createMiniClient,createStaffClient,OrderStatus,ErrorCode,CustomerType,Role}=require('../.local/client')
  const {base,config}=await start(true)
  const request=async ({path,method,headers,body})=>{
    const url=new URL(path,base)
    assert.equal(url.origin,base)
    const route=routes.find(r=>r.method===method&&r.pattern.test(url.pathname))
    assert.ok(route,method+' '+path)
    const params=new URLSearchParams(url.search)
    for(const p of route.parameters){
      const v=p.in==='query'?params.get(p.name):headers[p.name]
      if(p.required||v!=null)validate(p.validate,v,route.id+' '+p.name)
      if(p.in==='query'){
        assert(params.getAll(p.name).length<=1)
        params.delete(p.name)
      }
    }
    assert.equal(params.size,0)
    if(route.body)validate(route.body,body,route.id)
    else assert.equal(body,undefined)
    const response=await fetch(base+path,{method,headers,body:JSON.stringify(body)})
    const data=await response.json()
    if(response.ok){ validate(route.ok,data,route.id);received.add(route.id) }
    else assert.deepEqual(Object.keys(data),['code'])
    return {status:response.status,headers:response.headers,data}
  }
  await request({path:'/healthz',method:'GET'})
  const admin=createStaffClient(request),sales=createStaffClient(request),buyer=createMiniClient(request)
  const [{user:owner,token:bossToken},{user:employee,token:salesToken},{token:buyerToken}]=await Promise.all([
    admin.staffLogin('admin',config.CAFE_ADMIN_PASSWORD),
    sales.staffLogin('sales',config.CAFE_SALES_PASSWORD),buyer.miniLogin(config.CAFE_BUYER_CODE)])
  const dispatch=createStaffClient(request)
  const {user:manager,token:dispatchToken}=await dispatch.staffLogin('orders',config.CAFE_ORDER_PASSWORD)
  assert.equal(manager.role,Role.OrderManager)
  assert.ok((await admin.employees()).some(u=>u.id===manager.id && u.role===Role.OrderManager))
  assert.ok((await admin.sales()).every(u=>u.id!==manager.id))
  await assert.rejects(dispatch.customers(),{code:ErrorCode.Forbidden})
  await assert.rejects(dispatch.employees(),{code:ErrorCode.Forbidden})
  const customer=await buyer.customer(),[sku]=await buyer.products()
  const proposal={customerVersion:customer.version,items:[{skuId:sku.id,quantity:2,expectedPriceFen:sku.priceFen}]}
  const key=randomUUID()
  assert.equal((await admin.sales()).length,2)
  assert.equal((await sales.sales()).length,1)
  assert.ok((await sales.customers()).every(c=>c.salesId===employee.id))
  assert.equal('placeOrder' in admin,false)
  assert.equal('staffOrders' in buyer,false)
  for(const token of [bossToken,salesToken,dispatchToken]){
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
  const shipment=require('./swagger/fixtures.json').bodies.ship
  const submit=(client,id)=>client.ship(id,shipment.carrier,shipment.trackingNo)
  await assert.rejects(submit(admin,order.id),{code:ErrorCode.InvalidStatus})
  assert.equal((await dispatch.staffPayment(order.id)).paidFen,0)
  await assert.rejects(submit(dispatch,order.id),{code:ErrorCode.InvalidStatus})
  assert.deepEqual(await dispatch.staffOrders(),await admin.staffOrders())
  const ready=(await admin.staffOrders()).find(o=>o.status===OrderStatus.ToShip)
  await assert.rejects(submit(sales,ready.id),{code:ErrorCode.Forbidden})
  assert.equal((await dispatch.staffPayment(ready.id)).paidFen,ready.totalFen)
  const [sent,retry]=await Promise.all([submit(dispatch,ready.id),submit(admin,ready.id)])
  assert.equal(sent.status,OrderStatus.Shipped)
  assert.deepEqual(retry,sent)
  assert.equal((await dispatch.staffParcel(sent.id)).trackingNo,shipment.trackingNo)
  await assert.rejects(sales.transfer(customer.id,owner.id,customer.version),{code:ErrorCode.Forbidden})
  const after=await admin.transfer(customer.id,owner.id,customer.version)
  await assert.rejects(buyer.placeOrder(proposal,randomUUID()),{code:ErrorCode.CustomerChanged})
  const own=await buyer.placeOrder({...proposal,customerVersion:after.version},randomUUID())
  assert.equal(own.salesId,owner.id)
  assert.equal((await sales.staffOrder(order.id)).salesId,employee.id)
  await assert.rejects(sales.staffOrder(own.id),{code:ErrorCode.NotFound})
  assert.equal((await admin.messages()).filter(m=>m.orderId===own.id).length,1)
  assert.equal((await sales.messages()).filter(m=>m.orderId===own.id).length,0)
  await management({admin,sales,base,owner,employee,ready,order,created})
  await knowledge({admin,sales,dispatch,unauthorizedStaff})
  for (const client of [buyer, sales, admin, dispatch]) {
    const receipt = await client.logout()
    assert.equal(receipt.state,'REVOKED')
  }
  for (const token of [bossToken,salesToken,buyerToken,dispatchToken]) {
    const fresh = createStaffClient(request)
    fresh.setToken(token)
    await assert.rejects(fresh.staffOrders(),{code:ErrorCode.Unauthorized})
  }
  assert.deepEqual(routes.filter(r=>!received.has(r.id)).map(r=>r.id),[])
  const fs=require('node:fs')
  fs.mkdirSync(at('.local/tdd'),{recursive:true,mode:0o700})
  fs.writeFileSync(at('.local/tdd/sdk-results.json'),JSON.stringify([...received].sort()))
  console.log('OK',received.size,'operations · 4 sessions · 8 simultaneous retries · scope, inventory, transfer, notifications and shipping verified')
}
async function knowledge({admin,sales,dispatch,unauthorizedStaff}) {
  const {ErrorCode}=require('../.local/client')
  const forbidden={code:ErrorCode.Forbidden}
  const conflict={code:ErrorCode.InvalidStatus}
  for(const user of [dispatch,unauthorizedStaff]) await assert.rejects(user.knowledge(),forbidden)
  const folder={name:'Origins',parentId:'',version:0}
  await assert.rejects(sales.createFolder(folder),forbidden)
  const created=await admin.createFolder(folder)
  const edited=await admin.updateFolder(created.id,{...folder,version:created.version,name:'Suppliers'})
  assert.equal(edited.version,created.version+1)
  const text=value=>({type:'text',text:value})
  const content=JSON.stringify([
    {type:'paragraph',children:[text('云南庄园')]},
    {type:'table',children:[{type:'row',children:[
      {type:'cell',children:[text('工厂')]},
      {type:'cell',children:[text('Lot'),{...text('42'),bold:true}]},
    ]}]},
  ])
  const input={title:'生产资料',folderId:edited.id,content,version:0}
  await assert.rejects(sales.createArticle(input),forbidden)
  const doc=await admin.createArticle(input)
  await assert.rejects(admin.deleteFolder(edited.id,edited.version),conflict)
  const tree=await sales.knowledge()
  assert.deepEqual(tree.folders,[edited])
  assert.equal(tree.articles[0].id,doc.id)
  assert.equal('content' in tree.articles[0],false)
  assert.deepEqual(await sales.article(doc.id),doc)
  const {hits}=await sales.searchKnowledge('云南 lot42')
  assert.equal(hits.length,1)
  assert.equal(hits[0].id,doc.id)
  assert.ok(hits[0].snippet.includes('云南')||hits[0].snippet.includes('Lot42'))
  const revision={...input,title:'财务资料',content:'[]',version:doc.version}
  const changed=await admin.updateArticle(doc.id,revision)
  await assert.rejects(admin.updateArticle(doc.id,revision),conflict)
  assert.deepEqual((await sales.searchKnowledge('云南')).hits,[])
  await assert.rejects(sales.deleteArticle(doc.id,changed.version),forbidden)
  assert.equal((await admin.deleteArticle(doc.id,changed.version)).id,doc.id)
  await assert.rejects(sales.article(doc.id),{code:ErrorCode.NotFound})
  assert.equal((await admin.deleteFolder(edited.id,edited.version)).id,edited.id)
  assert.deepEqual(await sales.knowledge(),{folders:[],articles:[]})
}
async function management({admin,sales,base,owner,employee,ready,order,created}) {
  const {ExportKind,UploadKind,Role,ErrorCode}=require('../.local/client')
  const template={name:'Filters',attributeNames:['Material'],tags:[]}
  const attributeOptions=[{name:'Material',values:['Paper','Steel'],multiple:true}]
  const category=await admin.createCategory({...template,attributeOptions})
  assert.deepEqual(category.attributeOptions,attributeOptions)
  assert.deepEqual((await sales.categories()).find(row=>row.id===category.id),category)
  const revised=await admin.updateCategory(category.id,{...template,tags:['Light'],version:category.version})
  assert.equal(revised.version,category.version+1)
  assert.deepEqual(revised.attributeOptions,attributeOptions)
  const cleared=await admin.updateCategory(category.id,{...template,attributeOptions:[],version:revised.version})
  assert.deepEqual(cleared.attributeOptions,[])
  await assert.rejects(sales.deleteCategory(category.id),{code:ErrorCode.Forbidden})
  assert.equal((await admin.deleteCategory(category.id)).id,category.id)
  const {examples}=require('../server/internal/commerce/client_fixtures.json')
  const forbidden={code:ErrorCode.Forbidden}
  const conflict={code:ErrorCode.InvalidStatus}
  const hidden={code:ErrorCode.NotFound}

  // Signed links stay on the temporary service and never receive a session header.
  async function download(link,prefix,init){
    const url=new URL(link)
    assert.equal(url.origin,base)
    assert(url.pathname.startsWith(prefix))
    return fetch(url,{...init,redirect:'error'})
  }
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC','base64')
  const contentType='image/png'
  const attachment=await admin.upload({kind:UploadKind.License,contentType,bytes:png.length,
    sha256:createHash('sha256').update(png).digest('hex')})
  const put=await download(attachment.uploadUrl,'/mock-storage/',{method:'PUT',headers:{'content-type':contentType},body:png})
  assert.equal(put.status,204)
  await assert.rejects(sales.readFile(attachment.ref),hidden)
  const link=await admin.readFile(attachment.ref)
  assert.deepEqual(Buffer.from(await (await download(link.url,'/mock-storage/')).arrayBuffer()),png)
  assert.equal((await download(link.url,'/mock-storage/')).status,404)
  assert.equal((await admin.ocr(attachment.ref)).creditCode,examples.buyer.creditCode)
  const invite=await admin.invite(created.id,{...examples.invitation,version:created.version})
  assert.equal(new URL(invite.url).origin,base)

  const message=(await admin.messages()).find(m=>m.orderId===order.id)
  assert(!message.read)
  await admin.markRead(message.id)
  assert((await admin.messages()).find(m=>m.id===message.id).read)
  assert(!(await sales.messages()).find(m=>m.orderId===order.id).read)
  assert.equal((await admin.staffPayment(order.id)).paidFen,0)
  assert.equal((await admin.staffPayment(ready.id)).paidFen,ready.totalFen)
  assert.equal((await admin.staffParcel(ready.id)).trackingNo,require('./swagger/fixtures.json').bodies.ship.trackingNo)
  assert.equal((await sales.printCopy(order.id)).totalFen,order.totalFen)

  const now=new Date().getUTCFullYear()
  const range={from:(now-1)+'-01-01',to:(now+1)+'-12-31'}
  const rows=await sales.reports(range)
  assert.deepEqual(rows.map(row=>row.salesId),[employee.id])
  assert.deepEqual(await admin.reports({...range,salesId:employee.id}),rows)
  await assert.rejects(sales.reports({...range,salesId:owner.id}),forbidden)
  const job=await sales.newExport({...range,kind:ExportKind.Sales})
  await assert.rejects(admin.getExport(job.id),hidden)
  const csv=await download((await sales.getExport(job.id)).url,'/mock-exports/')
  assert.equal(csv.status,200)
  assert.equal((await csv.text()).trim().split(/\r?\n/).length,2)

  await assert.rejects(sales.employees(),forbidden)
  const employeeInvite=await admin.inviteStaff({...require('./swagger/fixtures.json').bodies.inviteStaff,role:Role.Sales})
  assert((await admin.employees()).some(person=>person.id===employeeInvite.id))
  const settings=await admin.settings()
  assert.equal((await admin.updateSettings(settings)).version,settings.version+1)
  await assert.rejects(admin.updateSettings(settings),conflict)

  const bean={name:'Lot 15',origin:'Yunnan',category:'SOE',roast:'light',flavor:'cocoa',mainImage:'mock-product'}
  await assert.rejects(sales.createBean(bean),forbidden)
  const draft=await admin.createBean(bean)
  assert(!draft.visible&&!(await sales.catalog()).some(item=>item.id===draft.id))
  const edited=await admin.updateBean(draft.id,{...draft.bean,name:'Lot 16'})
  const code='test-roast-250'
  const sku=await admin.editSku(edited.id,code,{code,priceFen:8900,weightGrams:250,threshold:2})
  const product=(await admin.catalog()).find(item=>item.id===draft.id)
  await admin.publish(draft.id,{version:product.bean.version,visible:true})
  assert((await sales.catalog()).find(item=>item.id===draft.id).visible)
  await assert.rejects(sales.movements(sku.id),forbidden)
  const ledger=await admin.stockLedger(sku.id)
  const key=randomUUID(),update={quantityDelta:4,reason:'receipt',version:ledger.version}
  const result=await admin.adjustStock(sku.id,update,key)
  assert.deepEqual(await admin.adjustStock(sku.id,update,key),result)
  await assert.rejects(admin.adjustStock(sku.id,update,randomUUID()),conflict)
  assert.deepEqual(await admin.stockLedger(sku.id),{version:ledger.version+1,movements:[result]})
  assert.equal((await admin.catalog()).find(item=>item.id===draft.id).skus[0].available,4)
}
check().catch(err=>{console.error(err.message);process.exitCode=1}).finally(stop)
