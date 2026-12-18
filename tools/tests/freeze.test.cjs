const {test} = require('node:test')
const assert=require('node:assert/strict')
const ui=require('../../apps/mini/contracts.json')
const openapi=require('../../contracts/openapi.local.json')
function freeze(input){return require('../freeze.cjs').snapshot(input)}
const base={apps:{mini:ui},docs:{local:openapi}}
const changes={
  'input': d=>{d.apps.mini[0].inputs.pop()},
  'output': d=>{d.apps.mini[0].outputs[0]+=' another state'},
  'case': d=>{d.apps.mini[0].cases.pop()},
  'component': d=>{d.apps.mini.pop()},
  'permission': d=>{d.docs.local.paths['/api/v1/staff/orders'].get['x-access']='open'},
  'foreign field': d=>{d.docs.local.components.schemas.Customer.properties.extra={type:'string'}},
  'required': d=>{d.docs.local.components.schemas.Customer.required.pop()},
  'response type': d=>{d.docs.local.components.schemas.Order.properties.totalFen.type='string'},
  'route': d=>{delete d.docs.local.paths['/api/v1/mini/orders'].post},
  'status': d=>{delete d.docs.local.paths['/api/v1/staff/customers'].post.responses[409]},
}
for(const [kind,mutate] of Object.entries(changes)) test('FREEZE '+kind,()=>{
 const copy=structuredClone(base);mutate(copy)
 assert.notDeepEqual(freeze(base),freeze(copy))
})
test('FREEZE object ordering is insignificant',()=>{
 const copy=structuredClone(base)
 copy.docs.local.paths=Object.fromEntries(Object.entries(copy.docs.local.paths).reverse())
 assert.deepEqual(freeze(base),freeze(copy))
})
