const fs = require('node:fs')
const {schemas,schema} = require('./schemas.cjs')
const read = f => fs.readFileSync(f,'utf8')
const write = (f,t) => { if(require.main===module) fs.writeFileSync(f,t) }
const groups = {
  mini:['客户小程序','mini/','微信'],
  staff:['管理共用','staff/','Web、iOS、Android、鸿蒙'],
  app:['App 专用','app/','iOS、Android、鸿蒙'],
  web:['网页专用','web/','Web'],
  shared:['跨端基础','common/','微信、Web、iOS、Android、鸿蒙'],
  hook:['微信支付回调','hooks/wechat/','微信支付服务器'],
  ops:['运行探针','','服务端'],
}
const roles = {renewable:'有效续签凭据',open:'公开入口',buyer:'采购人',staff:'销售、老板',management:'老板、销售、订单管理员',shipping:'老板、订单管理员',documents:'老板、销售、采购人',admin:'仅老板',signed:'已登录',wechat:'微信支付验签',monitor:'本机探针'}
const stages={L:'本地已实现',P:'待开发'}
const content=t=>({'application/json':{schema:schema(t)}})
const spec={openapi:'3.0.3',info:{title:require('../../brand/identity.json').name+' · 业务接口',version:'0.3.0',description:'单商家测试契约。使用模拟身份和交易。支付和退款需配置隔离验签环境。金额为人民币分，重量为克，时间为 RFC 3339。'},
  servers:[{url:'http://127.0.0.1:18000',description:'FastAPI 测试入口，使用模拟数据和隔离签名'}],
  tags:Object.values(groups).map(([name,,description])=>({name,description})),paths:{},
  components:{schemas,securitySchemes:{WebRefresh:{type:'apiKey',in:'cookie',name:'__Secure-CafeRefresh'},AppRefresh:{type:'apiKey',in:'header',name:'X-Refresh-Token'},Bearer:{type:'http',scheme:'bearer'},WechatSignature:{type:'apiKey',in:'header',name:'Wechatpay-Signature',description:'必须对原始报文联合时间戳、随机串验签并核对平台证书序列号或公钥 ID。禁止当作固定口令使用。'}}}}
const operations=read('tools/spec/operations.txt').split('\n').filter(l=>l&&!l.startsWith('#')).map(l=>{
  const [stage,group,role,method,route,id,input,output,pageStr,title,...desc]=l.split(' ')
  if(!Object.hasOwn(roles,role)) throw Error('Unknown access scope '+role)
  const [tag,prefix,clientStr]=groups[group]
  const clients=clientStr.split('、')
  const path=route.startsWith('/')?route:'/api/v1/'+prefix+route
  const pages=pageStr==='-'?[]:pageStr.split(',')
  const note=desc.join(' ')
  const security=role==='renewable'?[{WebRefresh:[]},{AppRefresh:[]}]:['open','monitor'].includes(role)?[]:[role==='wechat'?{WechatSignature:[]}:{Bearer:[]}]
  const parameters=Array.from(path.matchAll(/\{(\w+)\}/g),m=>({in:'path',name:m[1],required:true,schema:schema('str')}))
  const param=(name,type='str',required=true,where='header')=>parameters.push({in:where,name,required,schema:schema(type)})
  if (['placeOrder','refund','adjustStock','newCase','preparePay'].includes(id)) param('Idempotency-Key',{...schema('str'),maxLength:128})
  if(group==='hook') for(const h of ['Serial','Nonce','Timestamp']) param('Wechatpay-'+h)
  if(id==='reports') {param('from','date',true,'query'); param('to','date',true,'query');param('salesId','str',false,'query')}
  const success=output==='-'?{204:{description:'验签处理完成，已处理的重复事件同样返回成功'}}:{200:{description:'成功',content:content(output)}}
  if (['staffLogin','miniLogin','sessionRefresh'].includes(id)) {
    const renew=id==='sessionRefresh'
    param('X-Session-Mode',schema(renew?'app|web|mini':id==='staffLogin'?'app|web':{type:'string',enum:['mini']}),renew)
    if(renew) param('X-Session-ID','str',false)
    if(!renew) success[200].content['application/json'].schema={oneOf:[schema('Session'),schema('RenewedSession')]}
    const tokenHeader=description=>({description,schema:schema('str')})
    success[200].headers={
      Authorization:tokenHeader('新协议返回 Bearer 和 15 分钟有效的加密 JWT。省略模式的旧客户端仅支持原会话格式。'),
      'X-Session-ID':tokenHeader('登录关联标记，不能用于鉴权。'),
      'X-Refresh-Token':tokenHeader('移动端续签凭据，每次成功轮换。'),
      'Set-Cookie':tokenHeader('网页通过 Secure、HttpOnly、SameSite=Strict Cookie 保存续签凭据。')
    }
  }
  if (id==='movements') success[200].headers={
    'X-Stock-Version':{description:'本次库存流水对应的手工调账版本。下一次调整请原样传入 version。',schema:schema('count')}
  }
  if (id==='registerDevice') success[200].headers={
    'X-Push-Transport':{description:'设备已绑定且当前会话具备远程投递条件时返回。缺省时保留应用内同步提醒。',schema:{type:'string',enum:['apns']}}
  }
  const responses={...success}
  if(group==='hook'){
    responses['400']={description:'格式、验签或业务核验失败。不得触发发货。'}
    responses['500']={description:'持久化异常，等待渠道重试。'}
  } else if(group!=='ops') for (const [code,description] of Object.entries({400:'参数缺失、格式错误或存在未知字段',401:'登录失败或会话失效',403:'角色或操作范围不符',404:'不存在或不可查看',409:'业务冲突，读取最新状态后再处理',500:'内部错误'})) responses[code]={description,content:content('Error')}
  const op={operationId:id,tags:[tag],summary:title,description:note,'x-stage':stage==='L'?'local':'planned','x-clients':clients,'x-access':role,'x-pages':pages,security,parameters,responses}
  if (input!=='-') op.requestBody={required:true,content:content(input)}
  spec.paths[path]??={}
  if(spec.paths[path][method.toLowerCase()]) throw Error(path)
  spec.paths[path][method.toLowerCase()]=op
  return {stage:stages[stage],local:stage==='L',group,tag,clients,role:roles[role],method,path,id,input,output,pages,title,note,parameters}
})
const screenIds=read('docs/页面索引.md').split('\n').map(l=>l.match(/^\| ([ABWM]\d+) /)?.[1]).filter(Boolean)
const uiOnly={M36:'静态协议与隐私说明，正式内容在发布前核定。'}
for(const op of operations)for(const id of op.pages) if(!screenIds.includes(id))throw Error('unknown '+id)
for(const id of screenIds) if(!operations.some(o=>o.pages.includes(id))&&!uiOnly[id])throw Error('unmapped '+id)
const active=operations.filter(o=>o.local)
const local=JSON.parse(JSON.stringify(spec))
const used=new Set()
function visit(x){if(!x||typeof x!=='object')return
  if(x.$ref){const key=x.$ref.split('/').pop();if(!used.has(key)){used.add(key);visit(schemas[key])}}
  else Object.values(x).forEach(visit)
}
for (const [path,methods] of Object.entries(local.paths)) {
  for (const [k,v] of Object.entries(methods)) if(v['x-stage']!=='local')delete methods[k]
  if(!Object.keys(methods).length)delete local.paths[path]
}
visit(local.paths)
local.components.schemas=Object.fromEntries(Object.entries(schemas).filter(([k])=>used.has(k)))
if (!active.some(o=>o.group==='hook')) delete local.components.securitySchemes.WechatSignature
local.tags=local.tags.filter(t=>active.some(o=>o.tag===t.name))
const writeJson=(f,v)=>write(f,JSON.stringify(v,null,2)+'\n')
writeJson('contracts/openapi.json',spec)
writeJson('contracts/openapi.local.json',local)
const lines=['# 接口目录与调用权限','', '以 HTTP 方法与路径为一项。共 '+operations.length+' 项，Go 测试服务已注册 '+active.length+' 项，含两个仅在测试密钥模式启用的回调。所有客户端使用同一套权限定义。', '',
  '在 [Swagger UI](http://127.0.0.1:18000/docs) 调试，或导入 [测试契约](../../contracts/openapi.local.json)。[完整设计](../../contracts/openapi.json) 保留相同输入输出。详细状态机、错误恢复和后台任务见 [接口设计](03-接口设计.md)。','']
for(const [k,[name,,clients]] of Object.entries(groups)){
  lines.push('## '+name,'', '调用方为 '+clients+'。','','| 状态 | 方法和路径 | 身份 | 操作 | 请求 → 返回 | 页面 |','|---|---|---|---|---|---|')
  for(const o of operations.filter(o=>o.group===k))lines.push('| '+[o.stage,'`'+o.method+' '+o.path+'`',o.role,o.title+'。'+o.note,'`'+o.input+' → '+o.output+'`',o.pages.join('、')||'—'].join(' | ')+' |')
  lines.push('')
}
lines.push('## 页面反查','','购物袋数量和检索可在本地维护。下表包含该页相关的读取、动作或异步事件，进入页面无需一次调用全部接口。','','| 页面 | 关联操作 ID |','|---|---|')
for(const id of screenIds)lines.push('| '+id+' | '+(uiOnly[id]||operations.filter(o=>o.pages.includes(id)).map(o=>'`'+o.id+'`').join('、'))+' |')
write('docs/engineering/04-接口清单.md',lines.join('\n')+'\n')
if(require.main===module){
 const parser=require('@apidevtools/swagger-parser')
 Promise.all([spec,local].map(s=>parser.validate(JSON.parse(JSON.stringify(s))))).then(()=>console.log({operations:operations.length,local:active.length,pages:screenIds.length,models:used.size}))
}
module.exports={operations,schemas,uiOnly}
