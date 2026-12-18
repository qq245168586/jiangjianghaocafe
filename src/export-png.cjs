const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),{pathToFileURL}=require('url'),sharp=require('sharp');
const dirs={M:'01-微信小程序',A:'02-iOS销售',B:'03-iOS老板',W:'04-Web管理系统'}
;(async()=>{const browser=await chromium.launch({channel:'chrome'})
try{
const url=pathToFileURL(path.resolve('output/姜姜好咖啡-设计评审.html')).href
const exportGroup=async k=>{
 let dir='output/png/'+dirs[k];fs.mkdirSync(dir,{recursive:true})
 let w=k==='W'?1440:390,h=k==='W'?960:844,dp=k==='W'?1.5:2
 let page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:dp})
 await page.goto(url)
 let rows=await page.evaluate(k=>screens.filter(s=>s.id[0]===k).map(s=>[s.id,s.title,s.role,s.note]).sort((a,b)=>a[0].localeCompare(b[0])),k)
 for(let [id,t,role] of rows){
  await page.evaluate(id=>{document.body.innerHTML=screens.find(s=>s.id===id).html},id)
  const file=dir+'/'+id+'-'+role+'-'+t.replaceAll('/','_')+'.png'
  await page.screenshot({path:file,animations:'disabled'})
  let meta=await sharp(file).metadata();if(meta.width!==w*dp||meta.height!==h*dp)throw Error(file)
 }
 await page.close(); console.log(k,rows.length)
 return rows
}
if(!process.argv.includes('--poster')){
 const all=[]
 for(const key of Object.keys(dirs)) all.push(...await exportGroup(key))
 fs.writeFileSync('docs/页面索引.md','# 三端页面索引\n\n每行对应一张界面或一种页面状态。编号可在设计评审页各端总览内检索。\n\n'+Object.keys(dirs).map(k=>'## '+dirs[k].slice(3)+'\n\n| 编号 | 角色 | 页面 | 业务说明 |\n| --- | --- | --- | --- |\n'+all.filter(row=>row[0][0]===k).map(([id,t,r,n])=>'| '+[id,r,t,n].join(' | ')+' |').join('\n')).join('\n\n')+'\n')
}
let p=await browser.newPage({viewport:{width:1800,height:980},deviceScaleFactor:1.25})
await p.goto(url)
await p.evaluate(()=>{
let page=id=>screens.find(s=>s.id===id).html
document.body.innerHTML=`<style>body{background:#f7eddf;overflow:hidden}#product{margin:0 auto;padding:55px 66px}#top{display:flex;justify-content:space-between;align-items:center;height:54px}#pics{display:flex;align-items:center;justify-content:space-between;margin-top:48px}.fr{background:#fff;width:333.45px;height:721.62px;border-radius:31px;overflow:hidden;outline:5px solid #39251f;box-shadow:0 15px 34px #532e1b23}.fr.large{width:935px;height:623.33px;outline:1px solid #102e2710;border-radius:12px}.fr>div{transform-origin:0 0;transform:scale(.855)}.fr.large>div{transform:scale(.64930556)}.pre{font-size:16px;letter-spacing:1.5px;color:#796960;text-align:center;margin:26px 0 0}#top .word{gap:14px}#top .word span{font-weight:650}</style>
<main id="product"><div id="top"><div class="toolbox">${word(43)}<div style="margin-left:22px;padding-left:24px;border-left:1px solid #d4bfa1;font-size:27px;font-weight:600;letter-spacing:1px">${IDENTITY.slogan}</div></div><div style="letter-spacing:2px;font-size:16px">${IDENTITY.company}</div></div>
<div id="pics">${[['M01','微信小程序　 /　 选豆首页'],['B01','管理 App　 /　 老板工作台'],['W01','网页管理端　 /　 经营总览']].map(([id,t])=>'<div><div class="fr '+(id[0]==='W'?'large':'')+'">'+page(id)+'</div><div class="pre">'+t+'</div></div>').join('')}</div></main>`
})
await p.screenshot({path:'output/三端设计预览.png'})
const artwork=await p.evaluate(()=>brandArtwork())
const name='output/姜姜好咖啡-粤语主视觉'
fs.writeFileSync(name+'.svg',artwork)
const poster=await browser.newPage({viewport:{width:1600,height:940},deviceScaleFactor:1.5})
await poster.goto(pathToFileURL(path.resolve(name+'.svg')).href)
await poster.evaluate(()=>document.fonts.ready)
await poster.screenshot({path:name+'.png'})
}finally{await browser.close()}})()
