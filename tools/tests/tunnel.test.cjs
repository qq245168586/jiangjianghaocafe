const assert = require('node:assert/strict')
const {test} = require('node:test')
const {buildSync} = require('node:module').createRequire(require.resolve('../../apps/web/package.json'))('esbuild')
async function builtOrigin(mode,origin) {
  const bundle=buildSync({bundle:true,write:false,platform:'node',format:'esm',
    entryPoints:['apps/web/src/config.ts'],
    define:{'import.meta.env':JSON.stringify({MODE:mode,DEV:false}),'window.location.origin':JSON.stringify(origin)}})
  return (await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))).API_BASE_URL
}
test('Only a tunnel build can use the same loopback origin',async()=>{
  const loop='http://127.0.0.1:8000'
  assert.equal(await builtOrigin('tunnel',loop),loop)
  assert.equal(await builtOrigin('tunnel','http://example.test'),'')
  assert.equal(await builtOrigin('tunnel','https://example.test'),'')
  assert.equal(await builtOrigin('production',loop),'')
})

const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
test('The release gate permits only executable, revision, unit and built management assets',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cafe-package-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const pack=()=>spawnSync('python3',['tools/swagger/package.py',root],{encoding:'buffer'})
  fs.mkdirSync(path.join(root,'admin/assets'),{recursive:true})
  const file=name=>path.join(root,name)
  for (const name of ['cafe','REVISION','jiangjianghao-test.service','admin/index.html','admin/assets/index-b1234567.js','admin/assets/index-c1234567.css']){
    fs.writeFileSync(file(name),name,{mode:0o755})
  }
  const valid=pack()
  assert.equal(valid.status,0,valid.stderr.toString())
  assert.deepEqual(pack().stdout,valid.stdout)
  for (const name of ['.git','.env','code.go','tools.py','admin/assets/src.js.map','admin/assets/README.md','admin/src.tsx']){
    fs.writeFileSync(file(name),'x')
    assert.notEqual(pack().status,0,name)
    fs.unlinkSync(file(name))
  }
  const script=file('admin/assets/index-b1234567.js')
  fs.writeFileSync(script,'//# sourceMappingURL=data:')
  assert.notEqual(pack().status,0)
  fs.unlinkSync(script)
  fs.symlinkSync(file('REVISION'),script)
  assert.notEqual(pack().status,0)
})

test('only the eight known product keys select same-origin media in tunnel mode', async()=>{
  async function artwork(mode) {
    const result = buildSync({
      bundle:true, write:false, platform:'node', format:'esm', logLevel:'silent',
      entryPoints:['apps/web/src/productArt.ts'], loader:{'.svg':'dataurl'},
      define:{'import.meta.env.MODE':JSON.stringify(mode)},
    })
    return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))).productArt
  }
  const original = ['sun','gold','mist','pine']
  const remote = await artwork('tunnel')
  const keys = [...original,'kenya','huila','mandheling','harbor']
  assert.equal(remote.size,keys.length)
  for(const key of keys) assert.equal(remote.get(key),'/media/products/'+key+'.png')
  for(const key of ['','upload-123','../gold','sun?x','https://example.test','__proto__']) {
    assert.equal(remote.get(key),undefined)
  }
  const local = await artwork('development')
  assert.equal(local.size,original.length)
  for(const key of original) assert.match(local.get(key),/^data:image\/svg\+xml/)
})
