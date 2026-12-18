// Inspect the deployed bundle and the same-origin API. Only login/logout affect server state.
const {chromium}=require('playwright')
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const copy=require('../../packages/staff/resources/zh-CN.json')
const base='http://127.0.0.1:8000'
const target=path.join(__dirname,'../../.local/launch/web')
const host=process.env.CAFE_TEST_HOST || 'cafe'

function credentials(){
  assert(/^[\w][\w.-]*$/.test(host))
  const out=execFileSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',host,
    "grep -E '^CAFE_(ADMIN|SALES)_PASSWORD=' /etc/jiangjianghao-test.env"],{encoding:'utf8'})
  const settings=Object.fromEntries(out.trim().split('\n').map(line=>line.split('=')))
  return {admin:settings.CAFE_ADMIN_PASSWORD,sales:settings.CAFE_SALES_PASSWORD}
}

async function verify(){
  for(const resource of ['/docs','/checks','/openapi.json','/_lab/otp','/.git/config','/tools/swagger/main.py','/admin/assets/index.js.map']){
    const response=await fetch(base+resource,{redirect:'manual'})
    assert.equal(response.status,404,resource)
  }
  const login=credentials()
  fs.mkdirSync(target,{recursive:true,mode:0o700})
  const browser=await chromium.launch({channel:'chrome'})
  const totals={}
  try{
    for(const role of ['admin','sales']){
      const owner=role==='admin'
      const page=await browser.newPage({viewport:{width:1480,height:986},deviceScaleFactor:1})
      page.setDefaultTimeout(12500)
      const faults=[]
      page.on('pageerror',()=>faults.push('client error'))
      page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(base+'/'))faults.push('external request')})
      page.on('response',r=>{if(r.status()>=400)faults.push(r.status())})
      page.on('console',m=>{if(m.type()==='error')faults.push('console error')})
      const save=label=>page.screenshot({path:path.join(target,role+'-'+label+'.png'),animations:'disabled'})
      const tab=label=>page.locator('nav').getByRole('button',{name:label,exact:true})
      await page.goto(base+'/admin/')
      await page.locator('.login form').waitFor()
      if(owner)await save('login')
      await page.locator('input[autocomplete=username]').fill(role)
      await page.locator('input[type=password]').fill(login[role])
      const orders=page.waitForResponse(r=>r.url()===base+'/api/v1/staff/orders')
      await page.locator('form button.primary').click()
      const rows=await (await orders).json()
      assert(Array.isArray(rows) && rows.length)
      if(!owner)assert(rows.every(r=>r.salesId===role))
      totals[role]=rows.length
      await page.locator('.metrics strong').first().waitFor()
      assert.equal(await page.locator('nav button').count(),owner?8:6)
      assert.equal(await tab(copy.staffTeam).count(),owner?1:0)
      await page.locator('.chart-dot').first().waitFor()
      await save('overview')
      await tab(copy.orders).click()
      await page.getByText(rows[0].id,{exact:true}).first().waitFor()
      await tab(copy.customers).click()
      await page.locator('tbody tr').first().waitFor()
      await tab(copy.catalog).click()
      await page.locator('.bean-card').first().waitFor()
      assert.equal(await page.getByText(copy.newBean,{exact:true}).count(),owner?1:0)
      await save('catalog')
      await tab(copy.reports).click()
      await page.locator('.reports tbody tr').first().waitFor()
      if(!owner)assert.equal(await page.locator('.reports tbody tr').count(),1)
      await save('reports')
      if(owner){
        await tab(copy.staffTeam).click()
        await page.locator('.team-members tbody tr').first().waitFor()
      }
      await tab(copy.messages).click()
      await page.locator('.message').first().waitFor()
      await page.locator('.profile button').click()
      await page.locator('.login form').waitFor()
      assert.deepEqual(faults,[])
      console.log(role,'PASS orders:',totals[role])
      await page.close()
    }
    assert(totals.admin>totals.sales)
  }finally{await browser.close()}
}
verify().catch(e=>{console.error(e.name, e.message.split('\n')[0].slice(0,125));process.exitCode=1})
