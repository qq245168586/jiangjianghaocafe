const fs = require('node:fs')
const { resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const sharp = require('sharp')
const { chromium } = require('playwright')
const { IDENTITY, MARK } = require('../brand/load.cjs')
const { normalizeChinese } = require('./prd.cjs')
const root = resolve(__dirname, '..')
const product = IDENTITY.name
const folder = resolve(root, 'output/品牌素材')
const file = f => pathToFileURL(resolve(root,'output',f)).href
const output = resolve(root, 'output/pdf/00-品牌与三端设计.pdf')
const viewport = { width:1600, height:940 }
const style = `
@page {size:1600px 940px;margin:0}
body{margin:0;background:white;color:#39251f;font-family:Arial,"PingFang SC","Microsoft YaHei",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
#brandBook>section{width:1600px;height:939.9px;overflow:hidden;break-after:page;position:relative;background:#faf7f0}
#brandBook>section:last-child{break-after:auto}
#brandBook .hero-art svg{display:block}
#brandBook .origin-block{width:640px;height:100%;position:absolute;background:#39251f;color:#fff2da;text-align:center;padding-top:145px;overflow:hidden}
#brandBook .logo-svg{color:#f4aa4e;display:block;margin-bottom:23px}
#brandBook .name{font-size:68px;letter-spacing:3px;font-weight:800}
#brandBook .caption{margin-top:8px;font-size:22px;letter-spacing:10px;font-weight:bold;padding-left:9px;color:#ffc079}
#brandBook .origin-branch{position:absolute;bottom:-88px;left:-85px;width:465px}
#brandBook .copy-block{position:absolute;top:82px;left:732px;right:78px}
#brandBook .folio{display:flex;align-items:center;justify-content:space-between;color:#95431f;letter-spacing:3px;font-size:18px;font-weight:650}
#brandBook h2{font:900 67px/1.3 "Songti SC","PingFang SC",serif;letter-spacing:-1px;margin:42px 0 30px;-webkit-text-stroke:1px}
#brandBook .copy-block h3{font-size:29px;line-height:1.4;margin:34px 0 10px}
#brandBook .copy-block p{font-size:24px;color:#634d43;line-height:1.72;margin:0;max-width:740px}
#brandBook .brand-colors{display:grid;grid-template-columns:repeat(4,1fr);margin-top:54px;gap:12px}
#brandBook .tint{height:109px;border-radius:12px;display:flex;flex-direction:column;gap:10px;justify-content:center;padding:0 20px;font-size:24px;font-weight:700}
#brandBook .hex{font:600 15px Arial,sans-serif;letter-spacing:1.2px}
#brandBook .lineup{padding:65px 72px 0}
#brandBook .lineup h2{margin:27px 0 41px;font-size:56px}
#brandBook .flights{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
#brandBook .type{border-radius:18px;overflow:hidden;padding:27px 20px 34px;text-align:center}
#brandBook .type svg{width:282px;height:auto;display:block;margin:7px auto 31px;filter:drop-shadow(10px 13px 10px #4821112b)}
#brandBook .type .origin-code{font:700 15px/1.35 Arial,sans-serif;letter-spacing:3px}
#brandBook .type b{display:block;font-size:26px;margin-bottom:13px}
#brandBook .type p{font-size:19px;margin:6px 0;line-height:1.54;color:#573e32}
#brandBook .interface{background:#f7eddf!important;display:flex;align-items:center}
#brandBook .interface img{width:100%;display:block}
`
function lockup(){
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 354 84" width="708" height="168" fill="${IDENTITY.espresso}">
  <g transform="scale(1.30)">${MARK.slice(MARK.indexOf('>')+1,MARK.lastIndexOf('</svg>'))}</g>
  <text x="98" y="48" font-size="46" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-weight="850" letter-spacing="2">${product}</text>
  <text x="100" y="76" font-family="Arial,sans-serif" font-size="17" letter-spacing="6" font-weight="700">${IDENTITY.caption}</text>
  </svg>`
}
async function render(){
  fs.mkdirSync(folder,{recursive:true})
  const browser = await chromium.launch({channel:'chrome'})
  try {
    const page=await browser.newPage({viewport,offline:true})
    await page.goto(file(product+'-设计评审.html'))
    await page.addStyleTag({content:style})
    const packs = await page.evaluate(({overview})=>{
      const colors = [['深咖',IDENTITY.espresso,'#fff4e1'],['朱红',IDENTITY.vermilion,'white'],['姜黄',IDENTITY.ginger,IDENTITY.espresso],['奶白',IDENTITY.milk,IDENTITY.espresso]]
      const tints = ['#f6d3b6','#f9e4ac','#e0e7dc','#e4d6ca']
      const folio = (heading,id)=>`<div class="folio"><span>${heading}</span><span>${IDENTITY.name}　 /　 0${id}</span></div>`
      document.title=IDENTITY.name+' · 品牌与三端设计'
      document.body.innerHTML=`<main id="brandBook">
        <section class="hero-art">${brandArtwork()}</section>
        <section>
          <div class="origin-block"><span class="logo-svg">${brand(220)}</span>
          <div class="name">${IDENTITY.name}</div><div class="caption">${IDENTITY.caption}</div>
          <div class="origin-branch">${BRANCH.replaceAll('id="','id="book-').replaceAll('href="#','href="#book-')}</div></div>
          <div class="copy-block">
            ${folio('名字与标志',2)}
            <h2>有胆色，也有分寸。</h2>
            <h3>够姜</h3>
            <p>广东话里，敢做、有胆色，就叫“够姜”。袋角那枚朱红印章，是我们对这袋豆的信心。</p>
            <h3>啱啱好</h3>
            <p>“姜姜好”取“刚刚好”的谐音。喝一口，果酸、甜感和烘焙香都合心意，这就是“啱啱好”。</p>
            <h3>两颗豆，一张笑脸</h3>
            <p>两颗咖啡豆呼应“姜姜”，杯身留出一道笑，回应那个“好”字。</p>
            <div class="brand-colors">${colors.map(([name,bg,fg])=>`<div class="tint" style="background:${bg};color:${fg};border:1px solid #39251f20">${name}<span class="hex">${bg}</span></div>`).join('')}</div>
          </div>
        </section>
        <section class="lineup">
          ${folio('包装系列',3)}
          <h2>认准「够姜」小印，挑一袋合口味的豆。</h2>
          <div class="flights">${beans.map(([title,method,roast,flavors,,size],i)=>
            `<div class="type" style="background:${tints[i]}"><span class="origin-code">0${i+1}　/　${packNames[i]}</span>${bag(i)}
            <b>${title}</b><p>${method}　·　${roast}　·　${size}</p><p>${flavors}</p></div>`).join('')}</div>
        </section>
        <section class="interface"><img src="${overview}" alt="微信小程序、管理 App 和网页管理端"></section>
        </main>`
      return beans.map(([name],i)=>[name,bag(i)])
    },{overview:file('三端设计预览.png')})
    await page.evaluate(async()=>{await document.fonts.ready; await document.images[0].decode()})
    const spill = await page.evaluate(()=>[...document.querySelectorAll('#brandBook>section')].map(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]))
    if(spill.some(s=>s.some(n=>n>1))) throw Error('Overflow '+JSON.stringify(spill))
    fs.writeFileSync(resolve(folder,'组合标志.svg'),lockup())
    for(const [resource,source] of [['组合标志',lockup()],['笑脸杯标志',MARK],['应用图标',fs.readFileSync(resolve(root,'brand/icon.svg'),'utf8')]]) {
      if(resource!=='组合标志') fs.writeFileSync(resolve(folder,resource+'.svg'),source)
      await sharp(Buffer.from(source),{density:220}).resize({width:resource==='组合标志'?1800:1024}).png().toFile(resolve(folder,resource+'.png'))
    }
    for (const [i,[name,svg]] of packs.entries()) {
      fs.writeFileSync(resolve(folder,'0'+(i+1)+'-'+name+'.svg'),svg.replace('width="100%" height="100%"','width="680" height="888"'))
    }
    await page.pdf({path:output,printBackground:true,preferCSSPageSize:true,tagged:true})
    await normalizeChinese(output)
    const review = await browser.newPage({viewport:{width:1440,height:920},offline:true})
    await review.goto(file(product+'-研发与设计评审.html'))
    await review.locator('.screenM01').first().waitFor({timeout:4500})
    await review.evaluate(()=>document.fonts.ready)
    await review.screenshot({path:resolve(root,'output/研发评审预览.png')})
    console.log('Brand PDF, logo, packaging and review preview ready.')
  } finally {await browser.close()}
}
render().catch(err=>{console.error(err);process.exitCode=1})
