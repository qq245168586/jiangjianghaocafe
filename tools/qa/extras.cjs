// Run after the mini program contract build. No writes to a shared service.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {create,compile} = require('../../apps/mini/tests/harness.cjs')
const web = require('../../packages/staff/resources/zh-CN.json').movementReasons
const app = require('../../apps/staff/resources/zh-Hans.json')
const kotlin = fs.readFileSync('apps/staff/composeApp/src/commonMain/kotlin/cafe/Workbench.kt','utf8')
const go = ['catalog_sku','catalog_inventory','fulfill_cases'].map(file=>fs.readFileSync('server/internal/commerce/'+file+'.go','utf8')).join('\n')
compile()
for (const code of ['filter-02','constructor','toString']) {
  test('EXT-001 '+code, async()=>{
    const ctx=create()
    ctx.product.id=code
    const detail=await ctx.load('product',{id:code})
    detail.click('addItem')
    assert.equal((await ctx.load('cart')).data.count,1)
    const checkout=await ctx.load('checkout')
    await checkout.click('place')
    assert.equal(ctx.posts().length,1)
    assert.equal(ctx.posts()[0].data.items[0].skuId,code)
    assert.equal(ctx.posts()[0].data.items[0].quantity,1)
    assert.equal((await ctx.load('cart')).data.count,0)
  })
}
const texts=app.Copy
for(const code of ['SET_STOCK','RETURN_INSPECTED','UNSHIPPED_REFUND','OVERFLOW_PENDING_COUNT']){
  test('EXT-002 '+code,()=>{
    assert(go.includes('"'+code+'"'))
    assert.match(web[code]??'',/\p{Script=Han}/u)
    const matched=kotlin.match(new RegExp('"'+code+'"\\s+to\\s+Copy\\.(\\w+)'))
    assert(matched && texts[matched[1]]===web[code])
  })
}
