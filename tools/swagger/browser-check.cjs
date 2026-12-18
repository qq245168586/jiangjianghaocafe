// Read-only Swagger smoke tests. The only writes are short-lived test logins.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const spec=require('../../contracts/openapi.local.json')
const paths=Object.entries(spec.paths).flatMap(([path,items])=>Object.entries(items).map(([method,op])=>({...op,method,path})))
const port=Number(process.argv[2]||18000)
const base='http://127.0.0.1:'+port
async function run(){
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const page=await browser.newPage({viewport:{width:1380,height:945}})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.name))
    page.on('request',r=>{if(r.url().startsWith('http')&&!r.url().startsWith(base+'/'))errors.push('external')})
    await page.goto(base+'/docs')
    await page.waitForFunction(count=>document.querySelectorAll('.opblock').length===count,paths.length)
    const markers=await page.locator('.opblock').evaluateAll(rows=>rows.map(r=>r.id))
    assert(paths.every(op=>markers.some(v=>v.endsWith('-'+op.operationId))))
    const revision=await page.locator('header small').innerText()
    console.log(revision,markers.length,'Swagger operations')
    if(process.argv[3])assert(revision.includes(process.argv[3].slice(0,10)))
    async function get(role,id){
      const spec=paths.find(op=>op.operationId===id)
      assert.equal(spec.method,'get')
      const button=page.locator('[data-role="'+role+'"]')
      await button.click()
      await page.locator('#status.active').waitFor()
      assert.equal(await button.getAttribute('aria-pressed'),'true')
      const block=page.locator('.opblock[id$="-'+id+'"]')
      if(!await block.locator('.opblock-body').count())await block.locator('.opblock-summary').click()
      if(!await block.locator('.execute').count())await block.locator('.try-out__btn').click()
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.url().split('?')[0]===base+spec.path),
        block.locator('button.execute').click()
      ])
      assert.equal(response.status(),200)
      await block.locator('.live-responses-table .response-col_status').filter({hasText:'200'}).first().waitFor()
      const data=await response.json()
      console.log(role,id,response.status(),Array.isArray(data)?data.length:'object')
      return data
    }
    const all=await get('admin','staffOrders')
    const own=await get('sales','staffOrders')
    const queue=await get('orders','staffOrders')
    assert.deepEqual(queue.map(o=>o.id).sort(),all.map(o=>o.id).sort())
    const company=await get('buyer','miniOrders')
    const list=await get('guest','products')
    assert(all.length>own.length && own.every(o=>o.salesId==='sales'))
    assert(company.length && company.every(o=>o.customerId==='daylight'))
    assert(list.length>0)
    await page.locator('#code').click()
    await page.waitForFunction(()=>/^\d{6}$/.test(document.querySelector('#otp').textContent))
    assert.deepEqual(errors,[])
    console.log('PASS role isolation, mock OTP and offline assets')
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
