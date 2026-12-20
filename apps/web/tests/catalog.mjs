import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const compiled = await build({
  bundle:true, write:false, platform:'node', format:'esm', logLevel:'error',
  alias:{'@client':'../../packages/client/index.ts'},
  entryPoints:['../../packages/staff/catalog.ts'],
})
const { newSpecDraft, makeSpec, attributesFor, selectedAttributes, specTitle, finiteStock, parseList, suggestedAttributes, toBean,
  optionDrafts, categoryOptions, optionFor, optionSelected, changeOption, fieldsForCategory, filterGroups, toggleFilter, matchFilters } =
  await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'))
const valid = {...newSpecDraft(),name:'三件装',price:'59.05'}
const finite = {id:'pack',available:0,specName:'三件装',specVersion:4,priceFen:5905,weightGrams:0,threshold:5}
const coffee = {id:'coffee',name:'咖啡豆',attributeNames:['产地','烘焙度','风味'],tags:[]}
const gifts = {id:'gifts',name:'礼品',attributeNames:['颜色','材质'],tags:['限定']}
const legacy = {name:'旧款',origin:'云南',roast:'浅焙',flavor:'柑橘',category:'手冲',mainImage:'sun',version:3}
test('blank stock is omitted while zero means sold out',()=>{
  const open=makeSpec(valid,'alpha')
  assert.deepEqual(open,{code:'alpha',specName:'三件装',weightGrams:0,priceFen:5905,threshold:0})
  assert.equal(makeSpec({...valid,stock:'0'},'alpha').stock,0)
  assert.equal(makeSpec({...valid,stock:'1000000'},'alpha').stock,1000000)
  assert.equal(finiteStock([{available:0,unlimited:true}]),undefined)
  assert.equal(finiteStock([finite]),0)
  assert.equal(finiteStock([finite,{available:7},{available:0,unlimited:true}]),7)
})
test('new SKU requires a name and positive exact price and nonnegative integer stock',()=>{
  for (const invalid of [{name:' '},{price:'0'},{price:'4.456'},{stock:'1000001'},{stock:'-1'},{stock:'1.2'},{stock:'x'},{grams:'-1'}]) {
    assert.equal(makeSpec({...valid,...invalid},'new'),undefined)
  }
})
test('edited SKU sends a revision and prior finite quantity including zero',()=>{
  const finiteDraft=newSpecDraft(finite)
  assert.equal(finiteDraft.stock,'0')
  assert.equal(finiteDraft.price,'59.05')
  assert.deepEqual(makeSpec({...finiteDraft,stock:''},'pack',finite),{
    code:'pack',specName:'三件装',weightGrams:0,priceFen:5905,threshold:0,version:4,previousStock:0,
  })
  const open={...finite,unlimited:true}
  const changed=makeSpec({...newSpecDraft(open),stock:'9'},'pack',open)
  assert.equal(changed.stock,9)
  assert.equal(changed.previousStock,undefined)
  assert.equal(changed.version,4)
  assert.ok(!specTitle(finite).includes('0克'))
  assert.ok(specTitle({...finite,specName:'',weightGrams:250}).includes('250'))
})
test('legacy bean details survive editing and coffee templates do not duplicate fields',()=>{
  const previous=attributesFor(legacy,coffee)
  assert.equal(previous.length,3)
  assert.deepEqual(previous.map(p=>p.value),['云南','浅焙','柑橘'])
  const updated=toBean(legacy,coffee,previous,[])
  assert.equal(updated.category,'手冲')
  assert.equal(updated.categoryId,'coffee')
  assert.equal(updated.version,3)
  assert.equal(updated.roast,'浅焙')
  assert.equal(updated.origin,'云南')
})
test('custom category presents suggestions without restricting custom attributes or tags',()=>{
  assert.deepEqual(parseList('限定， 夏季,  限定\n'),['限定','夏季'])
  const draft=suggestedAttributes(gifts,[{name:'材质',value:'陶瓷'},{name:'自有字段',value:'示例'}])
  assert.equal(draft.length,3)
  assert.deepEqual(selectedAttributes(draft),[{name:'材质',value:'陶瓷'},{name:'自有字段',value:'示例'}])
  const saved=toBean({...legacy,categoryId:'coffee'},gifts,draft,['自定'])
  assert.equal(saved.categoryId,'gifts')
  assert.equal(saved.category,'礼品')
  assert.equal(saved.origin,'')
  assert.deepEqual(saved.tags,['自定'])
  assert.equal(selectedAttributes([{name:'颜色',value:'红'},{name:'颜色 ',value:'蓝'}]),undefined)
  assert.equal(selectedAttributes([{name:'',value:'蓝'}]),undefined)
})

const roastOptions={name:'烘焙度',values:['中烘','深烘']}
const flavorOptions={name:'风味',values:['柑橘','坚果','红茶，花香'],multiple:true}
const presets={...coffee,attributeOptions:[roastOptions,flavorOptions]}
test('attribute presets are suggestions and older categories can be saved without options',()=>{
  assert.equal(optionFor(gifts,'颜色'),undefined)
  assert.equal(optionFor(presets,' 烘焙度 '),roastOptions)
  assert.equal(optionFor(presets,'任意字段'),undefined)
  assert.deepEqual(optionDrafts(gifts),new Map())
  assert.deepEqual(categoryOptions([],optionDrafts(presets)),[])
  assert.deepEqual(categoryOptions(['烘焙度','风味'],optionDrafts(presets)),presets.attributeOptions)
})
test('one click selects and replaces a single value, selected clicks clear it',()=>{
  assert.equal(changeOption('自定义','中烘',roastOptions),'中烘')
  assert.equal(changeOption('中烘','深烘',roastOptions),'深烘')
  assert.equal(changeOption(' 深烘 ','深烘',roastOptions),'')
  assert.equal(optionSelected('中烘、深烘','中烘',roastOptions),false)
})
test('multiple choices preserve free input, commas, toggles and the 128 character limit',()=>{
  const existing='手填果香、红茶，花香'
  assert.equal(optionSelected(existing,'红茶，花香',flavorOptions),true)
  assert.equal(changeOption(existing,'柑橘',flavorOptions),existing+'、柑橘')
  assert.equal(changeOption(existing,'红茶，花香',flavorOptions),'手填果香')
  assert.equal(changeOption('a'.repeat(125),'柑橘',flavorOptions),'a'.repeat(125)+'、柑橘')
  assert.equal(changeOption('a'.repeat(126),'柑橘',flavorOptions),undefined)
})
test('category editor keeps punctuation, validates groups and emits explicit empty arrays when cleared',()=>{
  const draft=(text,multiple=false)=>categoryOptions(['颜色'],new Map([['颜色',{text,multiple}]]))
  assert.deepEqual(draft('  红、蓝 \n白,灰\n\n'),[{name:'颜色',values:['红、蓝','白,灰']}])
  assert.deepEqual(draft(''),[])
  assert.deepEqual(draft('',true),[{name:'颜色',values:[],multiple:true}])
  assert.equal(draft('红、蓝',true),undefined)
  assert.equal(draft('A\na'),undefined)
  assert.equal(draft('A\u0000B'),undefined)
  assert.equal(draft('色'.repeat(33)),undefined)
  assert.equal(draft(Array.from({length:11},(_,n)=>n).join('\n')),undefined)
  assert.equal(draft('色'.repeat(32))[0].values[0].length,32)
  const old=optionDrafts({attributeOptions:[{name:'Size',values:['M','L']}]})
  assert.deepEqual(categoryOptions(['size'],old),[{name:'size',values:['M','L']}])
})
test('switching categories uses an independent draft and restores the original fields and tags',()=>{
  const draft=new Map()
  const prior={...legacy,tags:['限定'],categoryId:'coffee'}
  const saved=fieldsForCategory(draft,presets,prior)
  assert.equal(saved.attributes.find(a=>a.name==='烘焙度').value,'浅焙')
  assert.equal(saved.tagText,'限定')
  draft.set(presets.id,saved)
  const blank=fieldsForCategory(draft,gifts,prior)
  assert.deepEqual(blank.attributes,[{name:'颜色',value:''},{name:'材质',value:''}])
  assert.equal(blank.tagText,'')
  assert.equal(fieldsForCategory(draft,presets,prior),saved)
})
test('category filters combine configured choices, legacy and custom values without mixing categories',()=>{
  const custom={...legacy,origin:'',categoryId:'coffee',attributes:[
    {name:'风味',value:'坚果、莓果'},{name:'处理',value:'水洗'},{name:'烘焙度',value:'浅焙'},
  ]}
  const groups=filterGroups(presets,[legacy,custom,{categoryId:'gifts',attributes:[{name:'风味',value:'其他'}]}])
  assert.deepEqual(groups,[
    {name:'产地',values:['云南']},
    {name:'烘焙度',values:['中烘','深烘','浅焙']},
    {name:'风味',values:['柑橘','坚果','红茶，花香','莓果']},
    {name:'处理',values:['水洗']},
  ])
  assert.deepEqual(filterGroups(undefined,[custom]),[])
  const old=filterGroups(coffee,[{...legacy,flavor:'花香、坚果'}])
  assert.deepEqual(old.find(g=>g.name==='风味').values,['花香','坚果'])
})
test('category filters use OR within each field and AND across fields with exact values',()=>{
  const dark={...legacy,roast:'深烘',flavor:'柑橘、坚果'}
  const medium={...legacy,roast:'中烘',flavor:'烤坚果'}
  let selected=toggleFilter(new Map(),'烘焙度','深烘')
  assert.ok(matchFilters(dark,presets,selected))
  assert.ok(!matchFilters(legacy,presets,selected))
  selected=toggleFilter(selected,'烘焙度','中烘')
  assert.ok(matchFilters(medium,presets,selected))
  selected=toggleFilter(selected,'风味','坚果')
  assert.ok(matchFilters(dark,presets,selected))
  assert.ok(!matchFilters(medium,presets,selected))
  selected=toggleFilter(selected,'风味','坚果')
  assert.equal(selected.size,1)
  assert.ok(matchFilters(medium,presets,selected))
  assert.ok(matchFilters(legacy,undefined,new Map()))
})
test('coffee filter short names match legacy roasts without changing the saved product or other categories',()=>{
  for(const label of ['浅烘','中浅烘','中烘','中深烘','深烘']){
    const stale={...legacy,roast:label+'焙'}
    const filter=toggleFilter(new Map(),'烘焙度',label)
    assert.ok(matchFilters(stale,presets,filter))
    assert.equal(stale.roast,label+'焙')
    const custom={categoryId:'gifts',attributes:[{name:'烘焙度',value:stale.roast}]}
    assert.ok(!matchFilters(custom,gifts,filter))
  }
})
test('coffee filter coalesces configured roast aliases and preserves category options',()=>{
  const values=['中烘焙','中烘','深烘焙']
  const category={...coffee,attributeOptions:[{name:'烘焙度',values}]}
  const bean={...legacy,roast:'中烘焙'}
  assert.deepEqual(filterGroups(category,[bean]).find(g=>g.name==='烘焙度').values,['中烘','深烘'])
  assert.deepEqual(values,['中烘焙','中烘','深烘焙'])
})
