import assert from 'node:assert/strict'
import { createDecipheriv, constants, generateKeyPairSync, privateDecrypt, randomBytes, webcrypto } from 'node:crypto'
import test from 'node:test'
import { build } from 'vite'
import { runInNewContext } from 'node:vm'

const origin = 'http://192.0.2.10'
// Keep operator-provided preview settings out of the in-memory build fixtures.
test.beforeEach(t => {
  for (const key of ['CAFE_TEST_DOMAIN', 'VITE_API_BASE_URL']) {
    const previous = process.env[key]
    delete process.env[key]
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
})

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
  const chunk = result[0].output[0]
  if (mode === 'preview-https') {
    assert.ok(Object.keys(chunk.modules).some(id => id.endsWith('/packages/client/envelope.ts')))
    assert.ok(!Object.keys(chunk.modules).some(id => id.includes('/node-forge/') || id.endsWith('/src/ip-test.ts')))
  }
  return chunk.code
}
function browser(code, site, fetch, crypto = {getRandomValues: webcrypto.getRandomValues.bind(webcrypto)}) {
  const win={navigator:{appName:'Netscape'},location:{origin:site},crypto,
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
test('a temporary DNS preview must be explicitly pinned, same-origin and isolated from production',async()=>{
  const host='team-test.example.org'
  const url='http://'+host
  const previous=process.env.CAFE_TEST_DOMAIN
  try {
    process.env.CAFE_TEST_DOMAIN=host
    for (const bad of [url+':80',url+'/',url+'.other.org','http://another.example.org','http://user@'+host]) {
      await assert.rejects(compile(bad),/IPv4|domain/)
    }
    const code=await compile(url)
    assert.equal(browser(code,url).API_BASE_URL,url)
    assert.equal(browser(code,origin).API_BASE_URL,'')
    assert.equal(browser(code,url+'.other.org').API_BASE_URL,'')
    assert.equal(browser(await compile(url,'production'),url).API_BASE_URL,'')
    for (const bad of ['localhost','*.example.org','team_test.example.org','team.example.org:90','a.b..org','a.b.org/path']) {
      process.env.CAFE_TEST_DOMAIN=bad
      await assert.rejects(compile('http://'+bad),/IPv4|domain/)
    }
  } finally {
    if (previous===undefined) delete process.env.CAFE_TEST_DOMAIN
    else process.env.CAFE_TEST_DOMAIN=previous
  }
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

const previewHost = 'team-test.example.org'
const previewOrigin = 'https://' + previewHost

test('HTTPS preview requires an explicit DNS name and its exact canonical HTTPS origin', async () => {
  process.env.CAFE_TEST_DOMAIN = previewHost
  for (const bad of ['', 'http://' + previewHost, 'https://other.example.org', 'https://user@' + previewHost,
    previewOrigin + ':443', previewOrigin + ':8080', previewOrigin + '/', previewOrigin + '?x', previewOrigin + '#x']) {
    await assert.rejects(compile(bad, 'preview-https'), /preview-https/)
  }
  for (const bad of ['localhost', '192.0.2.10', '*.example.org', 'a.b..org', 'host.example.org:443', 'host.example.org/path']) {
    process.env.CAFE_TEST_DOMAIN = bad
    await assert.rejects(compile('https://' + bad, 'preview-https'), /preview-https/)
  }
  delete process.env.CAFE_TEST_DOMAIN
  await assert.rejects(compile(previewOrigin, 'preview-https'), /preview-https/)
  process.env.CAFE_TEST_DOMAIN = 'example.org'
  const apex = 'https://example.org'
  assert.equal(browser(await compile(apex, 'preview-https'), apex).API_BASE_URL, apex)
  await assert.rejects(compile('http://example.org'), /ip-test/)
})

test('HTTPS preview disables API calls on HTTP or another origin without changing production', async () => {
  process.env.CAFE_TEST_DOMAIN = previewHost
  const code = await compile(previewOrigin, 'preview-https')
  assert.equal(browser(code, previewOrigin).API_BASE_URL, previewOrigin)
  for (const site of ['http://' + previewHost, previewOrigin + ':8443', 'https://other.example.org']) {
    const calls = []
    const api = browser(code, site, url => calls.push(url))
    assert.equal(api.API_BASE_URL, '')
    await assert.rejects(api.makeStaffClient().staffLogin('tester', 'fixture-password'))
    assert.deepEqual(calls, [])
  }
  const production = browser(await compile(previewOrigin, 'production'), 'https://other.example.org')
  assert.equal(production.API_BASE_URL, previewOrigin)
  assert.equal(production.productArt.size, 4)
})

test('HTTPS preview uses native Web Crypto and the eight public product images', async () => {
  process.env.CAFE_TEST_DOMAIN = previewHost
  const code = await compile(previewOrigin, 'preview-https')
  const api = browser(code, previewOrigin, undefined, webcrypto)
  assert.match(api.stockKey(), /^[0-9a-f-]{36}$/)
  const bytes = new TextEncoder().encode('abc').buffer
  assert.equal(await api.sha256(bytes), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  await assert.rejects(browser(code, previewOrigin).sha256(bytes))
  const keys = ['sun', 'gold', 'mist', 'pine', 'kenya', 'huila', 'mandheling', 'harbor']
  assert.equal(api.productArt.size, keys.length)
  for (const key of keys) assert.equal(api.productArt.get(key), '/media/products/' + key + '.png')
})
