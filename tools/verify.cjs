// No fixture secrets, test stdout, HTTP bodies, environment variables or host
// names are published. Only an entirely successful, non-skipped run is reported.
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
const path=require('node:path')
const {at}=require('./local.cjs')
process.chdir(at('.'))
const work=at('.local/tdd')
fs.mkdirSync(work,{recursive:true,mode:0o700})
const now=Date.now()
function run(label,cmd,args) {
 process.stdout.write('• '+label+'  ')
 const result=spawnSync(cmd,args,{encoding:'utf8',env:{...process.env,NO_COLOR:'1',FORCE_COLOR:undefined,
  CAFE_STATE:'',CAFE_SNAPSHOT_KEY:'',CAFE_API_BASE_URL:'',CAFE_ADMIN_PASSWORD:'',CAFE_SALES_PASSWORD:'',CAFE_ORDER_PASSWORD:'',CAFE_BUYER_CODE:''},
  maxBuffer:12*1024*1024})
 const out=(result.stdout||'')+'\n'+(result.stderr||'')
 fs.writeFileSync(path.join(work,label+'.log'),out,{mode:0o600})
 if(result.status!==0)throw Error(label+' failed. See .local/tdd/'+label+'.log')
 console.log('PASS')
 return out
}
const npm=(id,...args)=>run(id,'npm',args)
const node=(id,...args)=>run(id,process.execPath,args)
const fresh=f=>{
 const p=at(f)
 assert.ok(fs.statSync(p).mtimeMs>=now-1000,'stale results '+f)
 return fs.readFileSync(p,'utf8')
}
const json=f=>JSON.parse(fresh(f))
function primary(){
 npm('review','run','review')
 const {apps,docs}=require('./freeze.cjs').verify()
 node('literals','tools/check-standards.cjs')
 node('linked','--test','tools/tests/linked.test.cjs')
 const quality={}
 for(const [suite,key] of [['standards','standards'],['freeze','freeze'],['client','sdk'],['terminal','terminal'],['tunnel','tunnel']]){
  const out=node(suite,'--test','--test-reporter=tap','tools/tests/'+suite+'.test.cjs')
  assert.match(out,/^# skipped 0$/m)
  quality[key]=Number(out.match(/^# pass (\d+)$/m)?.[1])
  assert(quality[key]>0)
 }
 node('go','tools/run-go.cjs')
 node('positive','tools/check-contract.cjs')
 const python=at('.local/swagger/venv/bin/python')
 const pythonBin=process.env.CAFE_PYTHON||(fs.existsSync(python)?python:'python3')
 run('credential-tests',pythonBin,['-m','unittest','discover','-s','tools/swagger','-p','test_envelope.py'])
 run('swagger',pythonBin,['tools/swagger/main.py','verify'])
 node('negative','tools/tests/http-matrix.cjs')
 const go=json('.local/tdd/go-results.json')
 const api=json('.local/tdd/swagger-results.json').operations
 assert.deepEqual(json('.local/tdd/sdk-results.json'),require('./spec/sdk.json'))
 const matrix=json('.local/tdd/http-results.json')
 const scope=Object.values(docs.local.paths).flatMap(m=>Object.values(m)).map(o=>o.operationId).sort()
 assert.deepEqual(api,scope)
 assert.ok(matrix.length>0 && matrix.every(e=>e.pass))
 npm('web-build','--prefix','apps/web','run','build')
 npm('web-mutations','--prefix','apps/web','run','test:mutation')
 const webLog=npm('web','--prefix','apps/web','run','test:ui')
 const web=[...webLog.matchAll(/(?:✔|PASS|ok \d+ -)\s+(WEB-(?:S|UI)\d+)\b/g)].map(m=>m[1])
 npm('mini','--prefix','apps/mini','test')
 const miniResults=json('apps/mini/dist/checks/contract-results.json')
 assert.ok(miniResults.length && miniResults.every(v=>v.pass))
 assert.ok(miniResults.some(v=>v.id==='mini.resources'))
 const mini=miniResults.map(v=>v.id).filter(id=>id!=='mini.resources')
 npm('kmp','run','test:kmp')
 const reports='apps/staff/composeApp/build/test-results/jvmTest/'
 const staff=[]
 for(const f of fs.readdirSync(reports).filter(name=>name.endsWith('.xml'))){
  const xml=fresh(reports+f)
  for(const key of ['skipped','errors','failures'])assert.ok(xml.includes(key+'="0"'),f+' '+key)
  for(const m of xml.matchAll(/<testcase name="([^"[]+)(?:\[jvm\])?" classname="cafe\.([^"]+)"/g))staff.push(m[2]+'.'+m[1])
 }
 const rows={mini,web,staff}
 for(const [app,expected] of Object.entries(apps)){
  const wanted=[...new Set(expected.flatMap(c=>c.cases))].sort()
  assert.deepEqual(rows[app].sort(),wanted,app+': unexecuted, duplicate or unregistered tests')
  console.log(app,expected.length,'contracts,',wanted.length,'cases')
 }
 node('offline-design','tools/review/check.cjs')
 const record={revision:'v1',verifiedAt:new Date().toISOString(),apps:rows,api,matrix,go,quality}
 fs.writeFileSync(at('output/acceptance.json'),JSON.stringify(record,null,2)+'\n')
 if(fs.existsSync(at('tools/acceptance/build.cjs')))node('acceptance','tools/acceptance/build.cjs')
 if(fs.existsSync(at('tools/acceptance/check.cjs')))node('acceptance-qa','tools/acceptance/check.cjs')
 console.log('Verification completed',api.length,'local operations,',matrix.length,'negative HTTP checks')
}
primary()
