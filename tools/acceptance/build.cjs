const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const read = p => fs.readFileSync(path.resolve(root,p), 'utf8')
const { collect } = require('../freeze.cjs')
const { operations } = require('../spec/build.cjs')
const assert = require('node:assert/strict')
const target = 'output/姜姜好咖啡-交互与测试验收.html'
const reportPath = path.join(root,'output/acceptance.json')
const sections = ['mini','web','staff']
const safe = value => JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026')
const values = v => Array.isArray(v) ? v.filter(k => typeof k === 'string') : []
function compact(result) {
  if (!result) return null
  assert.equal(result.revision,'v1')
  assert.ok(Number.isFinite(Date.parse(result.verifiedAt)))
  return {
    verifiedAt: new Date(result.verifiedAt).toISOString(),
    apps: Object.fromEntries(sections.map(k=>[k,values(result.apps?.[k])])),
    api: values(result.api), go: values(result.go),
    matrix: (result.matrix || []).map(({id,pass,status,expected})=>({id:String(id),pass:pass===true,status:Number(status),expected:Number(expected)})),
    quality: Object.fromEntries(['sdk','standards','freeze','terminal'].map(k=>[k,Number.isInteger(result.quality?.[k]) ? result.quality[k] : null])),
  }
}
function build(report) {
  const { apps,pages,docs }=collect()
  const names = {
    catalog:'选豆首页',product:'商品详情',cart:'购物袋',checkout:'确认订单',orders:'我的订单',
    receipt:'订单详情',profile:'我的企业',address:'收货资料',feedback:'加载与重试','order-items':'采购明细',stepper:'数量选择器',
  }
  const labels = JSON.parse(read('tools/acceptance/labels.json'))
  for (const line of read('apps/web/TDD.md').split('\n')) {
    const [,id,input,output] = line.split('|').map(v=>v.trim())
    if (/^WEB-(UI|S)\d+$/.test(id)) labels[id] = input + ' · ' + output
  }
  const clients = sections.flatMap(platform => apps[platform].map(row=>({
    ...row,platform,name:row.name||names[row.id.split('.')[1]]||row.id,
  })))
  const local = Object.values(docs.local.paths).flatMap(p=>Object.values(p).map(op=>op.operationId))
  assert.deepEqual(new Set(local),new Set(operations.filter(op=>op.local).map(op=>op.id)))
  const catalog = operations.map(op=>{
    const operation=docs.design.paths[op.path][op.method.toLowerCase()]
    assert.equal(operation.operationId,op.id)
    const live = docs.local.paths[op.path]?.[op.method.toLowerCase()]
    return {...op,access:operation['x-access'], secured:Boolean(live?.security?.length),
      errors:live ? Object.entries(live.responses).filter(([k])=>+k>=400).map(([k,r])=>[k,r.description]):[]}
  })
  const data = {clients,pages,labels,catalog,schemas:docs.local.components.schemas,result:compact(report)}
  return read('tools/acceptance/index.html')
    .replace('%%BRAND%%',()=>read('apps/web/src/assets/brand.svg'))
    .replace('%%RIDGE%%',()=>read('apps/web/src/assets/ridge.svg').replace('xMidYMax slice','none'))
    .replace('%%CSS%%',()=>read('tools/acceptance/style.css'))
    .replace('%%DATA%%',()=>safe(data))
    .replace('%%SCRIPT%%',()=>read('tools/acceptance/app.js'))
}
if (require.main === module) {
  const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath,'utf8')) : null
  const html=build(report)
  fs.mkdirSync(path.dirname(path.join(root,target)),{recursive:true})
  fs.writeFileSync(path.join(root,target),html)
  console.log(target,report?.verifiedAt || 'No execution report',Math.round(Buffer.byteLength(html)/1024)+' KiB')
}
module.exports={build,target}
