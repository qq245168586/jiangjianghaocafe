const assert = require('node:assert/strict')
const {test}=require('node:test')
const {inspect}=require('../check-standards.cjs')
const forbidden = [
 ['packages/client/locale.ts',"const label='直接文字'"],
 ['packages/staff/zh.ts',"const caption='直接文字'"],
 ['apps/mini/src/resources.ts',"const t={ok:'文字'}"],
 ['apps/web/src/App.tsx','<span>字面文案</span>'],
 ['apps/mini/src/components/card.wxml','<text>{{ok ? "确认" : ""}}</text>'],
 ['apps/staff/composeApp/src/commonMain/kotlin/cafe/Strings.kt','const val ok="确认"'],
 ['apps/staff/harmonyApp/entry/src/main/ets/pages/Index.ets','Text("按钮")'],
 ['apps/staff/iosApp/Source/CafeStaffHost.swift','Text("标题")'],
 ['server/internal/commerce/orders.go','var status="待付款"'],
 ['server/internal/commerce/orders.go','var msg=\x60订单\x60'],
 ['src/Customer.ts',"if (input.type === 'SOLE_TRADER') submit()"],
 ['src/Customer.ts',"if (error.code === 'DUPLICATE_CUSTOMER') update()"],
 ['src/Order.ts',"if (row.status === 'TO_SHIP') submit()"],
 ['src/Customer.ts',"const key = 'phone'"],
 ['src/App.kt','if (state == "UNPAID") return'],
 ['src/App.kt','Text("Continue")'],
 ['src/App.kt','val s = "\\u76F4\\u63A5"'],
 ['src/Button.tsx','<button>Confirm</button>'],
 ['src/Button.tsx','<img alt="Coffee" />'],
 ['src/config-new.ts',"const p='https://static.example.test'"],
]
for (const [i,[file,source]] of forbidden.entries()) {
 test('STD'+(i+1)+' | '+file+' rejects unbound literal',()=>assert.ok(inspect(file,source).length))
}
test('STD21 | allow resource properties, domain enums, tags and comments',()=>{
 for(const [file,code] of [
  ['src/Orders.tsx','<button title={copy.confirm}>{copy.action}</button>'],
  ['src/Customer.kt','Text(Copy.submit) // 说明'],
  ['src/Customer.go','type Customer struct { Phone string \x60json:"phone"\x60 } // 说明'],
  ['src/form.ts','if (state == OrderStatus.Unpaid) disable()']
 ]) assert.deepEqual(inspect(file,code),[])
})

test('number is a type tag only in a typeof comparison',()=>{
 assert.deepEqual(inspect('src/route.ts',"if (typeof id === 'number') check(id)"),[])
 assert.ok(inspect('src/route.ts',"const key = 'number'").length)
})
