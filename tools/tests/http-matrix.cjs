// Independent wire-level checks for the advertised local security scopes.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const {start,stop,at}=require('../local.cjs')
const spec=require('../../contracts/openapi.local.json')
const {operations}=require('../spec/build.cjs')
const rows=[]
const local=operations.filter(x=>x.local)
const permissions={staff:['sales','admin'],buyer:['buyer'],admin:['admin'],signed:['sales','admin','buyer']}
const header={json:'Content-Type',auth:'Authorization',retry:'Idempotency-Key'}
const bodyType='application/json'
const byID=Object.fromEntries(local.map(o=>[o.id,o]))
async function run(){
 const {base,config}=await start(true)
 const tokens={}
 const call=async (op,role,body,extra={})=>{
  const options={method:op.method,headers:{[header.json]:bodyType,...extra},body}
  if (tokens[role]) options.headers[header.auth]='Bearer '+tokens[role]
  const response=await fetch(base+op.path.replace('{id}','synthetic-id'),options)
  assert.equal(response.headers.get('cache-control'),'no-store')
  const data=await response.json()
  return {status:response.status,data}
 }
 const login=async (role,op,data)=>{
   const response=await call(byID[op],null,JSON.stringify(data))
   assert.ok(response.status===200 && response.data.token && response.data.user.role.toLowerCase()===role)
   tokens[role]=response.data.token
 }
 await login('sales','staffLogin',{account:'sales',password:config.CAFE_SALES_PASSWORD})
 await login('admin','staffLogin',{account:'admin',password:config.CAFE_ADMIN_PASSWORD})
 await login('buyer','miniLogin',{code:config.CAFE_BUYER_CODE})
 tokens.invalid=randomUUID()
 async function rejects(op,role,variant,body,status){
   const id=[op.id,role,variant].join('.')
   const result=await call(op,role,body)
   const expected=({400:'INVALID_INPUT',401:'UNAUTHORIZED',403:'FORBIDDEN',404:'NOT_FOUND'})[status]
   const pass=(result.status===status && result.data.code===expected && Object.keys(result.data).length===1)
   rows.push({id,pass,status:result.status,expected:status})
   if (!pass) console.error('FAIL',id,'expected',status,'got',result.status)
 }
 for(const op of local) {
  const path=spec.paths[op.path][op.method.toLowerCase()]
  const scope=path['x-access'],roles=permissions[scope]
  if(roles) {
   for(const role of ['guest','invalid','sales','admin','buyer']){
     if(roles.includes(role))continue
     await rejects(op,role,'scope',undefined,['guest','invalid'].includes(role)?401:403)
   }
  }
  if(op.id==='staffLogin' || op.id==='miniLogin') {
   const payload=op.id==='staffLogin'?{account:'admin',password:' '}:{code:''}
   await rejects(op,'guest','emptyCredential',JSON.stringify(payload),400)
  }
  if(path.requestBody){
   const role=roles?.[0]||'guest'
   for(const [id,body] of Object.entries({missing:'{}',null:'null',unknown:'{"unexpected":true}',broken:'{',trailing:'{}{}',wrongType:'[]'})){
    await rejects(op,role,id,body,400)
   }
  }
 }
 for(const path of ['/api/v1/staff/orders','/api/v1/staff/orders/x/confirm-payment','/api/v1/hooks/wechat/transactions']){
  for(const actor of ['sales','admin','buyer'])await rejects({id:'blocked'+path,path,method:'POST'},actor,'notExposed','{}',404)
 }
 fs.mkdirSync(at('.local/tdd'),{recursive:true})
 fs.writeFileSync(at('.local/tdd/http-results.json'),JSON.stringify(rows,null,2))
 const failures=rows.filter(r=>!r.pass).length
 console.log('HTTP denial matrix:',rows.length-failures,'passed,',failures,'failed')
 assert.equal(failures,0)
}
run().catch(e=>{console.error(e.name);process.exitCode=1}).finally(stop)
