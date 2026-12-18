const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright')
const {build,target}=require('./build.cjs')

async function run(){
  const root=path.join(__dirname,'../..')
  const href=pathToFileURL(path.join(root,target)).href
  const browser=await chromium.launch({channel:'chrome'})
  const errors=[]
  try {
    const p=await browser.newPage({viewport:{width:1440,height:950},offline:true})
    p.on('pageerror',error=>errors.push(error.message))
    p.on('request',r=>{if(r.url().startsWith('http'))errors.push('not offline')})
    p.setDefaultTimeout(3500)
    await p.goto(href)
    await p.locator('#rows .entry').first().waitFor()
    const data=await p.evaluate(()=>JSON.parse(document.getElementById('source').textContent))
    const proof=process.argv.includes('--screens')
    const screen=async id=>{if(proof)await p.screenshot({path:path.join(root,'.local/acceptance-'+id+'.png')})}
    const tabs={ui:data.clients.length,api:data.catalog.filter(o=>o.local).length,payment:5,design:data.pages.length}
    const open=async k=>{
      await p.locator('#tabs a[href="#'+k+'"]').click()
      await p.waitForFunction(expected=>document.querySelectorAll('.entry').length===expected,tabs[k])
    }
    await screen('ui')
    for (const k of Object.keys(tabs)){
      await open(k)
      const checked=await p.evaluate(async tab=>{
        const problems=[]
        const links=[...document.querySelectorAll('#rows a')].map(v=>v.hash)
        for(const href of links){
          history.replaceState(null,'',href)
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          const article=document.getElementById('detail')
          const name=article.querySelector('h2')?.innerText
          if(!name || document.querySelector('.entry[aria-current]')?.hash!==href)problems.push('selection '+href)
          if(tab==='ui' && article.querySelectorAll('.io').length!==2) problems.push('missing input/output '+href)
          if(tab==='api' && !article.querySelector('.fieldgrid')) problems.push('missing fields '+href)
          if(tab==='design'&&!article.querySelector('.external[href*="#screen/"]'))problems.push('no design '+href)
          if(document.documentElement.scrollWidth>innerWidth||article.scrollWidth>article.clientWidth+1)problems.push('overflow '+href)
          if(article.innerText.includes('undefined')||article.innerText.includes('[object Object]'))problems.push('bad display '+href)
        }
        return problems
      },k)
      assert.deepEqual(checked,[])
    }
    await open('api')
    await p.locator('#query').fill('expectedPriceFen')
    await p.locator('[data-id="placeOrder"]').click()
    await p.locator('#detail code').filter({hasText:'items[].expectedPriceFen'}).waitFor()
    if(data.result?.matrix?.some(m=>m.id.startsWith('placeOrder.'))) assert.ok((await p.locator('#detail').innerText()).includes('预期'))
    await screen('api')
    await open('ui')
    for(const key of ['mini','web','staff']){
      await p.locator('[data-filter="'+key+'"]').click()
      assert.equal(await p.locator('.entry').count(),data.clients.filter(r=>r.platform===key).length)
    }
    await p.locator('#query').fill('ZZZndzzonone')
    await p.locator('[data-reset]').click()
    assert.equal(await p.locator('.entry').count(),tabs.ui)
    for(const width of [390,320]){
      await p.setViewportSize({width,height:844})
      for(const [mode,id] of Object.entries({ui:'staff.SignIn',api:'placeOrder',payment:'TestPaymentBoundary',design:'M01'})){
        await open(mode)
        await p.locator('[data-id="'+id+'"]').click()
        await p.locator('article .back').waitFor()
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth+1))
        if(width===390&&mode==='ui')await screen('mobile')
        await p.locator('.back').click()
        await p.locator('#query').waitFor()
      }
    }
    const blank=await browser.newPage({offline:true})
    blank.on('pageerror',e=>errors.push(e.message))
    await blank.setContent(build(null))
    assert.ok((await blank.locator('#time').innerText()).includes('未跑'))
    assert.equal(await blank.locator('.pass').count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS offline acceptance',tabs,'desktop 1440 + mobile 390/320, missing report')
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
