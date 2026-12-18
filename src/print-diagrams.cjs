const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const {PDFDocument,PDFName,PDFHexString,decodePDFRawStream}=require('pdf-lib');
const {normalizeChinese}=require('./prd.cjs');
const out='output/pdf/02-业务关系与交互时序.pdf';
const title='姜姜好咖啡 · 咖啡豆销售系统 · 业务关系与交互时序 V1.3';
async function bookmark(names,alreadyFixed=false) {
 const doc=await PDFDocument.load(fs.readFileSync(out),{updateMetadata:false});
 if(doc.getPageCount()!==names.length)throw Error('Pagination mismatch: '+doc.getPageCount());
 const ctx=doc.context, obj=ctx.nextRef(), refs=names.map(()=>ctx.nextRef());
 // Some simplified radicals do not have NFKC mappings. Correct search/copy text only.
 const substitutions={'⻚':'页','⻅':'见','⻆':'角','⻛':'风','⻄':'西','⻔':'门','⻘':'青','⻢':'马','⻨':'麦','⻩':'黄','⻋':'车','⻓':'长','⻬':'齐','⺟':'母','⻝':'食'};
 for(const [,obj] of ctx.enumerateIndirectObjects()){
   // Chrome's Type 3 font matrix flips the y axis. Its PDF bounding box
   // still needs min/max order in glyph space for Poppler and other readers.
   // Include the blank glyph at (0,0) and a small edge margin for rounding.
   if(!alreadyFixed&&obj.get?.(PDFName.of('Subtype'))?.toString()==='/Type3'){
    const key=PDFName.of('FontBBox');
    const [x0,y0,x1,y1]=ctx.lookup(obj.get(key)).asArray().map(v=>v.asNumber());
    obj.set(key,ctx.obj([Math.min(x0,x1,0)-28,Math.min(y0,y1,0)-28,Math.max(x0,x1,0)+28,Math.max(y0,y1,0)+28]));
   }
   const ref=obj.get?.(PDFName.of('ToUnicode'));if(!ref) continue;
   const code=Buffer.from(decodePDFRawStream(ctx.lookup(ref)).decode()).toString('latin1');
   const fixed=code.replace(/^<([\da-f]+)>[ \t]+<(2e[\da-f]{2})>$/gmi,(line,k,v)=>{
      const c=substitutions[String.fromCodePoint(parseInt(v,16))];
      return c?'<'+k+'> <'+c.charCodeAt(0).toString(16).toUpperCase()+'>':line;
   });
   const updated=fixed.replace(/^<([\da-f]+)>[ \t]+<([\da-f]+)>[ \t]+<(2e[\da-f]{2})>$/gmi,(line,lo,hi,start)=>{
      const glyphs=[];
      for(let v=parseInt(start,16),i=parseInt(lo,16);i<=parseInt(hi,16);v++,i++){
         const src=String.fromCodePoint(v),ch=substitutions[src]||src;
         glyphs.push('<'+ch.charCodeAt(0).toString(16).toUpperCase()+'>')
      }
      return '<'+lo+'> <'+hi+'> ['+glyphs.join(' ')+']'
   })
   if(updated!==code)ctx.assign(ref,ctx.flateStream(Buffer.from(updated,'latin1')));
 }
 ctx.assign(obj,ctx.obj({Type:'Outlines',Count:names.length,First:refs[0],Last:refs.at(-1)}));
 names.forEach((label,i)=>{
   const values={Parent:obj,Title:PDFHexString.fromText(label),Dest:ctx.obj([doc.getPage(i).ref,PDFName.of('Fit')])};
   if(i)values.Prev=refs[i-1];if(i<refs.length-1)values.Next=refs[i+1];ctx.assign(refs[i],ctx.obj(values));
 });
 doc.catalog.set(PDFName.of('Outlines'),obj);
 doc.catalog.set(PDFName.of('PageMode'),PDFName.of('UseOutlines'));
 doc.setTitle(title);doc.setAuthor('姜姜好咖啡');doc.setSubject('关系与时序图 V1.3');
 fs.writeFileSync(out,await doc.save({useObjectStreams:true}));
}

async function main(){
 const files=fs.readdirSync('diagrams').filter(f=>f.endsWith('.svg')).sort();
 if(files.length!==9)throw Error('Expected 9 diagrams');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await browser.newPage({viewport:{width:1600,height:1050}});
   await page.route(/https?:/,route=>route.abort());
   const html=files.map(f=>'<section>'+fs.readFileSync('diagrams/'+f,'utf8')+'</section>').join('');
   await page.emulateMedia({media:'print'});
   await page.setContent(`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title><style>
    @page{size:1600px 1050px;margin:0}
    svg text{font-variant-ligatures:none} body,section,svg{padding:0;margin:0;display:block}
    section{width:1600px;height:1050px;break-after:page}
    section:last-child{break-after:auto}
   </style><body>${html}</body></html>`);
   const problems=await page.evaluate(async()=>{
    await document.fonts.ready;
    let warnings=[];
    document.querySelectorAll('svg').forEach((svg,i)=>{
      const rows=[...svg.querySelectorAll('text')].map(e=>[e.textContent,e.getBBox()]);
      rows.forEach(([t,r],j)=>{
       if(r.x<0||r.y<0||r.x+r.width>1600||r.y+r.height>1050)warnings.push([i+1,'edge',t]);
       for(const [other,u] of rows.slice(j+1)){
        if(r.x<u.x+u.width-1&&r.x+r.width>u.x+1&&r.y<u.y+u.height-2&&r.y+r.height>u.y+2)warnings.push([i+1,t,other]);
       }
      });
    });
    return warnings;
   });
   console.log('Bounds and collisions',problems);
   fs.mkdirSync(path.dirname(out),{recursive:true});
   await page.pdf({path:out,preferCSSPageSize:true,printBackground:true,tagged:true});
 } finally{await browser.close()}
 await normalizeChinese(out);
 await bookmark(files.map(f=>f.slice(0,-4)));
}
if(require.main===module)main().catch(err=>{console.error(err);process.exitCode=1})
module.exports={bookmark}
