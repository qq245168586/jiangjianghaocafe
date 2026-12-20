// Local-only catalogue density check. No external server, login or customer data required.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('../', import.meta.url))
const folder = root + '.e2e/density/' + (process.argv.includes('--baseline') ? 'before' : 'after')
mkdirSync(folder, { recursive: true })
const read = path => JSON.parse(readFileSync(root + path))
const {products} = read('../../server/internal/commerce/demo.json')
const category = { ...read('../../server/internal/commerce/categories.json'), id:'coffee', version:1 }
const zh = read('../../packages/staff/resources/zh-CN.json')
const catalog = Array.from({ length:64 }, (_,i) => {
  const p = products[i % products.length]
  const id = p.id + '-' + i
  const bean = { ...p, mainImage:p.artworkKey, categoryId:category.id, version:1 }
  return { id, bean, skus:[{...p, id}], visible:true }
})

// Bundle the production components and CSS in memory. Replace only their transport.
const { outputFiles } = await build({
  absWorkingDir:root, entryPoints:['src/main.tsx'], bundle:true, outdir:folder, write:false,
  alias:{react:root + 'node_modules/react', '@client':root + '../../packages/client/index.ts', '@staff':root + '../../packages/staff'},
  loader:{'.svg':'dataurl', '.png':'dataurl'},
  define:{'import.meta.env':JSON.stringify({DEV:true, MODE:'development'}),'process.env.NODE_ENV':'"production"'},
  plugins:[{ name:'catalog-fixtures', setup(builder) {
    builder.onLoad({filter:/\/src\/api\.ts$/}, () => ({ contents:`
      const empty = async () => []
      export const makeStaffClient = () => ({
        staffLogin:async(account) => ({user:{id:account, name:account, role:account}}),
        setToken:() => {}, staffOrders:empty, customers:empty, messages:empty, sales:empty,
        catalog:async () => window.sampleCatalog,
        categories:async () => [window.sampleCategory],
      })` }))
  }}],
})
const browser = await chromium.launch({channel:'chrome'})
const measurements = []
const errors = []
const sizes = [[1440,900,12],[1920,1080,20],[2560,1440,30],[390,844,2],[320,640,1]]
try {
  for (const role of ['ADMIN','SALES']) {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => {console.error(e.message, e.stack?.slice(0,400)); errors.push(e.message)})
    await page.route('**/*', route=>route.fulfill({contentType:'text/html',
      body:'<!doctype html><html lang="zh-CN"><head><link rel="icon"></head><body><div id="app"></div></body></html>'}))
    await page.goto('https://catalog.invalid/')
    await page.evaluate(([rows,c]) => { window.sampleCatalog = rows; window.sampleCategory = c }, [catalog,category])
    await page.addStyleTag({content:outputFiles.find(f=>f.path.endsWith('.css')).text})
    await page.addScriptTag({content:outputFiles.find(f=>f.path.endsWith('.js')).text})
    await page.locator('input').first().fill(role)
    await page.locator('input').last().fill('fixture')
    await page.locator('.login button').click()
    await page.getByRole('button',{name:zh.catalog,exact:true}).click()
    const cards = page.locator('.bean-card')
    await cards.first().waitFor()
    assert.equal(await cards.count(), catalog.length)
    assert.equal(await cards.first().getByRole('button',{name:zh.editSpec}).count(), role==='ADMIN' ? 1 : 0)
    for (const [width,height,goal] of sizes) {
      await page.setViewportSize({width,height})
      await page.evaluate(async()=> {
        window.scrollTo(0,0)
        await document.fonts.ready
        await Promise.all([...document.images].map(im => im.decode()))
      })
      const report = await cards.evaluateAll(els=>{
        const rects = els.map(el=>el.getBoundingClientRect())
        return {
          top: Math.round(rects[0].top),
          columns: rects.filter(r=>r.top===rects[0].top).length,
          complete: rects.filter(r=>r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth).length,
          overflow: document.documentElement.scrollWidth>innerWidth || els.some(el=>el.scrollWidth>el.clientWidth),
        }
      })
      measurements.push({role,width,height,goal,...report})
      await page.screenshot({path:folder+'/'+role+'-'+width+'.png'})
    }
    await page.setViewportSize({width:1440,height:900})
    await page.getByLabel(zh.categoryFilter).selectOption(category.id)
    await page.locator('.filter-options button').first().click()
    await cards.first().waitFor()
    assert.ok(await cards.count()<catalog.length)
    await page.screenshot({path:folder+'/'+role+'-filters.png'})
    await page.getByRole('button',{name:zh.clearFilters}).click()
    await page.getByLabel(zh.beanSearch).fill(catalog[0].bean.name)
    assert.equal(await cards.count(),catalog.length/products.length)
    if (role==='ADMIN') {
      await cards.first().getByRole('button',{name:zh.editSpec}).click()
      await page.getByRole('dialog').waitFor()
    }
    await page.close()
  }
  console.table(measurements)
  writeFileSync(folder+'/results.json', JSON.stringify(measurements,null,2)+'\n')
  assert.deepEqual(errors,[])
  for (const m of measurements) {
    assert.equal(m.overflow,false,JSON.stringify(m))
    assert.ok(m.complete>=m.goal,JSON.stringify(m))
  }
} finally { await browser.close() }
