// Temporary, simulator-only gateway. No server login secret is copied to disk or packaged.
const http = require('node:http')
const { randomBytes } = require('node:crypto')
const { execFile, execFileSync } = require('node:child_process')
const { promisify } = require('node:util')
const { once } = require('node:events')
const { resolveAppId } = require('../../apps/mini/scripts/app-id.cjs')

const host = '127.0.0.1'
const port = 18083
const remote = 'http://' + host + ':8000'
const origin = 'http://' + host + ':' + port
const mini = '/api/v1/mini/'
const sessionPath = mini+'sessions'
const logout = '/api/v1/common/sessions/current'
const maxBody = 64 * 1024
const lifetime = 2 * 60 * 60 * 1000
const json = 'application/json'
const secret = () => randomBytes(16).toString('hex')

// The server exchanges its own test credential for a buyer session. SSH only
// returns the short-lived session. The script runs from stdin, never a host file.
async function issueSession() {
  const target = process.env.CAFE_TEST_HOST || 'cafe'
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(target)) throw Error('Invalid SSH host')
  const script = `
import json, http.client, sys
prefix = 'CAFE_BUYER_CODE='
with open('/etc/jiangjianghao-test.env') as cfg:
    code = next(line[len(prefix):].strip() for line in cfg if line.startswith(prefix))
conn = http.client.HTTPConnection('127.0.0.1',8000,timeout=4)
conn.request('POST','${sessionPath}',json.dumps({'code':code}),{'Content-Type':'application/json'})
reply = conn.getresponse()
if not 200 <= reply.status < 300:
    sys.exit(1)
sys.stdout.buffer.write(reply.read(8192))
`
  const command = promisify(execFile)('ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
    '-o','ConnectTimeout=5',target,'python3 -IB -'],{timeout:9500,maxBuffer:16384})
  command.child.stdin.on('error',()=>{})
  command.child.stdin.end(script)
  return JSON.parse((await command).stdout)
}
function relay(code, login = issueSession, request = fetch) {
  const sessions = new Map()
  return http.createServer({requestTimeout:10000,headersTimeout:7000},async (req,res)=>{
    const {headers,method,url} = req
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    const deny = status => {
      res.writeHead(status,{'Content-Type':json})
      res.end(JSON.stringify({code:status===401?'UNAUTHORIZED':'INVALID_INPUT'}))
    }
    try {
      if (headers.host!==host+':'+req.socket.localPort ||
          (headers.origin && headers.origin!=='http://'+headers.host &&
           headers.origin!=='https://servicewechat.com' && !/^http:\/\/127\.0\.0\.1:\d+$/.test(headers.origin))) return deny(403)
      const publicRead = method==='GET' && (url===mini+'products'||/^\/media\/products\/[a-z0-9-]+\.png$/.test(url))
      const signIn = method==='POST' && url===sessionPath
      const signOut = method==='DELETE' && url===logout
      const read = method==='GET' && (url===mini+'customer'||url===mini+'orders'||/^\/api\/v1\/mini\/orders\/[A-Za-z0-9_-]+$/.test(url))
      const write = method==='POST' && url===mini+'orders'
      if (!(publicRead || signIn || signOut || read || write)) return deny(404)
      const opts = {method,headers:{},redirect:'error',signal:AbortSignal.timeout(9500)}
      if (method==='POST') {
        if (headers['content-type']?.split(';')[0].trim().toLowerCase()!==json) return deny(415)
        let length=0
        const chunks=[]
        for await (const chunk of req) {
          length+=chunk.length
          if (length>maxBody) return deny(413)
          chunks.push(chunk)
        }
        const raw=Buffer.concat(chunks)
        let data
        try {data=JSON.parse(raw)} catch {return deny(400)}
        if (signIn) {
          if (data?.code!==code) return deny(401)
          const result=await login()
          if (result?.user?.role!=='BUYER'||typeof result.token!=='string'||!result.token) return deny(401)
          const token=secret()
          if (sessions.size>=16) sessions.delete(sessions.keys().next().value)
          sessions.set('Bearer '+token,'Bearer '+result.token)
          res.writeHead(200,{'Content-Type':json})
          return res.end(JSON.stringify({token,user:result.user}))
        }
        opts.body=raw
        opts.headers['Content-Type']=json
        if (headers['idempotency-key']) opts.headers['Idempotency-Key']=headers['idempotency-key']
      }
      if (!publicRead) {
        const auth=sessions.get(headers.authorization)
        if (!auth) return deny(401)
        opts.headers.Authorization=auth
      }
      const response=await request(remote+url,opts)
      if (signOut || response.status===401) sessions.delete(headers.authorization)
      const data=Buffer.from(await response.arrayBuffer())
      res.writeHead(response.status,{'Content-Type':response.headers.get('content-type')||json})
      res.end(data)
    } catch {deny(502)}
  })
}
async function start() {
  const {at,clientEnvironment}=require('../local.cjs')
  const code=secret()
  const app=relay(code)
  const check=await fetch(remote+'/media/products/kenya.png',{redirect:'error',signal:AbortSignal.timeout(5000)})
  if (!check.ok || check.headers.get('content-type')!=='image/png') throw Error('Missing showcase')
  await check.arrayBuffer()
  app.listen(port,host)
  await once(app,'listening')
  try {
    execFileSync('npm',['run','build:linked'],{cwd:at('apps/mini'),stdio:'inherit',
      env:{...clientEnvironment(process.env),MINI_APP_ID:resolveAppId({env:process.env,dev:true}),
        CAFE_API_BASE_URL:origin,CAFE_BUYER_CODE:code}})
  } catch (err) {app.close();throw err}
  const stop=()=>{app.close();app.closeAllConnections()}
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,stop)
  setTimeout(stop,lifetime).unref()
  console.log('Simulator only, via SSH for 2 hours: '+origin)
}
module.exports={relay}
if (require.main===module) start().catch(()=>{
  console.error('Cannot start linked preview. Check npm run tunnel, the deployed batch and local AppID.')
  process.exitCode=1
})
