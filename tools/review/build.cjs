const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {marked} = require('marked')
const {icons} = require('lucide')
const root = path.resolve(__dirname, '../..')
process.chdir(root)
const read = file => fs.readFileSync(file,'utf8')
const here = file => read(path.join(__dirname,file))
const source = file => read('src/'+file)
const {operations,schemas,uiOnly} = require('../spec/build.cjs')

const docs = {}
for (const file of ['01-技术选型','02-代码规范','03-接口设计','05-联调指南','06-TDD与隐私保护']) {
  const name = 'docs/engineering/'+file+'.md'
  const [id,label] = file.split('-')
  const markdown = fs.existsSync(name) ? read(name) : '# '+label+'\n\n暂无原稿。'
  const html = marked.parse(markdown, {gfm:true}).replace(/href="([^"]+)"/g,(all,href)=>{
    if (/^https?:/.test(href)) return all+' target="_blank" rel="noopener noreferrer"'
    const prefix = path.basename(href).slice(0,2)
    if (/^0[123456]$/.test(prefix)) return 'href="#'+(prefix==='04'?'api':'doc/'+prefix)+'"'
    if (href.startsWith('../../')) return 'href="../'+href.slice(6)+'"'
    return all
  })
  docs[id]={label,html}
}

const library={}
for (const [key,vector] of Object.entries(icons)) {
  const name=key.replace(/([a-z])([A-Z0-9])/g,'$1-$2').replace(/([0-9])([A-Z])/g,'$1-$2').toLowerCase()
  library[name]=vector.map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs)
    .map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')
}
library['file-plus-2'] ||= library['file-plus']
library['chart-no-axes-combined'] ||= library['chart-line']
const scripts=require('../../brand/load.cjs').bindings+['components.js','mobile.js','web.js'].map(source).join(';\n')
const needed={}
const useIcon = name => {
  if (!library[name]) throw Error('Missing icon '+name)
  return needed[name]=library[name]
}
const test={ICONS:new Proxy({}, {get:(_,name)=>useIcon(name)})}
vm.runInNewContext(scripts+';globalThis.ids = pages.map(x=>x.id)',test)
if (new Set(test.ids).size!==166 || test.ids.length!==166) throw Error('Unexpected screen count')
for (const id of test.ids) if (!operations.some(o=>o.pages.includes(id)) && !uiOnly[id]) throw Error('Unmapped '+id)
const ui=here('review.js')
for(const [,name] of ui.matchAll(/\bi\('([\w-]+)'/g)) useIcon(name)
const data={operations,schemas,uiOnly,docs}
const serialize=value=>JSON.stringify(value).replace(/</g,'\\u003c')
const style=source('mobile.css')+'\n'+source('web.css')+'\n'+here('review.css')
const output=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light">
<title>姜姜好咖啡 · 研发与设计评审</title>
<style>${style}</style></head>
<body><div id="review"></div><div id="toast" role="status" aria-live="polite"></div>
<script>/* ${source('LICENSE-lucide.txt')} */
const ICONS=${serialize(needed)}, reviewData=${serialize(data)};
${scripts};
${ui}
</script></body></html>`
fs.mkdirSync('output',{recursive:true})
const target='output/姜姜好咖啡-研发与设计评审.html'
fs.writeFileSync(target,output)
console.log(target, test.ids.length+' screens',operations.length+' operations',Math.ceil(Buffer.byteLength(output)/1024)+' KiB')
