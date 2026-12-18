const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {presentCredentials,clientEnvironment}=require('../local.cjs')
const mock={CAFE_ADMIN_PASSWORD:randomUUID(),CAFE_SALES_PASSWORD:randomUUID(),CAFE_ORDER_PASSWORD:randomUUID(),CAFE_BUYER_CODE:randomUUID(),CAFE_SNAPSHOT_KEY:randomUUID(),WECHATPAY_API_V3_KEY:randomUUID(),PATH:'/bin'}
test('CLI01 | never pipe temporary credentials to a log, file, CI or collector',()=>{
 let text=''
 presentCredentials(mock,{isTTY:false,write:data=>{text+=data}})
 assert.ok(!Object.values(mock).some(value=>text.includes(value)))
})
test('CLI02 | local terminal receives only the three temporary management credentials',()=>{
 let text=''
 presentCredentials(mock,{isTTY:true,write:data=>{text+=data}})
 assert.ok(text.includes(mock.CAFE_ADMIN_PASSWORD) && text.includes(mock.CAFE_SALES_PASSWORD))
 assert.ok(text.includes('orders') && text.includes(mock.CAFE_ORDER_PASSWORD))
 assert.ok(!text.includes(mock.CAFE_BUYER_CODE) && !text.includes(mock.CAFE_SNAPSHOT_KEY))
})
test('CLI03 | frontend processes must not inherit server secrets',()=>{
 const env=clientEnvironment(mock)
 assert.deepEqual(Object.keys(env),['PATH'])
})
