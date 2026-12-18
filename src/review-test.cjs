const pw=require('playwright'),fs=require('fs');fs.mkdirSync('tmp',{recursive:true});
(async()=>{const browser=await pw.chromium.launch({channel:'chrome'});try{
let p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(2500);p.on('pageerror',e=>console.log('err',e.message));p.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text())});
let url='file://'+process.cwd()+'/output/姜姜好咖啡-设计评审.html'
await p.goto(url); const snap=async name=>{await p.waitForTimeout(100);await p.screenshot({path:'tmp/'+name+'.png'});console.log(name,await p.evaluate(()=>[innerWidth,document.body.scrollWidth,document.body.scrollHeight,document.querySelector('.viewport')?.getBoundingClientRect().height]))}
await snap('cover')
const identity=require('../brand/identity.json')
await p.click('[data-dest=brand]')
await p.locator('.brandposter').waitFor()
if(await p.locator('.roasts article').count()!==4 || !(await p.innerText('.origin')).includes('够姜'))throw Error('Brand review')
await snap('brand')
await p.click('.visual-id [data-dest=home]')
await p.click('[data-dest=demo]'); await p.fill('#tryName','换一个名字');await p.click('#trySave')
const assert=require('node:assert')
assert.equal(await p.innerText('#recordCount'),'1 份');await snap('demo')
await p.selectOption('#tryLicense','new');await p.click('#trySave');assert.equal(await p.innerText('#recordCount'),'2 份')
await p.fill('#tryName','换另一个名字');await p.click('#trySave');assert.equal(await p.innerText('#recordCount'),'2 份')
await p.click('#tryReset');assert.equal(await p.innerText('#recordCount'),'1 份')
await p.goto(url+'#home');await p.click('.poster .caps');await snap('flow');assert.equal(p.url().split('#').pop(),'R0.0');await p.click('.viewport [data-go=M04]');await p.waitForTimeout(120);console.log(p.url().split('#').pop())
await p.click('.workbottom .dark');await p.waitForTimeout(100);console.log('next',p.url().split('#').pop())
await p.click('.navtop [data-dest=W]');await p.fill('#query','客户');assert.ok(await p.locator('.thumbcard').count()>0);assert.equal(await p.evaluate(()=>screens.filter(s=>/开单|折扣|审批|代开|代客下单|确认收款|核销|待付款|转账凭证/.test(s.title+s.note+s.html)).map(s=>s.id).join(',')),'')
for(let id of ['W01','P9','D5','B','S']) {await p.goto(url+'#'+id);await snap('view'+id)}
await p.setViewportSize({width:390,height:844});
for(let id of ['home','brand','demo','R1.1','M','P8','D2']){await p.goto(url+'#'+id);await snap('narrow'+id)}
await p.goto(url+'#brand')
await p.locator('.brandposter').waitFor()
assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
assert.equal(await p.locator('.brandposter>svg').getAttribute('aria-label'),identity.name+'　'+identity.slogan)
for(const [field,ids] of [['company',['M15','M36','A02','W03','W36']],['slogan',['M01','M19','A02','W03']]]) {
 for(const id of ids) assert.ok(await p.evaluate(([id,text])=>screens.find(x=>x.id===id).html.includes(text),[id,identity[field]]),id+' '+field)
}
await p.setViewportSize({width:1280,height:768});let issues=await p.evaluate(async()=>{let bad=[];for(let s of screens){location.hash=s.id;await new Promise(r=>setTimeout(r,20));let view=document.querySelector('.viewport'),c=view?.getBoundingClientRect();if(!view||!c.height||c.bottom>innerHeight||c.right>innerWidth||document.body.scrollHeight>innerHeight+2)bad.push([s.id,c?.bottom,document.body.scrollHeight])}
return bad});console.log('layout review',issues.length,issues.slice(0,5))
if(issues.length)throw Error('review overflow')
console.log('guided tour',await p.evaluate(async()=>{
 let steps=0;
 for (let i=0;i<12;i++) {
   let next='R'+i+'.0',n=0
   while(next!=='home' && n<25){
    if(next!=='R'+i+'.'+n) throw Error(next)
    await new Promise(done=>{window.addEventListener('hashchange',()=>requestAnimationFrame(done),{once:true});location.hash=next})
    if(!document.querySelector('.viewport'))throw Error('invalid page '+next)
    next=document.querySelector('.workbottom .dark').dataset.dest
    steps++;n++
   }
 }
 return steps
}))
}finally{await browser.close()}})()
