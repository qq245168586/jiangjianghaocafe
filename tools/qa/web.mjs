// Web acceptance suite. All identities, shipments and OTPs live only in a disposable loopback service.
import { chromium } from 'playwright'
import { createServer } from 'node:net'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID, randomInt, createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

process.umask(0o077)
const root = fileURLToPath(new URL('../../', import.meta.url))
const round = process.argv[2]
if (!/^round-\d{2}$/.test(round)) throw Error('Expected round-NN')
const docs = root + 'docs/qa/2026-12-20/'
const cases = readFileSync(docs + 'cases/web.md', 'utf8')
const known = [...cases.matchAll(/^\| (WEB-\d+) \|/gm)].map(m=>m[1])
const dir = root + '.local/qa-20261220/' + round + '/web/'
const report = docs + round + '/web.md'
if (existsSync(report) || existsSync(dir+'events.jsonl')) throw Error('Round exists. Use a new round ID.')
const readJSON = file => JSON.parse(readFileSync(root + file))
const ui = readJSON('packages/staff/resources/zh-CN.json')
const fixture = readJSON('server/internal/commerce/demo.json')
const customer = fixture.customers.find(x=>x.salesId==='sales')
const staff = '/api/v1/staff/'
const common = '/api/v1/common/'
const paths = {sessions:staff+'sessions', employees:staff+'employees', customers:staff+'customers',
  sales:staff+'sales', profile:staff+'profile', orders:staff+'orders', logout:common+'sessions/current'}
const data = [
  {name:'销售甲',role:'SALES'}, {name:'销售乙',role:'SALES'}, {name:'订单管理员丙',role:'ORDER_MANAGER'},
].map((row,i)=>({...row,phone:'1380000980'+(i+1), password:randomUUID(), version:1}))
const [a,b,c] = data
const owner = {name:'老板',phone:fixture.mobiles.admin,password:randomUUID(),id:'admin',role:'ADMIN'}
const otp = String(randomInt(100000,1000000))
const secrets = new Set([owner.password, otp,owner.phone,...data.flatMap(u=>[u.password,u.phone])])
const retain = secret => { if(secret)secrets.add(secret); return secret }
const scrub = text => {
  for (const word of secrets) text = text.replaceAll(word, '[hidden]')
  return text.replace(/1\d{10}/g,'[mobile]').replace(/[a-z\d_-]{30,}/ig, '[hidden]')
}
const started = new Date()
const results = [], traces = [], children = [], traffic = [], defects = []
const testBinary = dir+'web-go'
let browser, base, web, goProcess, active, rawLeak = false
const require = createRequire(root + 'apps/web/package.json')
const {buildSync} = require('esbuild')
const {outputFiles:[moduleFile]}=buildSync({entryPoints:[root+'packages/client/envelope.ts'],bundle:true,
  write:false,platform:'node',format:'esm',target:'node22'})
const {sealCredentials,CredentialPurpose} = await import('data:text/javascript;base64,'+Buffer.from(moduleFile.contents).toString('base64'))
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([k])=>[
  'HOME','PATH','USER','LANG','LC_ALL','TMPDIR','TMP','TEMP','GOPATH','GOROOT','GOMODCACHE','SHELL'
].includes(k)))
function start(exe,args,cwd,extra) {
  const p = spawn(exe,args,{cwd,env:{...childEnv,...extra},stdio:['ignore','pipe','pipe']})
  children.push(p)
  p.stderr.on('data', d=>appendFileSync(dir+'bootstrap.log',scrub(d.toString())))
  return p
}
async function port(host, number=0){
  return new Promise((resolve,reject)=>{
    const s=createServer()
    s.once('error',reject)
    s.listen(number,host,()=>{const n=s.address().port;s.close(()=>resolve(n))})
  })
}
async function ready(url) {
  for(let n=0;n<100;n++){
    if(children.some(p=>p.exitCode!==null)) throw Error('Child exited on bootstrap')
    if(await fetch(url).then(x=>x.ok,()=>false)) return
    await pause(120)
  }
  throw Error('Loopback service failed to start')
}
async function setup() {
  mkdirSync(dir,{recursive:true})
  const host='127.0.0.1'
  let viteHost=host
  try{await port(host,5173)}catch(err){if(err.code!=='EADDRINUSE') throw err;viteHost='::1';await port(viteHost,5173)}
  const goPort=await port(host)
  web='http://'+(viteHost===host?host:'[::1]')+':5173'
  base='http://'+host+':'+goPort
  execFileSync(existsSync(root+'.tools/go/bin/go')?root+'.tools/go/bin/go':'go',['build','-o',testBinary,'./cmd/cafe'],{
    cwd:root+'server',env:{...childEnv,GOCACHE:root+'server/.local/build'}
  })
  goProcess=start(testBinary,[],root+'server',{CAFE_PORT:String(goPort),CAFE_ADMIN_PASSWORD:owner.password,
    CAFE_SALES_PASSWORD:randomUUID(),CAFE_ORDER_PASSWORD:randomUUID(),CAFE_BUYER_CODE:randomUUID(),
    CAFE_STATE:'',CAFE_MOCK_OTP:otp,CAFE_MOCK_SCENARIOS:'1'})
  createInterface({input:goProcess.stdout}).on('line',line=>{
    if([...secrets].some(secret=>line.includes(secret)))rawLeak=true
    if(!line.startsWith('{'))return
    const event=JSON.parse(line)
    const allowed=['time','request_id','login_id','user_id','role','client','client_version','method','route','status','duration_ms']
    if(Object.keys(event).some(k=>!allowed.includes(k))){rawLeak=true;return}
    traces.push(event)
    appendFileSync(dir+'go.jsonl',JSON.stringify(event)+'\n')
  })
  start('./node_modules/.bin/vite',['--host',viteHost],root+'apps/web',{VITE_API_BASE_URL:base}).stdout.resume()
  await Promise.all([ready(base+'/healthz'), ready(web)])
  browser=await chromium.launch({channel:'chrome'})
}
function check(ok,why){if(!ok)throw new Error(why)}
function eq(actual,expected,field){
  check(actual===expected,field+' 实际 '+String(actual)+'，预期 '+String(expected))
}
async function page(){
  const p=await browser.newPage({viewport:{width:1440,height:1000}})
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>defects.push(scrub(e.message)))
  p.on('response',r=>{
    if(r.url().startsWith(base+'/api/')){
      const route=new URL(r.url()).pathname.replace(/\/[a-f0-9]{32}(?=\/|$)/gi,'/{id}')
      traffic.push({id:active,method:r.request().method(),route,status:r.status()})
    }
  })
  await p.goto(web)
  await p.locator('.login form').waitFor()
  return p
}
const button = (where,name)=>where.getByRole('button',{name,exact:true})
const exact = (where,text)=>where.getByText(text,{exact:true}).first()
const nav = (p,name)=>button(p.locator('nav'),name).click()
const dialog = p=>p.locator('dialog .drawer')
const close = async p=>{await button(dialog(p),ui.close).click();await dialog(p).waitFor({state:'detached'})}
const members = p=>p.locator('.team-members tbody tr')
const countPost = route=>traffic.filter(r=>r.method==='POST' && r.route===route).length
const snap = async p=>{
  if(await p.locator('input[type=password]').count()) return
  await p.screenshot({path:dir+active+'.png',mask:[p.locator('input[type=tel]'),p.locator('.team-members tbody tr td:nth-child(2)'),p.locator('.team-members .notice')]})
}
async function respond(p,method,route,action,expected=200){
  const [res]=await Promise.all([p.waitForResponse(r=>r.request().method()===method && r.url()===base+route),action()])
  eq(res.status(),expected,method+' '+route)
  return res
}
async function signIn(p,user,expected=200,password=user.password) {
  const account=user===owner?'admin':user.phone
  await p.locator('.login input').first().fill(account)
  await p.locator('.login input').last().fill(password)
  const r=await respond(p,'POST',paths.sessions,()=>button(p,ui.login).click(),expected)
  const raw=r.request().postData()
  check(/^\{"envelope":"[\w-]+(?:\.[\w-]+){4}"\}$/.test(raw) && !raw.includes(password),'登录体没有完整使用信封')
  if(expected!==200){
    await p.locator('.login [role=alert]').waitFor()
    eq(await p.locator('.profile').count(),0,'拒绝后工作台数量')
    return
  }
  const s=await r.json()
  eq(s.user.id,user.id,'登录 ID')
  eq(s.user.role,user.role,'登录角色')
  user.token=retain(s.token)
  user.page=p
  await exact(p.locator('.profile'),ui.role[user.role]).waitFor()
  await p.locator('h1').filter({hasText:user===owner?ui.home:user===c?ui.dispatch:ui.workspace}).waitFor()
}
async function call(route,who,body,method=body?'POST':'GET',expected=200){
  const headers={}
  if(who)headers.Authorization='Bearer '+who.token
  if(body)headers['Content-Type']='application/json'
  const res=await fetch(base+route,{method,headers,body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(6000)})
  traffic.push({id:active,method,route:route.replace(/\/[a-f0-9]{32}(?=\/|$)/gi,'/{id}'),status:res.status,assisted:true})
  eq(res.status,expected,method+' '+route)
  const result=await res.json()
  return result
}
async function proof(user,kind){
  const who=kind==='STEP_UP'?user:null
  const req=await call(common+'challenges',who,{mobile:user.phone,purpose:kind})
  const done=await call(common+'verifications',who,{challengeId:req.id,code:otp})
  return retain(done.proof)
}
async function activate(user){
  const grant=await proof(user,'ACTIVATE')
  const key=await call(staff+'login-challenge')
  const protectedBody=await sealCredentials(key,{proof:grant,newPassword:user.password},CredentialPurpose.reset)
  const result=await call(staff+'password',null,protectedBody)
  eq(result.state,'ACTIVE','激活状态');eq(result.id,user.id,'激活用户')
  user.version=result.version
}
async function setStatus(user,status,expected=200,verification='STEP_UP'){
  const body={status,version:user.version}
  if(verification==='STEP_UP')body.proof=await proof(owner,'STEP_UP')
  else if(verification==='INVALID')body.proof=retain(randomUUID())
  else eq(verification,'MISSING','验证输入类型')
  const result=await call(paths.employees+'/'+user.id+'/status',owner,body,'PUT',expected)
  if(expected===200){
    eq(result.state,status,'后台状态')
    eq(result.id,user.id,'状态变更用户')
    user.version=result.version
  }
}
const people=()=>call(paths.employees,owner)
const inviteButton=()=>button(owner.page,ui.inviteEmployee)
async function inviteForm(){
  const p=owner.page
  if(!await dialog(p).isVisible())await inviteButton().click()
  const d=dialog(p)
  await d.waitFor()
  return {name:d.getByLabel(ui.employeeName),phone:d.getByLabel(ui.employeePhone),role:d.getByLabel(ui.employeeRole),send:button(d,ui.sendInvite)}
}
async function invite(u,expected=200){
  const p=owner.page
  const f=await inviteForm()
  await f.name.fill(' '+u.name+' ')
  await f.phone.fill(u.phone)
  await f.role.selectOption(u.role)
  const r=await respond(p,'POST',paths.employees,()=>f.send.click(),expected)
  eq(r.request().postDataJSON().role,u.role,'邀请岗位')
  if(expected!==200){
    await dialog(p).locator('[role=alert]').waitFor()
    await close(p)
    return
  }
  const ack=await r.json()
  eq(ack.state,'INVITED','邀请状态')
  check(!!ack.id,'没有新账号')
  u.id=ack.id
  const row=members(p).filter({hasText:u.name})
  await row.waitFor()
  eq(await row.count(),1,'同名行数')
  const values=await row.locator('td').allTextContents()
  eq(values[0],u.name,'去空格姓名');eq(values[1],ack.id,'新增行账号')
  eq(values[2],ui.role[u.role],'新增行角色')
  eq(await row.locator('button').count(),0,'未激活员工查看客户按钮数')
  check((await p.locator('.team-members [role=status]').filter({hasText:ui.invited}).innerText()).includes(ack.id),'新增员工提示账号有误')
  await snap(p)
}
async function refresh(p){
  await respond(p,'GET',paths.orders,()=>button(p,ui.refresh).click())
  await p.locator('section.content[aria-busy=false],main.dispatch-inner[aria-busy=false]').waitFor()
}
async function candidates(){
  await refresh(owner.page)
  return owner.page.getByLabel(ui.sales,{exact:true}).locator('option').evaluateAll(rows=>rows.map(x=>x.value))
}
async function noResults(u){
  await signIn(u.page,u)
  const p=u.page
  eq(await button(p,ui.staffTeam).count(),0,'销售员工管理按钮数')
  await nav(p,ui.customers)
  await exact(p,ui.noCustomers).waitFor()
  await nav(p,ui.orders)
  await exact(p,ui.noOrders).waitFor()
  for(const endpoint of [paths.customers,paths.orders])eq((await call(endpoint,u)).length,0,'新销售列表条数')
  await snap(p)
}
const segment = status=>c.page.locator('.segments button[data-status="'+status+'"]')
const resultsById = new Map()
async function step(n,run,requires=[]){
  const id='WEB-'+String(n).padStart(3,'0')
  eq(known[results.length],id,'用例清单')
  active=id
  const before=traffic.length
  const begin=Date.now()
  const missing=requires.map(i=>'WEB-'+String(i).padStart(3,'0')).filter(k=>resultsById.get(k)!=='PASS')
  let status='PASS', actual
  if(missing.length){status='BLOCKED';actual='依赖未通过 '+missing.join('、')}
  else{
    try{actual=await run()}catch(e){
      status='FAIL'
      actual=scrub(e.message).split('\n')[0].slice(0,180)
      const where=(e.stack||'').split('\n').find(line=>line.includes('web.mjs:'))
      appendFileSync(dir+'failures.log',id+' '+actual+' '+scrub(where||'')+'\n')
    }
  }
  const event={id,status,actual,elapsed_ms:Date.now()-begin,requests:traffic.slice(before)}
  results.push(event)
  resultsById.set(id,status)
  appendFileSync(dir+'events.jsonl',JSON.stringify(event)+'\n')
  console.log(id,status,actual)
}
const title = (name,p)=>p.getByRole('heading',{name,exact:true})
const ids = list=>list.map(u=>u.id).sort().join(',')
async function logout(user) {
  const p=user.page
  await respond(p,'DELETE',paths.logout,()=>button(p,ui.logout).click())
  await p.locator('.login form').waitFor()
  await call(paths.profile,user,undefined,'GET',401)
  const storage = await p.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage),document.cookie]))
  check(!storage.includes(user.password) && !storage.includes(user.token),'浏览器持久存储含凭据')
}
async function runAccounts(){
  let baseline, oldB, total, selectedOrder
  const p=await page()
  await step(1,async()=>{
    const form=p.locator('.login form')
    await button(form,ui.login).click()
    eq(await form.locator('input[required]').count(),2,'必填字段数量')
    eq(await form.locator('input[type=password]').count(),1,'密码框数量')
    eq(await form.locator('button').count(),1,'表单按钮数')
    eq(await p.locator('select').count(),0,'角色控件数')
    eq(countPost(paths.sessions),0,'空表单请求数')
    return '两个必填字段，密码掩码，无角色下拉，空提交 0 次请求'
  })
  await step(2,async()=>{
    await signIn(p,owner,401,retain(randomUUID()))
    return '错误口令仅发送 JWE，401，提示错误并停留登录页'
  })
  await step(3,async()=>{
    await signIn(p,owner)
    const response=await respond(p,'GET',paths.employees,()=>nav(p,ui.staffTeam))
    const initial=await response.json()
    baseline=initial.length
    await members(p).first().waitFor()
    const rendered=await members(p).locator('td:nth-child(2)').allTextContents()
    eq(rendered.sort().join(','),ids(initial),'员工表 ID 集合')
    check(['admin','sales','orders'].every(id=>rendered.includes(id)),'预置账号缺失')
    await snap(p)
    return 'JWE 登录 200，老板经营页正常，员工表 '+baseline+' 行，账号集合一致'
  })
  await step(4,async()=>{
    let f=await inviteForm()
    eq((await f.role.locator('option').evaluateAll(rows=>rows.map(x=>x.value))).join(','),'SALES,ORDER_MANAGER','邀请岗位')
    await f.name.fill(a.name)
    await f.phone.fill(a.phone)
    await f.role.selectOption(c.role)
    await exact(dialog(p),ui.dispatchInvitationHint).waitFor()
    await close(p)
    f=await inviteForm()
    eq(await f.role.inputValue(),a.role,'默认角色')
    eq((await f.name.inputValue())+(await f.phone.inputValue()),'','重开残留')
    await snap(p)
    return '仅销售和订单管理员，切换提示生效，重开恢复销售且字段清空'
  },[3])
  await step(5,async()=>{
    const f=await inviteForm(), before=countPost(paths.employees)
    for(const [n,t] of [['',a.phone],[a.name,''],[a.name,'123'],[a.name,'13800000abc']]){
      await f.name.fill(n)
      await f.phone.fill(t)
      await f.send.click()
      check(!await dialog(p).locator('form').evaluate(form=>form.checkValidity()),'无效资料被接受')
    }
    eq(countPost(paths.employees),before,'非法提交后的请求计数')
    return '4 组缺失或格式错误全部拦截，新增请求 0 次'
  },[3])
  await step(6,async()=>{
    const f=await inviteForm()
    await f.name.fill('   ')
    await f.phone.fill(a.phone)
    const before=countPost(paths.employees)
    await f.send.click()
    if(await dialog(p).locator('form').evaluate(form=>form.checkValidity()))await dialog(p).locator('[role=alert]').waitFor()
    eq((await people()).length,baseline,'员工数')
    await close(p)
    return '空白姓名未创建员工，人员数仍为 '+baseline+'；'+(countPost(paths.employees)>before?'接口拒绝并显示提示':'页面校验拦截')
  },[3])
  await step(7,async()=>{
    await invite(a)
    eq((await people()).length,baseline+1,'新增后员工数')
    return '销售甲新增 1 行，INVITED，姓名已去空格，提示与接口账号一致'
  },[3])
  await step(8,async()=>{
    await invite({...c,phone:a.phone},409)
    eq((await people()).length,baseline+1,'重复提交后的员工数')
    eq(await members(p).count(),baseline+1,'重复后的页面行数')
    return '跨岗位重复手机号返回 409，弹窗显示错误，员工数未增加'
  },[7])
  await step(9,async()=>{
    await invite(b)
    check(a.id!==b.id,'甲乙账号重复')
    eq(await members(p).filter({hasText:a.name}).count(),1,'甲的行数')
    return '销售乙新增为 INVITED，甲乙账号独立，各显示一行'
  },[7])
  await step(10,async()=>{
    await invite(c)
    eq(new Set(data.map(x=>x.id)).size,3,'新增账号去重数量')
    eq(await members(p).count(),baseline+3,'提交后页面人数')
    eq((await people()).length,baseline+3,'后台人数')
    return '订单管理员丙创建为 INVITED，无查看客户按钮，员工总数 '+(baseline+3)
  },[9])
  await step(11,async()=>{
    await nav(p,ui.customers)
    const options=await candidates()
    check(!data.some(u=>options.includes(u.id)),'未激活角色进入销售列表')
    const rejected=await page()
    await signIn(rejected,a,401)
    await rejected.close()
    return '未激活的三人均不在归属列表，甲手机号登录返回 401'
  },[10])
  await step(12,async()=>{
    const before=(await people()).length
    await call(paths.employees,owner,{role:owner.role,name:'新老板',phone:'13800009809'},'POST',403)
    eq((await people()).length,before,'员工数')
    await nav(p,ui.staffTeam)
    const f=await inviteForm()
    eq(await f.role.locator('option[value=ADMIN]').count(),0,'老板岗位选项')
    await close(p)
    return '网页无老板岗位，辅助接口缺少二次验证返回 403，人数不变'
  },[3])
  await step(13,async()=>{
    for(const u of data)await activate(u)
    await call(common+'challenges',null,{mobile:a.phone,purpose:'ACTIVATE'},'POST',409)
    return '接口辅助完成 3 次独立激活，均为 ACTIVE，已激活手机号再次申请返回 409'
  },[10])
  await step(14,async()=>{
    await nav(p,ui.customers)
    const options=await candidates()
    check([owner,a,b].every(u=>options.includes(u.id)) && !options.includes(c.id),'可分配人员范围不符')
    return '归属候选有老板、甲、乙，不含丙，无额外审批'
  },[13])
  await step(15,async()=>{
    a.page=await page()
    await noResults(a)
    return '甲手机号登录成功，销售角色，无员工菜单，客户和订单均为 0'
  },[13])
  await step(16,async()=>{
    await nav(p,ui.customers)
    await exact(p,customer.name).click()
    const sheet=dialog(p)
    await sheet.locator('select').selectOption(a.id)
    const res=await respond(p,'PUT',paths.customers+'/'+customer.id+'/sales',()=>button(sheet,ui.transfer).click())
    eq((await res.json()).salesId,a.id,'转移后归属')
    await exact(p,ui.transferred).waitFor()
    await refresh(a.page)
    await nav(a.page,ui.customers)
    await exact(a.page,customer.name).waitFor()
    eq(await a.page.locator('tbody tr').count(),1,'甲客户数量')
    await snap(a.page)
    return '老板转移成功，甲刷新后仅看到指定的 1 家客户'
  },[14,15])
  await step(17,async()=>{
    b.page=await page()
    await noResults(b)
    eq(await exact(b.page,customer.name).count(),0,'甲客户信息外泄条数')
    return '乙独立销售账号登录，客户与订单均空，甲客户不可见'
  },[13])
  const deniedInvite=who=>call(paths.employees,who,{name:'越权测试员工',role:a.role,phone:'13800009808'},'POST',403)
  await step(18,async()=>{
    for(const u of [a,b]){
      await call(paths.employees,u,undefined,'GET',403)
      await deniedInvite(u)
      eq(await button(u.page,ui.inviteEmployee).count(),0,'销售新增员工入口')
    }
    eq((await people()).length,baseline+3,'员工数')
    return '甲乙各 2 次读取或邀请均为 403，无邀请入口，员工数不变'
  },[15,17])
  await step(19,async()=>{
    await signIn(await page(),c)
    eq(await segment('TO_SHIP').getAttribute('aria-pressed'),'true','默认筛选')
    eq(await c.page.locator('aside,nav,.catalogue-tools,.team-members,.overview').count(),0,'越权模块数')
    await snap(c.page)
    return '丙手机号登录发货工作台，默认待发货，无管理或销售导航'
  },[13])
  await step(20,async()=>{
    total=await call(paths.orders,owner)
    check(total.length>0,'无订单')
    await segment('').click()
    const rows=await c.page.locator('.dispatch tbody .link').allTextContents()
    eq(rows.sort().join(','),ids(total),'全部订单 ID 集合')
    const search=c.page.getByRole('searchbox')
    await search.fill(total[0].id.toLowerCase())
    eq(await c.page.locator('.dispatch tbody tr').count(),1,'小写搜索结果数')
    await exact(c.page,total[0].id).waitFor()
    await search.fill('')
    return '丙与老板可见的 '+total.length+' 笔订单 ID 一致，小写精确搜索命中 1 笔'
  },[19])
  async function open(status) {
    const order=total.find(o=>o.status===status)
    check(order,'缺少 '+status+' 订单')
    await segment(status).click()
    const r=await respond(c.page,'GET',paths.orders+'/'+order.id+'/payment',()=>exact(c.page,order.id).click())
    await exact(dialog(c.page),ui.paidAmount).waitFor()
    return [order,await r.json()]
  }
  await step(21,async()=>{
    const [order,pay]=await open('UNPAID')
    eq(pay.paidFen,0,'未付金额')
    eq(await dialog(c.page).locator('form,input').count(),0,'未付款发货表单数')
    eq(await c.page.getByRole('button',{name:/确认收款/}).count(),0,'确认收款按钮数')
    await snap(c.page)
    await close(c.page)
    return order.id+' 实付 0 分，未显示发货表单和人工收款入口'
  },[20])
  await step(22,async()=>{
    const [order,pay]=await open('TO_SHIP')
    selectedOrder=order
    eq(pay.paidFen,order.totalFen,'已收金额')
    check(pay.paidFen>0,'已付单金额不正确')
    const d=dialog(c.page)
    eq(await d.getByRole('button',{name:/打印|确认收款/}).count(),0,'不应显示的操作')
    const path=paths.orders+'/'+order.id+'/shipment'
    const before=countPost(path)
    await button(d,ui.shipment).click()
    check(!await d.locator('form').evaluate(form=>form.checkValidity()),'空物流表单未阻止')
    eq(countPost(path),before,'物流提交数')
    await snap(c.page)
    return order.id+' 实付 '+pay.paidFen+' 分，与总额相同，无打印或人工收款，空表单零提交'
  },[21])
  await step(23,async()=>{
    const d=dialog(c.page), tracking='SFTEST20261220'
    await d.getByLabel(ui.carrier).fill('模拟快递')
    await d.getByLabel(ui.trackingNo).fill(tracking)
    const path=paths.orders+'/'+selectedOrder.id+'/shipment'
    const r=await respond(c.page,'POST',path,()=>button(d,ui.shipment).click())
    eq((await r.json()).status,'SHIPPED','发货结果')
    await exact(c.page,ui.shipDone).waitFor()
    await segment('SHIPPED').click()
    await exact(c.page,selectedOrder.id).click()
    await exact(d,tracking).waitFor()
    eq(await d.locator('form').count(),0,'重复发货表单数')
    eq(countPost(path),1,'发货次数')
    await snap(c.page)
    await close(c.page)
    return '1 次提交转为 SHIPPED，单号回显一致，详情无重复发货表单'
  },[22])
  await step(24,async()=>{
    for (const path of [paths.customers,paths.employees,staff+'catalog'])await call(path,c,undefined,'GET',403)
    await deniedInvite(c)
    eq((await people()).length,baseline+3,'员工数')
    return '客户、员工、后台商品、邀请共 4 次返回 403，人数不变'
  },[19])
  await step(25,async()=>{
    oldB={token:b.token}
    await setStatus(b,'FROZEN',400,'MISSING')
    await setStatus(b,'FROZEN',403,'INVALID')
    eq((await call(paths.profile,b)).id,b.id,'未验证时乙应保持在线')
    await setStatus(b,'FROZEN')
    if(!await b.page.locator('.login form').isVisible())await button(b.page,ui.refresh).click()
    await b.page.locator('.login form').waitFor()
    await call(paths.profile,oldB,undefined,'GET',401)
    return '缺 proof 返回 400，无效 proof 返回 403，乙保持在线。STEP_UP 有效返回 200 并冻结，旧会话 401，乙回到登录页'
  },[17])
  await step(26,async()=>{
    await signIn(b.page,b,401)
    return '冻结后即使口令正确仍为 401，显示登录错误'
  },[25])
  await step(27,async()=>{
    await setStatus(b,'ACTIVE')
    await signIn(b.page,b)
    await call(paths.profile,oldB,undefined,'GET',401)
    return '恢复为 ACTIVE，乙原密码重新登录 200，旧会话仍为 401'
  },[25])
  await step(28,async()=>{
    await setStatus(b,'DISABLED')
    await signIn(await page(),b,401)
    await setStatus(b,'ACTIVE',409)
    return 'DISABLED 后再次登录 401，直接恢复被拒绝 409'
  },[27])
  await step(29,async()=>{
    await setStatus(a,'DISABLED',409)
    eq((await call(paths.profile,a)).id,a.id,'本人资料')
    eq((await call(paths.customers,a))[0].id,customer.id,'绑定客户')
    return '甲名下有客户，停用 409，本人可访问，客户归属未改变'
  },[16])
  await step(30,async()=>{
    for(const person of [a,c,owner])await logout(person)
    return '3 个账号退出成功，原会话全部 401，网页存储未发现口令或令牌'
  },[15,19])
  await step(31,async()=>{
    await pause(120)
    const entries=traces.filter(e=>e.client==='web'&&e.method!=='OPTIONS')
    eq(new Set(traces.map(t=>t.request_id)).size,traces.length,'日志 ID 去重')
    check(!rawLeak && !defects.length,'日志包含受限字段或页面异常')
    const sessions=entries.filter(t=>t.route===paths.sessions && t.status===200)
    check(sessions.length>=5,'成功登录记录不足')
    const expected=new Map([owner,a,b,c].map(u=>[u.id,u.role]))
    for(const t of entries.filter(e=>e.status===200 && e.route!==staff+'login-challenge')){
      const login=sessions.find(s=>s.request_id===t.login_id)
      check(login&&t.user_id===login.user_id&&t.role===expected.get(t.user_id),'请求未正确关联登录')
    }
    eq(entries.filter(e=>e.route===paths.logout && e.status===200).length,3,'成功退出次数')
    return entries.length+' 个网页请求，'+sessions.length+' 次成功登录，3 次退出，身份与会话一致，日志未见明文口令或令牌'
  },[30,27])
}
async function runProducts(){
  const p=await page(), d=dialog(p)
  const category=staff+'categories', catalog=staff+'catalog'
  const kind='手冲器具', product='流光滤杯'
  const card=where=>where.locator('.bean-card').filter({hasText:product})
  const open=()=>button(p,ui.manageCategories).click()
  const add=()=>button(d,ui.newCategory).click()
  const save=()=>button(d,ui.save).click()
  const field=label=>d.getByLabel(label,{exact:true})
  const row=name=>d.locator('.category-row').filter({hasText:name})
  const pair=card(p).locator('.sku').filter({hasText:'双只装'})
  let categoryId,initial,edited
  await step(32,async()=>{
    await signIn(p,owner)
    await nav(p,ui.catalog)
    await p.locator('.bean-card').first().waitFor()
    const old=await p.locator('.bean-card').count()
    check(old>=fixture.products.length,'缺少旧数据')
    await open()
    await exact(d,'咖啡豆').waitFor()
    await add()
    await field(ui.categoryName).fill(kind)
    await field(ui.categoryDescription).fill('滤杯与分享壶')
    await field(ui.categoryTemplate).fill('材质、容量')
    await field(ui.categoryTags).fill('实用、送礼')
    const item=await (await respond(p,'POST',category,save)).json()
    categoryId=item.id
    eq(item.description,'滤杯与分享壶','品类描述')
    eq(item.attributeNames.join(),'材质,容量','属性模板')
    eq(item.tags.join(),'实用,送礼','标签模板')
    await row(kind).waitFor()
    await snap(p)
    return '旧商品 '+old+' 个，品类描述、2 个属性和 2 个标签已保存'
  })
  await step(33,async()=>{
    const before=countPost(category)
    await add()
    await field(ui.categoryName).fill(kind)
    await save()
    await d.getByRole('alert').waitFor()
    eq(countPost(category),before,'同名重复提交')
    await field(ui.categoryName).fill('临时器具')
    const temp=await (await respond(p,'POST',category,save)).json()
    await exact(row('临时器具'),ui.edit).click()
    await field(ui.categoryName).fill('独立器具')
    const url=category+'/'+temp.id
    await respond(p,'PUT',url,save)
    const renamed=row('独立器具')
    await button(renamed,ui.categoryDelete).click()
    await respond(p,'DELETE',url,()=>renamed.locator('.category-confirm .primary').click())
    await renamed.waitFor({state:'detached'})
    await close(p)
    return '重名校验生效；临时品类新增、改名、删除均 200'
  },[32])
  await step(34,async()=>{
    if(await d.isVisible())await close(p)
    await button(p,ui.newBean).click()
    await field(ui.beanName).fill(product)
    await field(ui.category).selectOption(categoryId)
    await field(ui.productDescription).fill('双层陶瓷杯身')
    await field('材质').fill('陶瓷')
    eq(await field(ui.origin).count(),0,'咖啡属性残留')
    eq(await field(ui.attributeName).count(),2,'推荐字段数')
    await button(d,ui.addAttribute).click()
    await field(ui.attributeName).last().fill('釉色')
    await field('釉色').fill('青白')
    await exact(d,'送礼').click()
    await field(ui.productTags).fill('送礼、新品')
    const before=countPost(catalog)
    await button(d,ui.saveDraft).click()
    check(await field(ui.specName).evaluate(input=>input.validity.valueMissing),'规格名称未强制必填')
    eq(countPost(catalog),before,'空规格请求')
    await snap(p)
    return '带出器具 2 个属性，追加釉色与新品标签，缺少规格名时 0 次提交'
  },[32])
  await step(35,async()=>{
    await field(ui.specName).fill('单只装')
    await field(ui.skuPrice).fill('79')
    const before=countPost(catalog)
    const r=await respond(p,'POST',catalog,()=>button(d,ui.saveDraft).click())
    const spec=r.request().postDataJSON().initialSpec
    check(spec.code&&!Object.hasOwn(spec,'stock'),'规格编码或库存提交不符')
    initial=await r.json()
    eq(countPost(catalog),before+1,'商品创建请求数')
    eq(initial.skus.length,1,'首规格数量')
    eq(initial.skus[0].priceFen,7900,'售价')
    eq(initial.skus[0].unlimited,true,'不限量')
    await card(p).waitFor()
    eq(await button(card(p),ui.stockAdjustment).count(),0,'库存操作数')
    const text=await card(p).locator('.sku').innerText()
    check(!text.includes(ui.stock)&&!text.includes(ui.soldOut),'不限量显示库存')
    await snap(p)
    return '1 次请求同时保存商品与首规格，7900 分，自动编码，不限量无库存显示或调整'
  },[34])
  await step(36,async()=>{
    await button(card(p),ui.editBean).click()
    eq(await field('釉色').inputValue(),'青白','釉色回显')
    eq(await field(ui.productTags).inputValue(),'送礼、新品','标签回显')
    const description=d.getByRole('textbox',{name:ui.productDescription,exact:true})
    eq(await description.inputValue(),'双层陶瓷杯身','原描述回显')
    await description.fill('双层青白釉陶瓷滤杯')
    await respond(p,'PUT',catalog+'/'+initial.id,save)
    await exact(card(p),'双层青白釉陶瓷滤杯').waitFor()
    await open()
    await button(row(kind),ui.categoryDelete).click()
    await exact(d,ui.categoryInUse).waitFor()
    eq(await d.locator('.category-confirm .primary').count(),0,'在用品类删除确认')
    await close(p)
    return '属性及标签回显完整，描述已更新，已用品类不提供删除确认'
  },[35])
  await step(37,async()=>{
    await button(card(p),ui.addSpec).click()
    await field(ui.specName).fill('双只装')
    await field(ui.skuPrice).fill('139.99')
    await field(ui.specStock).fill('-1')
    await button(d,ui.saveSpec).click()
    check(await field(ui.specStock).evaluate(input=>input.validity.rangeUnderflow),'未拒绝负数')
    await field(ui.specStock).fill('0')
    const [r]=await Promise.all([p.waitForResponse(r=>r.url().includes('/skus/') && r.request().method()==='PUT'),button(d,ui.saveSpec).click()])
    eq(r.status(),200,'追加规格')
    edited=await r.json()
    eq(edited.available,0,'零库存')
    check(!edited.unlimited&&edited.id!==initial.skus[0].id,'规格未区分')
    await exact(pair,ui.soldOut).waitFor()
    eq(await card(p).locator('.sku').count(),2,'规格行数')
    await snap(p)
    return '拒绝负数，0 显示售罄，首规格与追加规格编码不同'
  },[36])
  const editStock=async value=>{
    await button(pair,ui.editSpec).click()
    await field(ui.specStock).fill(value)
    const response=await respond(p,'PUT',catalog+'/'+initial.id+'/skus/'+edited.id,()=>button(d,ui.saveSpec).click())
    const input=response.request().postDataJSON()
    eq(input.previousStock,edited.available,'原库存')
    eq(input.version,edited.specVersion,'编辑版本')
    edited=await response.json()
  }
  await step(38,async()=>{
    await editStock('7')
    await exact(pair,'7').waitFor()
    await button(card(p),ui.publish).click()
    await button(card(p),ui.unlist).waitFor()
    await p.getByLabel(ui.categoryFilter).selectOption(categoryId)
    await p.getByLabel(ui.beanSearch).fill('青白')
    eq(await p.locator('.bean-card').count(),1,'筛选结果')
    await exact(pair,'7').waitFor()
    await snap(p)
    return '携带版本与原库存 0，库存改为 7 后上架，按品类及釉色筛到 1 个商品'
  },[37])
  await step(39,async()=>{
    const rep=await page()
    await signIn(rep,a)
    await nav(rep,ui.catalog)
    await card(rep).waitFor()
    eq(await card(rep).locator('.sku').count(),2,'销售可见规格')
    for(const label of [ui.newBean,ui.manageCategories,ui.editBean,ui.stockAdjustment,ui.editSpec,ui.addSpec])eq(await button(rep,label).count(),0,'写入控件')
    const rows=(await call('/api/v1/mini/products')).filter(s=>s.productId===initial.id)
    eq(rows.length,2,'采购侧规格数')
    check(rows.some(x=>x.priceFen===7900&&x.unlimited)&&rows.some(x=>x.priceFen===13999&&x.available===7),'采购侧库存和售价不符')
    await snap(rep)
    await logout(a)
    return '销售只读，两规格；采购接口分别为 7900 分不限量、13999 分库存 7'
  },[38,15])
  await step(40,async()=>{
    await editStock('')
    await p.setViewportSize({width:390,height:844})
    const reload=await respond(p,'GET',catalog,()=>button(p,ui.refresh).click())
    const row=(await reload.json()).find(x=>x.id===initial.id)
    check(row.skus.length===2 && row.skus.every(s=>s.unlimited),'清空后未恢复不限量')
    await card(p).waitFor()
    eq(await button(card(p),ui.stockAdjustment).count(),0,'库存调整按钮数')
    check(!(await card(p).locator('.sku').allTextContents()).some(s=>s.includes(ui.stock)||s.includes(ui.soldOut)),'清空后仍显示库存')
    check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'页面横向溢出')
    await snap(p)
    await logout(owner)
    return '库存清空后重新读取，2 个规格均不限量，库存控件已隐藏，390 像素宽无溢出'
  },[38])
}
function finish(){
  const counts=['PASS','FAIL','BLOCKED'].map(label=>label+' '+results.filter(r=>r.status===label).length)
  const hash=createHash('sha256').update(cases).digest('hex')
  const evidence=dir.replace(root,'')
  const lines=[
    '# 网页管理端测试报告 · '+round,'',
    '实际执行时间 '+started.toISOString()+' 至 '+new Date().toISOString()+'（UTC）。',
    '',counts.join('　')+'　共 '+results.length+' 项。','',
    '使用 Playwright 驱动本机 Chrome '+browser.version()+'，连接 React 页面与独立 Go 内存模拟库。账号邀请、登录、发货、品类和商品编辑由网页完成。激活、状态管理、权限和采购数据核对由本机接口辅助，未调用真实短信或共享环境。','',
    '[用例 V1](../cases/web.md) 的 SHA-256 为 `'+hash+'`。本轮原始脱敏事件和截图仅保存于本机 `'+evidence+'`。事件行号对应 `events.jsonl`，日志交叉核对见 `go.jsonl`。','',
    'WEB-025 按 [OpenAPI](../../../../contracts/openapi.json) 的 StaffChange 约定澄清首轮判定，proof 为必填非空字符串。缺字段应返回 400，无有效二次验证凭据（提交无效非空值）应返回 403，提交有效 STEP_UP 凭据应返回 200。三种请求均保留。WEB-036 改用文本框的无障碍名称定位有初始值的商品描述，并核对原文与保存结果。','',
    '| ID | 结果 | 实际行为 | 证据 |','| --- | --- | --- | --- |',
    ...results.map((r,i)=>'| '+r.id+' | '+r.status+' | '+r.actual.replaceAll('|','／')+' | 事件 '+(i+1)+(existsSync(dir+r.id+'.png')?'、'+r.id+'.png':'')+' |'),
    '','## 偏差和阻塞','',
  ]
  const problems=results.filter(r=>r.status!=='PASS')
  lines.push(...(problems.length?problems.map(r=>'- '+r.id+'　'+r.status+'　'+r.actual):['本轮执行范围内未观察到行为偏差。']))
  mkdirSync(docs+round,{recursive:true})
  writeFileSync(report,lines.join('\n')+'\n',{flag:'wx'})
  writeFileSync(dir+'summary.json',JSON.stringify({started,hash,results},null,2))
  console.log(counts.join(' '))
  if(problems.length)process.exitCode=1
}
try{
  await setup()
  await runAccounts()
  await runProducts()
  eq(results.length,known.length,'执行数量')
  finish()
}finally{
  await browser?.close()
  for(const child of children)if(child.exitCode===null)child.kill('SIGTERM')
  if(existsSync(testBinary))unlinkSync(testBinary)
}
