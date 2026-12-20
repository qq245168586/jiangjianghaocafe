// Disposable browser fixture. Only the bundle under test is loaded, never an existing account.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const {outputFiles}=await build({
  absWorkingDir:root, bundle:true, write:false, outdir:'dist', jsx:'automatic',
  loader:{'.svg':'dataurl'}, stdin:{resolveDir:root,loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import {StrictMode,useState} from 'react'
    import {ArticleEditor,ArticleBody} from './src/components/ArticleBody'
    import './src/theme.css'
    const root=createRoot(document.querySelector('main'))
    function Test({initial}) {
      const [value,setValue]=useState(initial)
      const [busy,setBusy]=useState(false)
      return <><ArticleEditor initial={initial} onChange={data=>{window.value=data;setValue(data)}} onBusyChange={setBusy}/>
      <output>{String(busy)}</output>
      <section><ArticleBody content={value} query="农场 A+B"/></section></>
    }
    window.start=(initial='')=>root.render(<StrictMode><Test key={initial} initial={initial}/></StrictMode>)
    window.start()
  `}
})
const browser=await chromium.launch({channel:'chrome'})
try {
  const page=await browser.newPage({viewport:{width:960,height:950}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{if(!request.url().startsWith('data:'))errors.push(request.url())})
  page.setDefaultTimeout(4500)
  await page.setContent('<!doctype html><main style="max-width: 860px; margin:20px auto; background:white;"></main>')
  for(const file of outputFiles) {
    if(file.path.endsWith('.css')) await page.addStyleTag({content:file.text})
    else await page.addScriptTag({content:file.text})
  }
  const button=name=>page.getByRole('button',{name,exact:true})
  const box=page.getByRole('textbox',{name:'文档正文'})
  const read=page.locator('section').last()
  const get=()=>page.evaluate(()=>JSON.parse(window.value))
  await box.focus()
  await button('标题').click()
  await page.keyboard.insertText('采购说明')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('云南农')
  await button('加粗').click()
  await page.keyboard.insertText('场')
  await button('加粗').click()
  await page.keyboard.insertText(' A+B')
  await read.locator('strong').waitFor()
  assert.equal((await get())[0].type,'heading')
  assert.equal((await get())[1].type,'paragraph')
  assert.equal((await read.locator('mark').allTextContents()).join(''),'农场A+B')
  console.log('PASS heading, formatting and literal highlighting across mixed runs')

  await button('插入链接').click()
  await page.getByLabel('链接文字').fill('供应商信息')
  await page.getByLabel('链接地址').fill('javascript:void(0)')
  assert.equal(await button('应用链接').isDisabled(),true)
  await page.getByLabel('链接地址').fill('https://example.org/path')
  await button('应用链接').click()
  const link=read.getByRole('link',{name:'供应商信息'})
  assert.equal(await link.getAttribute('href'),'https://example.org/path')
  assert.match(await link.getAttribute('rel'),/noreferrer/)
  await page.keyboard.press('ArrowLeft')
  await button('插入链接').click()
  assert.equal(await page.getByLabel('链接文字').inputValue(),'供应商信息')
  await page.getByLabel('链接地址').fill('https://example.com/path')
  await button('应用链接').click()
  assert.equal(await link.getAttribute('href'),'https://example.com/path')
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await button('插入链接').click()
  await page.getByLabel('链接地址').fill('https://a:b@example.org')
  assert.equal(await button('应用链接').isDisabled(),true)
  await button('取消').click()
  console.log('PASS safe links, blocked protocol and editing at the cursor')

  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await button('插入表格').click()
  await page.keyboard.insertText('处理厂')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('产地')
  await button('增加一行').click()
  await button('增加一列').click()
  const rows=()=>box.locator('tr')
  assert.equal(await rows().count(),4)
  assert.equal(await rows().first().locator('td').count(),4)
  assert.equal(await rows().first().locator('td').first().innerText(),'处理厂')
  assert.equal(await rows().first().locator('td').nth(1).innerText(),'产地')
  await button('删除当前行').click()
  await button('撤销').click()
  assert.equal(await rows().count(),4)
  await button('重做').click()
  assert.equal(await rows().count(),3)
  await button('删除当前列').click()
  assert.equal(await rows().first().locator('td').count(),3)
  console.log('PASS tables, Tab navigation, row/column operations, undo and redo')
  await box.locator(':scope > p').last().click()
  await box.evaluate(node=>{
    const data=new DataTransfer()
    data.setData('text/plain','<纯文本>')
    data.setData('text/html','<img src="https://example.invalid/tracker"><b>remote</b>')
    node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  })
  assert.ok((await box.innerText()).includes('<纯文本>'))
  assert.equal(await box.locator('img').count(),0)
  console.log('PASS paste as text without external loads')

  const chooser=page.waitForEvent('filechooser')
  await button('插入图片').click()
  const png=await page.screenshot({clip:{x:10,y:100,width:280,height:68}})
  await (await chooser).setFiles({name:'local.png',mimeType:'image/png',buffer:png})
  await read.locator('img').waitFor()
  assert.match(await read.locator('img').getAttribute('src'),/^data:image\/jpeg;base64,/)
  assert.equal(await page.locator('output').innerText(),'false')
  const doc=await get()
  const before=await box.innerText()
  const firstMount=await box.elementHandle()
  await page.evaluate(value=>window.start(value),JSON.stringify(doc))
  await firstMount.waitForElementState('hidden')
  await box.locator('img:not(.ProseMirror-separator)').waitFor()
  assert.equal(await box.innerText(),before)
  await box.locator(':scope > p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.locator('input[type=file]').setInputFiles({name:'document.png',mimeType:'image/png',buffer:png})
  await box.locator('img:not(.ProseMirror-separator)').nth(1).waitFor()
  assert.equal((await get()).filter(block=>block.type==='image').length,2)
  await box.locator(':scope > p').last().click()
  await button('插入图片').waitFor()
  assert.equal(await button('插入图片').isEnabled(),true)
  await page.locator('input[type=file]').setInputFiles({
    name:'inline.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')
  })
  await page.getByRole('alert').waitFor()
  assert.equal(await box.locator('img:not(.ProseMirror-separator)').count(),2)
  await page.setViewportSize({width:390,height:770})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=390))
  assert.deepEqual(errors,[])
  console.log('PASS local JPEG conversion, reopening and small-screen width')
} finally {
  await browser.close()
}
