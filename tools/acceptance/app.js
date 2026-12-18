;(() => {
'use strict'
const { clients, pages, catalog, schemas, result, labels } = JSON.parse(document.getElementById('source').textContent)
const node = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const unique = a => [...new Set(a)]
const sum = a => a.filter(Boolean).length
const available = values => new Set(result ? values : [])
const appNames = {mini:'微信小程序',web:'管理网页',staff:'管理 App'}
const channel = id => ({A:'staff',B:'staff',M:'mini',W:'web'})[id[0]]
const passed = Object.fromEntries(Object.keys(appNames).map(k=>[k,available(result?.apps?.[k])]))
const live = catalog.filter(op=>op.local)
const hits = available(result?.api)
const go = available(result?.go)
const refusals = result?.matrix || []
const q = result?.quality
const overallCases = unique(clients.flatMap(row=>row.cases))
const caseCount = sum(overallCases.map(id=>Object.values(passed).some(set=>set.has(id))))
const blocked = refusals.filter(m=>m.id.startsWith('blocked'))
const payCases = [
  { id:'TestAutomaticPaymentAndShipment', name:'核账与履约', description:'只接受商户、金额、币种、订单和交易号一致的成功结果。未核实前保持未付款，重复核账不得重复记账，发货后不得退回待发货。' },
  { id:'TestPaymentBoundary', name:'回调校验与拒绝', description:'模拟签名、密文、时间戳和业务字段异常。拒绝请求后订单仍为未付款，响应不返回客户资料。' },
  { id:'TestTLSConcurrentNotification', name:'并发通知与重放', description:'在本机 TLS 服务并行发送相同通知。核对订单只转为待发货一次，库存和站内消息不重复变动，新的付款交易被拒绝。' },
]
const sim = payCases.map(p=>({...p,group:'payment'})).concat([
 {id:'routes',group:'scope',name:'禁止的公开操作',description:'检查员工代客下单、手动确认收款和正式回调路径是否仍被本地服务拒绝。'},
 {id:'services',group:'quality',name:'服务与质量检查',description:'Go 测试按执行报告列出。独立运行的质量检查与产品交互用例分别计数。'},
])
const caseTitle = id => labels[id] || labels[id.split('.').at(-1)] || id
const modeNames = {ui:'组件约定',api:'本地接口',payment:'支付模拟',design:'设计范围'}
const total = {ui:clients.length,api:live.length,payment:payCases.length,design:pages.length}
const status = (n,d) => result ? n + ' / ' + d + ' 通过' : '未跑'
const modeSub = {
 ui:'用例 '+status(caseCount,overallCases.length),
 api:'实测 '+status(sum(live.map(o=>hits.has(o.id))),live.length),
 payment:'测试组 '+status(sum(payCases.map(r=>go.has(r.id))),payCases.length),
 design:'页面及状态 · 单独统计',
}
const scopes = {
 ui:{all:'全部',mini:'小程序',web:'网页',staff:'管理 App'},
 api:{all:'全部',mini:'小程序',staff:'管理共用',other:'其他'},
 payment:{all:'全部',payment:'核账与通知',scope:'权限',quality:'质量'},
 design:{all:'全部',mini:'小程序',web:'网页',staff:'管理 App'},
}
const notes = {
 ui:'每个组件只接收约定输入。选中条目查看输出、拒绝条件和用例编号。跨组件复用的用例在总数中只算一次。',
 api:'实际接口按本地 OpenAPI 列出。拒绝用例 '+status(sum(refusals.map(r=>r.pass)),refusals.length)+'，其中未开放路径详见支付模拟。仅展示字段及结果。',
 payment:'使用本地测试密钥、模拟支付通知和虚构订单。未产生真实资金交易，正式微信支付仍需接入和联调。',
 design:'这里列出产品设计稿与关联接口。页面有已实现接口，也不代表该页面已经开发或通过交互测试。',
}
const hints = {ui:'搜组件、输入、输出或用例编号',api:'搜路径、角色、请求或返回字段',payment:'搜支付场景或测试名称',design:'搜页面名称、角色或编号'}
const family = row => row.platform || row.group
const coarse = id => id==='M' ? '采购人' : id==='A' ? '销售' : id==='B' ? '老板' : '管理网页'
const code = str => '<code>'+esc(str)+'</code>'
const related = id => catalog.filter(o=>o.pages.includes(id))
const lane = {ui:clients,api:live.map(o=>({...o,name:o.title,group:['mini','staff'].includes(o.group)?o.group:'other'})),payment:sim,
 design:pages.map(p=>({...p,name:p.title,group:channel(p.id)})).sort((a,b)=>a.id.localeCompare(b.id))}
const mt = window.matchMedia('(max-width:760px)')
let mode='', group='all', current='', list=[]
const designURL = id => '姜姜好咖啡-研发与设计评审.html#screen/'+(channel(id)==='staff'?'ios':channel(id))+'/'+id
const fullOp = id => '姜姜好咖啡-研发与设计评审.html#api/'+id
const external = (href,label) => '<a class="external" href="'+esc(href)+'" target="_blank" rel="noopener">'+esc(label)+' ↗</a>'
const internal = (tab,id,label) => '<a class="internal" href="#'+tab+'/'+encodeURIComponent(id)+'">'+esc(label)+'</a>'
const token = (value,tone='neutral') => '<span class="tag '+tone+'">'+esc(value)+'</span>'
const recorded = b => !result ? token('未跑') : b ? token('通过','pass') : token('无通过记录','wait')
const batch = rows => !result ? token('未跑') : !rows.length ? token('未列用例') :
  rows.every(r=>r.pass) ? token(rows.length+' 项通过','pass') : token(sum(rows.map(r=>r.pass))+'/'+rows.length+' 通过','bad')
const casesPassed = row => sum(row.cases.map(id=>passed[row.platform].has(id)))
function fields(id, prefix='', seen=[]) {
  const name=(id || '').replace(/\[\]$/,'')
  const schema=schemas[name]
  if (!schema || seen.includes(name)) return []
  return Object.entries(schema.properties || {}).flatMap(([key,item])=>{
    const full=prefix+key, nested=(item.items || item).$ref?.split('/').at(-1)
    const row={name:full,required:schema.required?.includes(key),schema:item}
    return [row,...(nested ? fields(nested,full+(item.items?'[].':'.'),[...seen,name]) : [])]
  })
}
const buildIndex = () => new Map(Object.values(lane).flat().map(row=>[row,indexText(row)]))
const indexText = row => [row.id,row.name,row.role,row.method,row.path,row.note,row.description,row.source,
  ...(row.inputs||[]), ...(row.outputs||[]), ...(row.cases||[]).flatMap(id=>[id,caseTitle(id)]),
  ...(row.method ? [...fields(row.input),...fields(row.output),...row.parameters].map(v=>v.name+' '+(fieldNames[v.name.split('.').at(-1)]||'')) : []),
  ...(row.group==='payment'? [...go].filter(id=>id.startsWith(row.id)) : []),
  ...(row.id==='services' ? [...go] : []),
  ...(row.id==='routes'?blocked.map(m=>m.id):[]),
  ...(row.method ? refusals.filter(m=>m.id.startsWith(row.id+'.')).map(m=>m.id) : []),
  ...(row.group==='payment' ? [...go].filter(k=>k.startsWith(row.id+'/')).map(k=>labels[k.endsWith('/stale')?'staleTime':k.split('/').at(-1)]) : []),
  appNames[family(row)]].join(' ').toLowerCase()

function nav() {
 node('tabs').innerHTML=Object.keys(modeNames).map((k,i)=>
  '<a href="#'+k+'" '+(k===mode?'aria-current="page"':'')+'><div><span>0'+(i+1)+'</span><b>'+modeNames[k]+'</b><strong>'+total[k]+'</strong></div><small>'+modeSub[k]+'</small></a>').join('')
 node('explain').textContent=notes[mode]
 node('query').placeholder=hints[mode]
}
function nameRow(row) {
 let left='',right=''
 if(mode==='ui'){
   const n=casesPassed(row),d=row.cases.length
   left=appNames[row.platform]
   right=result?token(n+' / '+d,n===d?'pass':'wait'):token('未跑')
 }
 if(mode==='api'){left=row.method+' · '+row.role;right=recorded(hits.has(row.id))}
 if(mode==='design'){left=row.id+' · '+coarse(row.id[0]);right=token('设计稿')}
 if(mode==='payment'){
   left=scopes.payment[row.group]
   right=row.id==='routes'?batch(blocked):row.id==='services'?token(result ? go.size+' 条记录':'未跑'):recorded(go.has(row.id))
 }
 return '<a class="entry" href="#'+mode+'/'+encodeURIComponent(row.id)+'" data-id="'+esc(row.id)+'" '+(row.id===current?'aria-current="true"':'')+'><div><small>'+esc(left)+'</small><b>'+esc(row.name)+'</b></div>'+right+'</a>'
}
function paintList() {
 const words=node('query').value.trim().toLowerCase().split(/\s+/)
 const candidates=lane[mode].filter(row=>words.every(s=>keys.get(row).includes(s)))
 const subset=k=>candidates.filter(r=>k==='all'||family(r)===k)
 list=subset(group)
 node('filters').innerHTML=Object.entries(scopes[mode]).map(([k,name])=>
   '<button data-filter="'+k+'" aria-pressed="'+(k===group)+'">'+name+'</button>').join('')
 node('summary').textContent=group==='all'&&['ui','design'].includes(mode)
   ? Object.entries(appNames).map(([key,title])=>title+' '+subset(key).length).join('  ·  ')
   : scopes[mode][group]+' · '+list.length+' 项'
 node('rows').innerHTML=list.map(nameRow).join('')||'<p class="empty">没有匹配项<br><button data-reset>清除筛选</button></p>'
}
const line = (title,content) => '<section><h3>'+esc(title)+'</h3>'+content+'</section>'
const meta = (title,kicker,tag,text='') => '<div class="lead"><div class="label">'+esc(kicker)+'</div><div class="line"><h2>'+esc(title)+'</h2>'+tag+'</div>'+(text?'<p>'+esc(text)+'</p>':'')+'</div>'
const block = (title,items) => '<div class="io"><h3>'+title+'</h3><ul>'+items.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul></div>'
const item = (label,id,badge) => '<div class="record"><div><b>'+esc(label)+'</b>'+(id?code(id):'')+'</div>'+badge+'</div>'
const sectionLink = links => '<div class="links">'+links.join('')+'</div>'
const contrast = (label,detail) => '<details><summary>'+esc(label)+'</summary>'+detail+'</details>'
const perms={public:'公开入口',parent:'由父级传入',admin:'仅老板',staff:'销售及老板',management:'全部管理账号',shipping:'老板及订单管理员',orderManager:'订单管理员',buyer:'采购人'}
function ui(row) {
 const count=casesPassed(row), d=row.cases.length
 const signature=Object.fromEntries(Object.entries(row).filter(([k])=>['signature','bindings','state','props','returns','models','properties','events'].includes(k)))
 const sessions = {mini:'微信页面生命周期模拟与编译后模板事件', web:'状态测试与 Chrome 操作',staff:'Kotlin 共享逻辑与 JVM 界面测试，非三台真机实测'}
 const platform=appNames[row.platform]
 return meta(row.name,platform+'  /  '+(perms[row.permission]||'管理界面')+'  /  '+row.id,
   result?token(status(count,d),count===d?'pass':'wait'):token('未跑'),sessions[row.platform])+
  '<div class="pair">'+block('输入',row.inputs)+block('输出与限制',row.outputs)+'</div>'+
  line('交互用例 · '+d,row.cases.map(id=>item(caseTitle(id),id,recorded(passed[row.platform].has(id)))).join(''))+
  contrast('源码路径与签名','<p>'+code('apps/'+row.platform+'/'+row.source)+'</p><pre>'+esc(JSON.stringify(signature,null,2))+'</pre>')
}
const actor = {order_manager:'订单管理员',guest:'未登录',invalid:'无效凭据',sales:'销售',admin:'老板',buyer:'采购人'}
const refusal = {scope:'身份或权限不符',emptyCredential:'空凭据',missing:'缺少字段',null:'空请求体',unknown:'未知字段',broken:'JSON 损坏',trailing:'多段 JSON',wrongType:'请求类型错误',notExposed:'本地不提供此操作'}
function rejected(rows) {
 if(!rows.length)return '<p>'+(result?'本次报告未列此操作的拒绝用例。':'尚未执行，未记录状态码。')+'</p>'
 return rows.map(row=>{
   const [scope,kind]=row.id.split('.').slice(-2)
   return item((actor[scope]||scope)+' · '+(refusal[kind]||kind),row.id+'  ·  预期 '+row.expected+'  /  实际 '+row.status,token(row.pass?'符合预期':'未通过',row.pass?'pass':'bad'))
 }).join('')
}
const fieldNames = {
 id:'标识',name:'名称',role:'角色',account:'员工账号',password:'密码',code:'一次性登录码',token:'会话令牌',user:'当前用户',salesId:'销售编号',salesName:'归属销售',
 contact:'联系人',phone:'电话',address:'地址',version:'记录版本',type:'主体类型',operatorName:'经营者',creditCode:'信用代码',licenseRef:'执照档案号',origin:'产地',category:'分类',
 process:'处理法',roast:'烘焙度',flavor:'风味',weightGrams:'重量（克）',priceFen:'单价（分）',available:'可售量',artworkKey:'配图键',featured:'是否推荐',customerVersion:'客户版本',
 items:'商品行',skuId:'规格编号',quantity:'数量',expectedPriceFen:'预期单价（分）',customerId:'客户编号',customerName:'客户名',totalFen:'应付（分）',status:'状态',createdAt:'创建时间',
 carrier:'承运商',trackingNo:'运单号',orderId:'订单号',state:'执行状态','Idempotency-Key':'同一次提交的唯一键',Authorization:'会话凭据',
}
const keys = buildIndex()
function fieldRows(arr) {
 if(!arr.length)return '<p>无额外字段</p>'
 return '<div class="fieldgrid">'+arr.map(({name,schema:s,required,in:where})=>{
  const kind=(s.$ref||s.items?.$ref)?.split('/').at(-1)
  const type=(kind||s.type)+(kind&&s.items?'[]':'')
  const constraints=[s.format,s.enum?.join(' · '),s.minimum!=null?'≥ '+s.minimum:'',s.maximum!=null?'≤ '+s.maximum:'',s.minItems?'至少 '+s.minItems+' 项':''].filter(Boolean)
  const label=fieldNames[name.split('.').at(-1)] || ''
  return '<div><div>'+code(name)+'<small>'+esc(label)+' '+esc(constraints.join(' '))+'</small></div><span>'+esc(({header:'请求头',path:'路径'})[where]||'')+' '+esc(type)+'</span><small>'+(required?'必有':'可选')+'</small></div>'
 }).join('')+'</div>'
}
function api(row) {
 const rows=refusals.filter(r=>r.id.startsWith(row.id+'.'))
 const secured=row.secured
 const header=secured?[{name:'Authorization',schema:{type:'Bearer'},in:'header',required:true}]:[]
 return meta(row.title,row.tag+'  /  '+row.role+'  /  '+row.id,recorded(hits.has(row.id)),row.note)+
  '<div class="route">'+token(row.method)+code(row.path)+'</div>'+
  line('请求 · '+(row.input==='-'?'无正文':row.input),fieldRows([...header,...row.parameters,...fields(row.input)]))+
  line('成功返回 · '+row.output,fieldRows(fields(row.output)))+
  line('拒绝用例',batch(rows)+rejected(rows))+
  contrast('契约中的错误状态',row.errors.map(([k,msg])=>item(k,msg,'')).join(''))+
  line('关联设计',sectionLink([external(fullOp(row.id),'完整接口说明'),...row.pages.map(id=>internal('design',id,id))]))
}
function payment(row){
 if(row.id==='routes')return meta(row.name,'本地接口范围',batch(blocked),row.description)+line('拒绝结果',rejected(blocked))
 if(row.id==='services')return meta(row.name,'独立测试层',token(result?go.size+' 条 Go 记录':'未跑'),row.description)+
  line('独立质量检查',Object.entries({sdk:'客户端 SDK',standards:'代码规范',freeze:'契约锁定',terminal:'终端检查'}).map(([k,v])=>item(v,'',q?.[k]!=null?token(q[k]+' 项通过','pass'):token('未跑'))).join(''))+
  line('Go 通过记录',[...go].map(id=>item(id,'',recorded(true))).join('')||'<p>未跑</p>')
 const names=[...go].filter(k=>k.startsWith(row.id+'/'))
 return meta(row.name,'独立模拟 · Go',recorded(go.has(row.id)),row.description)+
   '<div class="flow"><div>未付款</div><span>→</span><div>已收款 · 待发货</div><span>→</span><div>已发货</div></div>'+
   '<p>仅在服务端核实全额到账后变更状态。老板和销售均无手动确认收款入口。</p>'+
   line('测试组',item(row.name,row.id,recorded(go.has(row.id))))+
   (names.length ? line('报告收录的子测试',names.map(id=>{const key=id.split('/').at(-1);return item(labels[key==='stale'?'staleTime':key]||key,id,recorded(true))}).join('')):'')+
   line('相关操作',sectionLink([internal('api','placeOrder','小程序下单'),internal('api','ship','登记发货'),internal('payment','routes','禁止的公开操作')]))
}
function design(row){
 const refs=related(row.id),next=unique(row.links).filter(id=>pages.some(p=>p.id===id))
 const platforms=row.group==='staff'?['ios','android','harmony']:[]
 const open=platforms.length ? platforms.map(k=>external(designURL(row.id).replace('/ios/','/'+k+'/'),({ios:'iOS',android:'Android',harmony:'鸿蒙'})[k]+' 设计稿')):[external(designURL(row.id),'打开设计稿')]
 return meta(row.name,row.id+'  /  '+coarse(row.id[0])+'  /  '+row.role,token('设计稿'),row.note)+sectionLink(open)+
  line('关联接口 · '+refs.length,refs.map(op=>'<div class="mapping">'+(op.local?internal('api',op.id,op.title):external(fullOp(op.id),op.title))+token(op.local?'本地已实现':'待开发',op.local?'neutral':'wait')+'</div>').join('')||'<p>界面状态，无单独接口。</p>')+
  (next.length?line('从此页面可前往',sectionLink(next.map(id=>internal('design',id,id+' '+pages.find(p=>p.id===id).title)))):'')+
  '<p>全部 '+catalog.length+' 项接口设计中，'+live.length+' 项可在本地联调，另有 '+(catalog.length-live.length)+' 项待开发。</p>'
}
function paintDetail(row) {
 const host=node('detail')
 if (!row){host.innerHTML='<p class="empty">请更换关键词或筛选条件。</p>';return}
 if(!mt.matches && host.getBoundingClientRect().top < 0) host.scrollIntoView({block:'start'})
 const back='<button class="back" data-open>← 返回列表</button>'
 host.innerHTML=back+({ui,api,payment,design})[mode](row)
 host.scrollTop=0
}
function narrowDetail(on) {
 document.body.classList.toggle('single',on)
 if(mt.matches) (on?node('detail'):node('rail')).scrollIntoView({block:'start'})
}
function choose(){
 const [route,id]=location.hash.slice(1).split('/')
 const next=Object.hasOwn(modeNames,route)?route:'ui'
 const target=lane[next].find(r=>r.id===id)
 if(mode!==next||!target||!list.includes(target)){group='all';node('query').value=''}
 mode=next;current=(target||lane[mode][0]).id
 nav();paintList();paintDetail(target||lane[mode][0])
 const selected=node('rows').querySelector('[aria-current]')
 if(selected)node('rows').scrollTop=selected.offsetTop-node('rows').offsetTop
 if(id||route)narrowDetail(Boolean(target))
 else document.body.classList.remove('single')
}
function filter(){
 paintList(); current=list[0]?.id
 paintList();paintDetail(list[0]);node('rows').scrollTop=0
}
node('query').addEventListener('input',filter)
document.addEventListener('click',e=>{
 const btn=e.target.closest('button,a')
 if(!btn)return
 if(btn.hasAttribute('data-filter')){group=btn.dataset.filter;filter()}
 if(btn.hasAttribute('data-reset')){group='all';node('query').value='';filter()}
 if(btn.hasAttribute('data-open')){narrowDetail(false)}
 if(btn.matches('a[href^="#"]')&&btn.hash===location.hash){e.preventDefault();choose()}
})
node('time').textContent=result?'本机验收  ·  '+new Date(result.verifiedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'  北京时间':'当前无执行报告  ·  状态均为未跑'
window.addEventListener('hashchange',choose)
choose()
})()
