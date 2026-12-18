// Compares semantic inputs against a reviewed baseline. Running tests never
// updates the baseline. The candidate command writes only to ignored .local.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const root = path.resolve(__dirname,'..')
const file = name => path.join(root,name)
const read = name => fs.readFileSync(file(name),'utf8')
const json = name => JSON.parse(read(name))
const lock = 'contracts/interaction.v1.lock.json'
const platforms = ['mini','web','staff']
const stable = value => Array.isArray(value) ? value.map(stable) :
  value && typeof value==='object' ?
    Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])) : value
const digest = value=>crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
function snapshot({apps,docs,pages=[]}){
 const hashes={}
 function add(key,record){
  assert(!Object.hasOwn(hashes,key),'duplicate contract '+key)
  hashes[key]=digest(record)
 }
 for(const [app,entries] of Object.entries(apps))for(const e of entries){
  assert(e.id && e.source)
  for(const field of ['inputs','outputs','cases']) {
   assert(Array.isArray(e[field]) && e[field].length && e[field].every(v=>typeof v==='string' && v.trim()),e.id+' '+field)
  }
  add('ui.'+app+'.'+e.id,e)
 }
 for(const [name,spec] of Object.entries(docs)){
  const {paths,components,...metadata}=spec
  add(name+'.metadata',{...metadata,security:components.securitySchemes})
  for(const [k,v] of Object.entries(components.schemas))add(name+'.model.'+k,v)
  for(const [url,ops] of Object.entries(paths))for(const [method,op] of Object.entries(ops)){
   add(name+'.operation.'+op.operationId,{url,method,op})
  }
 }
 for(const page of pages)add('screen.'+page.id,page)
 return {version:1,algorithm:'sha256',hashes:stable(hashes)}
}
function collect(){
 const apps=Object.fromEntries(platforms.map(k=>[k,json('apps/'+k+'/contracts.json')]))
 for(const [app,entries] of Object.entries(apps))for(const e of entries){
  const p=file('apps/'+app+'/'+e.source)
  assert(p.startsWith(file('apps/'+app)+path.sep) && fs.statSync(p).isFile(),e.id)
 }
 const docs={local:json('contracts/openapi.local.json'),design:json('contracts/openapi.json')}
 const view={ICONS:new Proxy({},{get:()=>'<svg/>'})}
 const source=require('../brand/load.cjs').bindings+['components.js','mobile.js','web.js'].map(x=>read('src/'+x)).join(';\n')
 vm.runInNewContext(source+';globalThis.index=pages',view,{timeout:4000})
 const pages=Array.from(view.index,p=>({
  id:p.id,role:p.role,title:p.title,note:p.note,
  links:Array.from(p.html.matchAll(/data-go="([^"]+)"/g),m=>m[1])
 }))
 const ids=new Set(pages.map(p=>p.id))
 for(const p of pages)for(const target of p.links)assert(ids.has(target)||['tel','back'].includes(target),p.id+' -> '+target)
 return {apps,docs,pages}
}
function verify(input=collect()){
 const actual=snapshot(input)
 const expected=json(lock)
 const all=new Set([...Object.keys(actual.hashes),...Object.keys(expected.hashes)])
 const drift=Array.from(all).filter(k=>actual.hashes[k]!==expected.hashes[k])
 if (drift.length || expected.version!==actual.version || expected.algorithm!==actual.algorithm) {
  throw Error('契约变更，禁止自动更新。请核对输入、输出、权限与兼容版本。\n'+drift.join('\n'))
 }
 return input
}
if(require.main===module) {
 const input=collect()
 if(process.argv.includes('--candidate')){
  fs.mkdirSync(file('.local'),{recursive:true,mode:0o700})
  fs.writeFileSync(file('.local/interaction.candidate.json'),JSON.stringify(snapshot(input),null,2)+'\n')
  console.log('Candidate written in .local only')
 }else{
  verify(input)
  console.log('Contract v1 verified',Object.fromEntries(Object.entries(input.apps).map(([a,e])=>[a,e.length])),input.pages.length,'design states')
 }
}
module.exports={collect,snapshot,verify}
