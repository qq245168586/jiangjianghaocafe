// In-process HTTPS fixture. Abort all other requests; never connect to a real account.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { generateKeyPairSync,randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const root=fileURLToPath(new URL('../',import.meta.url))
const origin='https://workspace.invalid'
const {outputFiles}=await build({
  absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
  alias:{'@client':'../../packages/client/index.ts','@staff':'../../packages/staff','react':'./node_modules/react'},
  define:{'import.meta.env':JSON.stringify({MODE:'preview-https',VITE_API_BASE_URL:origin})},
  stdin:{resolveDir:root,loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import {StrictMode,useMemo} from 'react'
    import {makeStaffClient} from './src/api'
    import {useWorkspace} from '../../packages/staff/workspace'
    function Workspace() {
      const model=useWorkspace(useMemo(makeStaffClient,[]))
      window.model=model
      return <output>{model.user?.id}</output>
    }
    createRoot(document.querySelector('main')).render(<StrictMode><Workspace/></StrictMode>)
  `},
})
const browser=await chromium.launch({channel:'chrome'})
try {
  const context=await browser.newContext()
  const trace=[],errors=[]
  const cookieName='__Secure-CafeRefresh'
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{format:'der',type:'spki'}})
  const api='/api/v1/',challenge=api+'staff/login-challenge',login=api+'staff/sessions'
  const scope=api+'common/sessions',revoke=scope+'/current',rotate=scope+'/refresh'
  const user={id:'member',name:'Staff',role:'SALES'}
  let rotating=0,overlap=false,expected='',counter=0,fresh=true
  const cookie=()=>cookieName+'='+expected
  const loginResponse=route=>{
    counter++
    expected=randomBytes(32).toString('base64url')
    return route.fulfill({headers:{
      'X-Session-ID':'session_1','Authorization':'Bearer access'+counter,
      'Set-Cookie':cookie()+'; Secure; Path='+scope+'; HttpOnly; SameSite=Strict; Max-Age=604800',
    },json:{user}})
  }
  const unauthorized=route=>route.fulfill({status:401,json:{code:'UNAUTHORIZED'}})
  await context.route('**/*',async route=>{
    const req=route.request()
    const url=new URL(req.url())
    if (url.origin!==origin) { errors.push('unexpected origin');return route.abort() }
    const path=url.pathname
    if (path==='/') return route.fulfill({contentType:'text/html',body:'<!doctype html><main></main><script src="/bundle.js"></script>'})
    if (path==='/bundle.js') return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text})
    if (!path.startsWith(api)) return route.fulfill({status:204})
    const headers=await req.allHeaders()
    const identity=headers['x-session-id'],mode=headers['x-session-mode'],auth=headers.authorization
    trace.push({path,mode,identity,auth,origin:headers.origin,hasCookie:Boolean(headers.cookie)})
    if(path===challenge) return route.fulfill({json:{challenge:randomBytes(32).toString('base64url'),publicKey:publicKey.toString('base64')}})
    if(path===login) return loginResponse(route)
    if(path===revoke) {
      if(headers.cookie!==cookie()) errors.push('no cookie at logout')
      expected=''
      return route.fulfill({headers:{'Set-Cookie':cookie()+'; Path='+scope+'; Max-Age=0; Secure; HttpOnly; SameSite=Strict'},json:{}})
    }
    if (path===rotate) {
      if(headers.cookie!==cookie() || !expected) return unauthorized(route)
      if(rotating++) overlap=true
      await delay(50)
      rotating--
      return loginResponse(route)
    }
    if(!fresh && auth!=='Bearer access4') return unauthorized(route)
    return route.fulfill({json:[]})
  })
  async function tab(){
    const page=await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(origin)
    await page.waitForFunction(()=>window.model && !window.model.busy)
    return page
  }
  const page=await tab()
  assert.equal(trace.length,1)
  assert.equal(trace[0].path,rotate)
  assert.equal(await page.locator('output').innerText(),'')
  await page.evaluate(async()=>{
    window.model.setField('account','member')
    window.model.setField('password',crypto.randomUUID())
    await window.model.login()
  })
  await page.waitForFunction(()=>window.model.user?.id==='member')
  assert.equal((await context.cookies())[0].httpOnly,true)
  assert.equal((await context.cookies())[0].secure,true)
  assert.equal(await page.evaluate(()=>document.cookie+localStorage.length+sessionStorage.length),'00')
  console.log('PASS same-origin cookie login and a single silent restore on StrictMode mount')
  const tabs=await Promise.all([tab(),tab()])
  for (const loaded of tabs) assert.equal(await loaded.locator('output').innerText(),'member')
  assert.equal(overlap,false)
  assert.equal(counter,3)
  console.log('PASS parallel tabs serialize rotation with Web Locks')
  fresh=false
  await page.evaluate(()=>window.model.refresh())
  assert.equal(counter,4)
  assert.equal(trace.filter(row=>row.path===rotate&&row.identity==='session_1').length,1)
  assert.ok(trace.filter(row=>row.path===rotate).every(row=>!row.auth))
  assert.ok(trace.filter(row=>row.path.startsWith(scope)||row.path===login).every(row=>row.mode==='web' && row.origin===origin))
  assert.ok(trace.filter(row=>!row.path.startsWith(scope)).every(row=>!row.hasCookie))
  console.log('PASS 401 automatic recovery, current session header and narrowly scoped cookie use')
  const revoked=page.waitForResponse(origin+revoke)
  await page.evaluate(()=>window.model.logout())
  await revoked
  await page.reload()
  await page.waitForFunction(()=>window.model && !window.model.busy)
  assert.equal(await page.locator('output').innerText(),'')
  assert.equal((await context.cookies()).length,0)
  assert.deepEqual(errors,[])
  console.log('PASS logout then reload stays signed out')
} finally {
  await browser.close()
}
