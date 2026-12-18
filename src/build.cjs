const fs=require('fs'),vm=require('vm'),lucide=require('lucide'),{marked}=require('marked');
const read=f=>fs.readFileSync(f,'utf8'),write=(f,s)=>fs.writeFileSync(f,s),src=f=>read('src/'+f),opt=f=>fs.existsSync('src/'+f)?src(f):'';
const js=require('../brand/load.cjs').bindings+['components.js','mobile.js','web.js'].map(src).join(';\n');
let lib={},warn=new Set;
for(let [key,v] of Object.entries(lucide.icons)){
 const name=key.replace(/([a-z])([A-Z0-9])/g,'$1-$2').replace(/([0-9])([A-Z])/g,'$1-$2').toLowerCase();
 lib[name]=v.map(([tag,params])=>'<'+tag+' '+Object.entries(params).map(([k,val])=>k+'="'+val+'"').join(' ')+'/>').join('')
}
Object.assign(lib,{'file-plus-2':lib['file-plus-2']||lib['file-plus'],'chart-no-axes-combined':lib['chart-no-axes-combined']||lib['chart-line']});
let used={},ctx={ICONS:new Proxy(lib,{get(t,k){if(!t[k])warn.add(k);return used[k]=t[k]}}),console:{warn(){}}};
vm.runInNewContext(js+'; globalThis.test=pages.map(({id,role,title,note})=>({id,role,title,note}))',ctx); if (warn.size) throw Error('Missing icons '+[...warn].join(', '));if(new Set(ctx.test.map(s=>s.id)).size!==166 || ctx.test.length!==166) throw Error('Verify page IDs');console.log(ctx.test.length,'screens ready');
let graphs=fs.readdirSync('diagrams').filter(s=>s.endsWith('.svg')).sort().map(s=>[s.slice(3,-4),read('diagrams/'+s)]);
let prd=read('docs/产品需求文档.md').split(/^## /m).slice(1).map(s=>[s.split('\n')[0],marked.parse(s.slice(s.indexOf('\n')))]);
let html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>姜姜好咖啡 ｜ 产品与交互设计</title><style>*{box-sizing:border-box}body{margin:0;font:14px Arial,"PingFang SC","Microsoft YaHei",sans-serif}svg.ico{flex:none;vertical-align:middle}${src('mobile.css')}${src('web.css')}${opt('viewer.css')}</style><body><div id="app"></div><script>const ICONS=${JSON.stringify(used)}, graphs=${JSON.stringify(graphs)},prd=${JSON.stringify(prd)};\n${js};\nwindow.screens=pages;\n${src('campaign.js')};\n${opt('viewer.js')}</script></body></html>`;
fs.mkdirSync('output/pdf',{recursive:true}); write('output/姜姜好咖啡-设计评审.html',html.replace('<script>', '<script>/*\n'+src('LICENSE-lucide.txt')+'\n*/\n'))

