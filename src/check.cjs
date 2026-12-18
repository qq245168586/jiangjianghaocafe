const pw=require('playwright'),fs=require('fs');
(async()=>{const browser=await pw.chromium.launch({channel:'chrome'}); try{
const page=await browser.newPage({viewport:{width:1440,height:960}});page.on('pageerror',console.error);
await page.goto('file://'+process.cwd()+'/output/姜姜好咖啡-设计评审.html');
const data=await page.evaluate(()=>{document.body.innerHTML=screens.map(x=>'<section id="tt'+x.id+'" style="width:'+(x.id[0]==='W'?1440:390)+'px;height:'+(x.id[0]==='W'?960:844)+'px">'+x.html+'</section>').join('')
let miss=new Set(),bad=[];
for(let s of screens){let el=document.querySelector('#tt'+s.id),m=el.querySelector('.main'),bs=el.getBoundingClientRect()
el.querySelectorAll('[data-go]').forEach(x=>{let id=x.dataset.go;if(!['back','tel'].includes(id)&&!screens.some(t=>t.id===id))miss.add(id)})
if(m&&m.scrollHeight>m.clientHeight+1)bad.push(s.id+' '+s.title+' over '+(m.scrollHeight-m.clientHeight)+'px')
let errs=[...el.querySelectorAll('div,span,td')].filter(x=>{let r=x.getBoundingClientRect();return (r.left<bs.left-2||r.right>bs.right+2||r.bottom>bs.bottom+2||x.clientWidth>0&&x.scrollWidth>x.clientWidth+3)&&!x.closest('.hero,.art,.wbrand')})
if(errs.length)bad.push([s.id,errs.slice(0,3).map(x=>x.className+' '+x.innerText.slice(0,13)+' '+x.clientWidth+'/'+x.scrollWidth)])}
return {miss:[...miss],bad,count:screens.length}})
console.log(JSON.stringify(data,null,1));
if(data.miss.length || data.bad.length || data.count!==166) throw Error('Review screen layout or navigation')
for(let id of process.argv.slice(2))await page.locator('#tt'+id).screenshot({path:'tmp/'+id+'.png',timeout:3500});
}finally{await browser.close()}})()

