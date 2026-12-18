const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const {chromium}=require('playwright')
const target=pathToFileURL(path.resolve(__dirname,'../../output/姜姜好咖啡-研发与设计评审.html')).href

async function qa(){
  const browser=await chromium.launch({channel:'chrome'})
  const problems=[]
  try {
    const p=await browser.newPage({viewport:{width:1440,height:920},offline:true})
    p.setDefaultTimeout(8000)
    p.on('pageerror',err=>problems.push(err.message))
    await p.goto(target)
    const click=selector=>p.locator(selector).first().click()
    const checkVisible=async selector=>assert.ok(await p.locator(selector).first().isVisible(),selector)
    await checkVisible('.screenM01')
    await click('#sheet .hero')
    await checkVisible('.screenM04')
    await click('.platforms a[href*="/ios/"]')
    await click('.app-roles a[href$="B01"]')
    await click('.platforms a[href*="/harmony/"]')
    await checkVisible('.platform-harmony .screenB01')
    await click('.platforms a[href*="/android/"]')
    await checkVisible('.platform-android .screenB01')
    await click('.platforms a[href*="/web/"]')
    await checkVisible('#sheet .web')
    await p.fill('#page-filter','M07')
    await click('#pages a[href$="M07"]')
    await click('.operation:has(a[href$="placeOrder"]) summary')
    await click('.operation a[href$="placeOrder"]')
    await checkVisible('.schema-row')
    await click('details.nested summary')
    assert.ok((await p.locator('.api-detail').innerText()).includes('expectedPriceFen'))
    await click('[data-stage="local"]')
    assert.equal(await p.locator('.op-link').count(),require('../spec/build.cjs').operations.filter(o=>o.local).length)
    await p.selectOption('#by-client','微信')
    await p.selectOption('#by-role','customer')
    await p.fill('#api-filter','placeOrder')
    assert.equal(await p.locator('.op-link').count(),1)
    await click('.linked-pages a[href$="M07"]')
    await checkVisible('.screenM07')
    const result=await p.evaluate(()=>{
      const missing=[],overflow=[]
      function go(hash) {
        history.replaceState(null,'',hash)
        dispatchEvent(new PopStateEvent('popstate'))
      }
      let count=0
      for(const page of pages){
        const sets=page.id.startsWith('M')?['mini']:page.id.startsWith('W')?['web']:['ios','android','harmony']
        for(const platform of sets){
          go('#screen/'+platform+'/'+page.id)
          count++
          const board=document.querySelector('#board')
          if(board.scrollWidth>board.clientWidth+1 || board.scrollHeight>board.clientHeight+1)overflow.push([platform,page.id])
          const main=document.querySelector('#sheet .main')
          if(main&&main.scrollHeight>main.clientHeight+1)overflow.push([platform,page.id,'content'])
          for(const node of document.querySelectorAll('#sheet [data-go]')){
            const id=node.dataset.go
            if(!['back','tel'].includes(id)&&!pages.some(p=>p.id===id))missing.push(id)
          }
        }
      }
      for(const o of reviewData.operations) {
        go('#api/'+o.id)
        if(document.querySelector('.api-detail h1')?.textContent!==o.title)missing.push(o.id)
      }
      return {screens:count,apis:reviewData.operations.length,missing,overflow}
    })
    console.log(result)
    assert.deepEqual(result.missing,[])
    assert.deepEqual(result.overflow,[])
    await p.setViewportSize({width:390,height:844})
    await p.goto(target+'#screen/mini/M01')
    await click('.right-toggle')
    await checkVisible('.intro')
    await click('.rightpane .close-pane')
    await click('.left-toggle')
    await checkVisible('#page-filter')
    await click('.leftpane .close-pane')
    for(const tab of ['api','doc/01','doc/02','doc/03','doc/05','doc/06']) {
      await click('#brandbar nav [href^="#'+tab+'"]')
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    assert.deepEqual(problems,[])
    console.log('Offline review QA passed')
  } finally {
    await browser.close()
  }
}

qa().catch(err=>{console.error(err);process.exitCode=1})
