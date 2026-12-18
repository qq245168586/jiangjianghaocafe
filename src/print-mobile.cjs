/**
 * Print original mobile frames from output/姜姜好咖啡-设计评审.html.
 * Node 22+, local Chrome, playwright, marked, pdf-lib. Run node src/print-mobile.cjs
 * from the project root after src/build.cjs. Arguments: mini or ios to render just one.
 */
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')
const { normalizeChinese } = require('./prd.cjs')
const W = 1400, H = 1160
const prefix = path.join(process.cwd(),'output')
const pad = n => String(n).padStart(2,'0')
const files = [
 { key:'mini', no:'03', name:'微信小程序', doc:'微信小程序设计稿', roles:['M'], hero:['M01','M04'], subtitle:'公司与个体工商户', scope:'选豆、付款、收货与售后', desc:'采购人加入客户档案、选豆、下单、付款，收货后可再次购买或申请售后。' },
 { key:'ios', no:'04', name:'iOS 管理端', doc:'iOS管理端设计稿', roles:['A','B'], hero:['A01','B01'], subtitle:'销售与老板', scope:'客户绑定、订单跟进与履约', desc:'销售维护客户并跟进订单。老板可承接客户、查看团队业绩，处理发货与售后。' }
]
const roles = { M:'客户', A:'销售', B:'老板' }
// Keep the original screen IDs across editions, including gaps left by retired flows.
const retired = { M:[], A:[8,10,11,12,13,17,19,22,24,25,27,28,31,32,33], B:[6,7,8,27,34,44] }
const last = { M:43, A:39, B:53 }
const sizes = { M:[2,...Array(12).fill(3),2,3], A:Array(8).fill(3), B:[...Array(12).fill(3),2,3,3,3] }
const topics = {
 M:['选豆首页与商品列表','筛选、详情与规格','购物袋与结算','支付结果与客户订单','物流与售后','采购人中心与收货地址','销售归属与登录','首次登记、消息与支付同步','库存变化与未付款订单','客户账号、搜索与收货','支付未完成、开票与结算','复购、寄回与关单','隐私、继续支付与售后','退货验收与寄回','个体户登记、查重与证照'],
 A:['工作台、登录与订单','新单通知与客户绑定','客户档案、豆单与消息','个人业绩与客户邀请','已收款订单、账号与权限','跟进记录与账号设置','个体户查重与许可','门店管理与客户权限'],
 B:['经营概览与团队业绩','客户订单与消息','订单详情、管理与未付款订单','已收款、发货与售后','售后处理与商品维护','库存与客户管理','客户转交与员工档案','系统设置、日志与导出','退货验收、发票与退款','消息偏好、客户绑定与发货结果','物流、发货与退款异常','退款处理、规格与库存','新增与冻结员工','配送设置与经营证照','证照更新与本人客户','本人订单与归属变更']
}
const css = `
@page { size: ${W}px ${H}px; margin:0 }
html,body { width:${W}px!important; height:auto!important; overflow:visible!important; margin:0!important; padding:0!important; display:block!important; -webkit-print-color-adjust:exact;print-color-adjust:exact;background:#fff!important }
.mb-page { --pine:#39251f; --orange:#ce5524; --sage:#796960; --rule:#ece4db; color:var(--pine); width:${W}px; height:${H-0.4}px; position:relative; isolation:isolate; overflow:hidden; padding:34px 59px 35px; background:#faf7f0; break-after:page; font:17px/1.5 "PingFang SC",sans-serif; letter-spacing:0 }
.mb-page:last-of-type {break-after:auto}
.mb-page a {color:inherit; text-decoration:none}
.mb-page a:visited {color:inherit}
.mb-brand,.mb-header,.mb-foot,.mb-row,.mb-screen-head,.mb-right,.mb-index a,.mb-directory-title,.mb-role-head {display:flex;align-items:center}
.mb-brand {color:var(--pine);gap:9px;letter-spacing:.09em;font-weight:600;font-size:22px}
.mb-brand strong {font:700 16px Arial;letter-spacing:.15em}
.mb-header {height:53px;padding-bottom:21px;border-bottom:1px solid var(--rule);justify-content:space-between}
.mb-header h2 {font-size:23px;padding:0;margin:0;font-weight:600;line-height:1.4;letter-spacing:.025em;width:50%;text-align:center}
.mb-header>a,.mb-header>.mb-right {flex:1}
.mb-right {gap:15px;font-size:16px;letter-spacing:.045em;justify-content:flex-end;color:var(--sage)}
.mb-right i {width:4px;height:4px;background:#c44124;border-radius:50%}
.mb-foot {justify-content:space-between;position:absolute;left:59px;right:59px;bottom:26px;height:42px;border-top:1px solid var(--rule);padding-top:16px;color:var(--sage);letter-spacing:.04em;font-size:15.5px}
.mb-foot a {font-weight:550;color:var(--pine);margin-right:25px}
.mb-foot a:last-child {margin:0}
.mb-foot .mb-navigation {position:absolute;left:50%;transform:translateX(-50%)}
.mb-foot .mb-num {letter-spacing:.07em;font:16px Arial}
.mb-num b {color:var(--pine);font-weight:700}
.mb-row {justify-content:space-between;align-items:flex-start}
.mb-row.mb-pair {justify-content:center;gap:112px}
.mb-screen {width:390px;position:relative}
.mb-screen-head {height:75px;gap:14px}
.mb-screen-head span {color:var(--orange);font:600 20px Arial;letter-spacing:.025em}
.mb-screen-head h3 {margin:0;padding:0;font-size:23px;line-height:1.35;letter-spacing:.02em;font-weight:600}
.mb-screen-head small {margin-left:auto;color:var(--sage);font-size:16px;letter-spacing:.075em}
.mb-frame {position:relative;width:390px;height:844px;isolation:isolate;outline:1px solid #c6b09b;overflow:hidden;border-radius:31px;background:#fff;box-shadow:0 6px 14px #39251f0c}
.mb-frame>.phone {position:relative!important;transform:none!important;top:auto!important;left:auto!important;width:390px!important;height:844px!important;box-shadow:none!important;border:0!important;margin:0!important}
.mb-caption {margin:19px 0 0 0;color:#554039;font-size:16.7px;line-height:1.58;letter-spacing:.01em;text-wrap:pretty}
.mb-caption.mb-long {margin-top:11px;font-size:16px;line-height:1.4}
.mb-cover {background:#f8f4e9;padding:0}
.mb-cover>.mb-brand {position:absolute;left:65px;top:66px;font-size:32px;gap:13px}
.mb-cover>.mb-brand strong {font-size:22px}
.mb-cover>.mb-brand svg {width:48px;height:48px}
.mb-cover-copy {position:absolute;left:65px;top:254px;width:494px}
.mb-cover-copy .mb-intro {font-size:23px;letter-spacing:.08em;color:#554039;font-weight:500}
.mb-cover h1 {margin:23px 0 30px 0;color:var(--pine);font-size:68px;font-weight:600;letter-spacing:.02em;line-height:1.28}
.mb-cover h1 span {display:block}
.mb-cover a {display:inline-flex;align-items:center;gap:11px;padding-bottom:3px;font-weight:550;border-bottom:2px solid var(--orange);font-size:20px;letter-spacing:.04em}
.mb-cover p {font-size:23px;line-height:1.6;letter-spacing:.025em;margin:0 0 48px;color:#554039}
.mb-mountains {position:absolute;bottom:0;left:0;width:1400px;height:590px;background:#39251f;z-index:-1}
.mb-mountains svg {background:#f8f4e9;vertical-align:top;width:100%;height:500px}
.mb-cover-bottom {position:absolute;bottom:35px;left:65px;right:65px;color:#fff8ed;letter-spacing:.06em;font-size:17px;display:flex;justify-content:space-between}
.mb-cover .mb-frame {box-shadow:0 25px 55px #39251f30,0 3px 10px #39251f13;outline:6px solid #fffefa;border-radius:42px}
.mb-demo {position:absolute;top:75px;right:473px;transform:scale(.945);transform-origin:top right}
.mb-demo+.mb-demo {top:211px;right:66px}
.mb-directory-title {justify-content:space-between;align-items:baseline;margin:31px 0 17px}
.mb-directory-title h2 {font-size:37px;font-weight:600;line-height:1.35;margin:0;padding:0}
.mb-directory-title span {font-size:17px;color:var(--sage);letter-spacing:.04em}
.mb-index {display:flex;gap:58px;position:relative;margin-top:26px}
.mb-index>.mb-col {flex:1}
.mb-role-head {justify-content:space-between;border-bottom:1.5px solid #39251f;padding-bottom:16px}
.mb-role-head em {font-style:normal;font-size:21px;letter-spacing:.06em;color:var(--pine);font-weight:600}
.mb-role-head small {font-size:16px;color:var(--sage)}
.mb-index a {height:49px;gap:22px;border-bottom:1px solid var(--rule);font-size:17px;white-space:nowrap}
.mb-index .mb-clients a {height:52px;display:grid;grid-template-columns:100px 260px 1fr 70px}
.mb-index .mb-clients .mb-role-head small {width:878px;display:flex;justify-content:space-between}
.mb-index .mb-clients .mb-role-head small:before{content:"页面名称"}
.mb-index a span {font:600 16.5px Arial;color:var(--orange);letter-spacing:.025em;width:100px}
.mb-index a b {font-size:17px;font-weight:500}
.mb-index .mb-team a span {width:164px;font-size:16px}
.mb-index a i {font:normal 17px Arial;color:var(--sage);margin-left:auto}
.mb-index a u {margin-left:0;width:auto;text-decoration:none;color:#796960;font-size:17px}
.mb-remark{margin-top:35px;font-size:17px;line-height:1.8;color:#796960;max-width:560px}
.mb-remark b {display:block;font-size:19px;font-weight:600;color:var(--pine);margin-bottom:9px}
`

function makeSpreads(file, screens) {
  const spreads = []
  for(const key of file.roles) {
    const group = screens.filter(s=>s.id.startsWith(key)).sort((a,b)=>a.id.localeCompare(b.id))
    const expected = Array.from({length:last[key]},(_,i)=>i+1).filter(n=>!retired[key].includes(n)).map(n=>key+pad(n))
    if(group.map(s=>s.id).join() !== expected.join()) throw Error('Wrong screen IDs for '+key+': '+group.map(s=>s.id))
    if(sizes[key].reduce((sum,n)=>sum+n,0)!==expected.length || sizes[key].length!==topics[key].length) throw Error('Incomplete index for '+key)
    let offset = 0
    for(const [i,size] of sizes[key].entries()) {
      const children = group.slice(offset,offset+size)
      spreads.push({key,children,page:spreads.length+3,title:topics[key][i],range:key==='M'?children[0].id+' – '+children.at(-1).id:children.map(c=>c.id).join(' / ')})
      offset+=size
    }
  }
  return spreads
}
function book(file, screens, artwork) {
  const spreads = makeSpreads(file,screens), count = spreads.length+2
  const total = spreads.reduce((sum,s)=>sum+s.children.length,0)
  const logo = '<div class="mb-brand">'+artwork.brand+'姜姜好咖啡</div>'
  const frame = s => '<div class="mb-frame">'+s.html+'</div>'
  const header = (title, label) => `<div class="mb-header"><a href="#mb-index">${logo}</a><h2>${title}</h2><div class="mb-right">${file.name}<i></i>${label}</div></div>`
  const footer = n => `<div class="mb-foot"><div>姜姜好咖啡 · 咖啡豆销售系统　V1.3</div><div class="mb-navigation">${n>2 ? '<a href="#mb-index">返回目录</a>' : ''}${n>3 ? '<a href="#mb-page-'+(n-1)+'">上一页</a>' : ''}${n<count ? '<a href="#mb-page-'+(n+1)+'">下一页</a>' : ''}</div><div class="mb-num"><b>${pad(n)}</b>　/　${count}</div></div>`
  const cover = `<section class="mb-page mb-cover">
    <div class="mb-mountains">${artwork.ridge}</div>${logo}
    <div class="mb-cover-copy"><div class="mb-intro">${file.subtitle}　/　${total} 张界面</div>
    <h1>${file.name}<span>设计稿</span></h1><p>${file.scope}</p><a href="#mb-index">查看目录 <span>→</span></a></div>
    ${file.hero.map(id=>'<div class="mb-demo">'+frame(screens.find(s=>s.id===id))+'</div>').join('')}
    <div class="mb-cover-bottom"><span>深圳市姜姜好咖啡有限公司</span><span>V1.3　评审稿　　2026 年 12 月 18 日</span></div></section>`
  const index = `<section class="mb-page" id="mb-index">${header('页面索引',total+' 张界面')}
    <div class="mb-directory-title"><h2>目录</h2><span>点击目录可跳转到对应设计稿，页脚可返回目录。</span></div>
    <div class="mb-index">${file.roles.map(key=>{
      const items = spreads.filter(s=>s.key===key)
      return `<div class="mb-col ${key==='M'?'mb-clients':'mb-team'}"><div class="mb-role-head"><em>${roles[key]}　${items.reduce((n,s)=>n+s.children.length,0)} 张</em><small>页码</small></div>` +
        items.map(s=>`<a href="#mb-page-${s.page}"><span>${s.range}</span><b>${s.title}</b>${key==='M'?'<u>'+s.children.map(c=>c.title).join('　/　')+'</u>':''}<i>${pad(s.page)}</i></a>`).join('') +
        (key==='A'?'<div class="mb-remark"><b>客户在小程序下单</b>销售新增客户时自动绑定本人。老板可以负责自己的客户，也能转交给其他销售。转交后，历史订单和业绩保留原归属。服务端核实足额支付成功后，订单自动进入待发货队列。Android 与鸿蒙沿用同一套业务规则。</div>':'') + '</div>'
    }).join('')}</div>${footer(2)}</section>`
  const body = spreads.map(s=>`<section class="mb-page" id="mb-page-${s.page}">${header(s.title,roles[s.key])}
    <div class="mb-row ${s.children.length===2?'mb-pair':''}">${s.children.map(child=>
      `<div class="mb-screen" id="mb-${child.id}"><div class="mb-screen-head"><span>${child.id}</span><h3>${child.title}</h3><small>${child.role}</small></div>
      ${frame(child)}<p class="mb-caption${child.note.length>44?" mb-long":""}">${child.note}</p></div>`).join('')}</div>${footer(s.page)}</section>`).join('')
  return cover+index+body
}
async function run(){
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try{
    for (const file of files) {
      if(process.argv[2] && process.argv[2]!==file.key) continue
      const page=await browser.newPage({viewport:{width:W,height:H}})
      await page.route(/^https?:/,route=>route.abort())
      await page.goto(pathToFileURL(path.join(prefix,'姜姜好咖啡-设计评审.html')).href)
      const {screens,artwork}=await page.evaluate(()=>({screens:window.screens.filter(s=>/^[MAB]/.test(s.id)),artwork:{brand:brand(35),ridge:ridge(1400,500,true)}}))
      const html = book(file,screens,artwork)
      await page.emulateMedia({media:'print'})
      const stats = await page.evaluate(async ({css,html,title})=>{
        document.title=title
        const style=document.createElement('style')
        style.textContent=css
        document.head.append(style)
        document.body.innerHTML=html
        document.querySelectorAll('svg').forEach((svg,i)=>{
          svg.querySelectorAll('defs [id]').forEach(el=>{
            const prev=el.id, next=prev+'-'+i
            el.id=next
            svg.querySelectorAll('[fill="url(#'+prev+')"]').forEach(e=>e.setAttribute('fill','url(#'+next+')'))
          })
        })
        await document.fonts.ready
        const issues=[]
        for(const screen of document.querySelectorAll('.mb-screen')){
          const phone=screen.querySelector('.phone'), r=phone.getBoundingClientRect(), main=phone.querySelector('.main')
          const footer=screen.closest('.mb-page').querySelector('.mb-foot').getBoundingClientRect()
          const note=screen.querySelector('.mb-caption')
          if(note.getBoundingClientRect().bottom>footer.top-4) issues.push(screen.id+' note too low')
          if(r.width!==390||r.height!==844) issues.push(screen.id+' '+r.width+'×'+r.height)
          if(main.scrollHeight>main.clientHeight+1)issues.push(screen.id+' overflow by '+(main.scrollHeight-main.clientHeight))
        }
        for(const link of document.querySelectorAll('.mb-page a[href^="#"]')) if(!document.querySelector(link.hash)) issues.push('missing link '+link.hash)
        for(const row of document.querySelectorAll('.mb-index a,.mb-screen-head')){
          if(row.scrollWidth>row.clientWidth+1)issues.push('caption too wide '+row.innerText)
        }
        const index=document.querySelector('.mb-index'), gap=document.querySelector('#mb-index .mb-foot').getBoundingClientRect().top-index.getBoundingClientRect().bottom
        if(gap<5) issues.push('index bottom space '+gap)
        return {issues,pages:document.querySelectorAll('.mb-page').length,screens:document.querySelectorAll('.mb-screen').length}
      },{css,html,title:'姜姜好咖啡 '+file.doc})
      console.log(file.key,stats)
      const destination=path.join(prefix,'pdf',file.no+'-'+file.doc+'.pdf')
      fs.mkdirSync(path.dirname(destination),{recursive:true})
      await page.pdf({path:destination,printBackground:true,preferCSSPageSize:true,tagged:true,outline:true,timeout:180000})
      await page.close()
      await normalizeChinese(destination)
      console.log(destination,(fs.statSync(destination).size/1e6).toFixed(1)+' MB')
    }
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1})
