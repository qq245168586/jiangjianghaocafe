const { spawn, execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const net = require('node:net')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname,'..')
const at = spec => path.join(root, spec)
const go = fs.existsSync(at('.tools/go/bin/go')) ? at('.tools/go/bin/go') : 'go'
const loopback = '127.0.0.1'
const temp = at('.local')
const server = path.join(temp,'cafe')
const mkSecret = () => randomBytes(12).toString('hex')
// Explicit environment allowlist. A development build must not inherit
// unrelated keys from the developer's shell or deployment environment.
function clientEnvironment(source) {
  const allowed=['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','TEMP','TMP','TERM','SHELL',
    'SystemRoot','APPDATA','LOCALAPPDATA','ComSpec','PATHEXT','NO_COLOR','GOPATH','GOROOT','GOMODCACHE']
  return Object.fromEntries(allowed.filter(k=>source[k]!==undefined).map(k=>[k,source[k]]))
}
const goEnv = {...clientEnvironment(process.env), GOCACHE:at('server/.local/build')}
const execGo = args => execFileSync(go,args,{cwd:at('server'),stdio:'inherit',env:goEnv})
const webPort=5173
const children=new Set()
let stopped=false
function stop() {
  stopped=true
  for(const child of children) {
    if (!child.pid || child.exitCode !== null) continue
    try {process.kill(-child.pid, 'SIGTERM')} catch { child.kill() }
  }
}
function launch(exe,args,cwd,env) {
  const child=spawn(exe,args,{cwd:at(cwd),detached:true,env:{...clientEnvironment(process.env),...env},stdio:'inherit'})
  children.add(child)
  child.once('exit',()=>{children.delete(child);if(!stopped){process.exitCode=1;stop()}})
  return child
}
function freePort(port) {
  return new Promise((resolve,reject)=>{
    const s=net.createServer()
    s.once('error',reject)
    s.listen(port,loopback,()=>{const actual=s.address().port;s.close(()=>resolve(actual))})
  })
}
async function start(test=false) {
  fs.mkdirSync(temp,{recursive:true,mode:0o700})
  const port=await freePort(test?0:8080)
  if(!test) await freePort(webPort)
  const config={ CAFE_PORT:String(port),CAFE_STATE:'',CAFE_BUYER_CODE:mkSecret(),
    CAFE_ADMIN_PASSWORD:mkSecret(),CAFE_SALES_PASSWORD:mkSecret(),CAFE_ORDER_PASSWORD:mkSecret() }
  const base='http://'+loopback+':'+port
  const exe=test?server+'-test':server
  execGo(['build','-o',exe,'./cmd/cafe'])
  const child=launch(exe,[],'server',config)
  for (let attempt=0;attempt<50;attempt++) {
    if(child.exitCode!==null)break
    const ok=await fetch(base+'/healthz').then(r=>r.ok).catch(()=>false)
    if(ok)return {base,config}
    await new Promise(done=>setTimeout(done,100))
  }
  throw Error('本地 Go 服务启动失败')
}
function presentCredentials(config,output) {
  if(!output.isTTY) return
  output.write('\n本机临时管理账号，仅供本次联调。退出后失效，请勿转发。\n'+
    'admin  '+config.CAFE_ADMIN_PASSWORD+'\nsales  '+config.CAFE_SALES_PASSWORD+'\norders '+config.CAFE_ORDER_PASSWORD+'\n')
}
async function dev() {
  const {base,config}=await start()
  execFileSync('npm',['run','build:dev'],{
    cwd:at('apps/mini'),stdio:'inherit',
    env:{...clientEnvironment(process.env),CAFE_API_BASE_URL:base,CAFE_BUYER_CODE:config.CAFE_BUYER_CODE}
  })
  launch('npm',['run','dev'],'apps/web',{VITE_API_BASE_URL:base})
  presentCredentials(config,process.stdout)
  console.log('网页 http://127.0.0.1:5173　微信开发者工具导入 apps/mini/dist/dev/mp-weixin\n按 Ctrl+C 停止本地进程，本次数据只保存在内存。')
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,stop)
process.on('exit',stop)
module.exports={start,stop,execGo,at,presentCredentials,clientEnvironment}
if(require.main===module)dev().catch(e=>{console.error(e.message);stop();process.exitCode=1})
