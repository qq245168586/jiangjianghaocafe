import assert from 'node:assert/strict'
import { createDecipheriv, constants, generateKeyPairSync, privateDecrypt, randomBytes, webcrypto } from 'node:crypto'
import test from 'node:test'
import { build } from 'vite'
import { runInNewContext } from 'node:vm'

const origin = 'http://192.0.2.10'
async function compile(host, mode='ip-test') {
  process.env.VITE_API_BASE_URL = host
  const result = await build({
    logLevel:'silent', mode, plugins:[{
      name:'fixture',
      resolveId(id) { if (id.endsWith('/entry')) return 'entry' },
      load(id) {
        if(id==='entry') return `
          export {API_BASE_URL} from '/src/config.ts'
          export {productArt} from '/src/productArt.ts'
          export {makeStaffClient} from '/src/api.ts'
          export {stockKey,sha256} from '/src/browserCrypto.ts'`
      },
    }],
    build:{write:false,lib:{entry:'entry',name:'fixture',formats:['iife']},rollupOptions:{output:{inlineDynamicImports:true}}},
  })
  return result[0].output[0].code
}
function browser(code, site, fetch) {
  const win={navigator:{appName:'Netscape'},location:{origin:site}, crypto:{getRandomValues: webcrypto.getRandomValues.bind(webcrypto)},
    atob,btoa,ArrayBuffer,Uint8Array,TextEncoder,AbortSignal,setTimeout,clearTimeout,URL,fetch}
  win.self = win.window = win
  return runInNewContext(code + ';fixture',win)
}
test('IP mode binds one canonical origin, and public HTTP never works in the regular build',async()=>{
  for(const bad of ['','http://test.invalid',origin+':9000',origin+'/extra','http://user@192.0.2.10']) {
    await assert.rejects(compile(bad),/IPv4/)
  }
  const code=await compile(origin)
  assert.equal(browser(code,origin).API_BASE_URL,origin)
  const art=browser(code,origin).productArt
  assert.equal(art.size,8)
  for(const [key,path] of art)assert.equal(path,'/media/products/'+key+'.png')
  assert.equal(browser(code,'http://192.0.2.11').API_BASE_URL,'')
  assert.equal(browser(await compile(origin,'production'),origin).API_BASE_URL,'')
})
test('without SubtleCrypto login still emits server-compatible JWE and supports file digests and stock keys',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const challenge=randomBytes(32).toString('base64url')
  const requests=[]
  const mock=async (url,opts)=>{
    requests.push({url,opts})
    return {status:200,headers:{},json:async()=>requests.length===1
      ? {challenge,publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')}
      : {token:'session'}}
  }
  const api=browser(await compile(origin),origin,mock)
  const payload={account:'tester',password:'fixture-pässword'}
  await api.makeStaffClient().staffLogin(payload.account,payload.password)
  const json=JSON.parse(requests[1].opts.body)
  assert.deepEqual(Object.keys(json),['envelope'])
  const [header,wrapped,iv,encrypted,tag]=json.envelope.split('.')
  const bytes=x=>Buffer.from(x,'base64url')
  assert.deepEqual(JSON.parse(bytes(header)),{alg:'RSA-OAEP-256',enc:'A256GCM',kid:challenge,typ:'login+jwe'})
  const key=privateDecrypt({key:privateKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},bytes(wrapped))
  const cipher=createDecipheriv('aes-256-gcm',key,bytes(iv)).setAAD(Buffer.from(header)).setAuthTag(bytes(tag))
  assert.deepEqual(JSON.parse(Buffer.concat([cipher.update(bytes(encrypted)),cipher.final()])),payload)
  assert.equal(await api.sha256(new TextEncoder().encode('abc').buffer),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.notEqual(api.stockKey(),api.stockKey())
})

test('a broken challenge never triggers a credential POST',async()=>{
  const calls=[]
  const api=browser(await compile(origin),origin,async(url,options)=>{
    calls.push(options.method)
    return {status:200,headers:{},json:async()=>({challenge:'invalid',publicKey:''})}
  })
  await assert.rejects(api.makeStaffClient().staffLogin('tester','fixture-password'))
  assert.deepEqual(calls,['GET'])
})
