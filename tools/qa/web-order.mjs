// Reuse the exact SQLite order placed by the mini-program test. Never seed or modify orders here.
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.umask(0o077)
const root=fileURLToPath(new URL('../../',import.meta.url))
const round=process.argv[2]
if(!/^round-\d{2}$/.test(round))throw Error('Expected round-NN')
const home=root+'.local/qa-order/'+round+'/'
const evidence=home+'web/'
const docs=root+'docs/qa/order-flow/'
const report=docs+round+'/web.md'
if(existsSync(report)||existsSync(evidence+'events.jsonl'))throw Error('Round already recorded')
const cases=readFileSync(docs+'web-cases.md','utf8')
const ids=[...cases.matchAll(/^\| (FLOW-WEB-\d+) \|/gm)].map(m=>m[1])
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const ui=read(root+'packages/staff/resources/zh-CN.json')
const locale=read(root+'packages/client/zh-CN.json')
const origin='http://127.0.0.1:18563'
const admin=origin+'/admin/'
const api='/api/v1/'
const staff=api+'staff/'
const paths={login:staff+'sessions',logout:api+'common/sessions/current',orders:staff+'orders',messages:staff+'messages'}
let config,expected
try{config=read(home+'staff.json');expected=read(home+'expected.json')}catch{throw Error('Local order fixture is missing or malformed')}
const orderId=expected.orderId
if(!/^[A-Za-z0-9._-]+$/.test(orderId)||!orderId||expected.status!=='UNPAID'||
  !Number.isInteger(expected.totalFen)||expected.totalFen<=0)throw Error('Expected a new, unpaid local order')
paths.detail=paths.orders+'/'+encodeURIComponent(orderId)
paths.payment=paths.detail+'/payment'
const users=[
  ['admin','ADMIN','CAFE_ADMIN_PASSWORD'],['sales','SALES','CAFE_SALES_PASSWORD'],['orders','ORDER_MANAGER','CAFE_ORDER_PASSWORD'],
].map(([account,role,key])=>({account,role,key,dispatch:role==='ORDER_MANAGER',requests:[],blocked:0,errors:0,screens:0}))
if(users.some(u=>!config[u.key]))throw Error('Incomplete local staff fixture')
const started=new Date()
const results=[]
mkdirSync(evidence,{recursive:true})
let browser,active
class CheckError extends Error {}
function check(value,message){if(!value)throw new CheckError(message)}
const money=fen=>locale.currency+(fen/100).toFixed(2)
const exact=(where,name)=>where.getByText(name,{exact:true})
const button=(where,name)=>where.getByRole('button',{name,exact:true})
const dialog=p=>p.locator('dialog .drawer')
const normalized=s=>s.replaceAll(/\s/g,'')
const capture=async (locator,sensitive=[])=>{
  await locator.screenshot({path:evidence+active+'.png',mask:sensitive,animations:'disabled'})
}
const same=a=>a.filter(x=>x.id===orderId)
const eventName=path=>Object.keys(paths).find(key=>paths[key]===path)??'other'
const safeError=e=>e instanceof CheckError?e.message:e?.name==='TimeoutError'?'页面控件或响应等待超时':'执行异常'
async function step(test,requires=[]){
  active=ids[results.length]
  const begin=Date.now()
  const missing=requires.filter(n=>results[n-1]?.status!=='PASS').map(n=>ids[n-1])
  let status='PASS',actual
  if(missing.length){status='BLOCKED';actual='依赖未通过 '+missing.join('、')}
  else try{actual=await test()}catch(error){
    status='FAIL'
    const line=error.stack?.match(/web-order\.mjs:(\d+:\d+)/g)?.at(-1)
    actual=safeError(error)+(line?'，'+line:'')
  }
  const row={id:active,status,actual,elapsedMs:Date.now()-begin}
  results.push(row)
  appendFileSync(evidence+'events.jsonl',JSON.stringify(row)+'\n')
  console.log(row.id,row.status,row.actual)
}
async function connect(u){
  const p=u.page=await browser.newPage({viewport:{width:1440,height:1000},serviceWorkers:'block'})
  p.setDefaultTimeout(7500)
  p.on('pageerror',()=>u.errors++)
  // Only allow reads, staff login and logout. No message read receipts or order mutations.
  await p.route('**/*',route=>{
    const request=route.request()
    const method=request.method()
    const {origin:host,pathname:path}=new URL(request.url())
    const allow=host===origin&&!path.startsWith(api+'mini/')&&
      (method==='GET'||(method==='POST'&&path===paths.login)||(method==='DELETE'&&path===paths.logout))
    if(!allow){u.blocked++;return route.abort()}
    if(path.startsWith(api))u.requests.push({caseId:active,method,endpoint:eventName(path)})
    return route.continue()
  })
  await p.goto(admin)
  const inputs=p.locator('.login input')
  await inputs.first().fill(u.account)
  await inputs.last().fill(config[u.key])
  const pathsToCheck=u.dispatch?[paths.login,paths.orders]:[paths.login,paths.orders,paths.messages]
  const [login,orders,messages]=await Promise.all([
    ...pathsToCheck.map(path=>response(p,path,path===paths.login?'POST':'GET')),
    button(p,ui.login).click(),
  ])
  check(login?.user?.role===u.role,'登录角色不符')
  if(u.role==='SALES')check(login.user.id===expected.salesId,'登录销售不是该订单归属人')
  await exact(p.locator('.profile'),ui.role[u.role]).waitFor()
  await exact(p.locator('h1'),u.dispatch?ui.dispatch:u.role==='ADMIN'?ui.home:ui.workspace).waitFor()
  u.authenticated=true
  u.initial=orders
  u.messages=messages
  await noCreate(u)
}
async function response(p,path,method='GET'){
  const r=await p.waitForResponse(r=>r.request().method()===method&&r.url()===origin+path)
  check(r.status()===200,eventName(path)+' 响应码 '+r.status())
  if(path!==paths.logout)return r.json()
}
async function noCreate(u){
  const p=u.page
  check(!await p.locator('button,a,[role=button]').filter({hasText:/新建订单|新增订单|创建订单|开单|下单|确认收款/}).count(),'发现员工开单或确认收款控件')
  u.screens++
}
function compareOrder(o){
  check(o?.id===orderId,'订单号不一致')
  for(const key of ['salesId','customerId','customerName','status','totalFen'])check(o[key]===expected[key],'订单字段不一致 '+key)
  check(o.salesName&&o.createdAt,'缺少归属销售或创建时间')
  check(o.items.length===1,'订单明细行数不一致')
  const line=o.items[0]
  for(const key of ['name','skuId','quantity','priceFen','weightGrams'])check(line[key]===expected[key],'商品字段不一致 '+key)
  check((line.specName??'')===(expected.specName??''),'规格名称不一致')
  return [o.id,o.salesId,o.createdAt,o.salesName,o.totalFen,o.status].join('|')
}
function listOrder(rows){
  const matches=same(rows)
  check(matches.length===1,'列表匹配订单数量为 '+matches.length)
  compareOrder(matches[0])
  return matches[0]
}
async function findOrder(u){
  const p=u.page
  if(u.dispatch){
    const segment=status=>p.locator('.segments button[data-status="'+status+'"]')
    check((await segment('TO_SHIP').getAttribute('aria-pressed'))==='true','默认筛选非待发货')
    check(!await exact(p.locator('tbody'),orderId).count(),'未付款订单进入待发货列表')
    await segment('UNPAID').click()
  }else{
    await button(p.locator('nav'),ui.orders).click()
    await p.getByLabel(ui.progress,{exact:true}).selectOption('UNPAID')
  }
  await p.getByRole('searchbox').fill(orderId)
  const row=p.locator('tbody tr')
  await button(row,orderId).waitFor()
  check(await row.count()===1,'筛选订单行数不等于一')
  const o=listOrder(u.initial)
  const cells=row.locator('td')
  check(await cells.nth(1).innerText()===expected.customerName,'客户显示不一致')
  if(!u.dispatch)check(await cells.nth(2).innerText()===o.salesName,'销售显示不一致')
  check(await row.locator('.num').innerText()===money(o.totalFen),'列表金额不一致')
  check(await row.locator('.badge').innerText()===locale.statuses.UNPAID,'列表状态非未付款')
  check(!await button(row,ui.dispatchAction).count(),'列表可直接发货')
  await noCreate(u)
  return row
}
async function list(u){
  await connect(u)
  const row=await findOrder(u)
  const hide=[row.locator('td').nth(1)]
  if(!u.dispatch)hide.push(row.locator('td').nth(2))
  await capture(row,hide)
  return ui.role[u.role]+'订单列表匹配 1 条，'+money(expected.totalFen)+'，未付款'+(u.dispatch?'，待发货中 0 条，无发货入口':'，客户和销售归属一致')
}
async function detail(u){
  const p=u.page,d=dialog(p)
  const [o,payment]=await Promise.all([
    response(p,paths.detail),response(p,paths.payment),button(p.locator('tbody'),orderId).click(),
  ])
  compareOrder(o)
  check(payment.orderId===orderId&&payment.status==='UNPAID'&&payment.paidFen===0&&!payment.paidAt,'支付响应不符')
  await d.locator('.receipt').waitFor()
  const summary=d.locator('.summary')
  await exact(summary,orderId).waitFor()
  check(await summary.locator('h3').innerText()===expected.customerName,'详情客户不符')
  check((await summary.locator('p').innerText()).includes(o.salesName),'详情销售不符')
  check(await summary.locator('.badge').innerText()===locale.statuses.UNPAID,'详情状态不符')
  const line=d.locator('.item > div')
  check(await line.count()===1,'页面商品行数不符')
  const spec=expected.specName||expected.weightGrams+ui.weight
  const expectedLabel=spec+ui.times+expected.quantity+(expected.specName?ui.pieces:ui.bag)
  check(await line.locator('b').innerText()===expected.name,'商品名称不符')
  check(normalized(await line.locator('p').innerText())===normalized(expectedLabel),'规格或数量展示不符')
  check(await d.locator('.item > div + b').innerText()===money(expected.priceFen*expected.quantity),'小计不符')
  check(await d.locator('.item h2').innerText()===money(expected.totalFen),'详情总额不符')
  check(await d.locator('.receipt b').innerText()===money(0),'实付金额不为零')
  check(!await d.locator('form,input').count()&&!await button(d,ui.shipment).count(),'未付款出现发货控件')
  await noCreate(u)
  await capture(d,[summary.locator('h3'),summary.locator('p')])
  await button(d,ui.close).click()
  await d.waitFor({state:'detached'})
  u.detail=o
  return '详情同单，明细 1 行 × '+expected.quantity+'，应付 '+money(o.totalFen)+'，未付款，实付 0 分，发货控件 0 个'
}
async function inbox(u){
  const p=u.page
  if(u.dispatch){
    check(!await p.locator('nav,aside,.message').count(),'发货工作台存在经营导航或消息')
    check(!u.requests.some(r=>r.endpoint==='messages'),'调用了消息接口')
    return '仅发货工作台，经营导航、消息入口和消息请求均为 0'
  }
  const list=u.messages.filter(m=>m.orderId===orderId)
  check(list.length===1,'新单消息数量不为一')
  check(list[0].totalFen===expected.totalFen&&list[0].customerName===expected.customerName,'新单消息数据不一致')
  await button(p.locator('nav'),ui.messages).click()
  const message=p.locator('.message').filter({hasText:orderId})
  await message.waitFor()
  check(await message.count()===1,'消息界面显示条数不一致')
  const title=message.locator('div > b')
  check(!list[0].read && await message.getByLabel(ui.unread).count()===1,'收件箱未读状态不一致')
  check((await title.innerText()).includes(expected.customerName),'消息客户名称不一致')
  check(await message.locator(':scope > b').innerText()===money(expected.totalFen),'消息金额不一致')
  check(!u.blocked,'触发了未授权请求')
  await capture(message,[title])
  return ui.role[u.role]+'消息列表显示 1 条同单未读通知，客户和金额匹配，已读写入 0 次'
}
async function restrictions(){
  for(const u of users){
    check(!u.blocked&&u.screens>=3,'出现受限请求或缺少页面检查')
    check(!u.requests.some(r=>r.method!=='GET'&&r.endpoint!=='login'),'发现业务写请求')
  }
  return '3 个角色共检查 '+users.reduce((s,u)=>s+u.screens,0)+' 个页面状态，无代下单、确认收款、创建订单、支付、发货或小程序请求'
}
async function crosscheck(){
  const snapshots=new Set()
  for(const u of users){
    const p=u.page
    const [rows]=await Promise.all([response(p,paths.orders),button(p,ui.refresh).click()])
    await p.locator('section.content[aria-busy=false],main.dispatch-inner[aria-busy=false]').waitFor()
    for(const o of [listOrder(u.initial),u.detail,listOrder(rows)])snapshots.add(compareOrder(o))
    if(!u.dispatch)await findOrder(u)
    else check(await button(p.locator('tbody'),orderId).count()===1,'发货页刷新后列表未保留目标订单')
  }
  check(snapshots.size===1,'同一订单跨角色结果不一致')
  return '3 个角色共 9 次列表、详情与刷新响应均与小程序下单结果匹配，创建时间相同，刷新后各 1 条，未付款'
}
async function endSessions(){
  const failed=[]
  for(const u of users){
    if(!u.authenticated){failed.push(u.role);continue}
    try{
      const p=u.page
      await Promise.all([response(p,paths.logout,'DELETE'),button(p,ui.logout).click()])
      await p.locator('.login form').waitFor()
      check(!await p.locator('.profile,.message,tbody').count(),'退出后仍有业务视图')
      check(await p.evaluate(()=>!localStorage.length&&!sessionStorage.length&&!document.cookie),'存在浏览器存储')
      check(!u.errors&&!u.blocked,'页面异常或出现受限请求')
    }catch{failed.push(u.role)}
  }
  check(!failed.length,'退出或会话核对未通过 '+failed.join('、'))
  return '3 次退出返回 200，登录页重现，临时会话无残留，浏览器未捕获页面异常或受限请求'
}
function finish(){
  check(results.length===ids.length,'用例总数不符')
  const counts=['PASS','FAIL','BLOCKED'].map(k=>k+' '+results.filter(x=>x.status===k).length).join('　')
  const lines=['# 小程序下单后的管理网页验证 · '+round,'',
    '执行时间 '+started.toISOString()+' 至 '+new Date().toISOString()+'（UTC）。','',counts+'。','',
    'Chrome '+browser.version()+' 的三个独立会话使用同一台本机 Go 服务和 SQLite 中的小程序新订单。模拟订单号 `'+orderId+'`，应付 '+money(expected.totalFen)+'。核对网页和接口响应，消息仅查看列表。未创建第二笔订单，未点击消息或触发收款、发货。','',
    '[网页联调用例](../web-cases.md) SHA-256 为 `'+createHash('sha256').update(cases).digest('hex')+'`。记录位于本机 `'+evidence.replace(root,'')+'`，行号指向 events.jsonl。requests.json 仅含请求方法、名称与计数。','',
    '| ID | 结果 | 实际行为 | 证据 |','| --- | --- | --- | --- |',
    ...results.map((r,i)=>'| '+r.id+' | '+r.status+' | '+r.actual+' | 事件 '+(i+1)+(existsSync(evidence+r.id+'.png')?'、'+r.id+'.png':'')+' |'),'']
  const traffic=users.map(u=>({role:u.role,requests:u.requests,blocked:u.blocked,errors:u.errors}))
  writeFileSync(evidence+'requests.json',JSON.stringify(traffic,null,2),{flag:'wx'})
  mkdirSync(docs+round,{recursive:true})
  writeFileSync(report,lines.join('\n'),{flag:'wx'})
  console.log(counts)
  if(results.some(r=>r.status!=='PASS'))process.exitCode=1
}
try{
  browser=await chromium.launch({channel:'chrome'})
  for(const [index,u] of users.entries()){
    const first=index*3+1
    await step(()=>list(u))
    await step(()=>detail(u),[first])
    await step(()=>inbox(u),[first])
  }
  await step(restrictions,[2,5,8])
  await step(crosscheck,[2,5,8])
  await step(endSessions)
  finish()
}finally{await browser?.close()}
