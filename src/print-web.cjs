const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {PDFDocument,PDFName,PDFHexString,decodePDFRawStream}=require('pdf-lib');
const {normalizeChinese}=require('./prd.cjs');
const out='output/pdf/05-Web管理系统设计稿.pdf';
const title='姜姜好咖啡 · 咖啡豆销售系统 · Web 管理系统设计稿';
const css=`
@page { size:1540px 1156px; margin:0 }
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
html,body{margin:0;padding:0;border:none;font:14px/1.5 Arial,"PingFang SC","Microsoft YaHei",sans-serif;background:#fff;color:#39251f}
.webprint{position:relative;break-after:page;break-inside:avoid;width:1540px;height:1156px;background:#fbfaf6;padding:0 50px}
.webprint:last-child{break-after:auto}
.webprint a{color:inherit;text-decoration:none}
.webprint .pframe{width:1440px;height:960px;position:relative;outline:1px solid #ece4db}
.webprint .ptop,.webprint .pbot,.pbrand,.pmini,.plist{display:flex;align-items:center}
.webprint .ptop{height:103px;gap:26px}
.webprint .ptop h1{font-size:30px;line-height:1.4;font-weight:600;margin:0}
.webprint .ptop h1 span{color:#b7481b;margin-right:24px;font-weight:500}
.webprint .pmini{font-size:16px;letter-spacing:1px;gap:9px;font-weight:500;color:#796960}
.webprint .ptop .pmini{border-left:1px solid #c6b09b;padding-left:24px}
.pbrand{margin-left:auto;gap:14px;font-size:22px;font-weight:600}
.pbrand b{font:700 15px Arial;letter-spacing:2.1px}
.webprint .pbot{height:93px;gap:24px;font-size:18px;color:#554039}
.webprint .pbot a{font-size:16px;display:flex;gap:10px;align-items:center;color:#39251f;margin-left:auto}
.webprint .pbot b{font-size:16px;letter-spacing:1px;font-weight:600}
.webprint .pbot i{font-style:normal;font-weight:400;color:#796960}
.pcover{background:#39251f;color:#faf7f0;padding:0 90px}
.pcover .ptop{height:185px}
.pcover .pbrand{margin:0 auto 0 0;font-size:34px}
.pcover .pbrand b{font-size:20px;letter-spacing:3px}
.pcover .pintro{margin-top:86px;font-size:32px;font-weight:500;letter-spacing:3px;color:#f0dfcb}
.pcover .phero{font-size:86px;line-height:1.3;letter-spacing:1px;margin:14px 0 31px;font-weight:600}
.pcover .pland{position:absolute;bottom:0;left:0;width:1540px;height:670px}
.pcover .pland svg{display:block}
.pcover .pbag{position:absolute;width:410px;height:535px;right:188px;top:292px;transform:rotate(8deg);color:#39251f}
.pcover .pfig{position:absolute;bottom:71px;left:90px;right:90px;height:80px;display:flex;align-items:end;justify-content:space-between;border-top:1px solid #fff5;color:#f5eee5;font-size:20px;letter-spacing:1.2px}
.pcover .popen{display:flex;align-items:center;gap:14px;font-size:22px;color:#f4aa4e;position:relative}
.plists{display:grid;grid-template-columns:repeat(3,1fr);gap:55px}
.plist{border-bottom:1px solid #ece4db;height:51px;font-size:18px;gap:20px}
.plist span{color:#b74924;font:500 16px Arial;letter-spacing:.7px}
.plist i{font-style:normal;font-size:15px;color:#796960;margin-left:auto}
.plist b{font:600 15px Arial;width:25px;text-align:right}
.pcat{padding:0 68px}
.pcat .ptop{height:116px}
.pcat .pbot{font-size:16px}
.pcat .pcol{border-top:2px solid #39251f}
`;
async function bookmark(names) {
 const doc=await PDFDocument.load(fs.readFileSync(out),{updateMetadata:false});
 if(doc.getPageCount()!==names.length)throw Error('Pagination mismatch: '+doc.getPageCount());
 const ctx=doc.context, obj=ctx.nextRef(), refs=names.map(()=>ctx.nextRef());
 // Some simplified radicals do not have NFKC mappings. Correct search/copy text only.
 const substitutions={'⻚':'页','⻅':'见','⻆':'角','⻛':'风','⻄':'西','⻔':'门','⻘':'青','⻢':'马','⻨':'麦','⻩':'黄','⻋':'车'};
 for(const [,obj] of ctx.enumerateIndirectObjects()){
   const ref=obj.get?.(PDFName.of('ToUnicode'));if(!ref) continue;
   const code=Buffer.from(decodePDFRawStream(ctx.lookup(ref)).decode()).toString('latin1');
   const fixed=code.replace(/^<([\da-f]+)>[ \t]+<(2e[\da-f]{2})>$/gmi,(line,k,v)=>{
      const c=substitutions[String.fromCodePoint(parseInt(v,16))];
      return c?'<'+k+'> <'+c.charCodeAt(0).toString(16).toUpperCase()+'>':line;
   });
   if(fixed!==code)ctx.assign(ref,ctx.flateStream(Buffer.from(fixed,'latin1')));
 }
 ctx.assign(obj,ctx.obj({Type:'Outlines',Count:names.length,First:refs[0],Last:refs.at(-1)}));
 names.forEach((label,i)=>{
   const values={Parent:obj,Title:PDFHexString.fromText(label),Dest:ctx.obj([doc.getPage(i).ref,PDFName.of('Fit')])};
   if(i)values.Prev=refs[i-1];if(i<refs.length-1)values.Next=refs[i+1];ctx.assign(refs[i],ctx.obj(values));
 });
 doc.catalog.set(PDFName.of('Outlines'),obj);
 doc.catalog.set(PDFName.of('PageMode'),PDFName.of('UseOutlines'));
 doc.setTitle(title);doc.setAuthor('姜姜好咖啡');doc.setSubject('管理后台评审稿 V1.3');
 fs.writeFileSync(out,await doc.save({useObjectStreams:true}));
}
async function main(){
 fs.mkdirSync(path.dirname(out),{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 let labels=[];
 try {
  const page=await browser.newPage({viewport:{width:1540,height:1156}});
  await page.route(/^https?:/,r=>r.abort());
  await page.goto(pathToFileURL(path.resolve('output/姜姜好咖啡-设计评审.html')).href);
  await page.emulateMedia({media:'print'});
  labels=await page.evaluate(async({layout,title})=>{
   const data=window.screens.filter(x=>x.id[0]==='W').sort((a,b)=>a.id.localeCompare(b.id));
   const retired=[8,10,11,12,13,14,24,25,39,40,46,47,48,49,50];
   const expected=Array.from({length:67},(_,i)=>i+1).filter(n=>!retired.includes(n)).map(n=>'W'+String(n).padStart(2,'0'));
   if(data.map(({id})=>id).join()!==expected.join())throw Error('Unexpected Web artboard IDs: '+data.map(s=>s.id));
   document.title=title;
   const titles={W06:'白昼咖啡的公司订单',W44:'白昼咖啡的客户档案',W45:'小程序订单客户联',W62:'小程序订单客户联'};
   data.forEach(s=>{if(titles[s.id])s.title=titles[s.id]});
   document.querySelectorAll('style').forEach(s=>s.remove());
   const style=document.createElement('style');style.textContent=layout;document.head.appendChild(style);
   const sig=s=>`<div class="pbrand">${brand(s)}${IDENTITY.name}</div>`;
   const total=data.length+2,pad=i=>String(i).padStart(2,'0');
   const cover=`<div class="webprint pcover"><div class="ptop">${sig(50)}<span style="font-size:20px;font-weight:500">V1.3　/　评审稿</span></div>
   <div class="pintro">咖啡豆销售系统</div><h1 class="phero">Web 管理系统设计稿</h1>
   <div class="pland">${ridge(1540,670).replace('0 0 600 250','0 -43 600 293').replace('xMidYMax slice','none')}</div><div class="pbag">${bag(0)}</div>
   <a class="popen" href="#directory">查看全部 ${data.length} 张设计稿 ${icon('chevron-right',22)}</a>
   <div class="pfig"><span>${IDENTITY.company}　 /　 1440 × 960 px</span><span>2026 年 12 月 18 日</span></div></div>`;
   const starts=Array.from({length:4},(_,i)=>Math.ceil(i*data.length/3));
   const toc=`<div id="directory" class="webprint pcat"><div class="ptop"><h1>页面目录</h1><span class="pmini">点击标题查看设计稿</span>${sig(32)}</div><div class="plists">${starts.slice(0,3).map((k,col)=>'<div class="pcol">'+data.slice(k,starts[col+1]).map(({id,title,role},i)=>`<a href="#${id}" class="plist"><span>${id}</span>${title}<i>${role}</i><b>${pad(k+i+3)}</b></a>`).join('')+'</div>').join('')}</div><div class="pbot"><span>页面按设计编号排列。选择页脚的「返回目录」可浏览其他页面。</span><b style="margin-left:auto">02<i>　/　${total}</i></b></div></div>`;
   document.body.innerHTML=cover+toc+data.map(({id,title,role,note,html},i)=>`<div class="webprint" id="${id}"><div class="ptop"><h1><span>${id}</span>${title}</h1><div class="pmini">${role==='共用'?'老板与销售共用':role+'视图'}</div>${sig(32)}</div><div class="pframe">${html}</div><div class="pbot"><span>${note}</span><a href="#directory">${icon('layout-dashboard',17)} 返回目录</a><b>${pad(i+3)}<i>　/　${total}</i></b></div></div>`).join('');
   await document.fonts.ready;
   const errs=[];
   for (const s of document.querySelectorAll('.webprint')){
     const f=s.querySelector('.pframe');
     if(s.scrollHeight>s.clientHeight+2||s.scrollWidth>s.clientWidth+2||f&&f.scrollHeight>962)errs.push([s.id,s.scrollWidth,s.scrollHeight,f?.scrollHeight]);
     if(!f)continue;
     const main=f.querySelector('.wcontent');
     if(main && main.getBoundingClientRect().bottom > f.getBoundingClientRect().bottom+1)
       errs.push([s.id,'body too tall',main.getBoundingClientRect().bottom - f.getBoundingClientRect().bottom]);
     const rb=f.getBoundingClientRect();
     // Keep the designed navigation and primary actions clickable without changing the artboards.
     const links=document.createDocumentFragment();
     for (const anchor of f.querySelectorAll('[data-go]')){
       const t=anchor.dataset.go;
       if(!document.getElementById(t)){errs.push([s.id,'unknown destination',t]);continue}
       if(t===s.id||anchor.querySelector('[data-go]'))continue;
       const box=anchor.getBoundingClientRect(),a=document.createElement('a');
       a.href='#'+t;a.setAttribute('aria-label',anchor.innerText||t);
       a.style.cssText=`position:absolute;top:${box.top-rb.top}px;left:${box.left-rb.left}px;width:${box.width}px;height:${box.height}px;z-index:2;`;
       links.appendChild(a);
     }
     f.appendChild(links);
   }
   if(errs.length)throw Error(JSON.stringify(errs));
   return ['Web 管理系统设计稿','页面目录',...data.map(x=>x.id+'  '+x.title+'  '+x.role)];
  },{layout:css+fs.readFileSync('src/web.css','utf8'),title});
  await page.pdf({path:out,printBackground:true,preferCSSPageSize:true,tagged:false,outline:false,timeout:90000});
 }finally{await browser.close()}
 await normalizeChinese(out);await bookmark(labels);console.log(out,labels.length,fs.statSync(out).size);
}
main().catch(e=>{console.error(e);process.exitCode=1});

