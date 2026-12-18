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
const originalArt=['sun','gold','mist','pine']
const productArt=[...originalArt,'kenya','huila','mandheling','harbor']
const productURL=key=>base+'/media/products/'+key+'.png'
const deliverySettingsLabel='配送设置'

function credentials(){
  assert(/^[\w][\w.-]*$/.test(host))
  const out=execFileSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',host,
    "grep -E '^CAFE_(ADMIN|SALES|ORDER)_PASSWORD=' /etc/jiangjianghao-test.env"],{encoding:'utf8'})
  const settings=Object.fromEntries(out.trim().split('\n').map(line=>line.split('=')))
  return {admin:settings.CAFE_ADMIN_PASSWORD,sales:settings.CAFE_SALES_PASSWORD,orders:settings.CAFE_ORDER_PASSWORD}
}

async function inspectCatalog(page){
  const catalog=page.waitForResponse(r=>r.url()===base+'/api/v1/staff/catalog')
  await page.locator('nav').getByRole('button',{name:copy.catalog,exact:true}).click()
  const rows=await (await catalog).json()
  const expected=rows.length===originalArt.length?originalArt:productArt
  const cards=page.locator('.bean-card')
  await cards.first().waitFor()
  assert.equal(await cards.count(),rows.length)
  await Promise.all(expected.map(async key=>{
    const index=rows.findIndex(row=>row.bean.mainImage===key)
    assert.ok(index>=0,'Missing catalog artwork '+key)
    const photo=cards.nth(index).locator('.photo img')
    await photo.waitFor()
    const valid=await photo.evaluate(async (image,url)=>{
      await image.decode()
      return image.currentSrc===url && image.naturalWidth===400 && image.naturalHeight===522
    },productURL(key))
    assert.ok(valid,'Invalid catalog artwork '+key)
  }))
  return expected.length
}

async function inspectOrder(dialog,order){
  await dialog.getByText(copy.paidAmount,{exact:true}).waitFor()
  await dialog.locator('.item').filter({hasText:copy.amount}).locator('h2').waitFor()
  assert.deepEqual(await dialog.locator('.item > div > b').allTextContents(),order.items.map(item=>item.name))
  assert.equal(await dialog.getByRole('button',{name:/打印|客户联|预览/}).count(),0)
  assert.equal(await dialog.locator('.printable, .lucide-printer').count(),0)
}

async function inspectDispatch(page,rows,save){
  const queue=page.locator('.dispatch')
  const segment=status=>queue.locator('.segments button[data-status="'+status+'"]')
  const dialog=page.locator('dialog .drawer')
  await queue.getByRole('heading',{name:copy.dispatch,exact:true}).waitFor()
  assert.equal(await segment('TO_SHIP').getAttribute('aria-pressed'),'true')
  assert.equal(await page.locator('nav,aside,.metrics,.team-members,.reports,.message').count(),0)
  const pending=rows.filter(row=>row.status==='TO_SHIP')
  assert.equal(await queue.locator('tbody tr').count(),pending.length)
  await save('queue')
  if(pending.length){
    const {id,totalFen}=pending[0]
    const loaded=page.waitForResponse(r=>r.url()===base+'/api/v1/staff/orders/'+id+'/payment')
    await queue.getByText(id,{exact:true}).click()
    const payment=await (await loaded).json()
    assert.equal(payment.paidFen,totalFen)
    assert.ok(payment.paidAt && !payment.verifying)
    await dialog.getByLabel(copy.trackingNo).waitFor()
    await inspectOrder(dialog,pending[0])
    await save('paid')
    await dialog.getByRole('button',{name:copy.close,exact:true}).click()
  }
  await segment('').click()
  assert.equal(await queue.locator('tbody tr').count(),rows.length)
  await save('all')
  const shipped=rows.find(row=>row.trackingNo && row.status==='SHIPPED')
  if(shipped){
    await queue.getByText(shipped.id,{exact:true}).click()
    await dialog.getByText(shipped.trackingNo).first().waitFor()
    await inspectOrder(dialog,shipped)
    assert.equal(await dialog.locator('input,form').count(),0)
    await save('shipped')
    await dialog.getByRole('button',{name:copy.close,exact:true}).click()
  }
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
  let allIDs
  try{
    for(const role of ['admin','sales','orders']){
      const owner=role==='admin'
      const page=await browser.newPage({viewport:{width:1480,height:986},deviceScaleFactor:1})
      page.setDefaultTimeout(12500)
      const faults=[]
      let photos=0
      // A live check must never submit an invite, mark a message or ship an order.
      await page.route('**/media/products/**',async route=>{
        const req=route.request()
        if(req.method()!=='GET' || !productArt.some(key=>req.url()===productURL(key)) || await req.headerValue('authorization')){
          faults.push('unexpected media request')
          return route.abort()
        }
        return route.continue()
      })
      await page.route('**/api/v1/**',async route=>{
        const req=route.request()
        const path=new URL(req.url()).pathname
        if(/^\/api\/v1\/web\/orders\/[^/]+\/print\/?$/.test(path)){
          faults.push('unexpected order print request')
          return route.abort()
        }
        if(/^\/api\/v1\/staff\/settings\/?$/.test(path)){
          faults.push('unexpected delivery settings request')
          return route.abort()
        }
        const auth=req.method()==='POST' && path==='/api/v1/staff/sessions'
        if(auth){
          const raw=req.postData()||''
          if(!/^\{"envelope":"[\w-]+(?:\.[\w-]+){4}"\}$/.test(raw)||raw.includes(login[role])){
            faults.push('unexpected credential body')
            return route.abort()
          }
        }
        const handshake=req.method()==='GET' && path==='/api/v1/staff/login-challenge'
        const logout=req.method()==='DELETE' && path==='/api/v1/common/sessions/current'
        const read=req.method()==='GET' && (role!=='orders' || /^\/api\/v1\/staff\/orders(?:\/[^/]+(?:\/(?:payment|parcel))?)?$/.test(path))
        if(!handshake && !auth && !logout && !read){faults.push('unexpected API');return route.abort()}
        return route.continue()
      })
      page.on('pageerror',()=>faults.push('client error'))
      page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(base+'/'))faults.push('external request')})
      page.on('response',r=>{if(r.status()>=400)faults.push(r.status())})
      page.on('console',m=>{if(m.type()==='error')faults.push('console error')})
      const save=label=>page.screenshot({path:path.join(target,role+'-'+label+'.png'),animations:'disabled',fullPage:label==='catalog'})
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
      totals[role]=rows.length
      const ids=rows.map(r=>r.id).sort()
      if(owner)allIDs=ids
      if(role==='sales')assert(rows.every(r=>r.salesId===role))
      if(role==='orders'){
        assert.deepEqual(ids,allIDs)
        await inspectDispatch(page,rows,save)
      }else{
        await page.locator('.metrics strong').first().waitFor()
        assert.equal(await page.locator('nav button').count(),owner?7:6)
        assert.equal(await tab(copy.staffTeam).count(),owner?1:0)
        await page.locator('.chart-dot').first().waitFor()
        await save('overview')
        await tab(copy.orders).click()
        await page.getByText(rows[0].id,{exact:true}).first().waitFor()
        await save('orders')
        const selected=rows.find(row=>row.status==='TO_SHIP')||rows[0]
        await page.getByRole('button',{name:selected.id,exact:true}).click()
        const detail=page.locator('dialog .drawer')
        await inspectOrder(detail,selected)
        if(!owner)assert.equal(await detail.getByRole('button',{name:copy.shipment,exact:true}).count(),0)
        await save('order-detail')
        await detail.getByRole('button',{name:copy.close,exact:true}).click()
        await tab(copy.customers).click()
        await page.locator('tbody tr').first().waitFor()
        await save('customers')
        photos=await inspectCatalog(page)
        assert.equal(await page.getByText(copy.newBean,{exact:true}).count(),owner?1:0)
        await save('catalog')
        await tab(copy.reports).click()
        await page.locator('.reports tbody tr').first().waitFor()
        if(!owner)assert.equal(await page.locator('.reports tbody tr').count(),1)
        await save('reports')
        if(owner){
          await tab(copy.staffTeam).click()
          await page.locator('.team-members tbody tr').first().waitFor()
          await page.locator('.team-members').getByText(copy.role.ORDER_MANAGER).first().waitFor()
          await save('team')
          await page.getByRole('button',{name:copy.inviteEmployee,exact:true}).click()
          const sheet=page.locator('dialog .drawer')
          await sheet.getByLabel(copy.employeeRole).selectOption('ORDER_MANAGER')
          await sheet.getByText(copy.dispatchInvitationHint).waitFor()
          await save('invite')
          await sheet.getByRole('button',{name:copy.close,exact:true}).click()
        }
        await tab(copy.messages).click()
        await page.locator('.message').first().waitFor()
        await save('messages')
      }
      assert.equal(await page.getByText(deliverySettingsLabel,{exact:true}).count(),0)
      await page.locator('.profile button').click()
      await page.locator('.login form').waitFor()
      assert.deepEqual(faults,[])
      console.log(role,'PASS orders:',totals[role],'product images:',photos)
      await page.close()
    }
    assert(totals.admin>totals.sales)
  }finally{await browser.close()}
}
verify().catch(e=>{console.error(e.name, e.message.split('\n')[0].slice(0,125));process.exitCode=1})
