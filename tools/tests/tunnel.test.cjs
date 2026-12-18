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
